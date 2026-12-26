-- Mystery format: server-owned envelope set, draws, redraws, and cancel.
-- Other formats keep the existing knockout scoring.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.tournaments
  drop constraint if exists tournaments_event_format_check;
alter table public.tournaments
  add constraint tournaments_event_format_check
  check (event_format is null or event_format in (
    'regular', 'knockout', 'freeroll', 'team', 'boss', 'final', 'mystery'
  ));

create table if not exists public.mystery_settings (
  tournament_id text primary key references public.tournaments (id) on delete cascade,
  registration_closed boolean not null default false,
  drawing_enabled boolean not null default false,
  drawing_started boolean not null default false,
  first_draw_at timestamptz,
  set_formed_at timestamptz,
  batch_id text,
  entry_count integer not null default 0,
  first_entry_count integer not null default 0,
  rebuy_count integer not null default 0,
  point_budget integer not null default 0,
  redraw_50 boolean not null default true,
  redraw_100 boolean not null default true,
  redraw_200 boolean not null default false,
  redraw_300 boolean not null default false,
  redraw_500 boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.mystery_batches (
  id text primary key default gen_random_uuid()::text,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  entry_count integer not null,
  point_budget integer not null,
  formed_at timestamptz not null default now(),
  replaced_at timestamptz,
  constraint mystery_batches_counts_positive check (entry_count > 0 and point_budget = entry_count * 100)
);

create table if not exists public.mystery_entries (
  id text primary key,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  participant_id text not null,
  user_id text,
  guest_seat_id text,
  kind text not null check (kind in ('entry', 'rebuy')),
  source_transaction_id text,
  busted boolean not null default false,
  bust_reason text,
  created_at timestamptz not null default now(),
  constraint mystery_entries_id_tournament unique (tournament_id, id)
);

create table if not exists public.mystery_envelopes (
  id text primary key default gen_random_uuid()::text,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  batch_id text not null references public.mystery_batches (id) on delete cascade,
  denomination integer not null check (denomination > 0),
  status text not null default 'available' check (status in ('available', 'drawn')),
  created_at timestamptz not null default now()
);

create table if not exists public.mystery_attempts (
  id text primary key default gen_random_uuid()::text,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  participant_id text not null,
  entry_id text not null,
  kind text not null check (kind in ('bust', 'winner', 'remaining')),
  used boolean not null default false,
  redraw_used boolean not null default false,
  created_at timestamptz not null default now(),
  constraint mystery_attempts_entry_unique unique (tournament_id, entry_id)
);

create table if not exists public.mystery_results (
  id text primary key default gen_random_uuid()::text,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  attempt_id text not null references public.mystery_attempts (id) on delete cascade,
  participant_id text not null,
  entry_id text not null,
  envelope_id text not null references public.mystery_envelopes (id) on delete restrict,
  denomination integer not null check (denomination > 0),
  status text not null check (status in ('active', 'redrawn', 'cancelled')),
  actor_id text,
  drawn_by_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists mystery_results_active_attempt_uidx
  on public.mystery_results (attempt_id) where status = 'active';
create unique index if not exists mystery_results_active_envelope_uidx
  on public.mystery_results (envelope_id) where status = 'active';

create table if not exists public.mystery_cancels (
  id text primary key default gen_random_uuid()::text,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  result_id text not null,
  attempt_id text not null,
  envelope_id text not null,
  denomination integer not null,
  reason text not null,
  actor_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.mystery_credits (
  result_id text primary key,
  tournament_id text not null references public.tournaments (id) on delete cascade,
  participant_id text not null,
  points integer not null check (points > 0),
  credited_at timestamptz not null default now()
);

-- Survives format-change deletion so a used entry cannot be drawn again.
create table if not exists public.mystery_consumed (
  tournament_id text not null references public.tournaments (id) on delete cascade,
  entry_id text not null,
  consumed_at timestamptz not null default now(),
  primary key (tournament_id, entry_id)
);

create table if not exists public.mystery_requests (
  actor_id text not null,
  request_id uuid not null,
  action text not null,
  payload jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, request_id)
);

create index if not exists mystery_entries_tournament_idx on public.mystery_entries (tournament_id, participant_id);
create index if not exists mystery_envelopes_available_idx on public.mystery_envelopes (tournament_id, status);
create index if not exists mystery_attempts_participant_idx on public.mystery_attempts (tournament_id, participant_id, used);
create index if not exists mystery_results_participant_idx on public.mystery_results (tournament_id, participant_id, status);
create index if not exists mystery_batches_tournament_idx on public.mystery_batches (tournament_id);

alter table public.mystery_settings enable row level security;
alter table public.mystery_batches enable row level security;
alter table public.mystery_entries enable row level security;
alter table public.mystery_envelopes enable row level security;
alter table public.mystery_attempts enable row level security;
alter table public.mystery_results enable row level security;
alter table public.mystery_cancels enable row level security;
alter table public.mystery_credits enable row level security;
alter table public.mystery_consumed enable row level security;
alter table public.mystery_requests enable row level security;

revoke all on public.mystery_settings, public.mystery_batches, public.mystery_entries,
  public.mystery_envelopes, public.mystery_attempts, public.mystery_results,
  public.mystery_cancels, public.mystery_credits, public.mystery_consumed, public.mystery_requests
  from public, anon, authenticated;

create or replace function club_private.mystery_denominations(p_count integer)
returns integer[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  n integer := coalesce(p_count, 0);
  denoms integer[] := array[50, 100, 200, 300, 500];
  shares integer[] := array[16, 4, 2, 1, 1];
  counts integer[] := array[0, 0, 0, 0, 0];
  raw numeric;
  frac numeric[];
  order_idx integer[];
  left_count integer;
  target integer;
  guard integer := 0;
  need integer;
  delta integer;
  from_i integer;
  to_i integer;
  moved boolean;
  i integer;
  result integer[] := array[]::integer[];
  small integer;
begin
  if n <= 0 then
    return result;
  end if;
  if n < 8 then
    return array_fill(100, array[n]);
  end if;

  frac := array[0, 0, 0, 0, 0]::numeric[];
  for i in 1..5 loop
    raw := (shares[i]::numeric / 24) * n;
    counts[i] := floor(raw)::integer;
    frac[i] := raw - counts[i];
  end loop;
  left_count := n - (counts[1] + counts[2] + counts[3] + counts[4] + counts[5]);
  select array_agg(idx order by frac[idx] desc, idx asc) into order_idx
    from generate_series(1, 5) idx;
  for i in 1..left_count loop
    counts[order_idx[i]] := counts[order_idx[i]] + 1;
  end loop;

  target := n * 100;
  while (counts[1] * 50 + counts[2] * 100 + counts[3] * 200 + counts[4] * 300 + counts[5] * 500) <> target
    and guard < 10000 loop
    guard := guard + 1;
    need := target - (counts[1] * 50 + counts[2] * 100 + counts[3] * 200 + counts[4] * 300 + counts[5] * 500);
    moved := false;
    if need > 0 then
      foreach delta in array array[50, 100, 150, 200, 250, 300, 350, 400, 450] loop
        if delta > need or moved then
          continue;
        end if;
        for from_i in 1..5 loop
          for to_i in 1..5 loop
            if moved or to_i <= from_i or denoms[to_i] - denoms[from_i] <> delta or counts[from_i] <= 0 then
              continue;
            end if;
            counts[from_i] := counts[from_i] - 1;
            counts[to_i] := counts[to_i] + 1;
            moved := true;
          end loop;
        end loop;
      end loop;
    else
      foreach delta in array array[50, 100, 150, 200, 250, 300, 350, 400, 450] loop
        if delta > -need or moved then
          continue;
        end if;
        for from_i in reverse 5..1 loop
          for to_i in reverse from_i - 1..1 loop
            if moved or denoms[from_i] - denoms[to_i] <> delta or counts[from_i] <= 0 then
              continue;
            end if;
            counts[from_i] := counts[from_i] - 1;
            counts[to_i] := counts[to_i] + 1;
            moved := true;
          end loop;
        end loop;
      end loop;
    end if;
    if not moved then
      exit;
    end if;
  end loop;

  small := counts[1] + counts[2];
  if (counts[1] * 50 + counts[2] * 100 + counts[3] * 200 + counts[4] * 300 + counts[5] * 500) <> target
    or (counts[1] + counts[2] + counts[3] + counts[4] + counts[5]) <> n
    or counts[1] < 0 or counts[2] < 0 or counts[3] < 0 or counts[4] < 0 or counts[5] < 0
    or small * 2 < n then
    return array_fill(100, array[n]);
  end if;

  for i in 1..5 loop
    if counts[i] > 0 then
      result := result || array_fill(denoms[i], array[counts[i]]);
    end if;
  end loop;
  return result;
end;
$$;

revoke all on function club_private.mystery_denominations(integer) from public, anon, authenticated;

create or replace function club_private.mystery_is_admin(p_actor jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_actor is not null and exists (
    select 1 from club_private.profile_roles r
    where r.user_id = p_actor->>'id' and r.role in ('admin', 'superadmin')
  );
$$;

create or replace function club_private.mystery_log(
  p_actor jsonb,
  p_tournament public.tournaments,
  p_action text,
  p_details jsonb,
  p_target_user text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_name text;
begin
  v_email := coalesce(p_actor->>'email', '');
  v_name := coalesce(p_actor->>'nickname', '');
  insert into public.logs(
    admin_id, admin_email, admin_name, action_type,
    target_user_id, target_tournament_id, target_tournament_name, details
  ) values (
    p_actor->>'id', v_email, v_name, p_action,
    p_target_user, p_tournament.id, p_tournament.title, p_details::text
  );
end;
$$;

create or replace function club_private.mystery_participant_id(
  p_tournament_id text,
  p_user_id text,
  p_guest_seat_id text
) returns text
language sql
stable
set search_path = ''
as $$
  select p.id
  from public.participants p
  where p.tournament_id = p_tournament_id
    and (
      (p_user_id is not null and p.user_id = p_user_id)
      or (p_user_id is null and p_guest_seat_id is not null and (p.id = p_guest_seat_id or p.user_id is null and p.id = p_guest_seat_id))
    )
  order by p.id
  limit 1;
$$;

create or replace function club_private.mystery_live_entries(p_tournament_id text)
returns table (
  entry_id text,
  participant_id text,
  user_id text,
  guest_seat_id text,
  kind text,
  source_transaction_id text,
  happened_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  with active_tx as (
    select t.*
    from public.transactions t
    where t.tournament_id = p_tournament_id
      and t.type in ('buy-in', 'ticket', 'rebuy')
      and not exists (
        select 1 from club_private.transaction_voids v where v.transaction_id = t.id
      )
  ),
  charged as (
    select
      t.id as entry_id,
      club_private.mystery_participant_id(p_tournament_id, t.user_id, t.guest_seat_id) as participant_id,
      t.user_id,
      t.guest_seat_id,
      case when t.type = 'rebuy' then 'rebuy' else 'entry' end as kind,
      t.id as source_transaction_id,
      t.date as happened_at
    from active_tx t
  ),
  seated as (
    select
      'seat:' || p.id as entry_id,
      p.id as participant_id,
      p.user_id,
      case when p.user_id is null then p.id else null end as guest_seat_id,
      'entry'::text as kind,
      null::text as source_transaction_id,
      p.created_at as happened_at
    from public.participants p
    where p.tournament_id = p_tournament_id
      and p.arrived = true
      and not exists (
        select 1 from active_tx t
        where t.type in ('buy-in', 'ticket')
          and (
            (p.user_id is not null and t.user_id = p.user_id)
            or (p.user_id is null and t.guest_seat_id = p.id)
          )
      )
  )
  select * from charged where participant_id is not null
  union all
  select * from seated;
$$;

create or replace function club_private.mystery_ensure_settings(p_tournament_id text)
returns public.mystery_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.mystery_settings%rowtype;
begin
  insert into public.mystery_settings(tournament_id)
  values (p_tournament_id)
  on conflict (tournament_id) do nothing;
  select * into v_row from public.mystery_settings where tournament_id = p_tournament_id;
  return v_row;
end;
$$;

create or replace function club_private.mystery_redraw_allowed(p_settings public.mystery_settings, p_denomination integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_denomination
    when 50 then p_settings.redraw_50
    when 100 then p_settings.redraw_100
    when 200 then p_settings.redraw_200
    when 300 then p_settings.redraw_300
    when 500 then p_settings.redraw_500
    else false
  end;
$$;

create or replace function club_private.mystery_sync_attempts(p_tournament_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments%rowtype;
  v_settings public.mystery_settings%rowtype;
  v_entry public.mystery_entries%rowtype;
  v_place integer;
  v_last text;
  v_later boolean;
  v_should_bust boolean;
  v_reason text;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id;
  if not found or v_settings.batch_id is null then
    return;
  end if;

  for v_entry in
    select * from public.mystery_entries where tournament_id = p_tournament_id order by participant_id, created_at, id
  loop
    select p.place into v_place
      from public.participants p
      where p.tournament_id = p_tournament_id
        and (
          p.id = v_entry.participant_id
          or (v_entry.user_id is not null and p.user_id = v_entry.user_id)
          or (v_entry.guest_seat_id is not null and p.id = v_entry.guest_seat_id)
        )
      order by p.id
      limit 1;

    select e.id into v_last
      from public.mystery_entries e
      where e.tournament_id = p_tournament_id and e.participant_id = v_entry.participant_id
      order by e.created_at desc, e.id desc
      limit 1;

    select exists (
      select 1 from public.mystery_entries later
      where later.tournament_id = p_tournament_id
        and later.participant_id = v_entry.participant_id
        and (later.created_at, later.id) > (v_entry.created_at, v_entry.id)
    ) into v_later;

    v_should_bust := false;
    v_reason := v_entry.bust_reason;
    if v_later then
      v_should_bust := true;
      v_reason := coalesce(v_reason, 'rebuy');
    elsif v_place is not null and not (v_tournament.is_closed and v_place = 1 and v_entry.id = v_last) then
      v_should_bust := true;
      v_reason := coalesce(v_reason, 'place');
    elsif v_entry.bust_reason = 'manual' then
      v_should_bust := true;
    end if;

    if v_should_bust and not v_entry.busted then
      update public.mystery_entries
        set busted = true, bust_reason = v_reason
        where tournament_id = p_tournament_id and id = v_entry.id;
    elsif not v_should_bust and v_entry.busted and v_entry.bust_reason in ('place', 'rebuy')
      and not exists (
        select 1 from public.mystery_attempts a
        where a.tournament_id = p_tournament_id and a.entry_id = v_entry.id and a.used
      ) then
      update public.mystery_entries
        set busted = false, bust_reason = null
        where tournament_id = p_tournament_id and id = v_entry.id;
      delete from public.mystery_attempts
        where tournament_id = p_tournament_id and entry_id = v_entry.id and not used;
    end if;

    if v_should_bust
      and not exists (
        select 1 from public.mystery_consumed c
        where c.tournament_id = p_tournament_id and c.entry_id = v_entry.id
      )
      and not exists (
        select 1 from public.mystery_attempts a
        where a.tournament_id = p_tournament_id and a.entry_id = v_entry.id
      ) then
      insert into public.mystery_attempts(tournament_id, participant_id, entry_id, kind)
      values (p_tournament_id, v_entry.participant_id, v_entry.id, 'bust');
    end if;

    if v_tournament.is_closed and v_place = 1 and v_entry.id = v_last and not v_should_bust
      and not exists (
        select 1 from public.mystery_consumed c
        where c.tournament_id = p_tournament_id and c.entry_id = v_entry.id
      )
      and not exists (
        select 1 from public.mystery_attempts a
        where a.tournament_id = p_tournament_id and a.entry_id = v_entry.id
      ) then
      insert into public.mystery_attempts(tournament_id, participant_id, entry_id, kind)
      values (p_tournament_id, v_entry.participant_id, v_entry.id, 'winner');
    end if;

    if v_tournament.is_closed and not v_should_bust
      and not (v_place = 1 and v_entry.id = v_last)
      and not exists (
        select 1 from public.mystery_attempts a
        where a.tournament_id = p_tournament_id and a.entry_id = v_entry.id
      )
      and not exists (
        select 1 from public.mystery_consumed c
        where c.tournament_id = p_tournament_id and c.entry_id = v_entry.id
      ) then
      insert into public.mystery_attempts(tournament_id, participant_id, entry_id, kind)
      values (p_tournament_id, v_entry.participant_id, v_entry.id, 'remaining');
    end if;
  end loop;
end;
$$;

create or replace function club_private.mystery_form_set(p_tournament_id text, p_actor jsonb, p_rebuild boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments%rowtype;
  v_settings public.mystery_settings%rowtype;
  v_denoms integer[];
  v_batch text;
  v_first integer;
  v_rebuys integer;
  v_count integer;
  v_live integer;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  v_settings := club_private.mystery_ensure_settings(p_tournament_id);
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id for update;
  if v_settings.first_draw_at is not null then
    raise exception using errcode = '55000', message = 'Envelope set is frozen after the first draw';
  end if;
  if p_rebuild and v_settings.batch_id is null then
    raise exception using errcode = '22023', message = 'No envelope set to rebuild';
  end if;
  if not p_rebuild and v_settings.batch_id is not null then
    raise exception using errcode = '55000', message = 'Envelope set already formed';
  end if;

  if p_rebuild then
    delete from public.mystery_attempts where tournament_id = p_tournament_id;
    delete from public.mystery_envelopes where tournament_id = p_tournament_id;
    delete from public.mystery_entries where tournament_id = p_tournament_id;
    update public.mystery_batches set replaced_at = now()
      where tournament_id = p_tournament_id and replaced_at is null;
  end if;

  insert into public.mystery_entries(
    id, tournament_id, participant_id, user_id, guest_seat_id, kind, source_transaction_id, created_at
  )
  select entry_id, p_tournament_id, participant_id, user_id, guest_seat_id, kind, source_transaction_id, happened_at
  from club_private.mystery_live_entries(p_tournament_id);

  select count(*) filter (where kind = 'entry'), count(*) filter (where kind = 'rebuy'), count(*)
    into v_first, v_rebuys, v_count
    from public.mystery_entries where tournament_id = p_tournament_id;
  if v_count <= 0 then
    raise exception using errcode = '22023', message = 'No cashier entries to form envelopes';
  end if;

  v_denoms := club_private.mystery_denominations(v_count);
  if coalesce(array_length(v_denoms, 1), 0) <> v_count
    or (select coalesce(sum(value), 0) from unnest(v_denoms) value) <> v_count * 100 then
    raise exception using errcode = '22023', message = 'Envelope budget mismatch';
  end if;

  insert into public.mystery_batches(tournament_id, entry_count, point_budget)
  values (p_tournament_id, v_count, v_count * 100)
  returning id into v_batch;

  insert into public.mystery_envelopes(tournament_id, batch_id, denomination)
  select p_tournament_id, v_batch, denom
  from unnest(v_denoms) as denom
  order by random();

  update public.mystery_settings set
    registration_closed = true,
    drawing_enabled = false,
    batch_id = v_batch,
    set_formed_at = now(),
    entry_count = v_count,
    first_entry_count = v_first,
    rebuy_count = v_rebuys,
    point_budget = v_count * 100,
    updated_at = now()
  where tournament_id = p_tournament_id;

  select count(*) into v_live from club_private.mystery_live_entries(p_tournament_id);
  perform club_private.mystery_log(
    p_actor, v_tournament,
    case when p_rebuild then 'Пересобрал конверты Mystery' else 'Закрыл регистрацию Mystery' end,
    jsonb_build_object(
      'entries', v_count, 'first_entries', v_first, 'rebuys', v_rebuys,
      'budget', v_count * 100, 'batch_id', v_batch, 'live_entries', v_live
    )
  );
  perform club_private.mystery_sync_attempts(p_tournament_id);
end;
$$;

create or replace function club_private.mystery_state_label(p_settings public.mystery_settings)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_settings.batch_id is not null
      and not exists (
        select 1 from public.mystery_envelopes e
        where e.tournament_id = p_settings.tournament_id and e.status = 'available'
      ) then 'Все конверты закончились'
    when p_settings.drawing_enabled then 'Активен'
    when p_settings.drawing_started and not p_settings.drawing_enabled then 'На паузе'
    when p_settings.registration_closed and p_settings.batch_id is not null then 'Готово к запуску'
    else 'Подготовка'
  end;
$$;

create or replace function club_private.mystery_points(p_tournament_id text, p_participant_id text)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(r.denomination), 0)::integer
  from public.mystery_results r
  where r.tournament_id = p_tournament_id
    and r.participant_id = p_participant_id
    and r.status = 'active';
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
    'used_attempts', (select count(*) from public.mystery_attempts where tournament_id = p_tournament_id and used),
    'free_attempts', (select count(*) from public.mystery_attempts where tournament_id = p_tournament_id and not used),
    'cashier_mismatch', v_settings.batch_id is not null and v_settings.first_draw_at is null and v_live <> v_settings.entry_count,
    'frozen_mismatch', v_settings.first_draw_at is not null and v_live <> v_settings.entry_count,
    'redraw', jsonb_build_object(
      '50', v_settings.redraw_50, '100', v_settings.redraw_100, '200', v_settings.redraw_200,
      '300', v_settings.redraw_300, '500', v_settings.redraw_500
    ),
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
          'entry_count', (select count(*) from public.mystery_entries e where e.tournament_id = p_tournament_id and e.participant_id = p.id),
          'unit_count', (select count(*) from public.mystery_entries e where e.tournament_id = p_tournament_id and e.participant_id = p.id),
          'used_attempts', (select count(*) from public.mystery_attempts a where a.tournament_id = p_tournament_id and a.participant_id = p.id and a.used),
          'remaining_attempts', (select count(*) from public.mystery_attempts a where a.tournament_id = p_tournament_id and a.participant_id = p.id and not a.used),
          'points', club_private.mystery_points(p_tournament_id, p.id),
          'results', coalesce((
            select jsonb_agg(r.denomination order by r.created_at)
            from public.mystery_results r
            where r.tournament_id = p_tournament_id and r.participant_id = p.id and r.status = 'active'
          ), '[]'::jsonb),
          'active_results', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', r.id, 'denomination', r.denomination, 'created_at', r.created_at, 'entry_id', r.entry_id
            ) order by r.created_at)
            from public.mystery_results r
            where r.tournament_id = p_tournament_id and r.participant_id = p.id and r.status = 'active'
          ), '[]'::jsonb),
          'entries', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', e.id, 'kind', e.kind, 'busted', e.busted, 'bust_reason', e.bust_reason
            ) order by e.created_at, e.id)
            from public.mystery_entries e
            where e.tournament_id = p_tournament_id and e.participant_id = p.id
          ), '[]'::jsonb)
        ) as item
        from public.participants p
        where p.tournament_id = p_tournament_id
          and (
            p.arrived
            or exists (select 1 from public.mystery_entries e where e.tournament_id = p_tournament_id and e.participant_id = p.id)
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

  v_reason := case
    when v_participant.id is null then 'Вы не зарегистрированы в кассе этого турнира'
    when not v_settings.registration_closed or v_settings.batch_id is null then 'Вытягивание ещё не началось'
    when v_settings.drawing_started and not v_settings.drawing_enabled then 'Вытягивание на паузе'
    when not v_settings.drawing_enabled then 'Вытягивание ещё не началось'
    when not exists (
      select 1 from public.mystery_envelopes where tournament_id = p_tournament_id and status = 'available'
    ) then 'Конверты закончились'
    when not exists (
      select 1 from public.mystery_attempts
      where tournament_id = p_tournament_id and participant_id = v_participant.id and not used
    ) then 'Нет свободной попытки'
    else null
  end;

  return jsonb_build_object(
    'tournament_id', p_tournament_id,
    'state', club_private.mystery_state_label(v_settings),
    'registration_closed', v_settings.registration_closed,
    'drawing_enabled', v_settings.drawing_enabled,
    'participant_id', v_participant.id,
    'available_draws', coalesce((
      select count(*) from public.mystery_attempts
      where tournament_id = p_tournament_id and participant_id = v_participant.id and not used
    ), 0),
    'blocked_reason', v_reason,
    'denominations', coalesce((
      select jsonb_agg(distinct denomination order by denomination)
      from public.mystery_envelopes where tournament_id = p_tournament_id
    ), '[]'::jsonb),
    'points', case when v_participant.id is null then 0 else club_private.mystery_points(p_tournament_id, v_participant.id) end,
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id,
        'denomination', r.denomination,
        'created_at', r.created_at,
        'can_redraw', r.status = 'active'
          and v_settings.drawing_enabled
          and not a.redraw_used
          and club_private.mystery_redraw_allowed(v_settings, r.denomination)
          and exists (
            select 1 from public.mystery_envelopes e
            where e.tournament_id = p_tournament_id and e.status = 'available' and e.denomination <> r.denomination
          )
      ) order by r.created_at)
      from public.mystery_results r
      join public.mystery_attempts a on a.id = r.attempt_id
      where r.tournament_id = p_tournament_id
        and r.participant_id = v_participant.id
        and r.status = 'active'
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.club_mystery_totals(p_tournament_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_tournament public.tournaments%rowtype;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Sign in required';
  end if;
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found or v_tournament.event_format is distinct from 'mystery' then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('participant_id', p.id, 'points', club_private.mystery_points(p_tournament_id, p.id)))
    from public.participants p
    where p.tournament_id = p_tournament_id
  ), '[]'::jsonb);
