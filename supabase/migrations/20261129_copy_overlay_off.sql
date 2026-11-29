-- Copies lock overlay off with overlay_per_head = 0.
-- That night must use the stored guarantee only (ignore overlay_base / series rate).
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create or replace function public.club_save_tournament_overlay(
  p_tournament_id text,
  p_base integer,
  p_per_head integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := public.club_current_account();
  v_role text;
  v_t public.tournaments%rowtype;
  v_locked boolean;
begin
  if v_actor is null then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  select role into v_role from club_private.profile_roles where user_id = v_actor->>'id';
  if v_role not in ('admin', 'superadmin') then
    raise exception using errcode = '42501', message = 'Administrator required';
  end if;
  if p_tournament_id is null or btrim(p_tournament_id) = ''
     or p_base is null or p_base < 0 or p_base > 2147483647
     or p_per_head is null or p_per_head < 0 or p_per_head > 100000 then
    raise exception using errcode = '22023', message = 'Invalid overlay';
  end if;
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then
    raise exception using errcode = '22023', message = 'Unknown tournament';
  end if;
  v_locked := v_t.is_closed or v_t.results_entered or v_t.rubies_distributed;
  if p_per_head = 0 then
    -- Guarantee only: clear the planner base so the night cannot keep an old overlay floor.
    update public.tournaments
    set overlay_base = null,
        overlay_per_head = 0,
        guarantee = case when v_locked then guarantee else p_base end
    where id = p_tournament_id
    returning * into v_t;
  else
    update public.tournaments
    set overlay_base = p_base,
        overlay_per_head = p_per_head,
        guarantee = case when v_locked then guarantee else p_base end
    where id = p_tournament_id
    returning * into v_t;
  end if;
  return jsonb_build_object(
    'guarantee', v_t.guarantee,
    'overlay_base', v_t.overlay_base,
    'overlay_per_head', v_t.overlay_per_head,
    'guarantee_locked', v_locked
  );
end;
$$;

create or replace function club_private.overlay_prize_pool(p_tournament_id text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_t public.tournaments%rowtype;
  v_nights integer := 0;
  v_norm integer := 17;
  v_people integer := 0;
  v_rebuys integer := 0;
  v_addons integer := 0;
  v_base integer;
  v_per integer;
  v_pool bigint;
begin
  select * into v_t from public.tournaments where id = p_tournament_id;
  if not found then return 0; end if;
  if v_t.is_closed or v_t.results_entered or v_t.rubies_distributed
     or club_private.is_team_battle(v_t.title, v_t.blind_structure) then
    return greatest(0, coalesce(v_t.guarantee, 0));
  end if;
  -- Explicit zero = overlay off (tournament copies). Use the guarantee only.
  if v_t.overlay_per_head is not null and v_t.overlay_per_head = 0 then
    return greatest(0, coalesce(v_t.guarantee, 0));
  end if;

  v_base := greatest(0, coalesce(v_t.overlay_base, v_t.guarantee, 0));
  v_per := v_t.overlay_per_head;
  if v_per is null then
    select n.overlay_per_head into v_per
    from public.tournaments n
    where n.id <> v_t.id
      and n.overlay_per_head is not null
      and n.overlay_per_head > 0
      and club_private.overlay_series_key(n.title) = club_private.overlay_series_key(v_t.title)
    order by n.start_date desc nulls last, n.id desc
    limit 1;
  end if;
  if v_per is null then
    v_per := 100;
  end if;
  v_per := greatest(0, v_per);

  select count(*)::integer,
         round(avg(field))::integer
    into v_nights, v_norm
    from (
    select club_private.overlay_field_size(n.id) as field
    from public.tournaments n
    where n.is_closed
      and n.id <> v_t.id
      and club_private.overlay_series_key(n.title) = club_private.overlay_series_key(v_t.title)
  ) nights
  where field > 0;
  if coalesce(v_nights, 0) = 0 or v_norm is null then
    v_norm := 17;
  end if;

  v_people := club_private.overlay_field_size(v_t.id);
  select coalesce((count(*) filter (where x.type = 'rebuy'))::integer, 0),
         coalesce((count(*) filter (where x.type = 'addon'))::integer, 0)
    into v_rebuys, v_addons
  from public.transactions x
  where x.tournament_id = v_t.id
    and x.type in ('rebuy', 'addon')
    and not exists (
      select 1 from club_private.transaction_voids v where v.transaction_id = x.id
    );

  v_pool := v_base
    + greatest(0, v_people - v_norm)::bigint * v_per
    + coalesce(v_rebuys, 0)::bigint * round(v_per / 2.0)::integer
    + coalesce(v_addons, 0)::bigint * round(v_per / 4.0)::integer;
  if v_pool > 2147483647 then return 2147483647; end if;
  if v_pool < 0 then return 0; end if;
  return v_pool::integer;
end;
$$;

-- Existing copies that kept an old overlay_base while locked to per-head 0.
update public.tournaments
set overlay_base = null
where overlay_per_head = 0
  and overlay_base is not null;

revoke all on function public.club_save_tournament_overlay(text, integer, integer) from public, anon;
grant execute on function public.club_save_tournament_overlay(text, integer, integer) to authenticated;
revoke all on function club_private.overlay_prize_pool(text) from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
