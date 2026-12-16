import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBlinds } from '../context/BlindsContext';
import { useTournaments } from '../context/TournamentContext';
import {
  createLocalTournamentTimer,
  readLocalTournamentTimer,
  writeSideTimer,
} from '../lib/localTournamentTimer';
import {
  resolveStructureForTournament,
  resolveTournamentForTimer,
  timerLaunchFor,
  timerPathForStructure,
  timerPathForTournament,
  type TimerLaunch,
} from '../lib/timerTournament';
import type { TimerSnapshot } from '../lib/timerSession';

/** Bind the blinds timer to a TournamentContext row. */
export function useBindPokerTimer() {
  const navigate = useNavigate();
  const { tournaments } = useTournaments();
  const {
    timerReady,
    structures,
    ensureTimer,
    setLinkedTournament,
    installMainTimer,
    linkedTournamentId,
    activeStructureId,
  } = useBlinds();

  const bindTournament = useCallback(
    (tournamentId: string | null) => {
      if (!timerReady) return;
      const switching = tournamentId !== linkedTournamentId;
      if (switching) setLinkedTournament(tournamentId);
      if (!tournamentId) return;

      const tournament = tournaments.find((row) => row.id === tournamentId);
      if (!tournament) return;

      const structure = resolveStructureForTournament(tournament, structures);
      // The session already running this event keeps its rung. Switching the
      // ladder here used to send the other screen back to level 1.
      if (
        structure
        && structure.id !== activeStructureId
        && tournamentId !== linkedTournamentId
      ) {
        ensureTimer(structure.id);
      }
    },
    [
      tournaments,
      structures,
      ensureTimer,
      setLinkedTournament,
      linkedTournamentId,
      activeStructureId,
      timerReady,
    ],
  );

  const clockFor = useCallback((tournamentId: string, running: boolean): TimerSnapshot | null => {
    const tournament = tournaments.find((row) => row.id === tournamentId);
    const structure = resolveStructureForTournament(tournament, structures);
    if (!structure) return null;
    const stored = readLocalTournamentTimer(tournamentId);
    const base = stored?.structureId === structure.id
      ? stored
      : createLocalTournamentTimer(tournamentId, structure);
    return { ...base, isRunning: running };
  }, [structures, tournaments]);

  const openLaunch = useCallback((tournamentId: string, launch: TimerLaunch) => {
    if (launch === 'candidate') {
      navigate(timerPathForTournament(tournamentId, 'candidate'));
      return;
    }
    if (launch === 'side') {
      const clock = clockFor(tournamentId, false);
      if (clock) writeSideTimer(clock);
      navigate(timerPathForTournament(tournamentId, 'local'));
      return;
    }
    if (launch === 'take-main') {
      const clock = clockFor(tournamentId, false);
      if (clock) installMainTimer(clock);
      else bindTournament(tournamentId);
      navigate(timerPathForTournament(tournamentId));
      return;
    }
    bindTournament(tournamentId);
    navigate(timerPathForTournament(tournamentId));
  }, [bindTournament, clockFor, installMainTimer, navigate]);

  const openTimerForTournament = useCallback(
    (tournamentId: string, intent: 'ask' | 'main' | 'side' = 'ask') => {
      openLaunch(tournamentId, timerLaunchFor({
        intent,
        tournamentId,
        linkedTournamentId,
      }));
    },
    [linkedTournamentId, openLaunch],
  );

  const openTimerForStructure = useCallback(
    (structureId: string) => {
      const structure = structures.find((row) => row.id === structureId);
      const resolved = resolveTournamentForTimer(structure, tournaments, linkedTournamentId);
      if (resolved) {
        openTimerForTournament(resolved.id);
        return;
      }

      ensureTimer(structureId);
      navigate(timerPathForStructure(structureId));
    },
    [
      structures,
      tournaments,
      linkedTournamentId,
      ensureTimer,
      navigate,
      openTimerForTournament,
    ],
  );

  return { bindTournament, openTimerForTournament, openTimerForStructure };
}
