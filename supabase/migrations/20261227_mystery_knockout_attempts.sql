-- Mystery attempts come only from cashier knockouts.
-- Envelope count and the n×100 budget stay tied to cashier entries plus rebuys.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.mystery_attempts drop constraint if exists mystery_attempts_entry_unique;
alter table public.mystery_attempts drop constraint if exists mystery_attempts_kind_check;
alter table public.mystery_attempts
  add constraint mystery_attempts_kind_check
  check (kind in ('bust', 'winner', 'remaining', 'knockout'));

create or replace function club_private.mystery_active_draws(p_tournament_id text, p_participant_id text)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from public.mystery_results
  where tournament_id = p_tournament_id
    and participant_id = p_participant_id
    and status = 'active';
$$;

create or replace function club_private.mystery_available_draws(p_tournament_id text, p_participant_id text)
returns integer
language sql
stable
set search_path = ''
as $$
  select greatest(
    0,
    coalesce((select knockouts from public.participants where id = p_participant_id), 0)
      - club_private.mystery_active_draws(p_tournament_id, p_participant_id)
  );
$$;

-- Attempts are not created from entries, busts, tournament close, or a winner.
-- Unused attempts from the previous bust rules must not remain drawable.
create or replace function club_private.mystery_sync_attempts(p_tournament_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.mystery_attempts
  where tournament_id = p_tournament_id
    and not used
    and kind <> 'knockout';
end;
$$;

create or replace function public.club_mystery_admin_state(p_tournament_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_tournament public.tournaments%rowtype;
  v_settings public.mystery_settings%rowtype;
  v_live_first integer;
  v_live_rebuys integer;
  v_live integer;
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then raise exception using errcode = '22023', message = 'Unknown tournament'; end if;
  if v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  v_settings := club_private.mystery_ensure_settings(p_tournament_id);
  perform club_private.mystery_sync_attempts(p_tournament_id);
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id;
  select count(*) filter (where kind = 'entry'), count(*) filter (where kind = 'rebuy'), count(*)
    into v_live_first, v_live_rebuys, v_live
    from club_private.mystery_live_entries(p_tournament_id);

  return jsonb_build_object(
    'tournament_id', p_tournament_id,
    'state', club_private.mystery_state_label(v_settings),
    'registration_closed', v_settings.registration_closed,
    'drawing_enabled', v_settings.drawing_enabled,
    'drawing_started', v_settings.drawing_started,
    'first_draw_at', v_settings.first_draw_at,
    'set_formed', v_settings.batch_id is not null,
    'entry_count', case when v_settings.batch_id is null then v_live else v_settings.entry_count end,
    'first_entry_count', case when v_settings.batch_id is null then v_live_first else v_settings.first_entry_count end,
    'rebuy_count', case when v_settings.batch_id is null then v_live_rebuys else v_settings.rebuy_count end,
    'live_entry_count', v_live,
    'envelope_count', v_settings.entry_count,
    'point_budget', case when v_settings.batch_id is null then v_live * 100 else v_settings.point_budget end,
    'average', 100,
    'drawn_count', (select count(*) from public.mystery_envelopes where tournament_id = p_tournament_id and status = 'drawn'),
    'remaining_count', (select count(*) from public.mystery_envelopes where tournament_id = p_tournament_id and status = 'available'),
    'used_attempts', (select count(*) from public.mystery_results where tournament_id = p_tournament_id and status = 'active'),
    'free_attempts', coalesce((
      select sum(club_private.mystery_available_draws(p_tournament_id, p.id))
      from public.participants p
      where p.tournament_id = p_tournament_id
    ), 0),
    'cashier_mismatch', v_settings.batch_id is not null and v_settings.first_draw_at is null and v_live <> v_settings.entry_count,
    'frozen_mismatch', v_settings.first_draw_at is not null and v_live <> v_settings.entry_count,
    'denominations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'denomination', d.denomination,
        'total', d.total,
        'remaining', d.remaining
      ) order by d.denomination)
      from (
        select denomination, count(*)::integer as total,
          count(*) filter (where status = 'available')::integer as remaining
        from public.mystery_envelopes
        where tournament_id = p_tournament_id
        group by denomination
      ) d
    ), '[]'::jsonb),
    'participants', coalesce((
      select jsonb_agg(item order by item->>'nickname')
      from (
        select jsonb_build_object(
          'id', p.id,
          'nickname', p.nickname,
          'user_id', p.user_id,
          'knockout_count', greatest(0, coalesce(p.knockouts, 0)),
          'entry_count', (select count(*) from public.mystery_entries e where e.tournament_id = p_tournament_id and e.participant_id = p.id),
          'unit_count', (select count(*) from public.mystery_entries e where e.tournament_id = p_tournament_id and e.participant_id = p.id),
          'used_attempts', club_private.mystery_active_draws(p_tournament_id, p.id),
          'remaining_attempts', club_private.mystery_available_draws(p_tournament_id, p.id),
          'points', club_private.mystery_points(p_tournament_id, p.id),
          'results', coalesce((
            select jsonb_agg(r.denomination order by r.created_at desc, r.id desc)
            from public.mystery_results r
            where r.tournament_id = p_tournament_id and r.participant_id = p.id and r.status = 'active'
          ), '[]'::jsonb),
          'active_results', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', r.id, 'denomination', r.denomination, 'created_at', r.created_at, 'entry_id', r.entry_id
            ) order by r.created_at desc, r.id desc)
            from public.mystery_results r
            where r.tournament_id = p_tournament_id and r.participant_id = p.id and r.status = 'active'
          ), '[]'::jsonb),
          'entries', '[]'::jsonb
        ) as item
        from public.participants p
        where p.tournament_id = p_tournament_id
          and (
            p.arrived
            or exists (select 1 from public.mystery_entries e where e.tournament_id = p_tournament_id and e.participant_id = p.id)
            or exists (select 1 from public.mystery_results r where r.tournament_id = p_tournament_id and r.participant_id = p.id)
          )
      ) rows
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.club_mystery_player_state(p_tournament_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_tournament public.tournaments%rowtype;
  v_settings public.mystery_settings%rowtype;
  v_participant public.participants%rowtype;
  v_reason text;
  v_knockouts integer := 0;
  v_drawn integer := 0;
  v_available integer := 0;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Sign in required';
  end if;
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then raise exception using errcode = '22023', message = 'Unknown tournament'; end if;
  if v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  v_settings := club_private.mystery_ensure_settings(p_tournament_id);
  perform club_private.mystery_sync_attempts(p_tournament_id);
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id;
  select * into v_participant from public.participants
    where tournament_id = p_tournament_id and user_id = v_actor->>'id';

  if v_participant.id is not null then
    v_knockouts := greatest(0, coalesce(v_participant.knockouts, 0));
    v_drawn := club_private.mystery_active_draws(p_tournament_id, v_participant.id);
    v_available := club_private.mystery_available_draws(p_tournament_id, v_participant.id);
  end if;

  v_reason := case
    when v_participant.id is null then 'Вы не зарегистрированы в кассе этого турнира'
    when not v_settings.registration_closed or v_settings.batch_id is null then 'Вытягивание ещё не началось'
    when v_settings.drawing_started and not v_settings.drawing_enabled then 'Вытягивание на паузе'
    when not v_settings.drawing_enabled then 'Вытягивание ещё не началось'
    when not exists (
      select 1 from public.mystery_envelopes where tournament_id = p_tournament_id and status = 'available'
    ) then 'Конверты закончились'
    when v_available <= 0 then 'Нет свободной попытки'
    else null
  end;

  return jsonb_build_object(
    'tournament_id', p_tournament_id,
    'state', club_private.mystery_state_label(v_settings),
    'registration_closed', v_settings.registration_closed,
    'drawing_enabled', v_settings.drawing_enabled,
    'participant_id', v_participant.id,
    'knockout_count', v_knockouts,
    'drawn_count', v_drawn,
    'available_draws', v_available,
    'blocked_reason', v_reason,
    'denominations', coalesce((
      select jsonb_agg(distinct denomination order by denomination)
      from public.mystery_envelopes where tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'denomination_totals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'denomination', d.denomination,
        'total', d.total
      ) order by d.denomination)
      from (
        select denomination, count(*)::integer as total
        from public.mystery_envelopes
        where tournament_id = p_tournament_id
        group by denomination
      ) d
    ), '[]'::jsonb),
    'points', case when v_participant.id is null then 0 else club_private.mystery_points(p_tournament_id, v_participant.id) end,
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'denomination', r.denomination,
        'created_at', r.created_at
      ) order by r.created_at desc)
      from public.mystery_results r
      where r.tournament_id = p_tournament_id
        and r.participant_id = v_participant.id
        and r.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function club_private.mystery_draw(
  p_tournament_id text,
  p_participant_id text,
  p_request_id uuid,
  p_admin boolean
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_tournament public.tournaments%rowtype;
  v_settings public.mystery_settings%rowtype;
  v_participant public.participants%rowtype;
  v_attempt public.mystery_attempts%rowtype;
  v_envelope public.mystery_envelopes%rowtype;
  v_result_id text;
  v_payload jsonb;
  v_replay jsonb;
  v_entry_id text;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Sign in required';
  end if;
  if p_request_id is null then
    raise exception using errcode = '22023', message = 'Request identifier required';
  end if;
  if p_admin and not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  v_payload := jsonb_build_object('tournament_id', p_tournament_id, 'participant_id', p_participant_id, 'admin', p_admin);
  v_replay := club_private.mystery_replay(v_actor->>'id', p_request_id, 'draw', v_payload);
  if v_replay is not null then
    return v_replay;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  v_replay := club_private.mystery_replay(v_actor->>'id', p_request_id, 'draw', v_payload);
  if v_replay is not null then
    return v_replay;
  end if;

  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found or v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  v_settings := club_private.mystery_ensure_settings(p_tournament_id);
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id for update;
  if not v_settings.registration_closed or v_settings.batch_id is null then
    raise exception using errcode = '55000', message = 'Drawing has not started';
  end if;
  if not v_settings.drawing_enabled then
    raise exception using errcode = '55000', message = 'Drawing is paused';
  end if;

  if p_admin then
    select * into v_participant from public.participants
      where tournament_id = p_tournament_id and id = p_participant_id
      for update;
  else
    select * into v_participant from public.participants
      where tournament_id = p_tournament_id and user_id = v_actor->>'id'
      for update;
    if p_participant_id is not null and p_participant_id <> v_participant.id then
      raise exception using errcode = '42501', message = 'Cannot draw for another participant';
    end if;
  end if;
  if v_participant.id is null then
    raise exception using errcode = '42501', message = 'Participant is not registered';
  end if;

  perform club_private.mystery_sync_attempts(p_tournament_id);
  if club_private.mystery_available_draws(p_tournament_id, v_participant.id) <= 0 then
    raise exception using errcode = '55000', message = 'No free Mystery attempt';
  end if;

  select * into v_envelope from public.mystery_envelopes
    where tournament_id = p_tournament_id and status = 'available'
    order by random()
    limit 1
    for update;
  if not found then
    raise exception using errcode = '55000', message = 'No envelopes remain';
  end if;

  v_entry_id := 'ko:' || v_participant.id || ':' || gen_random_uuid()::text;
  insert into public.mystery_attempts(tournament_id, participant_id, entry_id, kind, used)
  values (p_tournament_id, v_participant.id, v_entry_id, 'knockout', true)
  returning * into v_attempt;

  update public.mystery_envelopes set status = 'drawn' where id = v_envelope.id;
  insert into public.mystery_results(
    tournament_id, attempt_id, participant_id, entry_id, envelope_id, denomination, status, actor_id, drawn_by_admin
  ) values (
    p_tournament_id, v_attempt.id, v_participant.id, v_attempt.entry_id, v_envelope.id, v_envelope.denomination,
    'active', v_actor->>'id', p_admin
  ) returning id into v_result_id;
  update public.mystery_settings set first_draw_at = coalesce(first_draw_at, now()), updated_at = now()
    where tournament_id = p_tournament_id;
  perform club_private.mystery_log(
    v_actor, v_tournament,
    case when p_admin then 'Вытянул конверт Mystery за участника' else 'Вытянул конверт Mystery' end,
    jsonb_build_object(
      'participant_id', v_participant.id,
      'entry_id', v_attempt.entry_id,
      'attempt_id', v_attempt.id,
      'envelope_id', v_envelope.id,
      'denomination', v_envelope.denomination,
      'result_id', v_result_id,
      'admin_for_participant', p_admin,
      'knockouts', greatest(0, coalesce(v_participant.knockouts, 0))
    ),
    v_participant.user_id
  );
  perform club_private.mystery_log(
    v_actor, v_tournament, 'Начислил очки Mystery',
    jsonb_build_object('participant_id', v_participant.id, 'result_id', v_result_id, 'denomination', v_envelope.denomination),
    v_participant.user_id
  );

  v_replay := jsonb_build_object(
    'result_id', v_result_id,
    'attempt_id', v_attempt.id,
    'denomination', v_envelope.denomination,
    'points', club_private.mystery_points(p_tournament_id, v_participant.id)
  );
  perform club_private.mystery_store_request(v_actor->>'id', p_request_id, 'draw', v_payload, v_replay);
  return v_replay;
end;
$$;

create or replace function public.club_mystery_cancel(p_result_id text, p_reason text, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_result public.mystery_results%rowtype;
  v_tournament public.tournaments%rowtype;
  v_payload jsonb;
  v_replay jsonb;
  v_credit public.mystery_credits%rowtype;
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_request_id is null or length(btrim(coalesce(p_reason, ''))) < 1 then
    raise exception using errcode = '22023', message = 'Cancel reason required';
  end if;
  v_payload := jsonb_build_object('result_id', p_result_id, 'reason', btrim(p_reason));
  v_replay := club_private.mystery_replay(v_actor->>'id', p_request_id, 'cancel', v_payload);
  if v_replay is not null then return v_replay; end if;

  select * into v_result from public.mystery_results where id = p_result_id;
  if not found then raise exception using errcode = '22023', message = 'Unknown result'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_result.tournament_id, 0));
  select * into v_result from public.mystery_results where id = p_result_id for update;
  if v_result.status <> 'active' then
    raise exception using errcode = '55000', message = 'Result is not active';
  end if;
  select * into v_tournament from public.tournaments where id = v_result.tournament_id for update;

  update public.mystery_results set status = 'cancelled' where id = v_result.id and status = 'active';
  if not found then
    raise exception using errcode = '55000', message = 'Result is not active';
  end if;
  update public.mystery_envelopes
    set status = 'available'
    where id = v_result.envelope_id and status = 'drawn';
  if not found then
    raise exception using errcode = '55000', message = 'Envelope is not drawn';
  end if;
  update public.mystery_attempts set used = false where id = v_result.attempt_id and used;
  delete from public.mystery_consumed
    where tournament_id = v_result.tournament_id and entry_id = v_result.entry_id;
  insert into public.mystery_cancels(tournament_id, result_id, attempt_id, envelope_id, denomination, reason, actor_id)
  values (v_result.tournament_id, v_result.id, v_result.attempt_id, v_result.envelope_id, v_result.denomination, btrim(p_reason), v_actor->>'id');

  select * into v_credit from public.mystery_credits where result_id = v_result.id;
  if found then
    update public.participants set rating = rating - v_credit.points where id = v_result.participant_id;
    delete from public.mystery_credits where result_id = v_result.id;
  end if;

  perform club_private.mystery_log(
    v_actor, v_tournament, 'Отменил результат Mystery',
    jsonb_build_object(
      'result_id', v_result.id,
      'attempt_id', v_result.attempt_id,
      'entry_id', v_result.entry_id,
      'envelope_id', v_result.envelope_id,
      'denomination', v_result.denomination,
      'reason', btrim(p_reason),
      'participant_id', v_result.participant_id
    )
  );
  perform club_private.mystery_log(
    v_actor, v_tournament, 'Вернул попытку Mystery',
    jsonb_build_object('attempt_id', v_result.attempt_id, 'participant_id', v_result.participant_id)
  );
  perform club_private.mystery_log(
    v_actor, v_tournament, 'Снял очки Mystery',
    jsonb_build_object('result_id', v_result.id, 'denomination', v_result.denomination)
  );

  v_replay := public.club_mystery_admin_state(v_result.tournament_id);
  perform club_private.mystery_store_request(v_actor->>'id', p_request_id, 'cancel', v_payload, v_replay);
  return v_replay;
