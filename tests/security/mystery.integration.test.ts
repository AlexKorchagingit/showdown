import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { localSql } from '../../scripts/security-local.mjs';
import { verifyOtpAndIssueSession } from '../../supabase/functions/login-otp/session';

const base = 'http://127.0.0.1:55430';
const prefix = `mystery-${randomUUID()}`;
const id = (name: string) => `${prefix}-${name}`;
const email = (name: string) => `${id(name)}@example.test`;

function fixtureToken(role: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
    role, aud: 'authenticated', iss: 'supabase',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600,
  })}`;
  return `${unsigned}.${createHmac('sha256', 'showdown-local-test-signing-key-never-use-in-production').update(unsigned).digest('base64url')}`;
}

const anon = fixtureToken('anon');
const service = fixtureToken('service_role');

async function rpc(name: string, access: string, args: object = {}) {
  return fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
}

async function login(name: string) {
  const result = await verifyOtpAndIssueSession(
    { supabaseUrl: base, serviceRoleKey: service },
    email(name),
    'synthetic-hmac',
  );
  expect(result.verified).toBe(true);
  if (!result.verified) throw new Error('Synthetic sign-in failed');
  expect((await rpc('club_open_session', result.session.access_token)).status).toBe(200);
  return result.session.access_token;
}

const migrations = [
  '20260829_login_otp.sql',
  '20260903_auth_foundation.sql',
  '20260903_finance_commands.sql',
  '20260903_transaction_voids.sql',
  '20260903_personnel_commands.sql',
  '20260904_tournament_commands.sql',
  '20260904_tournament_closure.sql',
  '20260916_fix_eight_place_payout.sql',
  '20260918_tournament_hidden.sql',
  '20260922_team_battle.sql',
  '20260923_team_battle_ranks.sql',
  '20260924_team_battle_even_split.sql',
  '20261017_final_draw_seats.sql',
  '20261024_tournament_overlay.sql',
  '20261024_overlay_prize_pool.sql',
  '20261025_overlay_default_rate.sql',
  '20261125_event_format_and_dealer_hours.sql',
  '20261126_early_stack_boost.sql',
  '20261129_boss_format.sql',
  '20261212_final_draw_format.sql',
  '20261226_mystery_format.sql',
  '20261227_mystery_knockout_attempts.sql',
];

describe('mystery envelopes', () => {
  let admin = '';
  let player = '';
  let other = '';
  const tournament = id('night');
  const knockout = id('knockout');

  beforeAll(async () => {
    expect((await fetch(`${base}/auth/v1/health`)).status).toBe(200);
    localSql(readFileSync('tests/security/auth-helpers.sql', 'utf8'));
    localSql(readFileSync('supabase/schema.sql', 'utf8'));
    localSql(`do $$ begin
      if exists (
        select 1 from information_schema.columns
        where table_schema='public' and table_name='tournaments' and column_name='event_format'
      ) then
        update public.tournaments set event_format = 'regular' where event_format = 'mystery';
      end if;
    end $$;`);
    localSql(readFileSync('supabase/migrations/20260829_login_otp.sql', 'utf8'));
    localSql(`insert into public.users(id,email,nickname,is_admin) values
      ('${id('admin')}','${email('admin')}','Mystery admin',true),
      ('${id('p1')}','${email('p1')}','Player one',false),
      ('${id('p2')}','${email('p2')}','Player two',false)
      on conflict (id) do nothing;`);
    for (const file of migrations) {
      localSql(readFileSync(`supabase/migrations/${file}`, 'utf8'));
    }
    localSql(`update club_private.profile_roles set role='admin' where user_id='${id('admin')}';
      insert into public.tournaments(id,title,start_date,total_seats,guarantee,event_format,is_bounty)
        values ('${tournament}','MYSTERY NIGHT',current_date,9,1000,'mystery',false),
               ('${knockout}','KNOCKOUT NIGHT',current_date,9,1000,'knockout',true);
      insert into public.participants(id,tournament_id,user_id,nickname,arrived) values
        ('${tournament}:p1','${tournament}','${id('p1')}','Player one',true),
        ('${tournament}:p2','${tournament}','${id('p2')}','Player two',true),
        ('${knockout}:p1','${knockout}','${id('p1')}','Player one',true),
        ('${knockout}:p2','${knockout}','${id('p2')}','Player two',true);
      insert into public.transactions(id,tournament_id,user_id,type,amount,status) values
        ('${id('buy1')}','${tournament}','${id('p1')}','buy-in',1000,'paid'),
        ('${id('buy2')}','${tournament}','${id('p2')}','buy-in',1000,'paid'),
        ('${id('rebuy1')}','${tournament}','${id('p1')}','rebuy',1000,'paid'),
        ('${id('addon1')}','${tournament}','${id('p1')}','addon',500,'paid');`);
    localSql(`insert into public.login_otp_requests(email,code_hash,request_ip_hash,expires_at) values
      ('${email('admin')}','synthetic-hmac','ip',now()+interval '5 minutes'),
      ('${email('p1')}','synthetic-hmac','ip',now()+interval '5 minutes'),
      ('${email('p2')}','synthetic-hmac','ip',now()+interval '5 minutes')
      on conflict (email) do update set expires_at = excluded.expires_at;`);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if ((await rpc('club_mystery_admin_state', anon, { p_tournament_id: tournament })).status !== 404) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    [admin, player, other] = await Promise.all([login('admin'), login('p1'), login('p2')]);
  });

  it('keeps the envelope count equal to entries plus rebuys and ignores addons', async () => {
    const denied = await rpc('club_mystery_close_registration', player, { p_tournament_id: tournament, p_confirm: true });
    expect(denied.status).toBeGreaterThanOrEqual(400);

    const refused = await rpc('club_mystery_close_registration', admin, { p_tournament_id: tournament, p_confirm: false });
    expect(refused.status).toBe(200);
    expect(await refused.json()).toMatchObject({ state: 'Подготовка', registration_closed: false, live_entry_count: 3 });

    const formed = await rpc('club_mystery_close_registration', admin, { p_tournament_id: tournament, p_confirm: true });
    expect(formed.status).toBe(200);
    const state = await formed.json() as { entry_count: number; envelope_count: number; point_budget: number; rebuy_count: number };
    expect(state).toMatchObject({ entry_count: 3, envelope_count: 3, point_budget: 300, rebuy_count: 1, first_entry_count: 2 });
    expect(localSql(`select count(*), coalesce(sum(denomination),0) from public.mystery_envelopes where tournament_id='${tournament}';`)).toBe('3|300');
  });

  it('grants draws only from cashier knockouts and spends an attempt only after a successful draw', async () => {
    expect((await rpc('club_mystery_set_drawing', admin, { p_tournament_id: tournament, p_enabled: true })).status).toBe(200);
    expect((await rpc('club_mystery_mark_bust', admin, {
      p_tournament_id: tournament, p_entry_id: id('buy2'), p_busted: true,
    })).status).toBe(200);

    const blocked = await rpc('club_mystery_draw', other, { p_tournament_id: tournament, p_request_id: randomUUID() });
    expect(blocked.status).toBeGreaterThanOrEqual(400);
    expect(localSql(`select count(*) from public.mystery_results where tournament_id='${tournament}';`)).toBe('0');

    localSql(`update public.participants set knockouts = 2 where id='${tournament}:p1';
      update public.participants set knockouts = 1 where id='${tournament}:p2';`);
    expect(localSql(`select knockouts from public.participants where id='${tournament}:p2';`)).toBe('1');
    expect(localSql(`select pg_get_functiondef('public.club_replace_participants(uuid,text,jsonb)'::regprocedure) like '%event_format=''mystery''%';`)).toBe('t');

    const before = await rpc('club_mystery_player_state', other, { p_tournament_id: tournament });
    expect(await before.json()).toMatchObject({ knockout_count: 1, drawn_count: 0, available_draws: 1 });

    const requestId = randomUUID();
    const first = await rpc('club_mystery_draw', other, { p_tournament_id: tournament, p_request_id: requestId });
    expect(first.status).toBe(200);
    const drawn = await first.json() as { denomination: number; result_id: string };
    expect(drawn.denomination).toBeGreaterThan(0);

    const again = await rpc('club_mystery_draw', other, { p_tournament_id: tournament, p_request_id: requestId });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ result_id: drawn.result_id, denomination: drawn.denomination });
    expect(localSql(`select count(*) from public.mystery_results where tournament_id='${tournament}' and status='active';`)).toBe('1');

    const exhausted = await rpc('club_mystery_draw', other, { p_tournament_id: tournament, p_request_id: randomUUID() });
    expect(exhausted.status).toBeGreaterThanOrEqual(400);

    const stolen = await rpc('club_mystery_admin_draw', player, {
      p_tournament_id: tournament, p_participant_id: `${tournament}:p1`, p_request_id: randomUUID(),
    });
    expect(stolen.status).toBeGreaterThanOrEqual(400);

    const playerState = await rpc('club_mystery_player_state', other, { p_tournament_id: tournament });
    const body = await playerState.json() as {
      denominations: number[];
      denomination_totals: { denomination: number; total: number }[];
      results: unknown[];
      drawn_count: number;
      knockout_count: number;
    };
    expect(body.results).toHaveLength(1);
    expect(body).toMatchObject({ drawn_count: 1, knockout_count: 1 });
    expect(body.denomination_totals.reduce((sum, row) => sum + row.total, 0)).toBe(3);
    expect(JSON.stringify(body.denomination_totals)).not.toContain('remaining');
  });

  it('cancels an active result by returning the same envelope and the attempt', async () => {
    const resultId = localSql(`select id from public.mystery_results where tournament_id='${tournament}' and status='active' limit 1;`);
    const envelopeId = localSql(`select envelope_id from public.mystery_results where id='${resultId}';`);
    const denomination = localSql(`select denomination from public.mystery_results where id='${resultId}';`);
    const totalsBefore = localSql(`select denomination, count(*) from public.mystery_envelopes where tournament_id='${tournament}' group by denomination order by denomination;`);
    const cancelled = await rpc('club_mystery_cancel', admin, {
      p_result_id: resultId, p_reason: 'Ошибка кассы', p_request_id: randomUUID(),
    });
    expect(cancelled.status, await cancelled.clone().text()).toBe(200);
    expect(localSql(`select status from public.mystery_envelopes where id='${envelopeId}';`)).toBe('available');
    expect(localSql(`select denomination from public.mystery_envelopes where id='${envelopeId}';`)).toBe(denomination);
    expect(localSql(`select denomination, count(*) from public.mystery_envelopes where tournament_id='${tournament}' group by denomination order by denomination;`)).toBe(totalsBefore);
    const after = await rpc('club_mystery_player_state', other, { p_tournament_id: tournament });
    expect(await after.json()).toMatchObject({ drawn_count: 0, knockout_count: 1, available_draws: 1 });
    const repeat = await rpc('club_mystery_cancel', admin, {
      p_result_id: resultId, p_reason: 'Ошибка кассы', p_request_id: randomUUID(),
    });
    expect(repeat.status).toBeGreaterThanOrEqual(400);
    expect(localSql(`select status from public.mystery_envelopes where id='${envelopeId}';`)).toBe('available');
  });

  it('does not add a fixed knockout bonus when a Mystery tournament closes', async () => {
    localSql(`update public.participants set place=null where tournament_id='${tournament}';`);
    const closed = await rpc('club_close_tournament', admin, {
      p_request_id: randomUUID(),
      p_tournament_id: tournament,
      p_results: [
        { id: `${tournament}:p1`, place: 1, knockouts: 4 },
        { id: `${tournament}:p2`, place: 2, knockouts: 3 },
      ],
    });
    expect(closed.status).toBe(200);
    expect(localSql(`select knockouts from public.participants where id='${tournament}:p1';`)).toBe('4');
    const mysteryPoints = Number(localSql(`select coalesce(sum(denomination),0) from public.mystery_results where participant_id='${tournament}:p1' and status='active';`));
    const rating = Number(localSql(`select rating from public.participants where id='${tournament}:p1';`));
    const guarantee = Number(localSql(`select guarantee from public.tournaments where id='${tournament}';`));
    const placeOnly = Number(localSql(`select club_private.tournament_place_points(1,2,${guarantee});`));
    expect(rating).toBe(placeOnly + mysteryPoints);
    expect(localSql(`select count(*) from public.mystery_attempts where tournament_id='${tournament}' and kind='winner';`)).toBe('0');
  });

  it('keeps a drawn envelope final and deletes Mystery data on format change', async () => {
    const open = id('open');
    localSql(`insert into public.tournaments(id,title,start_date,total_seats,guarantee,event_format,is_bounty)
      values ('${open}','MYSTERY OPEN',current_date,9,1000,'mystery',false);
      insert into public.participants(id,tournament_id,user_id,nickname,arrived,knockouts) values
        ('${open}:p1','${open}','${id('p1')}','Player one',true,1),
        ('${open}:p2','${open}','${id('p2')}','Player two',true,1);
      insert into public.transactions(id,tournament_id,user_id,type,amount,status) values
        ('${id('open-buy1')}','${open}','${id('p1')}','buy-in',1000,'paid'),
        ('${id('open-buy2')}','${open}','${id('p2')}','buy-in',1000,'paid');`);
    expect((await rpc('club_mystery_close_registration', admin, { p_tournament_id: open, p_confirm: true })).status).toBe(200);
    expect((await rpc('club_mystery_set_redraw', admin, { p_tournament_id: open, p_denomination: 100, p_allowed: true })).status).toBeGreaterThanOrEqual(400);
    expect((await rpc('club_mystery_set_drawing', admin, { p_tournament_id: open, p_enabled: true })).status).toBe(200);

    const [left, right] = await Promise.all([
      rpc('club_mystery_draw', player, { p_tournament_id: open, p_request_id: randomUUID() }),
      rpc('club_mystery_draw', other, { p_tournament_id: open, p_request_id: randomUUID() }),
    ]);
    expect(left.status).toBe(200);
    expect(right.status).toBe(200);
    expect(localSql(`select count(distinct envelope_id) from public.mystery_results where tournament_id='${open}' and status='active';`)).toBe('2');

    const drawn = await left.json() as { result_id: string; denomination: number };
    expect(drawn.result_id).toBeTruthy();
    expect((await rpc('club_mystery_redraw', player, {
      p_tournament_id: open, p_result_id: drawn.result_id, p_request_id: randomUUID(),
    })).status).toBeGreaterThanOrEqual(400);
    expect((await rpc('club_mystery_admin_redraw', admin, {
      p_tournament_id: open, p_result_id: drawn.result_id, p_request_id: randomUUID(),
    })).status).toBeGreaterThanOrEqual(400);
    expect(localSql(`select status from public.mystery_results where id='${drawn.result_id}';`)).toBe('active');

    const changed = await rpc('club_update_tournament', admin, {
      p_request_id: randomUUID(),
      p_tournament_id: open,
      p_changes: { event_format: 'regular', is_bounty: false },
    });
    expect(changed.status).toBe(200);
    expect(localSql(`select count(*) from public.mystery_results where tournament_id='${open}';`)).toBe('0');
    expect(localSql(`select count(*) from public.mystery_envelopes where tournament_id='${open}';`)).toBe('0');
    expect(localSql(`select count(*) from public.transactions where tournament_id='${open}';`)).toBe('2');

    expect((await rpc('club_update_tournament', admin, {
      p_request_id: randomUUID(),
      p_tournament_id: open,
      p_changes: { event_format: 'mystery', is_bounty: false },
    })).status).toBe(200);
    localSql(`update public.participants set knockouts=0 where tournament_id='${open}';`);
    expect((await rpc('club_mystery_close_registration', admin, { p_tournament_id: open, p_confirm: true })).status).toBe(200);
    expect((await rpc('club_mystery_set_drawing', admin, { p_tournament_id: open, p_enabled: true })).status).toBe(200);
    const reused = await rpc('club_mystery_draw', player, { p_tournament_id: open, p_request_id: randomUUID() });
    expect(reused.status).toBeGreaterThanOrEqual(400);
  });

  it('still awards 100 per knockout in a normal bounty tournament', async () => {
    const closed = await rpc('club_close_tournament', admin, {
      p_request_id: randomUUID(),
      p_tournament_id: knockout,
      p_results: [
        { id: `${knockout}:p1`, place: 1, knockouts: 2 },
        { id: `${knockout}:p2`, place: 2, knockouts: 0 },
      ],
    });
    expect(closed.status).toBe(200);
    const guarantee = Number(localSql(`select guarantee from public.tournaments where id='${knockout}';`));
    const placeOnly = Number(localSql(`select club_private.tournament_place_points(1,2,${guarantee});`));
    expect(Number(localSql(`select rating from public.participants where id='${knockout}:p1';`))).toBe(placeOnly + 200);
  });
});
