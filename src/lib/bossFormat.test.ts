import { describe, expect, it } from 'vitest';
import {
  assignRandomBosses,
  bossQuota,
  clearBossFlag,
  isBossEvent,
} from './bossFormat';
import type { Participant } from '../types/tournament';

function seat(id: string, arrived = true): Participant {
  return { id, nickname: id, rating: 0, arrived };
}

describe('boss format', () => {
  it('counts one boss for every nine arrivals, and one below nine', () => {
    expect(bossQuota(0)).toBe(0);
    expect(bossQuota(1)).toBe(1);
    expect(bossQuota(8)).toBe(1);
    expect(bossQuota(9)).toBe(1);
    expect(bossQuota(17)).toBe(1);
    expect(bossQuota(18)).toBe(2);
    expect(bossQuota(27)).toBe(3);
  });

  it('reads the saved boss format', () => {
    expect(isBossEvent({ eventFormat: 'boss' })).toBe(true);
    expect(isBossEvent({ title: 'BOSS NIGHT' })).toBe(true);
    expect(isBossEvent({ title: 'BOSS BOUNTY' })).toBe(true);
    expect(isBossEvent({ title: 'CHILL OUT' })).toBe(false);
  });

  it('picks a fresh random boss set from arrived players', () => {
    const field = Array.from({ length: 20 }, (_, index) => seat(`p${index}`));
    field[0] = { ...field[0]!, arrived: false };
    let cursor = 0;
    const sequence = [0.9, 0.1, 0.5, 0.2, 0.8, 0.3, 0.7, 0.4, 0.6, 0.15, 0.55, 0.25];
    const random = () => sequence[cursor++] ?? 0.5;
    const next = assignRandomBosses(field, random);
    const bosses = next.filter((player) => player.isBoss);
    expect(bosses).toHaveLength(2);
    expect(bosses.every((player) => player.arrived === true)).toBe(true);
    expect(next.find((player) => player.id === 'p0')?.isBoss).toBeFalsy();
  });

  it('clears a single boss without touching the rest', () => {
    const field = [
      { ...seat('a'), isBoss: true },
      { ...seat('b'), isBoss: true },
      seat('c'),
    ];
    const next = clearBossFlag(field, 'a');
    expect(next.find((player) => player.id === 'a')?.isBoss).toBe(false);
    expect(next.find((player) => player.id === 'b')?.isBoss).toBe(true);
  });
});