end;
$$;


create or replace function public.club_replace_participants(p_request_id uuid,p_tournament_id text,p_rows jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor jsonb:=public.club_current_account(); v_role text; v_t public.tournaments%rowtype;
  v_payload jsonb; v_old record; v_result jsonb; v record; v_rating integer; v_rubies integer;
  v_team_battle boolean; v_players integer; v_adj record; v_old_share integer; v_new_share integer;
  v_old_ko integer; v_new_ko integer; v_old_src jsonb; v_new_src jsonb;
  v_guest_key text; v_stale integer := 0;
begin
  if v_actor is null then raise exception using errcode='42501',message='Administrator required'; end if;
  select role into v_role from club_private.profile_roles where user_id=v_actor->>'id' for share;
  if v_role not in ('admin','superadmin') then raise exception using errcode='42501',message='Administrator required'; end if;
  if p_request_id is null or p_tournament_id is null or btrim(p_tournament_id)='' or jsonb_typeof(p_rows)<>'array'
    or jsonb_array_length(p_rows)>500 then raise exception using errcode='22023',message='Invalid participant request'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) x where jsonb_typeof(x)<>'object'
    or not x ?& array['seat_id','source_id','user_id','nickname','place','knockouts','comment','arrived']
    or x-array['seat_id','source_id','user_id','nickname','place','knockouts','comment','arrived','team_partner_id','seen_revision','stack_boost','is_boss']::text[]<>'{}'::jsonb
    or jsonb_typeof(x->'seat_id')<>'string' or jsonb_typeof(x->'nickname')<>'string'
    or jsonb_typeof(x->'knockouts')<>'number'
    or jsonb_typeof(x->'source_id') not in ('string','null') or jsonb_typeof(x->'user_id') not in ('string','null')
    or jsonb_typeof(x->'place') not in ('number','null') or jsonb_typeof(x->'comment') not in ('string','null')
    or jsonb_typeof(x->'arrived')<>'boolean'
    or (x ? 'team_partner_id' and jsonb_typeof(x->'team_partner_id') not in ('string','null'))
    or (x ? 'seen_revision' and jsonb_typeof(x->'seen_revision') not in ('number','null'))
    or (x ? 'stack_boost' and jsonb_typeof(x->'stack_boost')<>'boolean')
    or (x ? 'is_boss' and jsonb_typeof(x->'is_boss')<>'boolean')) then
    raise exception using errcode='22023',message='Invalid participant rows'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) x where length(x->>'seat_id') not between 3 and 500
    or (x->>'knockouts')::numeric<>trunc((x->>'knockouts')::numeric) or (x->>'knockouts')::numeric not between 0 and 10000
    or (jsonb_typeof(x->'place')='number' and ((x->>'place')::numeric<>trunc((x->>'place')::numeric)
      or (x->>'place')::numeric not between 1 and 500))
    or length(coalesce(x->>'comment',''))>1000
    or (jsonb_typeof(x->'team_partner_id')='string' and length(x->>'team_partner_id')>200)) then
    raise exception using errcode='22023',message='Invalid participant values'; end if;
  select jsonb_agg(x order by x->>'seat_id') into v_payload from jsonb_array_elements(p_rows) x;
  v_payload:=jsonb_build_object('tournament_id',p_tournament_id,'rows',coalesce(v_payload,'[]'::jsonb));
  select * into v_t from public.tournaments where id=p_tournament_id for update;
  if not found then raise exception using errcode='22023',message='Unknown tournament'; end if;
  v_team_battle:=club_private.is_team_battle(v_t.title,v_t.blind_structure);
  select payload,result into v_old from club_private.participant_requests where actor_id=v_actor->>'id' and request_id=p_request_id;
  if found then if v_old.payload<>v_payload then raise exception using errcode='22023',message='Request identifier already used'; end if; return v_old.result; end if;
  perform 1 from public.participants where tournament_id=p_tournament_id order by id for update;
  create temporary table old_team_state(
    id text,ident text,place integer,knockouts integer,team_partner_id text,arrived boolean
  ) on commit drop;
  insert into old_team_state
  select p.id,club_private.seat_identity(p_tournament_id,p.id,p.user_id),p.place,p.knockouts,p.team_partner_id,p.arrived
  from public.participants p where p.tournament_id=p_tournament_id;
  create temporary table desired_participants(source_id text,seat_id text primary key,user_id text,nickname text,
    place integer,knockouts integer,comment text,arrived boolean,team_partner_id text,partner_specified boolean not null,seen_revision integer,stack_boost boolean not null,is_boss boolean not null) on commit drop;
  insert into desired_participants
  select nullif(x->>'source_id',''),x->>'seat_id',nullif(x->>'user_id',''),btrim(x->>'nickname'),
    case when jsonb_typeof(x->'place')='number' then (x->>'place')::integer end,
    (x->>'knockouts')::integer,
    case when jsonb_typeof(x->'comment')='string' then x->>'comment' end,
    (x->>'arrived')::boolean,
    case when x ? 'team_partner_id' then nullif(btrim(coalesce(x->>'team_partner_id','')),'') end,
    x ? 'team_partner_id',
    case when jsonb_typeof(x->'seen_revision')='number' then (x->>'seen_revision')::integer end,
    coalesce((x->>'stack_boost')::boolean,false),
    coalesce((x->>'is_boss')::boolean,false)
  from jsonb_array_elements(p_rows) x;
  update desired_participants d
  set place=p.place, knockouts=p.knockouts, comment=p.comment, arrived=p.arrived,
      team_partner_id=p.team_partner_id, stack_boost=p.stack_boost, is_boss=p.is_boss,
      nickname=case when d.user_id is null then p.nickname else d.nickname end
  from public.participants p
  where d.source_id=p.id and d.seen_revision is not null and d.seen_revision<>coalesce(p.roster_revision,0);
  update desired_participants d set team_partner_id=(
    select club_private.seat_identity(p_tournament_id,n.seat_id,n.user_id)
    from public.participants old
    left join public.participants old_p on old_p.tournament_id=p_tournament_id
      and club_private.seat_identity(p_tournament_id,old_p.id,old_p.user_id)=old.team_partner_id
    left join desired_participants n on n.source_id=old_p.id
    where old.id=d.source_id)
  where not d.partner_specified and d.source_id is not null;
  update desired_participants d
    set team_partner_id=substring(d.team_partner_id from length(p_tournament_id)+2)
    where d.team_partner_id like p_tournament_id||':%';
  update desired_participants d set team_partner_id=null
  where d.team_partner_id is not null and not exists(
    select 1 from desired_participants o
    where club_private.seat_identity(p_tournament_id,o.seat_id,o.user_id)=d.team_partner_id
      and o.team_partner_id=club_private.seat_identity(p_tournament_id,d.seat_id,d.user_id)
      and o.arrived and d.arrived
      and club_private.seat_identity(p_tournament_id,o.seat_id,o.user_id)
        <>club_private.seat_identity(p_tournament_id,d.seat_id,d.user_id));
  if exists(select 1 from desired_participants d where d.seat_id not like p_tournament_id||':%'
      or (d.user_id is null and (substring(d.seat_id from length(p_tournament_id)+2) not like 'guest-%' or length(d.nickname) not between 2 and 17))
      or (d.user_id is not null and (d.seat_id<>p_tournament_id||':'||d.user_id or not exists(select 1 from public.users u where u.id=d.user_id))))
    or exists(select user_id from desired_participants where user_id is not null group by user_id having count(*)>1)
    or exists(select source_id from desired_participants where source_id is not null group by source_id having count(*)>1)
    or exists(select place from desired_participants where place is not null group by place having count(*)>1)
    or exists(select 1 from desired_participants d where d.source_id is not null and not exists(
      select 1 from public.participants p where p.tournament_id=p_tournament_id and p.id=d.source_id)) then
    raise exception using errcode='22023',message='Invalid participant identity or placement'; end if;
  update desired_participants d set nickname=u.nickname from public.users u where u.id=d.user_id;
  select count(*) into v_stale from desired_participants d
  join public.participants p on p.id=d.source_id
  where d.seen_revision is not null and d.seen_revision<>coalesce(p.roster_revision,0);
  delete from public.participants p where p.tournament_id=p_tournament_id
    and not exists(select 1 from desired_participants d where d.source_id=p.id);
  for v in select d.*,p.rating old_rating,p.place old_place,p.knockouts old_knockouts,p.rubies_awarded old_rubies
    from desired_participants d left join public.participants p on p.id=d.source_id order by d.seat_id loop
    if v.source_id is not null then
      v_rating:=v.old_rating;
      if v_t.results_entered and not v_team_battle then v_rating:=v_rating
        -club_private.tournament_place_points(coalesce(v.old_place,0),greatest(1,(select count(*)::integer from desired_participants)),v_t.guarantee)
        -case when v_t.is_bounty then v.old_knockouts*100 else 0 end
        +club_private.tournament_place_points(coalesce(v.place,0),greatest(1,(select count(*)::integer from desired_participants)),v_t.guarantee)
        +case when v_t.is_bounty then v.knockouts*100 else 0 end; end if;
      v_rubies:=v.old_rubies;
      update public.participants set id=v.seat_id,user_id=v.user_id,nickname=v.nickname,rating=v_rating,
        place=v.place,knockouts=case when v_t.is_bounty or v_t.event_format='mystery' then v.knockouts else 0 end,
        rubies_awarded=v_rubies,comment=nullif(btrim(coalesce(v.comment,'')),''),arrived=v.arrived,
        team_partner_id=nullif(btrim(coalesce(v.team_partner_id,'')),''),stack_boost=v.stack_boost,is_boss=v.is_boss,
        roster_revision=case
          when place is distinct from v.place
            or knockouts is distinct from case when v_t.is_bounty or v_t.event_format='mystery' then v.knockouts else 0 end
            or arrived is distinct from v.arrived
            or coalesce(comment,'') is distinct from coalesce(nullif(btrim(coalesce(v.comment,'')),''),'')
            or coalesce(team_partner_id,'') is distinct from coalesce(nullif(btrim(coalesce(v.team_partner_id,'')),''),'')
            or nickname is distinct from v.nickname
            or user_id is distinct from v.user_id
            or stack_boost is distinct from v.stack_boost
            or is_boss is distinct from v.is_boss
          then coalesce(roster_revision,0)+1
          else coalesce(roster_revision,0)
        end
        where id=v.source_id;
      if v.user_id is not null then
        v_guest_key := substring(v.source_id from length(p_tournament_id)+2);
        if v_guest_key like 'guest-%' and v_guest_key <> v.user_id then
          update public.transactions
          set user_id=v.user_id, guest_seat_id=null, updated_at=clock_timestamp()
          where tournament_id=p_tournament_id and user_id is null and guest_seat_id=v_guest_key;
        end if;
      end if;
    else
      v_rating:=case when v_t.results_entered and not v_team_battle then
        club_private.tournament_place_points(coalesce(v.place,0),greatest(1,(select count(*)::integer from desired_participants)),v_t.guarantee)
        +case when v_t.is_bounty then v.knockouts*100 else 0 end else 0 end;
      insert into public.participants(id,tournament_id,user_id,nickname,rating,place,knockouts,rubies_awarded,comment,arrived,team_partner_id,roster_revision,stack_boost,is_boss)
      values(v.seat_id,p_tournament_id,v.user_id,v.nickname,v_rating,v.place,
        case when v_t.is_bounty or v_t.event_format='mystery' then v.knockouts else 0 end,case when v_t.rubies_distributed then 0 else null end,
        nullif(btrim(coalesce(v.comment,'')),''),v.arrived,nullif(btrim(coalesce(v.team_partner_id,'')),''),1,v.stack_boost,v.is_boss);
    end if;
  end loop;
  if v_t.results_entered and v_team_battle then
    v_players:=greatest(1,(select count(*)::integer from public.participants
      where tournament_id=p_tournament_id and arrived=true));
    select coalesce(jsonb_agg(jsonb_build_object(
      'ident',s.ident,'place',s.place,'team_partner_id',s.team_partner_id) order by s.ident),'[]'::jsonb)
      into v_old_src from old_team_state s where s.arrived;
    select coalesce(jsonb_agg(jsonb_build_object(
      'ident',club_private.seat_identity(p_tournament_id,p.id,p.user_id),
      'place',p.place,'team_partner_id',p.team_partner_id) order by p.id),'[]'::jsonb)
      into v_new_src from public.participants p
      where p.tournament_id=p_tournament_id and p.arrived;
    for v_adj in
      select p.id as new_id,p.place as new_place,p.knockouts as new_knockouts,
        r_new.team_rank as new_rank,r_new.partner_place as new_partner_place,
        s.place as old_place,s.knockouts as old_knockouts,
        r_old.team_rank as old_rank,r_old.partner_place as old_partner_place
      from public.participants p
      left join desired_participants d on d.seat_id=p.id
      left join old_team_state s on s.id=d.source_id
      left join club_private.team_battle_rank_rows(v_old_src) r_old on r_old.ident=s.ident
      left join club_private.team_battle_rank_rows(v_new_src) r_new
        on r_new.ident=club_private.seat_identity(p_tournament_id,p.id,p.user_id)
      where p.tournament_id=p_tournament_id
    loop
      v_old_share:=club_private.team_battle_share(
        v_adj.old_rank,v_adj.old_place,v_adj.old_partner_place,v_players,v_t.guarantee);
      v_new_share:=club_private.team_battle_share(
        v_adj.new_rank,v_adj.new_place,v_adj.new_partner_place,v_players,v_t.guarantee);
      v_old_ko:=case when v_t.is_bounty then coalesce(v_adj.old_knockouts,0)*100 else 0 end;
      v_new_ko:=case when v_t.is_bounty then coalesce(v_adj.new_knockouts,0)*100 else 0 end;
      update public.participants set rating=rating-coalesce(v_old_share,0)-v_old_ko+v_new_share+v_new_ko
        where id=v_adj.new_id;
    end loop;
  end if;
  insert into public.logs(admin_id,admin_email,admin_name,action_type,target_tournament_id,target_tournament_name,details)
  values(v_actor->>'id',v_actor->>'email',v_actor->>'nickname','Изменил состав турнира',v_t.id,v_t.title,
    jsonb_build_object('participants',(select count(*) from desired_participants))::text);
  v_result:=jsonb_build_object('request_id',p_request_id,'tournament_id',p_tournament_id,'participants',(select count(*) from desired_participants),'stale_seats',v_stale);
  insert into club_private.participant_requests values(v_actor->>'id',p_request_id,p_tournament_id,v_payload,v_result,clock_timestamp());
  return v_result;
