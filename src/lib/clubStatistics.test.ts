import { describe, expect, it } from 'vitest';
import {
  collectTopFinalists,
  computeClubLeaders,
  computeClubStatistics,
  tournamentWasPlayed,
} from './clubStatistics';
import { formatAvgRebuys } from './playerAnalytics';
import type { Participant, Tournament } from '../types/tournament';
import type { Transaction } from '../types/finance';

function player(id: string, patch: Partial<Participant> = {}): Participant {
  return { id, userId: id, nickname: id, rating: 0, arrived: true, ...patch };
}

function event(
  id: string,
  participants: Participant[],
  patch: Partial<Tournament> = {},
): Tournament {
  return {
    id,
    title: id,
    imageUrl: '',
    address: '',
    startDate: '2026-09-01',
    startTime: '19:00',
    totalSeats: 27,
    guarantee: 10_000,
    about: '',
    features: [],
    participants,
    lateRegUntil: '',
    blindStructure: '',
    stackSize: 30_000,
    levelDuration: '20 мин',
    isClosed: true,
    ...patch,
  };
}

function tx(
  id: string,
  patch: Partial<Transaction> = {},
): Transaction {
  return {
    id,
    date: '2026-09-01T12:00:00Z',
    userId: 'hero',
    tournamentId: 'night',
    type: 'buy-in',
    amount: 1000,
    status: 'paid',
    comment: '',
    isDealer: false,
    dealerHours: 0,
    ...patch,
  };
}

const club = [
  { id: 'hero', nickname: 'Hero' },
  { id: 'rival', nickname: 'Rival' },
];

describe('club Statistic formulas', () => {
  it('counts attendance from club check-ins, not signup no-shows', () => {
    const tournament = event('night', [
      player('hero'),
      player('ghost', { arrived: false, place: undefined }),
      player('guest-ivan', { id: 'guest-ivan', userId: null, arrived: true }),
    ]);
    const stats = computeClubStatistics([tournament], [], club);
    expect(stats.averageAttendance).toBe(1);
    expect(stats.seatedCount).toBe(1);
    expect(stats.topAttendance).toEqual([{ id: 'hero', nickname: 'Hero', value: 1 }]);
  });

  it('averages the paid charge, not unpaid rows mixed into the denominator', () => {
    const tournament = event('night', [player('hero')]);
    const stats = computeClubStatistics(
      [tournament],
      [tx('paid'), tx('debt', { id: 'debt', status: 'unpaid', amount: 3000, type: 'rebuy' })],
      club,
    );
    expect(stats.averageCheck).toBe(1000);
    expect(stats.biggestCheck.amount).toBe(1000);
    expect(stats.debtorPercent).toBe(75);
  });

  it('counts a 10th-place bubble of a 23-player field as a finalist', () => {
    const participants = Array.from({ length: 23 }, (_, index) =>
      player(`p${index + 1}`, { place: index + 1 }),
    );
    participants[9] = player('hero', { place: 10 });
    const tournament = event('deep', participants);
    const names = new Map(club.map((row) => [row.id, row.nickname]));
    const known = new Set(club.map((row) => row.id));
    expect(collectTopFinalists([tournament], known, names)).toEqual([
      { id: 'hero', nickname: 'Hero', value: 1 },
    ]);
  });

  it('does not dilute averages with events nobody has checked in to yet', () => {
    const played = event('night', [player('hero'), player('rival')], { startDate: '2026-09-01' });
    const upcoming = event('later', [player('hero', { arrived: false })], {
      startDate: '2026-09-04',
      isClosed: false,
    });
    expect(tournamentWasPlayed(played)).toBe(true);
    expect(tournamentWasPlayed(upcoming)).toBe(false);
    const stillOpen = event('tonight', [player('hero')], { startDate: '2026-09-02', isClosed: false });
    expect(tournamentWasPlayed(stillOpen)).toBe(false);

    const stats = computeClubStatistics(
      [played, upcoming, stillOpen, event('empty', [], { startDate: '2026-09-05', isClosed: false })],
      [],
      club,
      'all',
      new Date('2026-09-02T12:00:00'),
    );
    expect(stats.tournamentCount).toBe(1);
    expect(stats.averageAttendance).toBe(2);
    expect(stats.attendanceChart.map((row) => row.id)).toEqual(['night']);
  });

  it('draws days after today empty on the week chart and keeps played days', () => {
    const played = event('night', [player('hero'), player('rival')], { startDate: '2026-09-01' });
    const stats = computeClubStatistics(
      [played],
      [],
      club,
      'week',
      new Date('2026-09-02T12:00:00'),
    );
    const byDay = new Map(stats.attendanceChart.map((row) => [row.id, row]));
    expect(byDay.get('2026-09-01')?.players).toBe(2);
    expect(byDay.get('2026-09-01')?.future).toBe(false);
    expect(byDay.get('2026-09-02')?.future).toBe(false);
    expect(byDay.get('2026-09-03')?.future).toBe(true);
    expect(stats.attendanceChart).toHaveLength(7);
  });

  it('reports the seats it could not count instead of hiding them', () => {
    const tournament = event('night', [
      player('hero'),
      player('t-night:guest-ivan', { id: 't-night:guest-ivan', userId: null, nickname: 'Иван' }),
      player('t-night:guest-olga', { id: 't-night:guest-olga', userId: null, nickname: 'Ольга', arrived: false, place: 3 }),
    ]);
    const stats = computeClubStatistics([tournament], [], club);
    expect(stats.seatedCount).toBe(1);
    expect(stats.skippedSeats).toBe(2);
    expect(stats.unboundNicks).toBe(2);
  });
});

