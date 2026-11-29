-- Hard-delete every cashier row for one seat in one tournament when the
-- player is removed from the roster (debts, paid charges, and tickets).

create or replace function public.club_purge_tournament_player_charges(
  p_tournament_id text,
  p_payer_id text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor jsonb := club_private.require_finance_admin();
  v_tournament public.tournaments%rowtype;
  v_payer text := btrim(coalesce(p_payer_id, ''));
  v_guest text := club_private.guest_seat_key(v_payer);
  v_ids text[];
  v_count integer := 0;
  v_name text := '';
  v_target text;
  v_email text;
begin
  if p_tournament_id is null or btrim(p_tournament_id) = '' or v_payer = '' then
    raise exception using errcode = '22023', message = 'Tournament and payer required';
  end if;

  select * into v_tournament from public.tournaments where id = p_tournament_id for share;
  if not found then
    raise exception using errcode = '22023', message = 'Unknown tournament';
  end if;

  if v_guest is not null then
    select coalesce(array_agg(t.id order by t.id), '{}'::text[]) into v_ids
    from public.transactions t
    where t.tournament_id = p_tournament_id
      and t.guest_seat_id = v_guest;
    select p.nickname into v_name
    from public.participants p
    where p.tournament_id = p_tournament_id
      and p.user_id is null
      and club_private.seat_identity(p.tournament_id, p.id, p.user_id) = v_guest
    limit 1;
    v_name := coalesce(v_name, v_guest);
  else
    if not exists (select 1 from public.users where id = v_payer) then
      raise exception using errcode = '22023', message = 'Unknown account';
    end if;
    select coalesce(array_agg(t.id order by t.id), '{}'::text[]) into v_ids
    from public.transactions t
    where t.tournament_id = p_tournament_id
      and t.user_id = v_payer;
    select u.id, u.email, u.nickname into v_target, v_email, v_name
    from public.users u where u.id = v_payer;
  end if;

  v_count := coalesce(cardinality(v_ids), 0);
  if v_count = 0 then
    return jsonb_build_object(
      'tournament_id', p_tournament_id,
      'payer_id', v_payer,
      'deleted', 0
    );
  end if;

  perform id from public.transactions where id = any(v_ids) order by id for update;

  delete from club_private.transaction_voids where transaction_id = any(v_ids);
  delete from club_private.finance_requests where transaction_id = any(v_ids);
  delete from public.transactions where id = any(v_ids);

  insert into public.logs(
    admin_id, admin_email, admin_name, action_type,
    target_user_id, target_user_email, target_user_name,
    target_tournament_id, target_tournament_name, details
  ) values (
    v_actor->>'id', v_actor->>'email', v_actor->>'nickname',
    'Удалил начисления игрока',
    v_target, v_email, coalesce(v_name, ''),
    v_tournament.id, v_tournament.title,
    jsonb_build_object(
      'tournament_id', p_tournament_id,
      'payer_id', v_payer,
      'deleted', v_count,
      'transaction_ids', to_jsonb(v_ids)
    )::text
  );

  return jsonb_build_object(
    'tournament_id', p_tournament_id,
    'payer_id', v_payer,
    'deleted', v_count
  );
end;
$$;

revoke all on function public.club_purge_tournament_player_charges(text, text)
  from public, anon;
grant execute on function public.club_purge_tournament_player_charges(text, text)
  to authenticated;