end $$;

create or replace function public.club_close_tournament(
  p_request_id uuid, p_tournament_id text, p_results jsonb
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor jsonb := public.club_current_account();
  v_role text;
  v_tournament public.tournaments%rowtype;
  v_payload jsonb;
  v_previous record;
  v_result jsonb;
  v_players integer;
  v_pool integer;
  v_ruby_total bigint := 0;
  v_row record;
  v_points integer;
  v_rubies integer;
  v_mystery integer;
begin
  if v_actor is null then raise exception using errcode = '42501', message = 'Administrator required'; end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id' for share;
  if v_role not in ('admin', 'superadmin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_request_id is null or p_tournament_id is null or btrim(p_tournament_id) = ''
    or jsonb_typeof(p_results) <> 'array' or jsonb_array_length(p_results) = 0 then
    raise exception using errcode = '22023', message = 'Invalid tournament closure';
  end if;
  if exists(select 1 from jsonb_array_elements(p_results) item where jsonb_typeof(item) <> 'object'
    or not item ?& array['id', 'place', 'knockouts']
    or item - array['id', 'place', 'knockouts']::text[] <> '{}'::jsonb
    or jsonb_typeof(item->'id') <> 'string'
    or jsonb_typeof(item->'place') <> 'number'
    or jsonb_typeof(item->'knockouts') <> 'number') then
    raise exception using errcode = '22023', message = 'Invalid tournament results';
  end if;
  if exists(select 1 from jsonb_array_elements(p_results) item
    where btrim(item->>'id') = '' or (item->>'place')::numeric <> trunc((item->>'place')::numeric)
      or (item->>'knockouts')::numeric <> trunc((item->>'knockouts')::numeric)
      or (item->>'place')::numeric not between 1 and 2147483647
      or (item->>'knockouts')::numeric not between 0 and 10000) then
    raise exception using errcode = '22023', message = 'Invalid tournament results';
  end if;
  select jsonb_agg(jsonb_build_object('id', item->>'id', 'place', (item->>'place')::integer,
    'knockouts', (item->>'knockouts')::integer) order by item->>'id') into v_payload
    from jsonb_array_elements(p_results) item;
  v_payload := jsonb_build_object('tournament_id', p_tournament_id, 'results', v_payload);

  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception using errcode = '22023', message = 'Unknown tournament'; end if;
  select payload, result into v_previous from club_private.tournament_close_requests
    where actor_id = v_actor->>'id' and request_id = p_request_id;
  if found then
    if v_previous.payload <> v_payload then
      raise exception using errcode = '22023', message = 'Request identifier already used';
    end if;
    return v_previous.result;
  end if;
  if v_tournament.is_closed or v_tournament.results_entered or v_tournament.rubies_distributed then
    raise exception using errcode = '55000', message = 'Tournament is already closed';
  end if;
  perform 1 from public.participants where tournament_id = p_tournament_id order by id for update;
  select count(*) into v_players from public.participants
    where tournament_id = p_tournament_id and arrived = true;
  if v_players = 0 or jsonb_array_length(p_results) <> v_players
    or (select count(distinct item->>'id') from jsonb_array_elements(p_results) item) <> v_players
    or (select count(distinct (item->>'place')::integer) from jsonb_array_elements(p_results) item) <> v_players
    or (select min((item->>'place')::integer) from jsonb_array_elements(p_results) item) <> 1
    or (select max((item->>'place')::integer) from jsonb_array_elements(p_results) item) <> v_players
    or exists(select 1 from jsonb_array_elements(p_results) item left join public.participants p
      on p.id = item->>'id' and p.tournament_id = p_tournament_id and p.arrived = true where p.id is null) then
    raise exception using errcode = '22023', message = 'Results must cover every arrived participant and place exactly once';
  end if;

  perform 1 from public.transactions where tournament_id = p_tournament_id order by id for update;
  v_pool := club_private.overlay_prize_pool(p_tournament_id);
  if v_pool is null or v_pool < 0 then
    v_pool := greatest(0, coalesce(v_tournament.guarantee, 0));
  end if;
  if v_pool is distinct from v_tournament.guarantee then
    update public.tournaments set guarantee = v_pool where id = p_tournament_id;
  end if;

  perform 1 from public.users u join public.participants p on p.user_id = u.id
    where p.tournament_id = p_tournament_id order by u.id for update of u;
  for v_row in
    select p.id, p.user_id, r.place, r.knockouts, p.rating, u.ruby_balance
    from public.participants p
    join jsonb_to_recordset(p_results) as r(id text, place integer, knockouts integer) on r.id = p.id
    left join public.users u on u.id = p.user_id
    where p.tournament_id = p_tournament_id and p.arrived = true order by p.id
  loop
    v_mystery := case when v_tournament.event_format = 'mystery'
      then club_private.mystery_points(p_tournament_id, v_row.id) else 0 end;
    v_points := club_private.tournament_place_points(v_row.place, v_players, v_pool)
      + case when v_tournament.event_format = 'mystery' then v_mystery
          when v_tournament.is_bounty then v_row.knockouts * 100 else 0 end;
    v_rubies := club_private.tournament_rubies(
      v_row.place, v_players, v_row.knockouts,
      v_tournament.is_bounty and v_tournament.event_format is distinct from 'mystery'
    );
    if v_row.rating > 2147483647 - v_points
      or (v_row.user_id is not null and v_row.ruby_balance > 2147483647 - v_rubies) then
      raise exception using errcode = '22003', message = 'Tournament award overflow';
    end if;
    update public.participants set place = v_row.place,
      knockouts = case
        when v_tournament.event_format = 'mystery' or v_tournament.is_bounty then v_row.knockouts
        else 0 end,
      rating = rating + v_points, rubies_awarded = v_rubies where id = v_row.id;
    if v_row.user_id is not null then
      update public.users set ruby_balance = ruby_balance + v_rubies where id = v_row.user_id;
      v_ruby_total := v_ruby_total + v_rubies;
    end if;
  end loop;
  if club_private.is_team_battle(v_tournament.title, v_tournament.blind_structure) then
    perform club_private.apply_team_battle_overlay(p_tournament_id, v_players, v_pool);
  end if;
  update public.tournaments set is_closed = true, results_entered = true, rubies_distributed = true
    where id = p_tournament_id;
  if v_tournament.event_format = 'mystery' then
    perform club_private.mystery_credit_close(p_tournament_id, v_actor);
  end if;
  insert into public.logs(admin_id, admin_email, admin_name, action_type, target_tournament_id, target_tournament_name, details)
  values(v_actor->>'id', v_actor->>'email', v_actor->>'nickname', 'Закрыл турнир', v_tournament.id,
    v_tournament.title, jsonb_build_object('players', v_players, 'credited_rubies', v_ruby_total, 'guarantee', v_pool)::text);
  v_result := jsonb_build_object('request_id', p_request_id, 'tournament_id', v_tournament.id,
    'players', v_players, 'credited_rubies', v_ruby_total);
  insert into club_private.tournament_close_requests(actor_id, request_id, tournament_id, payload, result)
    values(v_actor->>'id', p_request_id, v_tournament.id, v_payload, v_result);
  return v_result;
end $$;



revoke all on function club_private.mystery_active_draws(text, text) from public, anon, authenticated;
revoke all on function club_private.mystery_available_draws(text, text) from public, anon, authenticated;
revoke all on function club_private.mystery_sync_attempts(text) from public, anon, authenticated;
revoke all on function club_private.mystery_draw(text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.club_mystery_admin_state(text) from public, anon;
revoke all on function public.club_mystery_player_state(text) from public, anon;
revoke all on function public.club_mystery_cancel(text, text, uuid) from public, anon;
grant execute on function public.club_mystery_admin_state(text) to authenticated;
grant execute on function public.club_mystery_player_state(text) to authenticated;
grant execute on function public.club_mystery_cancel(text, text, uuid) to authenticated;
revoke all on function public.club_replace_participants(uuid, text, jsonb) from public, anon;
grant execute on function public.club_replace_participants(uuid, text, jsonb) to authenticated;
revoke all on function public.club_close_tournament(uuid, text, jsonb) from public, anon;
grant execute on function public.club_close_tournament(uuid, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
