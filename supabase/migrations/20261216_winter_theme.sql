-- Club-wide winter theme. Players may read this one row; only an admin can change it.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

insert into public.timer_sessions (id, payload)
values ('winter-theme', '{"on":false}'::jsonb)
on conflict (id) do nothing;

drop policy if exists winter_theme_read on public.timer_sessions;
create policy winter_theme_read on public.timer_sessions
  for select to authenticated
  using (id = 'winter-theme');

create or replace function public.club_set_winter_theme(p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_role text;
  v_payload jsonb;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id';
  if v_role not in ('admin', 'superadmin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_on is null then
    raise exception using errcode = '22023', message = 'Invalid winter theme';
  end if;
  v_payload := jsonb_build_object('on', p_on);
  insert into public.timer_sessions (id, payload)
  values ('winter-theme', v_payload)
  on conflict (id) do update set payload = excluded.payload;
  return v_payload;
end;
$$;

revoke all on function public.club_set_winter_theme(boolean) from public, anon;
grant execute on function public.club_set_winter_theme(boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
