import { describe, expect, it } from 'vitest';
import type { Tournament } from '../types/tournament';
import { candidatePlayChoice, formatTournamentHeldOn, openTournaments, resolveStructureForTournament, resolveTournamentForTimer, shouldKeepLiveTimer, timerLaunchFor, timerViewMode, usesSharedTournamentTimer, visibleTimerMark } from './timerTournament';
import type { BlindStructure } from '../data/blindStructures';

function event(id: string, startDate: string, startTime = '19:00', isClosed = false): Tournament {
  return {
    id,
    title: id,
    imageUrl: '',
    address: '',
    startDate,
    startTime,
    totalSeats: 27,
    guarantee: 0,
    about: '',
    features: [],
    participants: [],
    lateRegUntil: '',
    blindStructure: '',
    stackSize: 30000,
    levelDuration: '20 мин',
    isClosed,
  };
}

describe('formatTournamentHeldOn', () => {
  it('prints the calendar day and start time without a timezone shift', () => {
    const label = formatTournamentHeldOn('2026-08-30', '19:00');
    expect(label).toContain('30');
    expect(label.toLowerCase()).toContain('август');
    expect(label).toContain('19:00');
  });

  it('falls back to a dash when both date and time are empty', () => {
    expect(formatTournamentHeldOn('', '')).toBe('—');
  });
});

