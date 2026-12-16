import { describe, expect, it } from 'vitest';
import type { BlindStructure } from '../data/blindStructures';
import {
  emptyTimerSnapshot,
  freezeTimerSnapshot,
  parseTimerSnapshot,
  shouldApplyRemoteTimer,
  structureWithLiveLevels,
  timerPatchForSavedStructure,
  timerPatchForStructure,
} from './timerSession';

function sampleStructure(levels: BlindStructure['levels']): BlindStructure {
  return {
    id: 'bs-test',
    name: 'Test',
    levelDuration: 20,
    guarantee: 0,
    payouts: [],
    levels,
  };
}

function playing(level: number, minutes = 20): BlindStructure['levels'][number] {
  return {
    level,
    smallBlind: 100 * level,
    bigBlind: 200 * level,
    ante: 200 * level,
    durationMinutes: minutes,
  };
}

describe('timerPatchForStructure', () => {
  it('shifts the clock forward when a level is inserted before the current rung', () => {
    const structure = sampleStructure([playing(1), playing(2), playing(3), playing(4)]);
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 2,
      secondsLeft: 500,
      isRunning: false,
      levelDurations: [1200, 1200, 1200],
    });
    const patch = timerPatchForStructure(snapshot, structure, { insertedAt: 1 });
    expect(patch?.levelIndex).toBe(3);
    expect(patch?.secondsLeft).toBe(500);
    expect(patch?.levelDurations).toHaveLength(4);
  });

  it('stays on the same rung when inserting after the current level', () => {
    const structure = sampleStructure([playing(1), playing(2), playing(3)]);
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 1,
      secondsLeft: 800,
      isRunning: false,
      levelDurations: [1200, 1200],
    });
    const patch = timerPatchForStructure(snapshot, structure, { insertedAt: 1 });
    expect(patch?.levelIndex).toBe(1);
    expect(patch?.secondsLeft).toBe(800);
  });

  it('caps remaining time when the current level gets shorter', () => {
    const structure = sampleStructure([playing(1, 10), playing(2)]);
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 0,
      secondsLeft: 1100,
      isRunning: true,
      levelDurations: [1200, 1200],
    });
    const patch = timerPatchForStructure(snapshot, structure);
    expect(patch?.secondsLeft).toBe(600);
    expect(patch?.levelDurations?.[0]).toBe(600);
  });

  it('copies the live ladder when only blinds change', () => {
    const structure = sampleStructure([playing(1), playing(2)]);
    structure.levels[0] = { ...structure.levels[0], smallBlind: 150, bigBlind: 300, ante: 300 };
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 0,
      secondsLeft: 900,
      isRunning: false,
      levelDurations: [1200, 1200],
    });
    const patch = timerPatchForStructure(snapshot, structure);
    expect(patch).not.toBeNull();
    expect(patch?.levelIndex).toBe(0);
    expect(patch?.secondsLeft).toBe(900);
    expect(patch?.levelDurations).toEqual([1200, 1200]);
    expect(patch?.levels?.[0]).toMatchObject({ smallBlind: 150, bigBlind: 300, ante: 300 });
  });

  it('does nothing when the live ladder is already on the snapshot', () => {
    const structure = sampleStructure([playing(1), playing(2)]);
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 0,
      secondsLeft: 900,
      isRunning: false,
      levelDurations: [1200, 1200],
      levels: structure.levels,
    });
    expect(timerPatchForStructure(snapshot, structure)).toBeNull();
  });
});

describe('timerPatchForSavedStructure', () => {
  it('pushes the saved ladder onto the bound live clock', () => {
    const structure = sampleStructure([playing(1), playing(2)]);
    structure.levels[0] = { ...structure.levels[0], smallBlind: 150, bigBlind: 300, ante: 300 };
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 1,
      secondsLeft: 700,
      isRunning: false,
      levelDurations: [1200, 1200],
    });
    const patch = timerPatchForSavedStructure(snapshot, structure);
    expect(patch).not.toBeNull();
    expect(patch?.levelIndex).toBe(1);
    expect(patch?.secondsLeft).toBe(700);
    expect(patch?.levels?.[0]).toMatchObject({ smallBlind: 150, bigBlind: 300, ante: 300 });
  });

  it('leaves the timer alone when a different catalog row is saved', () => {
    const structure = sampleStructure([playing(1), playing(2)]);
    structure.id = 'bs-other';
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 0,
      secondsLeft: 900,
      isRunning: true,
      levelDurations: [1200, 1200],
      levels: [playing(1), playing(2)],
    });
    expect(timerPatchForSavedStructure(snapshot, structure)).toBeNull();
  });

  it('does not rewrite a timer that already has the saved ladder', () => {
    const structure = sampleStructure([playing(1), playing(2)]);
    const snapshot = freezeTimerSnapshot(emptyTimerSnapshot(), {
      structureId: 'bs-test',
      levelIndex: 0,
      secondsLeft: 900,
      isRunning: false,
      levelDurations: [1200, 1200],
      levels: structure.levels,
    });
    expect(timerPatchForSavedStructure(snapshot, structure)).toBeNull();
  });
});

