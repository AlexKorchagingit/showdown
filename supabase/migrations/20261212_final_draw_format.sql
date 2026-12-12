-- Final format: automatic 3×9 seating for any night marked event_format = 'final'.
-- Legacy September/October ids stay covered. Titles like «FINAL OF …» are backfilled.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

alter table public.tournaments
  drop constraint if exists tournaments_event_format_check;
alter table public.tournaments
  add constraint tournaments_event_format_check
  check (event_format is null or event_format in (
    'regular', 'knockout', 'freeroll', 'team', 'boss', 'final'
  ));

create or replace function club_private.is_final_draw_tournament(p_tournament_id text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.tournaments t
    where t.id = p_tournament_id
      and (
        t.event_format = 'final'
        or t.id in (
          't-21b2bdbf-3744-4db7-810c-dca678462101',
          't-6835c66f-eb54-4a7d-8c0a-25eb44ebae21'
        )
        or t.title ~* 'final[[:space:]]+of'
      )
  );
$$;

revoke all on function club_private.is_final_draw_tournament(text) from public, anon, authenticated;

create or replace function club_private.assign_final_draw_box()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_box integer;
begin
  if not club_private.is_final_draw_tournament(new.tournament_id) then
    if tg_op = 'INSERT' then
      new.draw_box := null;
    elsif new.draw_box is distinct from old.draw_box then
      new.draw_box := old.draw_box;
    end if;
    return new;
  end if;

  -- The reshuffle command writes the new boxes itself.
  if pg_catalog.current_setting('club.reshuffle_draw', true) = 'on' then
    return new;
  end if;

  if new.arrived is not true then
    new.draw_box := null;
    return new;
  end if;

  if tg_op = 'UPDATE' and old.arrived is true and old.draw_box is not null then
    new.draw_box := old.draw_box;
    return new;
  end if;

  select box into v_box
  from pg_catalog.generate_series(1, 27) as box
  where not exists (
    select 1
    from public.participants p
    where p.tournament_id = new.tournament_id
      and p.draw_box = box
      and p.id is distinct from new.id
  )
  order by pg_catalog.gen_random_uuid()
  limit 1;

  new.draw_box := v_box;
  return new;
end;
$$;

revoke all on function club_private.assign_final_draw_box() from public, anon, authenticated;

create or replace function public.club_reshuffle_final_draw(p_tournament_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_role text;
  v_count integer;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id';
  if v_role not in ('admin', 'superadmin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_tournament_id is null or not club_private.is_final_draw_tournament(p_tournament_id) then
    raise exception using errcode = '22023', message = 'Рассадка для этого турнира не включена';
  end if;

  perform pg_catalog.set_config('club.reshuffle_draw', 'on', true);

  update public.participants
  set draw_box = null
  where tournament_id = p_tournament_id
    and arrived
    and place is null;

  with seated as (
    select id, row_number() over (order by random()) as n
    from public.participants
    where tournament_id = p_tournament_id
      and arrived
      and place is null
  ),
  boxes as (
    select box, row_number() over (order by random()) as n
    from pg_catalog.generate_series(1, 27) as box
    where not exists (
      select 1
      from public.participants taken
      where taken.tournament_id = p_tournament_id
        and taken.draw_box = box
    )
  )
  update public.participants as player
  set draw_box = picked.box
  from seated
  join boxes as picked on picked.n = seated.n
  where player.id = seated.id;

  select count(*) into v_count
  from public.participants
  where tournament_id = p_tournament_id
    and arrived
    and place is null
    and draw_box is not null;

  return jsonb_build_object('tournament_id', p_tournament_id, 'seated', v_count);
end;
$$;

revoke all on function public.club_reshuffle_final_draw(text) from public, anon;
grant execute on function public.club_reshuffle_final_draw(text) to authenticated;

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
      or p_values->>'event_format' not in ('regular','knockout','freeroll','team','boss','final')))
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

update public.tournaments
set event_format = 'final'
where event_format is distinct from 'final'
  and (
    id in (
      't-21b2bdbf-3744-4db7-810c-dca678462101',
      't-6835c66f-eb54-4a7d-8c0a-25eb44ebae21'
    )
    or title ~* 'final[[:space:]]+of'
  );

-- Seat anyone already checked in on a final night who still has no box.
do $$
declare
  v_id text;
begin
  for v_id in
    select p.id
    from public.participants p
    where club_private.is_final_draw_tournament(p.tournament_id)
      and p.arrived
      and p.draw_box is null
    order by p.id
  loop
    update public.participants
    set arrived = arrived
    where id = v_id;
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
