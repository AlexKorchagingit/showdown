import { afterEach, describe, expect, it } from 'vitest';
import type { BlindStructure } from '../data/blindStructures';
import { emptyTimerSnapshot, type TimerSnapshot } from './timerSession';
import {
  createLocalTournamentTimer,
  patchSideTimerForStructure,
  readLocalTournamentTimer,
  readSideTimerId,
  sideTimerIsRunning,
  writeSideTimer,
} from './localTournamentTimer';
import { safeLocalStorage } from './safeStorage';

function clock(id: string): TimerSnapshot {
  return {
    ...emptyTimerSnapshot(),
    tournamentId: id,
    anchorAt: '2026-12-16T12:00:00.000Z',
    levelIndex: 3,
    secondsLeft: 400,
    levelDurations: [600, 600, 600, 600],
  };
}

describe('writeSideTimer', () => {
  afterEach(() => {
    for (const key of safeLocalStorage.keys()) {
      if (key.startsWith('showdown.timer')) safeLocalStorage.removeItem(key);
    }
  });

  it('keeps a single side clock and drops the previous tournament', () => {
    writeSideTimer(clock('first'));
    writeSideTimer(clock('second'));
    expect(readSideTimerId()).toBe('second');
    expect(readLocalTournamentTimer('first')).toBeNull();
    expect(readLocalTournamentTimer('second')?.levelIndex).toBe(3);
  });

  it('runs only the saved side clock and lets its own ladder change', () => {
    const now = Date.parse('2026-12-16T12:00:30.000Z');
    writeSideTimer({
      ...clock('room'),
      isRunning: true,
      anchorAt: '2026-12-16T12:00:00.000Z',
      levelIndex: 0,
      secondsLeft: 600,
      levelDurations: [600],
    });
    expect(sideTimerIsRunning('room', now)).toBe(true);
    expect(sideTimerIsRunning('other', now)).toBe(false);
    expect(sideTimerIsRunning('room', Date.parse('2026-12-16T12:20:00.000Z'))).toBe(false);

    const started = createLocalTournamentTimer('room-b', ladder('bs-b', 20));
    writeSideTimer({ ...started, isRunning: true, anchorAt: new Date(now).toISOString() });
    patchSideTimerForStructure(ladder('bs-b', 12), undefined, now, 'room-a');
    expect(readLocalTournamentTimer('room-b')?.levelDurations).toEqual([12 * 60]);
    expect(readLocalTournamentTimer('room-b')?.structureId).toBe('bs-b');
    patchSideTimerForStructure(ladder('bs-a', 8), undefined, now, 'room-a');
    expect(readLocalTournamentTimer('room-b')?.levelDurations).toEqual([12 * 60]);
    expect(safeLocalStorage.getItem('showdown.timerSession')).toBeNull();
  });
});

function ladder(id: string, minutes: number): BlindStructure {
  return {
    id,
    name: id,
    levelDuration: minutes,
    guarantee: 0,
    payouts: [],
    levels: [{
      level: 1,
      smallBlind: 100,
      bigBlind: 200,
      ante: 200,
      durationMinutes: minutes,
    }],
  };
}