describe('structureWithLiveLevels', () => {
  it('overlays the snapshot ladder onto the matching catalog row', () => {
    const catalog = sampleStructure([playing(1), playing(2)]);
    const live = sampleStructure([
      { ...playing(1), smallBlind: 250, bigBlind: 500, ante: 500 },
      playing(2),
    ]);
    const overlay = structureWithLiveLevels(catalog, {
      structureId: 'bs-test',
      levels: live.levels,
    });
    expect(overlay?.levels[0]?.smallBlind).toBe(250);
    expect(catalog.levels[0]?.smallBlind).toBe(100);
  });

  it('leaves a different catalog row untouched', () => {
    const catalog = sampleStructure([playing(1)]);
    catalog.id = 'bs-other';
    const overlay = structureWithLiveLevels(catalog, {
      structureId: 'bs-test',
      levels: [{ ...playing(1), smallBlind: 250, bigBlind: 500, ante: 500 }],
    });
    expect(overlay?.levels[0]?.smallBlind).toBe(100);
  });
});

describe('shouldApplyRemoteTimer', () => {
  const local = freezeTimerSnapshot(emptyTimerSnapshot(), {
    levelIndex: 2,
    secondsLeft: 400,
    isRunning: true,
    levelDurations: [600, 600, 600],
  }, 1_000);

  it('follows a newer shared clock even when this phone has a higher revision', () => {
    const remote = {
      ...local,
      writeId: 'laptop',
      revision: local.revision - 1,
      updatedAt: local.updatedAt + 5_000,
      levelIndex: 6,
    };
    expect(shouldApplyRemoteTimer(local, remote)).toBe(true);
  });

  it('keeps an unsaved local edit that is newer than the server row', () => {
    const remote = {
      ...local,
      writeId: 'server',
      revision: local.revision - 1,
      updatedAt: local.updatedAt - 5_000,
      levelIndex: 0,
    };
    expect(shouldApplyRemoteTimer(local, remote)).toBe(false);
  });

  it('accepts a higher revision from the other screen', () => {
    const remote = {
      ...local,
      writeId: 'laptop',
      revision: local.revision + 1,
      updatedAt: local.updatedAt - 1,
      levelIndex: 4,
    };
    expect(shouldApplyRemoteTimer(local, remote)).toBe(true);
    expect(shouldApplyRemoteTimer(local, { ...remote, writeId: local.writeId })).toBe(false);
  });
});

describe('parseTimerSnapshot', () => {
  it('keeps an optional live ladder and still parses snapshots without one', () => {
    const without = parseTimerSnapshot({
      ...emptyTimerSnapshot(),
      writeId: 'plain',
      anchorAt: '2026-09-26T12:00:00.000Z',
    });
    expect(without?.levels).toBeUndefined();
    const withLevels = parseTimerSnapshot({
      ...emptyTimerSnapshot(),
      writeId: 'ladder',
      anchorAt: '2026-09-26T12:00:00.000Z',
      levels: [playing(1), playing(2)],
    });
    expect(withLevels?.levels).toHaveLength(2);
    expect(withLevels?.levels?.[0]).toMatchObject({ smallBlind: 100, bigBlind: 200, ante: 200 });
  });

  it('keeps the hand of the day and drops a broken one', () => {
    const base = { ...emptyTimerSnapshot(), writeId: 'hand', anchorAt: '2026-10-16T12:00:00.000Z' };
    expect(parseTimerSnapshot(base)?.handOfDay).toBeUndefined();
    expect(parseTimerSnapshot({ ...base, handOfDay: { on: true, cards: ['As', 'Kh'] } })?.handOfDay).toEqual({
      on: true,
      cards: ['As', 'Kh'],
    });
    expect(parseTimerSnapshot({ ...base, handOfDay: { on: true, cards: ['As', 'As', 'zz'] } })?.handOfDay).toEqual({
      on: true,
      cards: ['As'],
    });
    expect(parseTimerSnapshot({ ...base, handOfDay: 'nope' })?.handOfDay).toBeUndefined();
  });

  it('carries the hand of the day through a clock freeze', () => {
    const base = parseTimerSnapshot({
      ...emptyTimerSnapshot(),
      writeId: 'hand',
      anchorAt: '2026-10-16T12:00:00.000Z',
      handOfDay: { on: true, cards: ['As', 'Kh'] },
    })!;
    const frozen = freezeTimerSnapshot(base, { secondsLeft: 100 });
    expect(frozen.handOfDay).toEqual({ on: true, cards: ['As', 'Kh'] });
  });
});