describe('top-3 lists', () => {
  const rows = [
    event('a', [player('hero'), player('rival')], { startDate: '2026-09-01' }),
    event('b', [player('hero'), player('rival')], { startDate: '2026-08-15' }),
    event('later', [player('hero', { arrived: false })], { startDate: '2026-12-01', isClosed: false }),
  ];

  it('breaks ties by the rating of the same period, not by the alphabet', () => {
    const byAlphabet = computeClubLeaders(rows, club).attendance.map((row) => row.id);
    expect(byAlphabet).toEqual(['hero', 'rival']);
    const byRating = computeClubLeaders(rows, club, new Map([['rival', 900], ['hero', 100]]))
      .attendance.map((row) => row.id);
    expect(byRating).toEqual(['rival', 'hero']);
  });

  it('ignores events that have not been played', () => {
    const leaders = computeClubLeaders([rows[2]!], club);
    expect(leaders.attendance).toEqual([]);
    expect(leaders.finalists).toEqual([]);
    expect(leaders.bounty).toEqual([]);
  });
});

describe('lists behind the numbers', () => {
  const plain = (text: string) => text.replace(/\s/g, ' ');
  const tournament = event('night', [
    player('hero'),
    player('rival'),
    player('t-night:guest-ivan', { id: 't-night:guest-ivan', userId: null, nickname: 'Иван' }),
  ]);
  const ledger = [
    tx('paid-hero', { amount: 1000 }),
    tx('paid-rival', { userId: 'rival', type: 'rebuy', amount: 2000 }),
    tx('debt-hero', { status: 'unpaid', type: 'addon', amount: 1000 }),
    tx('ticket-rival', { userId: 'rival', type: 'rebuy', amount: 0 }),
    tx('void', { amount: 5000, voidedAt: '2026-09-02T00:00:00Z' }),
  ];
  const stats = computeClubStatistics([tournament], ledger, club);

  it('the average check list is exactly the paid charges it divides', () => {
    const list = stats.details.checks;
    expect(list.rows.map((row) => row.id).sort()).toEqual(['paid-hero', 'paid-rival']);
    expect(plain(list.summary)).toBe('3 000 ₽ ÷ 2 оплат = 1 500 ₽');
    expect(list.rows.find((row) => row.id === 'paid-rival')?.title).toBe('Rival · Ребай');
  });

  it('the debt list is the unpaid money, with the share spelled out', () => {
    expect(stats.details.debt.rows.map((row) => row.id)).toEqual(['debt-hero']);
    expect(plain(stats.details.debt.summary)).toBe('1 000 ₽ не оплачено ÷ 4 000 ₽ всех начислений = 25%');
  });

  it('rebuys and addons list their charges and show a ticket as free', () => {
    expect(stats.details.rebuys.rows.map((row) => plain(row.value)).sort()).toEqual(
      ['2 000 ₽', 'бесплатно'].sort(),
    );
    expect(stats.details.addons.rows.map((row) => row.id)).toEqual(['debt-hero']);
    expect(stats.details.addons.rows[0]?.note).toContain('не оплачено');
    expect(plain(stats.details.rebuys.summary)).toBe('2 ребаев ÷ 2 входов = 100%');
    expect(stats.revenue).toBe(3000);
    expect(stats.averageRevenue).toBe(3000);
    expect(plain(stats.details.revenue.summary)).toBe('3 000 ₽ ÷ 1 турнир = 3 000 ₽');
    expect(formatAvgRebuys(2 / 2, 2)).toBe('100%');
    expect(formatAvgRebuys(1 / 4, 4)).toBe('25%');
    expect(formatAvgRebuys(0, 0)).toBe('0%');
  });

  it('counts each person once across the selected tournaments', () => {
    const again = event('later', [player('hero'), player('rival')], { startDate: '2026-09-08' });
    const stats = computeClubStatistics([tournament, again], ledger, club);
    expect(stats.uniqueVisitors).toBe(3);
    expect(stats.details.visitors.rows.map((row) => row.title).sort()).toEqual(['Hero', 'Rival', 'Иван']);
    expect(stats.details.visitors.rows.find((row) => row.title === 'Hero')?.value).toBe('2 раза');
    expect(plain(stats.details.visitors.summary)).toBe('3 уникальных за период · 5 входов');
  });

  it('the attendance list counts club seats per tournament and mentions the skipped nick', () => {
    const [row] = stats.details.attendance.rows;
    expect(row?.title).toBe('night');
    expect(row?.value).toBe('2 чел.');
    expect(row?.note).toBe('+1 без аккаунта, не считаются');
    expect(plain(stats.details.attendance.summary)).toBe('2 клубных мест ÷ 1 турнир = 2,0');
  });

  it('the biggest check list is the per-player, per-tournament sums, largest first', () => {
    expect(stats.details.biggest.rows.map((row) => row.title)).toEqual(['Rival', 'Hero']);
  });

  it('an empty sample gives empty lists with a reason', () => {
    const none = computeClubStatistics([], [], club);
    expect(none.details.checks.rows).toEqual([]);
    expect(none.details.checks.empty).toMatch(/Нет оплат/);
  });

  it('averages played length from cashier clocks', () => {
    const short = event('short', [player('hero')], {
      startDate: '2026-09-01',
      playedStart: '19:00',
      playedEnd: '23:00',
    });
    const long = event('long', [player('hero')], {
      startDate: '2026-09-02',
      playedStart: '19:00',
      playedEnd: '01:00',
    });
    const noClock = event('blank', [player('hero')], { startDate: '2026-09-03' });
    const stats = computeClubStatistics([short, long, noClock], [], club);
    expect(stats.durationSampleCount).toBe(2);
    expect(stats.averageDurationMinutes).toBe(5 * 60);
    expect(stats.details.duration.rows.map((row) => row.value)).toEqual(['6 ч', '4 ч']);
    expect(plain(stats.details.duration.summary)).toBe('10 ч ÷ 2 турнира = 5 ч');
  });

  it('can return the whole ranking instead of three', () => {
    const many = event(
      'big',
      Array.from({ length: 6 }, (_, i) => player(`p${i}`)),
    );
    const users = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, nickname: `P${i}` }));
    expect(computeClubLeaders([many], users).attendance).toHaveLength(3);
    expect(computeClubLeaders([many], users, undefined, Number.POSITIVE_INFINITY).attendance).toHaveLength(6);
  });
});

