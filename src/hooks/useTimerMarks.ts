import { useCallback, useEffect, useState } from 'react';
import { useBlinds } from '../context/BlindsContext';
import { readSideTimerId, sideTimerIsRunning } from '../lib/localTournamentTimer';
import { subscribeSideTimer, type SideTimerMark } from '../lib/sideTimerPresence';
import { SIDE_TIMER_MARK_STALE_MS, visibleTimerMark } from '../lib/timerTournament';

/** Floor clock from the shared session, side clock from this device or a live announcement. */
export function useTimerMarks() {
  const { isRunning, linkedTournamentId } = useBlinds();
  const [now, setNow] = useState(() => Date.now());
  const [remote, setRemote] = useState<SideTimerMark | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const unsubscribe = subscribeSideTimer(setRemote);
    const onStorage = () => setNow(Date.now());
    window.addEventListener('storage', onStorage);
    return () => {
      window.clearInterval(timer);
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return useCallback((tournamentId: string) => {
    const localSideTournamentId = readSideTimerId();
    return visibleTimerMark({
      tournamentId,
      mainTournamentId: linkedTournamentId,
      mainRunning: isRunning,
      localSideTournamentId,
      localSideRunning: sideTimerIsRunning(localSideTournamentId, now),
      remoteSideTournamentId: remote?.tournamentId ?? null,
      remoteSideRunning: remote?.running === true,
      remoteFresh: remote != null && now - remote.at < SIDE_TIMER_MARK_STALE_MS,
    });
  }, [isRunning, linkedTournamentId, now, remote]);
}