describe('openTournaments', () => {
  it('lists open events from nearest to furthest start, skipping closed ones', () => {
    const rows = openTournaments([
      event('far', '2026-12-01', '21:00'),
      event('closed', '2026-09-01', '12:00', true),
      event('soon', '2026-09-02', '19:00'),
      event('today-late', '2026-09-01', '21:00'),
      event('today-early', '2026-09-01', '12:00'),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['today-early', 'today-late', 'soon', 'far']);
  });
});

function structure(id: string, name = id): BlindStructure {
  return {
    id,
    name,
    levelDuration: 15,
    guarantee: 0,
    payouts: [],
    levels: [
      {
        level: 1,
        smallBlind: 100,
        bigBlind: 200,
        ante: 200,
        durationMinutes: 15,
      },
    ],
  };
}

describe('resolveTournamentForTimer', () => {
  it('keeps the previously linked event when it still uses this ladder', () => {
    const phoenix = structure('bs-phoenix', 'Phoenix');
    const freeze = {
      ...event('freezeout', '2026-09-03'),
      title: 'Freezeout',
      blindStructure: 'Freezeout',
      blindStructureId: 'bs-freezeout',
    };
    const linked = {
      ...event('phoenix', '2026-09-02'),
      title: 'Phoenix',
      blindStructure: 'Phoenix',
      blindStructureId: 'bs-phoenix',
    };
    const resolved = resolveTournamentForTimer(phoenix, [freeze, linked], 'phoenix');
    expect(resolved?.id).toBe('phoenix');
  });

  it('picks the open event whose title matches the structure name', () => {
    const ladder = structure('bs-chill-out', 'Chill out');
    const chill = {
      ...event('chill', '2026-09-04'),
      title: 'CHILL OUT',
      blindStructure: 'Chill out',
      blindStructureId: 'bs-chill-out',
    };
    const other = {
      ...event('phoenix', '2026-09-02'),
      title: 'Phoenix',
      blindStructure: 'Phoenix',
      blindStructureId: 'bs-phoenix',
    };
    expect(resolveTournamentForTimer(ladder, [other, chill], null)?.id).toBe('chill');
  });

  it('gives each open event its own ladder', () => {
    const phoenix = structure('bs-phoenix', 'Phoenix');
    const standard = structure('bs-standard', 'Standard');
    const evening = {
      ...event('evening', '2026-12-17', '19:00'),
      title: 'Вечер',
      blindStructure: 'Phoenix',
      blindStructureId: 'bs-phoenix',
    };
    const day = {
      ...event('day', '2026-12-17', '14:00'),
      title: 'День',
      blindStructure: 'Standard',
      blindStructureId: 'bs-standard',
    };
    expect(resolveStructureForTournament(evening, [phoenix, standard])?.id).toBe('bs-phoenix');
    expect(resolveStructureForTournament(day, [phoenix, standard])?.id).toBe('bs-standard');
  });

  it('does not clear a link when the tournament list has not loaded yet', () => {
    expect(resolveTournamentForTimer(structure('bs-phoenix', 'Phoenix'), [], 'phoenix')).toBeUndefined();
  });
});

describe('a running timer stays put', () => {
  it('keeps the live tournament when another event asks for the clock', () => {
    expect(shouldKeepLiveTimer({
      liveTournamentId: 'today',
      nextTournamentId: 'other',
      isRunning: true,
    })).toBe(true);
    expect(shouldKeepLiveTimer({
      liveTournamentId: 'today',
      nextTournamentId: 'today',
      isRunning: true,
    })).toBe(false);
    expect(shouldKeepLiveTimer({
      liveTournamentId: 'today',
      nextTournamentId: 'other',
      isRunning: false,
    })).toBe(false);
  });

  it('joins the floor clock when this event already owns the session', () => {
    expect(usesSharedTournamentTimer({
      tournamentId: 'today',
      linkedTournamentId: 'today',
      requestedLocal: true,
    })).toBe(true);
    expect(usesSharedTournamentTimer({
      tournamentId: 'today',
      linkedTournamentId: 'other',
      requestedLocal: true,
    })).toBe(false);
    expect(usesSharedTournamentTimer({
      tournamentId: 'today',
      linkedTournamentId: 'other',
      requestedLocal: false,
    })).toBe(true);
  });
});

describe('timer role', () => {
  it('opens another blinds-info clock as a preview and lets the lobby choose', () => {
    expect(timerLaunchFor({
      intent: 'ask',
      tournamentId: 'other',
      linkedTournamentId: 'today',
    })).toBe('candidate');
    expect(timerLaunchFor({
      intent: 'ask',
      tournamentId: 'today',
      linkedTournamentId: 'today',
    })).toBe('shared');
    expect(timerLaunchFor({
      intent: 'main',
      tournamentId: 'other',
      linkedTournamentId: 'today',
    })).toBe('take-main');
    expect(timerLaunchFor({
      intent: 'side',
      tournamentId: 'other',
      linkedTournamentId: 'today',
    })).toBe('side');
    expect(timerLaunchFor({
      intent: 'side',
      tournamentId: 'today',
      linkedTournamentId: 'today',
    })).toBe('shared');
  });

  it('asks on play only when a preview is not the floor clock', () => {
    expect(candidatePlayChoice({
      candidate: true,
      running: false,
      tournamentId: 'other',
      linkedTournamentId: 'today',
    })).toBe('ask');
    expect(candidatePlayChoice({
      candidate: true,
      running: false,
      tournamentId: 'today',
      linkedTournamentId: null,
    })).toBe('adopt');
    expect(candidatePlayChoice({
      candidate: true,
      running: true,
      tournamentId: 'other',
      linkedTournamentId: 'today',
    })).toBe('start');
    expect(candidatePlayChoice({
      candidate: false,
      running: false,
      tournamentId: 'other',
      linkedTournamentId: 'today',
    })).toBe('start');
  });

  it('does not paint a running floor clock onto the other event', () => {
    expect(timerViewMode({
      tournamentId: 'day',
      linkedTournamentId: 'evening',
      requestedLocal: false,
      requestedCandidate: false,
      mainRunning: true,
    })).toBe('candidate');
    expect(timerViewMode({
      tournamentId: 'day',
      linkedTournamentId: 'evening',
      requestedLocal: true,
      requestedCandidate: false,
      mainRunning: true,
    })).toBe('local');
    expect(timerViewMode({
      tournamentId: 'evening',
      linkedTournamentId: 'evening',
      requestedLocal: false,
      requestedCandidate: false,
      mainRunning: true,
    })).toBe('shared');
  });

  it('marks the floor clock and the side clock on different tournaments', () => {
    const both = {
      mainTournamentId: 'evening',
      mainRunning: true,
      localSideTournamentId: 'day',
      localSideRunning: true,
      remoteSideTournamentId: null,
      remoteSideRunning: false,
      remoteFresh: false,
    };
    expect(visibleTimerMark({ ...both, tournamentId: 'evening' })).toBe('main');
    expect(visibleTimerMark({ ...both, tournamentId: 'day' })).toBe('side');
    expect(visibleTimerMark({
      ...both,
      tournamentId: 'day',
      remoteFresh: true,
      remoteSideTournamentId: 'day',
      remoteSideRunning: false,
    })).toBeNull();
    expect(visibleTimerMark({
      ...both,
      tournamentId: 'day',
      localSideTournamentId: 'stale',
      remoteFresh: true,
      remoteSideTournamentId: 'day',
      remoteSideRunning: true,
    })).toBe('side');
    expect(visibleTimerMark({
      ...both,
      tournamentId: 'stale',
      remoteFresh: true,
      remoteSideTournamentId: 'day',
      remoteSideRunning: true,
    })).toBeNull();
  });
});
