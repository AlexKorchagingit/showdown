-- Club-wide Ruby fortune wheel. Admins read and write through RPC only.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

insert into public.timer_sessions (id, payload)
values (
  'ruby-wheel',
  '{"v":1,"words":[],"activeIds":[],"excludedIds":[],"history":[],"autoExclude":false,"lastResult":null}'::jsonb
)
on conflict (id) do nothing;

create or replace function public.club_ruby_wheel_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_role text;
  v_result jsonb;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id';
  if v_role not in ('admin', 'superadmin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select payload into v_result from public.timer_sessions where id = 'ruby-wheel';
  return coalesce(
    v_result,
    '{"v":1,"words":[],"activeIds":[],"excludedIds":[],"history":[],"autoExclude":false,"lastResult":null}'::jsonb
  );
end;
$$;

create or replace function public.club_save_ruby_wheel(p_snapshot jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_role text;
  v_allowed constant text[] := array[
    'v', 'words', 'activeIds', 'excludedIds', 'history', 'autoExclude', 'lastResult'
  ];
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id' for share;
  if v_role not in ('admin', 'superadmin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object'
    or not p_snapshot ?& v_allowed
    or p_snapshot - v_allowed <> '{}'::jsonb then
    raise exception using errcode = '22023', message = 'Invalid ruby wheel snapshot';
  end if;
  if jsonb_typeof(p_snapshot->'v') <> 'number' or (p_snapshot->>'v')::numeric <> 1
    or jsonb_typeof(p_snapshot->'words') <> 'array'
    or jsonb_typeof(p_snapshot->'activeIds') <> 'array'
    or jsonb_typeof(p_snapshot->'excludedIds') <> 'array'
    or jsonb_typeof(p_snapshot->'history') <> 'array'
    or jsonb_typeof(p_snapshot->'autoExclude') <> 'boolean'
    or jsonb_typeof(p_snapshot->'lastResult') not in ('object', 'null') then
    raise exception using errcode = '22023', message = 'Invalid ruby wheel snapshot';
  end if;
  if jsonb_array_length(p_snapshot->'words') > 80
    or jsonb_array_length(p_snapshot->'history') > 2000 then
    raise exception using errcode = '22023', message = 'Invalid ruby wheel snapshot';
  end if;

  insert into public.timer_sessions (id, payload)
  values ('ruby-wheel', p_snapshot)
  on conflict (id) do update set payload = excluded.payload;
  return p_snapshot;
end;
$$;

revoke all on function public.club_ruby_wheel_snapshot() from public, anon;
revoke all on function public.club_save_ruby_wheel(jsonb) from public, anon;
grant execute on function public.club_ruby_wheel_snapshot() to authenticated;
grant execute on function public.club_save_ruby_wheel(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
