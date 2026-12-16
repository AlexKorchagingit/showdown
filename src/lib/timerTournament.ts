import type { BlindStructure } from '../data/blindStructures';
import type { Tournament } from '../types/tournament';
import { compareByStart } from './tournamentStatus';

export const TIMER_ROUTE = '/admin/blinds/timer';
export const BLINDS_SETTINGS_ROUTE = '/admin/blinds/settings';
/** Backup read when the live listener misses a pause or a saved ladder. */
export const TIMER_SYNC_POLL_MS = 20_000;

export function timerPathForTournament(
  tournamentId: string,
  mode: boolean | 'local' | 'candidate' = false,
): string {
  const path = `${TIMER_ROUTE}?tournament=${encodeURIComponent(tournamentId)}`;
  if (mode === true || mode === 'local') return `${path}&local=1`;
  if (mode === 'candidate') return `${path}&candidate=1`;
  return path;
}

export type TimerLaunch = 'shared' | 'candidate' | 'take-main' | 'side';

/**
 * Blinds info opens the floor clock, or a preview when another event already
 * owns it. The lobby chooses main or side up front. Play on the preview is
 * what swaps the two clocks.
 */
export function timerLaunchFor(input: {
  intent: 'ask' | 'main' | 'side';
  tournamentId: string;
  linkedTournamentId: string | null;
}): TimerLaunch {
  const other = Boolean(input.linkedTournamentId) && input.linkedTournamentId !== input.tournamentId;
  if (input.intent === 'side') return other ? 'side' : 'shared';
  if (input.intent === 'main') return other ? 'take-main' : 'shared';
  return other ? 'candidate' : 'shared';
}

/** Starting a blinds-info preview asks before it replaces the floor clock. */
export function candidatePlayChoice(input: {
  candidate: boolean;
  running: boolean;
  tournamentId: string | null;
  linkedTournamentId: string | null;
}): 'start' | 'ask' | 'adopt' {
  if (!input.candidate || input.running) return 'start';
  if (input.linkedTournamentId && input.linkedTournamentId !== input.tournamentId) return 'ask';
  return 'adopt';
}

/**
 * A running floor timer must stay on its tournament.
 * Another event gets a separate clock that is not written into the shared session.
 */
export function shouldKeepLiveTimer(input: {
  liveTournamentId: string | null;
  nextTournamentId: string | null;
  isRunning: boolean;
}): boolean {
  return input.isRunning
    && Boolean(input.liveTournamentId)
    && input.nextTournamentId !== input.liveTournamentId;
}

/**
 * Opening this event follows the floor clock once the shared session is that
 * event. A private clock stays only while another tournament still owns it.
 */
export function usesSharedTournamentTimer(input: {
  tournamentId: string | null;
  linkedTournamentId: string | null;
  requestedLocal: boolean;
}): boolean {
  if (!input.requestedLocal) return true;
  return Boolean(input.tournamentId) && input.tournamentId === input.linkedTournamentId;
}

/**
 * Which clock this URL paints.
 * A running floor clock stays on its own ladder: another event opens as a
 * preview instead of borrowing that level index.
 */
export function timerViewMode(input: {
  tournamentId: string | null;
  linkedTournamentId: string | null;
  requestedLocal: boolean;
  requestedCandidate: boolean;
  mainRunning: boolean;
}): 'shared' | 'local' | 'candidate' {
  const otherRunning = Boolean(
    input.tournamentId
    && input.linkedTournamentId
    && input.linkedTournamentId !== input.tournamentId
    && input.mainRunning,
  );
  if (input.requestedCandidate || (otherRunning && !input.requestedLocal)) return 'candidate';
  const follow = usesSharedTournamentTimer({
    tournamentId: input.tournamentId,
    linkedTournamentId: input.linkedTournamentId,
    requestedLocal: input.requestedLocal,
  });
  if (input.requestedLocal && !follow) return 'local';
  return 'shared';
}

export const SIDE_TIMER_MARK_STALE_MS = 8_000;

/** Cashier mark: the floor clock and the one side clock never share a tournament. */
export function visibleTimerMark(input: {
  tournamentId: string;
  mainTournamentId: string | null;
  mainRunning: boolean;
  localSideTournamentId: string | null;
  localSideRunning: boolean;
  remoteSideTournamentId: string | null;
  remoteSideRunning: boolean;
  remoteFresh: boolean;
}): 'main' | 'side' | null {
  if (input.mainRunning && input.mainTournamentId === input.tournamentId) return 'main';
  if (input.mainTournamentId === input.tournamentId) return null;
  if (input.remoteFresh && input.remoteSideTournamentId) {
    if (!input.remoteSideRunning) return null;
    return input.remoteSideTournamentId === input.tournamentId ? 'side' : null;
  }
  if (input.localSideRunning && input.localSideTournamentId === input.tournamentId) return 'side';
  return null;
}

export function timerPathForStructure(structureId: string): string {
  return `${TIMER_ROUTE}?structure=${encodeURIComponent(structureId)}`;
}

/**
 * Which blind ladder this event uses.
 * Prefers `blindStructureId`; falls back to the catalog name stored on the tournament.
 * Never matches `tournament.title` against `structure.name`.
 */
export function resolveStructureForTournament(
  tournament: Tournament | undefined,
  structures: BlindStructure[],
): BlindStructure | undefined {
  if (!tournament) return undefined;
  if (tournament.blindStructureId) {
    const byId = structures.find((row) => row.id === tournament.blindStructureId);
    if (byId) return byId;
  }
  const name = tournament.blindStructure?.trim();
  if (!name) return undefined;
  return structures.find((row) => row.name === name);
}

export function openTournaments(tournaments: Tournament[]): Tournament[] {
  return tournaments.filter((tournament) => tournament.isClosed !== true).sort(compareByStart);
}

export function tournamentsUsingStructure(
  tournaments: Tournament[],
  structure: BlindStructure,
): Tournament[] {
  return tournaments.filter((tournament) => {
    if (tournament.blindStructureId && tournament.blindStructureId === structure.id) return true;
    return tournament.blindStructure.trim() === structure.name;
  });
}

function sameLabel(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function usesStructure(tournament: Tournament, structure: BlindStructure): boolean {
  if (tournament.blindStructureId && tournament.blindStructureId === structure.id) return true;
  if (tournament.blindStructure.trim() === structure.name) return true;
  return sameLabel(tournament.title, structure.name);
}

/**
 * Which event the timer session belongs to.
 * Keeps the previously linked tournament when it still uses this ladder,
 * otherwise picks the open event whose title matches the structure name.
 */
export function resolveTournamentForTimer(
  structure: BlindStructure | undefined,
  tournaments: Tournament[],
  linkedTournamentId: string | null,
): Tournament | undefined {
  if (!structure || tournaments.length === 0) return undefined;

  const linked = linkedTournamentId
    ? tournaments.find((row) => row.id === linkedTournamentId)
    : undefined;
  if (linked && usesStructure(linked, structure)) return linked;

  const named = openTournaments(tournaments).find((row) => sameLabel(row.title, structure.name));
  if (named) return named;

  const using = openTournaments(tournamentsUsingStructure(tournaments, structure));
  return using[0];
}

/** Event day + start time, timezone-stable (`YYYY-MM-DD` at noon). */
export function formatTournamentHeldOn(startDate: string, startTime: string): string {
  const day = new Date(`${startDate.trim().slice(0, 10)}T12:00:00`);
  const dateLabel = Number.isNaN(day.getTime())
    ? ''
    : day.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  const time = startTime.trim();
  return [dateLabel, time].filter(Boolean).join(' · ') || '—';
}
