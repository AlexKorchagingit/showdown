import type { Participant } from '../types/tournament';
import { eventFormatOf, type FormatSource } from './eventFormat';
import { isArrivedPlayer } from './tournamentArrival';

/**
 * Two bosses for every full table of nine arrived players.
 * With fewer than nine arrivals there are still two bosses.
 */
export function bossQuota(arrivedCount: number): number {
  const n = Math.max(0, Math.trunc(arrivedCount));
  if (n <= 0) return 0;
  return Math.max(2, Math.floor(n / 9) * 2);
}

export function isBossEvent(tournament: FormatSource | null | undefined): boolean {
  return eventFormatOf(tournament) === 'boss';
}

export function bossPlayers(participants: readonly Participant[]): Participant[] {
  return participants.filter((player) => player.isBoss === true);
}

/**
 * Fill empty boss seats up to the quota.
 * Current bosses stay; only non-boss arrivals are drawn for open slots.
 */
export function assignRandomBosses(
  participants: readonly Participant[],
  random: () => number = Math.random,
): Participant[] {
  const arrived = participants.filter(isArrivedPlayer);
  const quota = bossQuota(arrived.length);
  const currentBossIds = new Set(
    participants.filter((player) => player.isBoss === true).map((player) => player.id),
  );
  const openSlots = Math.max(0, quota - currentBossIds.size);
  if (openSlots <= 0) return [...participants];

  const pool = arrived.filter((player) => !currentBossIds.has(player.id));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const swap = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = swap;
  }
  const added = new Set(pool.slice(0, openSlots).map((player) => player.id));
  if (added.size === 0) return [...participants];
  return participants.map((player) =>
    added.has(player.id) ? { ...player, isBoss: true } : player,
  );
}

/** Drop one boss; other flags stay. */
export function clearBossFlag(
  participants: readonly Participant[],
  playerId: string,
): Participant[] {
  return participants.map((player) =>
    player.id === playerId && player.isBoss === true
      ? { ...player, isBoss: false }
      : player,
  );
}

export type ToggleBossResult =
  | { ok: true; participants: Participant[] }
  | { ok: false; reason: 'missing' | 'not-arrived' | 'quota-full' };

/**
 * Manual pick: turn a seat into a boss or clear it.
 * New bosses must have arrived, and the quota must still have an open slot.
 */
export function toggleBossFlag(
  participants: readonly Participant[],
  playerId: string,
): ToggleBossResult {
  const target = participants.find((player) => player.id === playerId);
  if (!target) return { ok: false, reason: 'missing' };
  if (target.isBoss === true) {
    return { ok: true, participants: clearBossFlag(participants, playerId) };
  }
  if (!isArrivedPlayer(target)) return { ok: false, reason: 'not-arrived' };
  const arrived = participants.filter(isArrivedPlayer).length;
  const quota = bossQuota(arrived);
  const current = bossPlayers(participants).length;
  if (current >= quota) return { ok: false, reason: 'quota-full' };
  return {
    ok: true,
    participants: participants.map((player) =>
      player.id === playerId ? { ...player, isBoss: true } : player,
    ),
  };
}
