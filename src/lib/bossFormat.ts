import type { Participant } from '../types/tournament';
import { eventFormatOf, type FormatSource } from './eventFormat';
import { isArrivedPlayer } from './tournamentArrival';

/**
 * One boss for every full table of nine arrived players.
 * With fewer than nine arrivals there is still one boss.
 */
export function bossQuota(arrivedCount: number): number {
  const n = Math.max(0, Math.trunc(arrivedCount));
  if (n <= 0) return 0;
  return Math.max(1, Math.floor(n / 9));
}

export function isBossEvent(tournament: FormatSource | null | undefined): boolean {
  return eventFormatOf(tournament) === 'boss';
}

export function bossPlayers(participants: readonly Participant[]): Participant[] {
  return participants.filter((player) => player.isBoss === true);
}

/**
 * Pick a fresh random boss set of size `quota` from arrived seats.
 * Returns a new participant list with `isBoss` flags rewritten.
 */
export function assignRandomBosses(
  participants: readonly Participant[],
  random: () => number = Math.random,
): Participant[] {
  const arrived = participants.filter(isArrivedPlayer);
  const quota = bossQuota(arrived.length);
  if (quota <= 0) {
    return participants.map((player) =>
      player.isBoss === true ? { ...player, isBoss: false } : player,
    );
  }

  const pool = [...arrived];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const swap = pool[i]!;
    pool[i] = pool[j]!;
    pool[j] = swap;
  }
  const chosen = new Set(pool.slice(0, quota).map((player) => player.id));
  return participants.map((player) => {
    const next = chosen.has(player.id);
    if ((player.isBoss === true) === next) return player;
    return { ...player, isBoss: next };
  });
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
