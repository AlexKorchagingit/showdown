import { afterEach, describe, expect, it } from 'vitest';
import { emptyTimerSnapshot, type TimerSnapshot } from './timerSession';
import { readLocalTournamentTimer, readSideTimerId, writeSideTimer } from './localTournamentTimer';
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
});
