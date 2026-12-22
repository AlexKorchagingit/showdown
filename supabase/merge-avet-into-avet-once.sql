-- One-off. Not a migration. Run by hand against the club database.
--
-- Primary account: nickname avet. Duplicate: nickname Avet.
-- First run only prints who would be merged and stops.
-- After that report looks right, uncomment the set line below and run the file again.
-- The second run moves every linked row onto avet, checks that nothing still
-- points at Avet, and only then deletes Avet. Any conflict rolls the whole change back.
begin;
set local lock_timeout = '8s';
set local statement_timeout = '120s';
-- set local club.merge_avet = 'yes';

do $$
declare
  -- An unset flag is NULL. NULL = 'yes' is NULL, and IF NOT NULL does not stop.
  v_apply boolean := coalesce(current_setting('club.merge_avet', true), '') = 'yes';
  v_keep public.users%rowtype;
  v_drop public.users%rowtype;
  v_keep_role text;
  v_drop_role text;
  v_auth uuid;
  v_report text;
  v_pair record;
  v_keep_seat public.participants%rowtype;
  v_drop_seat public.participants%rowtype;
  v_title text;
  v_place integer;
  v_knockouts integer;
  v_rubies integer;
  v_comment text;
  v_draw integer;
  v_squad_no smallint;
  v_squad_points integer;
  v_partner text;
  v_progress jsonb;
  v_key text;
  v_item jsonb;
  v_keep_progress jsonb;
  v_drop_progress jsonb;
  v_shared boolean := false;
  v_n integer;
  v_left_n integer;
  v_where text;
  v_ref record;