end;
$$;

create or replace function public.club_mystery_close_registration(p_tournament_id text, p_confirm boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_confirm is not true then
    return public.club_mystery_admin_state(p_tournament_id);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  perform club_private.mystery_form_set(p_tournament_id, v_actor, false);
  return public.club_mystery_admin_state(p_tournament_id);
end;
$$;

create or replace function public.club_mystery_rebuild(p_tournament_id text, p_confirm boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_confirm is not true then
    raise exception using errcode = '22023', message = 'Rebuild confirmation required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  perform club_private.mystery_form_set(p_tournament_id, v_actor, true);
  return public.club_mystery_admin_state(p_tournament_id);
end;
$$;

create or replace function public.club_mystery_set_drawing(p_tournament_id text, p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_tournament public.tournaments%rowtype;
  v_settings public.mystery_settings%rowtype;
  v_live integer;
  v_remaining integer;
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found or v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  v_settings := club_private.mystery_ensure_settings(p_tournament_id);
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id for update;
  if p_enabled then
    if not v_settings.registration_closed or v_settings.batch_id is null then
      raise exception using errcode = '55000', message = 'Registration is not closed';
    end if;
    select count(*) into v_remaining from public.mystery_envelopes
      where tournament_id = p_tournament_id and status = 'available';
    if v_remaining <= 0 then
      raise exception using errcode = '55000', message = 'No envelopes remain';
    end if;
    if v_settings.first_draw_at is null then
      select count(*) into v_live from club_private.mystery_live_entries(p_tournament_id);
      if v_live <> v_settings.entry_count then
        raise exception using errcode = '55000', message = 'Cashier entries changed; rebuild the set';
      end if;
    end if;
  end if;
  update public.mystery_settings set
    drawing_enabled = p_enabled,
    drawing_started = drawing_started or p_enabled,
    updated_at = now()
  where tournament_id = p_tournament_id;
  perform club_private.mystery_log(
    v_actor, v_tournament,
    case
      when p_enabled and v_settings.drawing_started then 'Возобновил вытягивание Mystery'
      when p_enabled then 'Разрешил вытягивание Mystery'
      else 'Поставил вытягивание Mystery на паузу'
    end,
    jsonb_build_object('drawing_enabled', p_enabled)
  );
  return public.club_mystery_admin_state(p_tournament_id);
end;
$$;

create or replace function public.club_mystery_set_redraw(p_tournament_id text, p_denomination integer, p_allowed boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_settings public.mystery_settings%rowtype;
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_denomination not in (50, 100, 200, 300, 500) or p_allowed is null then
    raise exception using errcode = '22023', message = 'Invalid redraw setting';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  v_settings := club_private.mystery_ensure_settings(p_tournament_id);
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id for update;
  if v_settings.first_draw_at is not null then
    raise exception using errcode = '55000', message = 'Redraw rules are frozen after the first draw';
  end if;
  update public.mystery_settings set
    redraw_50 = case when p_denomination = 50 then p_allowed else redraw_50 end,
    redraw_100 = case when p_denomination = 100 then p_allowed else redraw_100 end,
    redraw_200 = case when p_denomination = 200 then p_allowed else redraw_200 end,
    redraw_300 = case when p_denomination = 300 then p_allowed else redraw_300 end,
    redraw_500 = case when p_denomination = 500 then p_allowed else redraw_500 end,
    updated_at = now()
  where tournament_id = p_tournament_id;
  return public.club_mystery_admin_state(p_tournament_id);
end;
$$;

create or replace function public.club_mystery_mark_bust(p_tournament_id text, p_entry_id text, p_busted boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_tournament public.tournaments%rowtype;
  v_entry public.mystery_entries%rowtype;
begin
  if not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found or v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  select * into v_entry from public.mystery_entries
    where tournament_id = p_tournament_id and id = p_entry_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'Unknown Mystery entry';
  end if;
  if p_busted then
    update public.mystery_entries set busted = true, bust_reason = 'manual'
      where tournament_id = p_tournament_id and id = p_entry_id;
  else
    if exists (
      select 1 from public.mystery_attempts
      where tournament_id = p_tournament_id and entry_id = p_entry_id and used
    ) then
      raise exception using errcode = '55000', message = 'Attempt already used';
    end if;
    update public.mystery_entries set busted = false, bust_reason = null
      where tournament_id = p_tournament_id and id = p_entry_id;
    delete from public.mystery_attempts
      where tournament_id = p_tournament_id and entry_id = p_entry_id and not used;
  end if;
  perform club_private.mystery_sync_attempts(p_tournament_id);
  perform club_private.mystery_log(
    v_actor, v_tournament,
    case when p_busted then 'Отметил вылет стека Mystery' else 'Снял вылет стека Mystery' end,
    jsonb_build_object('entry_id', p_entry_id, 'participant_id', v_entry.participant_id)
  );
  return public.club_mystery_admin_state(p_tournament_id);
end;
$$;

create or replace function club_private.mystery_replay(p_actor_id text, p_request_id uuid, p_action text, p_payload jsonb)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_previous public.mystery_requests%rowtype;
begin
  select * into v_previous from public.mystery_requests
    where actor_id = p_actor_id and request_id = p_request_id;
  if found then
    if v_previous.action <> p_action or v_previous.payload <> p_payload then
      raise exception using errcode = '22023', message = 'Request identifier already used';
    end if;
    return v_previous.result;
  end if;
  return null;
end;
$$;

create or replace function club_private.mystery_store_request(
  p_actor_id text, p_request_id uuid, p_action text, p_payload jsonb, p_result jsonb
) returns void
language sql
set search_path = ''
as $$
  insert into public.mystery_requests(actor_id, request_id, action, payload, result)
  values (p_actor_id, p_request_id, p_action, p_payload, p_result);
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
  v_can_redraw boolean;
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
      where tournament_id = p_tournament_id and id = p_participant_id;
  else
    select * into v_participant from public.participants
      where tournament_id = p_tournament_id and user_id = v_actor->>'id';
    if p_participant_id is not null and p_participant_id <> v_participant.id then
      raise exception using errcode = '42501', message = 'Cannot draw for another participant';
    end if;
  end if;
  if v_participant.id is null then
    raise exception using errcode = '42501', message = 'Participant is not registered';
  end if;

  perform club_private.mystery_sync_attempts(p_tournament_id);
  select * into v_attempt from public.mystery_attempts
    where tournament_id = p_tournament_id and participant_id = v_participant.id and not used
    order by created_at, id
    limit 1
    for update;
  if not found then
    raise exception using errcode = '55000', message = 'No free Mystery attempt';
  end if;
  if exists (select 1 from public.mystery_consumed where tournament_id = p_tournament_id and entry_id = v_attempt.entry_id) then
    raise exception using errcode = '55000', message = 'Entry already used';
  end if;

  select * into v_envelope from public.mystery_envelopes
    where tournament_id = p_tournament_id and status = 'available'
    order by random()
    limit 1
    for update;
  if not found then
    raise exception using errcode = '55000', message = 'No envelopes remain';
  end if;

  update public.mystery_envelopes set status = 'drawn' where id = v_envelope.id;
  update public.mystery_attempts set used = true where id = v_attempt.id;
  insert into public.mystery_results(
    tournament_id, attempt_id, participant_id, entry_id, envelope_id, denomination, status, actor_id, drawn_by_admin
  ) values (
    p_tournament_id, v_attempt.id, v_participant.id, v_attempt.entry_id, v_envelope.id, v_envelope.denomination,
    'active', v_actor->>'id', p_admin
  ) returning id into v_result_id;
  insert into public.mystery_consumed(tournament_id, entry_id)
  values (p_tournament_id, v_attempt.entry_id)
  on conflict do nothing;
  update public.mystery_settings set first_draw_at = coalesce(first_draw_at, now()), updated_at = now()
    where tournament_id = p_tournament_id;
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id;

  v_can_redraw := club_private.mystery_redraw_allowed(v_settings, v_envelope.denomination)
    and exists (
      select 1 from public.mystery_envelopes
      where tournament_id = p_tournament_id and status = 'available' and denomination <> v_envelope.denomination
    );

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
      'admin_for_participant', p_admin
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
    'can_redraw', v_can_redraw,
    'points', club_private.mystery_points(p_tournament_id, v_participant.id)
  );
  perform club_private.mystery_store_request(v_actor->>'id', p_request_id, 'draw', v_payload, v_replay);
  return v_replay;
end;
$$;

create or replace function public.club_mystery_draw(p_tournament_id text, p_request_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select club_private.mystery_draw(p_tournament_id, null, p_request_id, false);
$$;

create or replace function public.club_mystery_admin_draw(p_tournament_id text, p_participant_id text, p_request_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select club_private.mystery_draw(p_tournament_id, p_participant_id, p_request_id, true);
$$;

create or replace function club_private.mystery_redraw(
  p_tournament_id text,
  p_result_id text,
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
  v_result public.mystery_results%rowtype;
  v_attempt public.mystery_attempts%rowtype;
  v_envelope public.mystery_envelopes%rowtype;
  v_new_id text;
  v_payload jsonb;
  v_replay jsonb;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Sign in required';
  end if;
  if p_admin and not club_private.mystery_is_admin(v_actor) then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  v_payload := jsonb_build_object('tournament_id', p_tournament_id, 'result_id', p_result_id, 'admin', p_admin);
  v_replay := club_private.mystery_replay(v_actor->>'id', p_request_id, 'redraw', v_payload);
  if v_replay is not null then return v_replay; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_tournament_id, 0));
  select * into v_tournament from public.tournaments where id = p_tournament_id for update;
  if not found or v_tournament.event_format is distinct from 'mystery' then
    raise exception using errcode = '22023', message = 'Tournament is not Mystery';
  end if;
  select * into v_settings from public.mystery_settings where tournament_id = p_tournament_id for update;
  if not found or not v_settings.drawing_enabled then
    raise exception using errcode = '55000', message = 'Drawing is paused';
  end if;
  select * into v_result from public.mystery_results
    where id = p_result_id and tournament_id = p_tournament_id for update;
  if not found or v_result.status <> 'active' then
    raise exception using errcode = '55000', message = 'Result is not active';
  end if;
  if not p_admin and not exists (
    select 1 from public.participants p
    where p.id = v_result.participant_id and p.tournament_id = p_tournament_id and p.user_id = v_actor->>'id'
  ) then
    raise exception using errcode = '42501', message = 'Cannot redraw for another participant';
  end if;
  select * into v_attempt from public.mystery_attempts where id = v_result.attempt_id for update;
  if v_attempt.redraw_used then
    raise exception using errcode = '55000', message = 'Redraw already used';
  end if;
  if not club_private.mystery_redraw_allowed(v_settings, v_result.denomination) then
    raise exception using errcode = '55000', message = 'Redraw is not allowed for this denomination';
  end if;

  select * into v_envelope from public.mystery_envelopes
    where tournament_id = p_tournament_id and status = 'available' and denomination <> v_result.denomination
    order by random()
    limit 1
    for update;
  if not found then
    raise exception using errcode = '55000', message = 'No alternative denomination';
  end if;

  update public.mystery_envelopes set status = 'available' where id = v_result.envelope_id;
  update public.mystery_results set status = 'redrawn' where id = v_result.id;
  update public.mystery_envelopes set status = 'drawn' where id = v_envelope.id;
  update public.mystery_attempts set redraw_used = true where id = v_attempt.id;
  insert into public.mystery_results(
    tournament_id, attempt_id, participant_id, entry_id, envelope_id, denomination, status, actor_id, drawn_by_admin
  ) values (
    p_tournament_id, v_attempt.id, v_result.participant_id, v_result.entry_id, v_envelope.id, v_envelope.denomination,
    'active', v_actor->>'id', p_admin
  ) returning id into v_new_id;

  perform club_private.mystery_log(
    v_actor, v_tournament, 'Перетянул конверт Mystery',
    jsonb_build_object(
      'participant_id', v_result.participant_id,
      'attempt_id', v_attempt.id,
      'entry_id', v_result.entry_id,
      'old_result_id', v_result.id,
      'old_envelope_id', v_result.envelope_id,
      'old_denomination', v_result.denomination,
      'new_result_id', v_new_id,
      'new_envelope_id', v_envelope.id,
      'new_denomination', v_envelope.denomination
    )
  );
  perform club_private.mystery_log(
    v_actor, v_tournament, 'Снял очки Mystery',
    jsonb_build_object('result_id', v_result.id, 'denomination', v_result.denomination)
  );
  perform club_private.mystery_log(
    v_actor, v_tournament, 'Начислил очки Mystery',
    jsonb_build_object('result_id', v_new_id, 'denomination', v_envelope.denomination)
  );

  v_replay := jsonb_build_object(
    'result_id', v_new_id,
    'attempt_id', v_attempt.id,
    'denomination', v_envelope.denomination,
    'can_redraw', false,
    'points', club_private.mystery_points(p_tournament_id, v_result.participant_id)
  );
  perform club_private.mystery_store_request(v_actor->>'id', p_request_id, 'redraw', v_payload, v_replay);
  return v_replay;
end;
$$;

create or replace function public.club_mystery_redraw(p_tournament_id text, p_result_id text, p_request_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$ select club_private.mystery_redraw(p_tournament_id, p_result_id, p_request_id, false); $$;

create or replace function public.club_mystery_admin_redraw(p_tournament_id text, p_result_id text, p_request_id uuid)
returns jsonb
language sql security definer set search_path = ''
as $$ select club_private.mystery_redraw(p_tournament_id, p_result_id, p_request_id, true); $$;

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

  update public.mystery_results set status = 'cancelled' where id = v_result.id;
  update public.mystery_envelopes set status = 'available' where id = v_result.envelope_id and status = 'drawn';
  update public.mystery_attempts set used = false, redraw_used = false where id = v_result.attempt_id;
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
    jsonb_build_object('attempt_id', v_result.attempt_id, 'entry_id', v_result.entry_id)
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

create or replace function club_private.mystery_discard(p_tournament_id text, p_actor jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments%rowtype;
  v_credit record;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if not found then return; end if;
  for v_credit in
    select c.result_id, c.participant_id, c.points
    from public.mystery_credits c
    where c.tournament_id = p_tournament_id
  loop
    update public.participants set rating = greatest(0, rating - v_credit.points) where id = v_credit.participant_id;
  end loop;
  delete from public.mystery_credits where tournament_id = p_tournament_id;
  delete from public.mystery_results where tournament_id = p_tournament_id;
  delete from public.mystery_cancels where tournament_id = p_tournament_id;
  delete from public.mystery_attempts where tournament_id = p_tournament_id;
  delete from public.mystery_envelopes where tournament_id = p_tournament_id;
  delete from public.mystery_entries where tournament_id = p_tournament_id;
  delete from public.mystery_batches where tournament_id = p_tournament_id;
  delete from public.mystery_settings where tournament_id = p_tournament_id;
  perform club_private.mystery_log(
    p_actor, v_tournament, 'Удалил данные Mystery при смене формата',
    jsonb_build_object('tournament_id', p_tournament_id)
  );
end;
$$;

create or replace function club_private.mystery_credit_close(p_tournament_id text, p_actor jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tournament public.tournaments%rowtype;
  v_row record;
begin
  select * into v_tournament from public.tournaments where id = p_tournament_id;
  if v_tournament.event_format is distinct from 'mystery' then
    return;
  end if;
  perform club_private.mystery_sync_attempts(p_tournament_id);
  for v_row in
    select r.id, r.participant_id, r.denomination
    from public.mystery_results r
    where r.tournament_id = p_tournament_id and r.status = 'active'
      and not exists (select 1 from public.mystery_credits c where c.result_id = r.id)
  loop
    insert into public.mystery_credits(result_id, tournament_id, participant_id, points)
    values (v_row.id, p_tournament_id, v_row.participant_id, v_row.denomination);
  end loop;
  perform club_private.mystery_log(
    p_actor, v_tournament, 'Завершил турнир Mystery',
    jsonb_build_object(
      'winner_attempts', (
        select count(*) from public.mystery_attempts
        where tournament_id = p_tournament_id and kind = 'winner'
      )
    )
  );
end;
$$;

-- Rating points are added by club_close_tournament from active Mystery results.
-- This helper records the credit rows after places are written.

revoke all on function club_private.mystery_is_admin(jsonb) from public, anon, authenticated;
revoke all on function club_private.mystery_log(jsonb, public.tournaments, text, jsonb, text) from public, anon, authenticated;
revoke all on function club_private.mystery_participant_id(text, text, text) from public, anon, authenticated;
revoke all on function club_private.mystery_live_entries(text) from public, anon, authenticated;
revoke all on function club_private.mystery_ensure_settings(text) from public, anon, authenticated;
revoke all on function club_private.mystery_redraw_allowed(public.mystery_settings, integer) from public, anon, authenticated;
revoke all on function club_private.mystery_sync_attempts(text) from public, anon, authenticated;
revoke all on function club_private.mystery_form_set(text, jsonb, boolean) from public, anon, authenticated;
revoke all on function club_private.mystery_state_label(public.mystery_settings) from public, anon, authenticated;
revoke all on function club_private.mystery_points(text, text) from public, anon, authenticated;
revoke all on function club_private.mystery_replay(text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function club_private.mystery_store_request(text, uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function club_private.mystery_draw(text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function club_private.mystery_redraw(text, text, uuid, boolean) from public, anon, authenticated;
revoke all on function club_private.mystery_discard(text, jsonb) from public, anon, authenticated;
revoke all on function club_private.mystery_credit_close(text, jsonb) from public, anon, authenticated;

revoke all on function public.club_mystery_admin_state(text) from public, anon;
revoke all on function public.club_mystery_player_state(text) from public, anon;
revoke all on function public.club_mystery_totals(text) from public, anon;
revoke all on function public.club_mystery_close_registration(text, boolean) from public, anon;
revoke all on function public.club_mystery_rebuild(text, boolean) from public, anon;
revoke all on function public.club_mystery_set_drawing(text, boolean) from public, anon;
revoke all on function public.club_mystery_set_redraw(text, integer, boolean) from public, anon;
revoke all on function public.club_mystery_mark_bust(text, text, boolean) from public, anon;
revoke all on function public.club_mystery_draw(text, uuid) from public, anon;
revoke all on function public.club_mystery_admin_draw(text, text, uuid) from public, anon;
revoke all on function public.club_mystery_redraw(text, text, uuid) from public, anon;
revoke all on function public.club_mystery_admin_redraw(text, text, uuid) from public, anon;
revoke all on function public.club_mystery_cancel(text, text, uuid) from public, anon;

grant execute on function public.club_mystery_admin_state(text) to authenticated;
grant execute on function public.club_mystery_player_state(text) to authenticated;
grant execute on function public.club_mystery_totals(text) to authenticated;
grant execute on function public.club_mystery_close_registration(text, boolean) to authenticated;
grant execute on function public.club_mystery_rebuild(text, boolean) to authenticated;
grant execute on function public.club_mystery_set_drawing(text, boolean) to authenticated;
grant execute on function public.club_mystery_set_redraw(text, integer, boolean) to authenticated;
grant execute on function public.club_mystery_mark_bust(text, text, boolean) to authenticated;
grant execute on function public.club_mystery_draw(text, uuid) to authenticated;
grant execute on function public.club_mystery_admin_draw(text, text, uuid) to authenticated;
grant execute on function public.club_mystery_redraw(text, text, uuid) to authenticated;
grant execute on function public.club_mystery_admin_redraw(text, text, uuid) to authenticated;
grant execute on function public.club_mystery_cancel(text, text, uuid) to authenticated;

create or replace function club_private.validate_tournament_values(p_values jsonb, p_create boolean)
returns void language plpgsql set search_path = '' as $$
declare v_required constant text[] := array['title','image_url','address','start_date','start_time','total_seats',
  'guarantee','about','features','late_reg_until','blind_structure','blind_structure_id','stack_size',
  'level_duration','is_bounty','admin_secret_comment'];
  v_allowed constant text[] := v_required || array['hidden','event_format'];
begin
  if p_values is null or jsonb_typeof(p_values) <> 'object' or p_values - v_allowed <> '{}'::jsonb
    or (not p_create and p_values = '{}'::jsonb) then
    raise exception using errcode = '22023', message = 'Invalid tournament fields';
  end if;
  if p_create and not p_values ?& v_required then
    raise exception using errcode = '22023', message = 'Missing tournament fields';
  end if;
  if (p_values ? 'title' and jsonb_typeof(p_values->'title') <> 'string')
    or (p_values ? 'image_url' and jsonb_typeof(p_values->'image_url') <> 'string')
    or (p_values ? 'address' and jsonb_typeof(p_values->'address') <> 'string')
    or (p_values ? 'start_date' and jsonb_typeof(p_values->'start_date') <> 'string')
    or (p_values ? 'start_time' and jsonb_typeof(p_values->'start_time') <> 'string')
    or (p_values ? 'total_seats' and jsonb_typeof(p_values->'total_seats') <> 'number')
    or (p_values ? 'guarantee' and jsonb_typeof(p_values->'guarantee') <> 'number')
    or (p_values ? 'about' and jsonb_typeof(p_values->'about') <> 'string')
    or (p_values ? 'features' and jsonb_typeof(p_values->'features') <> 'array')
    or (p_values ? 'late_reg_until' and jsonb_typeof(p_values->'late_reg_until') <> 'string')
    or (p_values ? 'blind_structure' and jsonb_typeof(p_values->'blind_structure') <> 'string')
    or (p_values ? 'blind_structure_id' and jsonb_typeof(p_values->'blind_structure_id') not in ('string','null'))
    or (p_values ? 'stack_size' and jsonb_typeof(p_values->'stack_size') <> 'number')
    or (p_values ? 'level_duration' and jsonb_typeof(p_values->'level_duration') <> 'string')
    or (p_values ? 'is_bounty' and jsonb_typeof(p_values->'is_bounty') <> 'boolean')
    or (p_values ? 'hidden' and jsonb_typeof(p_values->'hidden') <> 'boolean')
    or (p_values ? 'event_format' and (jsonb_typeof(p_values->'event_format') <> 'string'
      or p_values->>'event_format' not in ('regular','knockout','freeroll','team','boss','final','mystery')))
    or (p_values ? 'admin_secret_comment' and jsonb_typeof(p_values->'admin_secret_comment') not in ('string','null')) then
    raise exception using errcode = '22023', message = 'Invalid tournament field types';
  end if;
  if (p_values ? 'title' and length(btrim(p_values->>'title')) not between 1 and 200)
    or (p_values ? 'image_url' and length(p_values->>'image_url') > 2000000)
    or (p_values ? 'address' and length(p_values->>'address') > 1000)
    or (p_values ? 'about' and length(p_values->>'about') > 20000)
    or (p_values ? 'blind_structure' and length(p_values->>'blind_structure') > 500)
    or (p_values ? 'blind_structure_id' and length(coalesce(p_values->>'blind_structure_id','')) > 500)
    or (p_values ? 'level_duration' and length(p_values->>'level_duration') not between 1 and 100)
    or (p_values ? 'admin_secret_comment' and length(coalesce(p_values->>'admin_secret_comment','')) > 10000)
    or (p_values ? 'start_date' and (p_values->>'start_date' !~ '^\d{4}-\d{2}-\d{2}$'
      or to_char((p_values->>'start_date')::date,'YYYY-MM-DD') <> p_values->>'start_date'))
    or (p_values ? 'start_time' and p_values->>'start_time' !~ '^([01]\d|2[0-3]):[0-5]\d$')
    or (p_values ? 'late_reg_until' and p_values->>'late_reg_until' <> ''
      and p_values->>'late_reg_until' !~ '^([01]\d|2[0-3]):[0-5]\d$')
    or (p_values ? 'total_seats' and ((p_values->>'total_seats')::numeric <> trunc((p_values->>'total_seats')::numeric)
      or (p_values->>'total_seats')::numeric not between 1 and 500))
    or (p_values ? 'guarantee' and ((p_values->>'guarantee')::numeric <> trunc((p_values->>'guarantee')::numeric)
      or (p_values->>'guarantee')::numeric not between 0 and 2147483647))
    or (p_values ? 'stack_size' and ((p_values->>'stack_size')::numeric <> trunc((p_values->>'stack_size')::numeric)
      or (p_values->>'stack_size')::numeric not between 1 and 2147483647)) then
    raise exception using errcode = '22023', message = 'Invalid tournament values';
  end if;
  if p_values ? 'features' and (jsonb_array_length(p_values->'features') > 50
    or exists(select 1 from jsonb_array_elements(p_values->'features') x
      where jsonb_typeof(x) <> 'string' or length(x#>>'{}') > 500)) then
    raise exception using errcode = '22023', message = 'Invalid tournament features';
  end if;
end $$;
revoke all on function club_private.validate_tournament_values(jsonb, boolean) from public, anon, authenticated;

create or replace function public.club_update_tournament(p_request_id uuid, p_tournament_id text, p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor jsonb := public.club_current_account(); v_role text; v_previous record; v_t public.tournaments%rowtype;
  v_result jsonb; v_previous_format text;
begin
  if v_actor is null then raise exception using errcode = '42501', message = 'Administrator required'; end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id' for share;
  if v_role not in ('admin','superadmin') then raise exception using errcode = '42501', message = 'Administrator required'; end if;
  if p_request_id is null or p_tournament_id is null or btrim(p_tournament_id) = '' then
    raise exception using errcode = '22023', message = 'Invalid tournament request'; end if;
  perform club_private.validate_tournament_values(p_changes, false);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended((v_actor->>'id') || ':' || p_request_id::text, 0));
  select action, payload, result into v_previous from club_private.tournament_write_requests
    where actor_id = v_actor->>'id' and request_id = p_request_id;
  if found then
    if v_previous.action <> 'update' or v_previous.payload <> jsonb_build_object('tournament_id', p_tournament_id, 'changes', p_changes) then
      raise exception using errcode = '22023', message = 'Request identifier already used';
    end if;
    return v_previous.result;
  end if;
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception using errcode = '22023', message = 'Unknown tournament'; end if;
  if (v_t.is_closed or v_t.results_entered or v_t.rubies_distributed)
    and (p_changes ? 'guarantee' or p_changes ? 'is_bounty' or p_changes ? 'event_format') then
    raise exception using errcode = '22023', message = 'Scoring settings are locked after closure'; end if;
  v_previous_format := v_t.event_format;
  if v_previous_format = 'mystery' and p_changes ? 'event_format' and p_changes->>'event_format' is distinct from 'mystery' then
    perform club_private.mystery_discard(p_tournament_id, v_actor);
    perform club_private.mystery_log(v_actor, v_t, 'Сменил формат с Mystery',
      jsonb_build_object('from', 'mystery', 'to', p_changes->>'event_format'));
  end if;
  update public.tournaments set
    title = case when p_changes ? 'title' then btrim(p_changes->>'title') else title end,
    image_url = case when p_changes ? 'image_url' then p_changes->>'image_url' else image_url end,
    address = case when p_changes ? 'address' then p_changes->>'address' else address end,
    start_date = case when p_changes ? 'start_date' then (p_changes->>'start_date')::date else start_date end,
    start_time = case when p_changes ? 'start_time' then p_changes->>'start_time' else start_time end,
    total_seats = case when p_changes ? 'total_seats' then (p_changes->>'total_seats')::integer else total_seats end,
    guarantee = case when p_changes ? 'guarantee' then (p_changes->>'guarantee')::integer else guarantee end,
    about = case when p_changes ? 'about' then p_changes->>'about' else about end,
    features = case when p_changes ? 'features' then array(select value#>>'{}' from jsonb_array_elements(p_changes->'features') value) else features end,
    late_reg_until = case when p_changes ? 'late_reg_until' then p_changes->>'late_reg_until' else late_reg_until end,
    blind_structure = case when p_changes ? 'blind_structure' then p_changes->>'blind_structure' else blind_structure end,
    blind_structure_id = case when p_changes ? 'blind_structure_id' then nullif(p_changes->>'blind_structure_id','') else blind_structure_id end,
    stack_size = case when p_changes ? 'stack_size' then (p_changes->>'stack_size')::integer else stack_size end,
    level_duration = case when p_changes ? 'level_duration' then p_changes->>'level_duration' else level_duration end,
    is_bounty = case
      when p_changes ? 'event_format' and p_changes->>'event_format' = 'mystery' then false
      when p_changes ? 'is_bounty' then (p_changes->>'is_bounty')::boolean
      else is_bounty end,
    hidden = case when p_changes ? 'hidden' then (p_changes->>'hidden')::boolean else hidden end,
    event_format = case when p_changes ? 'event_format' then p_changes->>'event_format' else event_format end,
    admin_secret_comment = case when p_changes ? 'admin_secret_comment' then nullif(btrim(coalesce(p_changes->>'admin_secret_comment','')),'') else admin_secret_comment end
    where id = p_tournament_id returning * into v_t;
  insert into public.logs(admin_id, admin_email, admin_name, action_type, target_tournament_id, target_tournament_name, details)
  values(v_actor->>'id', v_actor->>'email', v_actor->>'nickname',
    case when p_changes ? 'hidden' and (p_changes->>'hidden')::boolean then 'Скрыл турнир'
      when p_changes ? 'hidden' then 'Вернул турнир в список' else 'Изменил турнир' end,
    v_t.id, v_t.title,
    jsonb_build_object('fields', (select jsonb_agg(key order by key) from jsonb_object_keys(p_changes) key))::text);
  v_result := jsonb_build_object('request_id', p_request_id, 'tournament_id', v_t.id, 'tournament', to_jsonb(v_t));
  insert into club_private.tournament_write_requests(actor_id, request_id, action, tournament_id, payload, result)
    values(v_actor->>'id', p_request_id, 'update', v_t.id, jsonb_build_object('tournament_id', p_tournament_id, 'changes', p_changes), v_result);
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
      knockouts = case when v_tournament.is_bounty and v_tournament.event_format is distinct from 'mystery'
        then v_row.knockouts else 0 end,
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

revoke all on function public.club_close_tournament(uuid, text, jsonb) from public, anon;
grant execute on function public.club_close_tournament(uuid, text, jsonb) to authenticated;
revoke all on function public.club_update_tournament(uuid, text, jsonb) from public, anon;
grant execute on function public.club_update_tournament(uuid, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
