import { describe, expect, it } from 'vitest';
import {
  assignRandomBosses,
  bossQuota,
  clearBossFlag,
  isBossEvent,
  toggleBossFlag,
} from './bossFormat';
import type { Participant } from '../types/tournament';

function seat(id: string, arrived = true): Participant {
  return { id, nickname: id, rating: 0, arrived };
}

describe('boss format', () => {
  it('counts two bosses for every nine arrivals, and two below nine', () => {
    expect(bossQuota(0)).toBe(0);
    expect(bossQuota(1)).toBe(2);
    expect(bossQuota(8)).toBe(2);
    expect(bossQuota(9)).toBe(2);
    expect(bossQuota(17)).toBe(2);
    expect(bossQuota(18)).toBe(4);
    expect(bossQuota(27)).toBe(6);
  });

  it('reads the saved boss format', () => {
    expect(isBossEvent({ eventFormat: 'boss' })).toBe(true);
    expect(isBossEvent({ title: 'BOSS NIGHT' })).toBe(true);
    expect(isBossEvent({ title: 'BOSS BOUNTY' })).toBe(true);
    expect(isBossEvent({ title: 'CHILL OUT' })).toBe(false);
  });

  it('fills empty boss seats without reshuffling current bosses', () => {
    const field = Array.from({ length: 20 }, (_, index) => seat(`p${index}`));
    field[1] = { ...field[1]!, isBoss: true };
    let cursor = 0;
    const sequence = [0.05, 0.9, 0.4, 0.2, 0.7];
    const random = () => sequence[cursor++] ?? 0.5;
    const next = assignRandomBosses(field, random);
    const bosses = next.filter((player) => player.isBoss);
    expect(bosses).toHaveLength(4);
    expect(next.find((player) => player.id === 'p1')?.isBoss).toBe(true);
    expect(bosses.every((player) => player.arrived === true)).toBe(true);
  });

  it('leaves the list unchanged when boss seats are already full', () => {
    const field = [
      { ...seat('a'), isBoss: true },
      { ...seat('b'), isBoss: true },
      ...Array.from({ length: 7 }, (_, index) => seat(`p${index}`)),
    ];
    const next = assignRandomBosses(field, () => 0.1);
    expect(next.filter((player) => player.isBoss).map((player) => player.id)).toEqual(['a', 'b']);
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

  it('toggles a boss on and off by hand within the quota', () => {
    const field = [seat('a'), seat('b'), seat('c')];
    const on = toggleBossFlag(field, 'a');
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    expect(on.participants.find((player) => player.id === 'a')?.isBoss).toBe(true);

    const off = toggleBossFlag(on.participants, 'a');
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(off.participants.find((player) => player.id === 'a')?.isBoss).toBe(false);

    const full = [
      { ...seat('a'), isBoss: true },
      { ...seat('b'), isBoss: true },
      seat('c'),
    ];
    expect(toggleBossFlag(full, 'c')).toEqual({ ok: false, reason: 'quota-full' });
    expect(toggleBossFlag([seat('x', false)], 'x')).toEqual({ ok: false, reason: 'not-arrived' });
  });
});