begin
  perform pg_advisory_xact_lock(hashtextextended('showdown-merge-avet', 0));

  select string_agg(format('%s | %s | %s | rubies %s', id, nickname, email, ruby_balance), E'\n' order by nickname, id)
    into v_report
  from public.users
  where lower(btrim(nickname)) = 'avet';

  if (select count(*) from public.users where lower(btrim(nickname)) = 'avet') is distinct from 2
     or not exists (select 1 from public.users where nickname = 'avet')
     or not exists (select 1 from public.users where nickname = 'Avet') then
    raise exception using errcode = '22023', message =
      E'Need exactly two accounts, nicknames avet and Avet. Found:\n' || coalesce(v_report, '(none)');
  end if;

  select * into v_keep from public.users where nickname = 'avet';
  select * into v_drop from public.users where nickname = 'Avet';
  if v_keep.id = v_drop.id then
    raise exception using errcode = '22023', message = 'avet and Avet are the same row';
  end if;

  select role into v_keep_role from club_private.profile_roles where user_id = v_keep.id;
  select role into v_drop_role from club_private.profile_roles where user_id = v_drop.id;
  if v_drop_role = 'superadmin' then
    raise exception using errcode = '42501', message = 'Avet is a superadmin. Refusing to delete that account';
  end if;
  if v_drop_role = 'admin' and coalesce(v_keep_role, 'user') <> 'admin' and coalesce(v_keep_role, 'user') <> 'superadmin' then
    raise exception using errcode = '22023', message = 'Avet is an admin and avet is not. Refusing to drop admin rights';
  end if;

  v_report := format(
    E'Keep avet %s <%s> role %s rubies %s\nDrop Avet %s <%s> role %s rubies %s\nSeats avet %s, Avet %s\nCharges avet %s, Avet %s\nSame tournament:',
    v_keep.id, v_keep.email, coalesce(v_keep_role, '?'), v_keep.ruby_balance,
    v_drop.id, v_drop.email, coalesce(v_drop_role, '?'), v_drop.ruby_balance,
    (select count(*) from public.participants where user_id = v_keep.id),
    (select count(*) from public.participants where user_id = v_drop.id),
    (select count(*) from public.transactions where user_id = v_keep.id),
    (select count(*) from public.transactions where user_id = v_drop.id));

  for v_pair in
    select t.title, t.start_date, k.place as keep_place, d.place as drop_place,
           k.knockouts as keep_kos, d.knockouts as drop_kos
    from public.participants k
    join public.participants d on d.tournament_id = k.tournament_id and d.user_id = v_drop.id
    join public.tournaments t on t.id = k.tournament_id
    where k.user_id = v_keep.id
    order by t.start_date, t.title
  loop
    v_shared := true;
    v_report := v_report || format(E'\n- %s %s places %s / %s knockouts %s / %s',
      v_pair.start_date, v_pair.title, v_pair.keep_place, v_pair.drop_place, v_pair.keep_kos, v_pair.drop_kos);
  end loop;
  if not v_shared then
    v_report := v_report || E'\n- none';
  end if;

  if v_apply is not true then
    raise exception using errcode = '22023', message =
      v_report || E'\n\nPreview only. Nothing was changed. If this is the right pair, uncomment set local club.merge_avet = ''yes'' and run this file again.';
  end if;

  -- Lock only for the apply. Preview has already stopped above.
  select * into v_keep from public.users where id = v_keep.id for update;
  select * into v_drop from public.users where id = v_drop.id for update;
  select role into v_keep_role from club_private.profile_roles where user_id = v_keep.id for update;
  select role into v_drop_role from club_private.profile_roles where user_id = v_drop.id for update;

  raise notice '%', v_report;

  for v_pair in
    select k.id as keep_id, d.id as drop_id, k.tournament_id
    from public.participants k
    join public.participants d on d.tournament_id = k.tournament_id and d.user_id = v_drop.id
    where k.user_id = v_keep.id
    order by k.tournament_id
  loop
    select * into v_keep_seat from public.participants where id = v_pair.keep_id for update;
    select * into v_drop_seat from public.participants where id = v_pair.drop_id for update;
    select title into v_title from public.tournaments where id = v_pair.tournament_id;

    if v_keep_seat.place is not null and v_drop_seat.place is not null and v_keep_seat.place <> v_drop_seat.place then
      raise exception using errcode = '22023', message =
        format('Both accounts have a different place in %s (%s and %s). Nothing was changed.', v_title, v_keep_seat.place, v_drop_seat.place);
    end if;
    if coalesce(v_keep_seat.knockouts, 0) > 0 and coalesce(v_drop_seat.knockouts, 0) > 0
       and v_keep_seat.knockouts <> v_drop_seat.knockouts then
      raise exception using errcode = '22023', message =
        format('Both accounts have knockouts in %s (%s and %s). Nothing was changed.', v_title, v_keep_seat.knockouts, v_drop_seat.knockouts);
    end if;
    if v_keep_seat.rubies_awarded is not null and v_drop_seat.rubies_awarded is not null
       and v_keep_seat.rubies_awarded <> v_drop_seat.rubies_awarded then
      raise exception using errcode = '22023', message =
        format('Both accounts have different rubies in %s. Nothing was changed.', v_title);
    end if;
    if v_keep_seat.draw_box is not null and v_drop_seat.draw_box is not null and v_keep_seat.draw_box <> v_drop_seat.draw_box then
      raise exception using errcode = '22023', message =
        format('Both accounts have a different seat in %s. Nothing was changed.', v_title);
    end if;
    if v_keep_seat.squad_no is not null and v_drop_seat.squad_no is not null and v_keep_seat.squad_no <> v_drop_seat.squad_no then
      raise exception using errcode = '22023', message =
        format('Both accounts are on different squads in %s. Nothing was changed.', v_title);
    end if;
    if v_keep_seat.squad_points is not null and v_drop_seat.squad_points is not null
       and v_keep_seat.squad_points <> v_drop_seat.squad_points then
      raise exception using errcode = '22023', message =
        format('Both accounts have different squad points in %s. Nothing was changed.', v_title);
    end if;

    v_place := coalesce(v_keep_seat.place, v_drop_seat.place);
    v_knockouts := greatest(coalesce(v_keep_seat.knockouts, 0), coalesce(v_drop_seat.knockouts, 0));
    v_rubies := coalesce(v_keep_seat.rubies_awarded, v_drop_seat.rubies_awarded);
    v_draw := coalesce(v_keep_seat.draw_box, v_drop_seat.draw_box);
    v_squad_no := coalesce(v_keep_seat.squad_no, v_drop_seat.squad_no);
    v_squad_points := coalesce(v_keep_seat.squad_points, v_drop_seat.squad_points);
    v_comment := case
      when btrim(coalesce(v_keep_seat.comment, '')) = '' then v_drop_seat.comment
      when btrim(coalesce(v_drop_seat.comment, '')) = '' or v_drop_seat.comment = v_keep_seat.comment then v_keep_seat.comment
      else v_keep_seat.comment || ' | ' || v_drop_seat.comment
    end;
    v_partner := case
      when v_keep_seat.team_partner_id is not null and v_drop_seat.team_partner_id is not null
           and v_keep_seat.team_partner_id <> v_drop_seat.team_partner_id then null
      else coalesce(v_keep_seat.team_partner_id, v_drop_seat.team_partner_id)
    end;
    if v_keep_seat.team_partner_id is not null and v_drop_seat.team_partner_id is not null
       and v_keep_seat.team_partner_id <> v_drop_seat.team_partner_id then
      raise exception using errcode = '22023', message =
        format('Both accounts have a different partner in %s. Nothing was changed.', v_title);
    end if;

    update public.participants
    set team_partner_id = v_keep_seat.id
    where team_partner_id = v_drop_seat.id;

    delete from public.participants where id = v_drop_seat.id;

    update public.participants
    set place = v_place,
        knockouts = v_knockouts,
        rubies_awarded = v_rubies,
        draw_box = v_draw,
        squad_no = v_squad_no,
        squad_points = v_squad_points,
        comment = v_comment,
        team_partner_id = v_partner,
        arrived = v_keep_seat.arrived or v_drop_seat.arrived,
        is_boss = v_keep_seat.is_boss or v_drop_seat.is_boss,
        stack_boost = v_keep_seat.stack_boost or v_drop_seat.stack_boost,
        rating = greatest(coalesce(v_keep_seat.rating, 0), coalesce(v_drop_seat.rating, 0)),
        nickname = v_keep.nickname
    where id = v_keep_seat.id;
  end loop;

  update public.participants
  set team_partner_id = regexp_replace(team_partner_id, ':' || v_drop.id || '$', ':' || v_keep.id)
  where team_partner_id ~ (':' || v_drop.id || '$');

  update public.participants
  set id = tournament_id || ':' || v_keep.id,
      user_id = v_keep.id,
      nickname = v_keep.nickname
  where user_id = v_drop.id
    and id = tournament_id || ':' || v_drop.id;

  if exists (select 1 from public.participants where user_id = v_drop.id) then
    raise exception using errcode = '22023', message =
      'Some Avet seats do not use the usual id. The merge was rolled back.';
  end if;

  if to_regclass('club_private.dealer_hours') is not null then
    insert into club_private.dealer_hours(tournament_id, user_id, hours, revision, logged_at)
    select d.tournament_id, v_keep.id,
           d.hours + coalesce(k.hours, 0),
           greatest(d.revision, coalesce(k.revision, 0)),
           case
             when k.logged_at is null then d.logged_at
             when d.logged_at is null then k.logged_at
             else greatest(k.logged_at, d.logged_at)
           end
    from club_private.dealer_hours d
    left join club_private.dealer_hours k
      on k.tournament_id = d.tournament_id and k.user_id = v_keep.id
    where d.user_id = v_drop.id
    on conflict (tournament_id, user_id) do update
      set hours = excluded.hours,
          revision = excluded.revision,
          logged_at = excluded.logged_at;
    if to_regclass('club_private.dealer_hour_requests') is not null then
      update club_private.dealer_hour_requests set user_id = v_keep.id where user_id = v_drop.id;
    end if;
    delete from club_private.dealer_hours where user_id = v_drop.id;
  end if;

  if to_regclass('public.user_achievements') is not null then
    select progress into v_keep_progress from public.user_achievements where user_id = v_keep.id for update;
    select progress into v_drop_progress from public.user_achievements where user_id = v_drop.id for update;
    v_progress := coalesce(v_keep_progress, '{}'::jsonb);
    if jsonb_typeof(v_progress) <> 'object' then v_progress := '{}'::jsonb; end if;
    if v_drop_progress is not null and jsonb_typeof(v_drop_progress) = 'object' then
      for v_key, v_item in select key, value from jsonb_each(v_drop_progress) loop
        v_keep_progress := v_progress -> v_key;
        if v_keep_progress is null then
          v_progress := v_progress || jsonb_build_object(v_key, v_item);
        elsif jsonb_typeof(v_keep_progress) = 'object' and jsonb_typeof(v_item) = 'object' then
          v_progress := jsonb_set(v_progress, array[v_key], v_keep_progress || jsonb_strip_nulls(jsonb_build_object(
            'progress', greatest(coalesce((v_keep_progress->>'progress')::numeric, 0), coalesce((v_item->>'progress')::numeric, 0)),
            'completed', coalesce((v_keep_progress->>'completed')::boolean, false) or coalesce((v_item->>'completed')::boolean, false)
          )), true);
        end if;
      end loop;
    end if;
    if v_keep_progress is not null or v_drop_progress is not null then
      insert into public.user_achievements(user_id, progress)
      values (v_keep.id, v_progress)
      on conflict (user_id) do update set progress = excluded.progress;
    end if;
    update public.user_achievements set updated_by = v_keep.id where updated_by = v_drop.id;
    delete from public.user_achievements where user_id = v_drop.id;
  end if;

  update public.users k
  set ruby_balance = k.ruby_balance + d.ruby_balance,
      owned_items = (
        select coalesce(array_agg(distinct item), '{}'::text[])
        from unnest(k.owned_items || d.owned_items) item
      ),
      equipped_char = case
        when k.equipped_char in ('char_base', '') and d.equipped_char not in ('char_base', '') then d.equipped_char
        else k.equipped_char
      end,
      equipped_bg = case
        when k.equipped_bg in ('bg_base', '') and d.equipped_bg not in ('bg_base', '') then d.equipped_bg
        else k.equipped_bg
      end,
      equipped_avatar = case
        when cardinality(k.equipped_avatar) = 0 and cardinality(d.equipped_avatar) > 0 then d.equipped_avatar
        else k.equipped_avatar
      end,
      birth_date = case when btrim(k.birth_date) = '' then d.birth_date else k.birth_date end,
      slogan = case when btrim(k.slogan) = '' then d.slogan else k.slogan end,
      agreements_accepted_at = case
        when k.agreements_accepted_at is null then d.agreements_accepted_at
        when d.agreements_accepted_at is null then k.agreements_accepted_at
        else least(k.agreements_accepted_at, d.agreements_accepted_at)
      end,
      pending_notifications = coalesce(k.pending_notifications, '[]'::jsonb) || coalesce(d.pending_notifications, '[]'::jsonb)
  from public.users d
  where k.id = v_keep.id and d.id = v_drop.id;

  update public.transactions set user_id = v_keep.id where user_id = v_drop.id;
  update public.logs
  set target_user_id = v_keep.id,
      target_user_name = case when target_user_id = v_drop.id then v_keep.nickname else target_user_name end
  where target_user_id = v_drop.id;
  update public.logs set admin_id = v_keep.id where admin_id = v_drop.id;

  if to_regclass('club_private.wallet_claims') is not null then
    delete from club_private.wallet_claims d
    using club_private.wallet_claims k
    where d.user_id = v_drop.id and k.user_id = v_keep.id and k.notification_id = d.notification_id;
    update club_private.wallet_claims set user_id = v_keep.id where user_id = v_drop.id;
  end if;
  if to_regclass('club_private.wallet_requests') is not null then
    update club_private.wallet_requests set user_id = v_keep.id where user_id = v_drop.id;
  end if;
  if to_regclass('club_private.wallet_versions') is not null then
    delete from club_private.wallet_versions where user_id = v_drop.id;
  end if;

  for v_ref in
    select n.nspname as schema_name, c.relname as table_name, a.attname as column_name, t.typname
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    join unnest(con.conkey) as cols(attnum) on true
    join pg_attribute a on a.attrelid = c.oid and a.attnum = cols.attnum
    join pg_type t on t.oid = a.atttypid
    where con.contype = 'f'
      and con.confrelid = 'public.users'::regclass
      and n.nspname in ('public', 'club_private')
      and not (n.nspname = 'public' and c.relname = 'users')
      and not (n.nspname = 'public' and c.relname = 'participants' and a.attname = 'user_id')
      and not (n.nspname = 'public' and c.relname = 'transactions' and a.attname = 'user_id')
      and not (n.nspname = 'public' and c.relname = 'logs' and a.attname in ('admin_id', 'target_user_id'))
      and not (n.nspname = 'public' and c.relname = 'user_achievements' and a.attname in ('user_id', 'updated_by'))
      and not (n.nspname = 'club_private' and c.relname = 'dealer_hours' and a.attname = 'user_id')
      and not (n.nspname = 'club_private' and c.relname = 'dealer_hour_requests' and a.attname = 'user_id')
      and not (n.nspname = 'club_private' and c.relname in ('wallet_versions', 'wallet_requests', 'wallet_claims'))
  loop
    if v_ref.table_name in ('profile_roles', 'auth_links', 'archived_profiles') and v_ref.column_name = 'user_id' then
      continue;
    end if;
    begin
      execute format('update %I.%I set %I = $1 where %I = $2', v_ref.schema_name, v_ref.table_name, v_ref.column_name, v_ref.column_name)
        using v_keep.id, v_drop.id;
    exception when unique_violation then
      raise exception using errcode = '22023', message =
        format('Moving Avet would overwrite a row in %s.%s. The merge was rolled back.', v_ref.schema_name, v_ref.table_name);
    end;
  end loop;

  if to_regclass('public.timer_sessions') is not null and v_drop.id ~ '^[0-9a-f-]{32,36}$' then
    update public.timer_sessions
    set payload = replace(payload::text, v_drop.id, v_keep.id)::jsonb
    where payload::text like '%' || v_drop.id || '%';
  end if;

  for v_ref in
    select n.nspname as schema_name, c.relname as table_name, a.attname as column_name
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_type t on t.oid = a.atttypid
    where a.attnum > 0 and not a.attisdropped and c.relkind = 'r'
      and n.nspname in ('public', 'club_private')
      and t.typname in ('json', 'jsonb')
      and not (n.nspname = 'public' and c.relname = 'users')
      and not (n.nspname = 'public' and c.relname = 'timer_sessions')
      and v_drop.id ~ '^[0-9a-f-]{32,36}$'
  loop
    execute format(
      'update %I.%I set %I = replace(%I::text, $1, $2)::jsonb where %I::text like $3',
      v_ref.schema_name, v_ref.table_name, v_ref.column_name, v_ref.column_name, v_ref.column_name)
      using v_drop.id, v_keep.id, '%' || v_drop.id || '%';
  end loop;

  if to_regclass('club_private.archived_profiles') is not null then
    delete from club_private.archived_profiles where user_id = v_drop.id;
  end if;
  if to_regclass('club_private.profile_roles') is not null then
    delete from club_private.profile_roles where user_id = v_drop.id;
  end if;

  select auth_user_id into v_auth from club_private.auth_links where user_id = v_drop.id;
  delete from club_private.auth_links where user_id = v_drop.id;

  v_where := '';
  for v_ref in
    select n.nspname as schema_name, c.relname as table_name, a.attname as column_name, t.typname
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_type t on t.oid = a.atttypid
    where a.attnum > 0 and not a.attisdropped and c.relkind = 'r'
      and n.nspname in ('public', 'club_private')
      and t.typname in ('text', 'varchar', 'json', 'jsonb')
      and not (n.nspname = 'public' and c.relname = 'users')
  loop
    if v_ref.typname in ('json', 'jsonb') then
      execute format('select count(*) from %I.%I where %I::text like $1', v_ref.schema_name, v_ref.table_name, v_ref.column_name)
        into v_n using '%' || v_drop.id || '%';
    else
      execute format('select count(*) from %I.%I where %I = $1', v_ref.schema_name, v_ref.table_name, v_ref.column_name)
        into v_n using v_drop.id;
    end if;
    if v_n > 0 then
      v_where := v_where || format(E'\n- %s.%s.%s (%s)', v_ref.schema_name, v_ref.table_name, v_ref.column_name, v_n);
    end if;
  end loop;
  if v_where <> '' then
    raise exception using errcode = '22023', message =
      'Avet still has linked rows, so the account was not deleted:' || v_where;
  end if;

  if v_auth is not null and to_regclass('auth.users') is not null then
    if to_regclass('auth.sessions') is not null then
      execute 'delete from auth.sessions where user_id = $1' using v_auth;
    end if;
    if to_regclass('auth.refresh_tokens') is not null then
      execute 'delete from auth.refresh_tokens where user_id = $1' using v_auth::text;
    end if;
    if to_regclass('auth.mfa_factors') is not null then
      execute 'delete from auth.mfa_factors where user_id = $1' using v_auth;
    end if;
    if to_regclass('auth.identities') is not null then
      execute 'delete from auth.identities where user_id = $1' using v_auth;
    end if;
    execute 'delete from auth.users where id = $1' using v_auth;
  end if;

  delete from public.users where id = v_drop.id;
  get diagnostics v_n = row_count;
  if v_n <> 1 then
    raise exception using errcode = '22023', message = 'Avet was not deleted. The merge was rolled back.';
  end if;

  select count(*) into v_left_n from public.users where nickname = 'Avet' or id = v_drop.id;
  select count(*) into v_n from public.users where nickname = 'avet' and id = v_keep.id;
  if v_left_n <> 0 or v_n <> 1 then
    raise exception using errcode = '22023', message = 'Check after delete failed. The merge was rolled back.';
  end if;

  raise notice 'Merged Avet % into avet % and deleted the duplicate.', v_drop.id, v_keep.id;
end $$;
commit;
