import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Dices,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Rows3,
  Settings,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { ScreenLoading } from '../../components/ScreenLoading';
import { TimerSessionFields } from '../../components/TimerSessionFields';
import { FitText } from '../../components/FitText';
import { TimerDrawModal } from '../../components/admin/TimerDrawModal';
import { BlindPaceModal } from '../../components/admin/BlindPaceModal';
import { useBlinds } from '../../context/BlindsContext';
import { useFinance } from '../../context/FinanceContext';
import { useProfile } from '../../context/ProfileContext';
import { useTournaments } from '../../context/TournamentContext';
import { useBindPokerTimer } from '../../hooks/useBindPokerTimer';
import { candidatePlayChoice, resolveStructureForTournament, resolveTournamentForTimer, timerPathForTournament, timerViewMode } from '../../lib/timerTournament';
import { commitLocalTournamentTimer, writeSideTimer } from '../../lib/localTournamentTimer';
import { publishSideTimer } from '../../lib/sideTimerPresence';
import { TimerRoleModal } from '../../components/admin/TimerRoleModal';
import { structureWithLiveLevels } from '../../lib/timerSession';
import {
  breakComment,
  formatNextBlinds,
  formatEta,
  isBreakLevel,
  isLateRegClosed,
  secondsUntilLateRegEnd,
  secondsUntilNextBreak,
  upcomingBreakLevel,
} from '../../data/blindStructures';
import { calculatePayouts, itmSharePercent } from '../../data/prizeStructure';
import { isAppFullscreen, toggleAppFullscreen } from '../../lib/fullscreen';
import { asset } from '../../lib/assets';
import { characterImageForPlayer } from '../../lib/playerCharacter';
import { supabase } from '../../lib/supabase';
import { timerChipTotals, timerVisitLine } from '../../lib/chipStacks';
import { livePrizePool, overlayIsLive } from '../../lib/overlayPlan';
import { formatClockMinutes } from '../../lib/finishForecast';
import { liveForecastEndMinutes } from '../../lib/liveFinishForecast';
import { useFinishForecastLog } from '../../hooks/useFinishForecastLog';
import { effectiveBigBlind, formatBigBlinds, stackInBigBlinds } from '../../lib/timerBlinds';
import {
  nicknamesByPlace,
  prizePointsForTimerPlace,
  timerTeamPlaceLabel,
  remainingPlayers,
  tournamentPlayerCounts,
} from '../../lib/tournamentStats';
import { isTeamBattleEvent, teamPrizeAtPlace } from '../../lib/teamBattle';
import { timerStageFor, timerStageTransform } from '../../lib/timerStage';
import { visibleHand } from '../../lib/pokerCards';
import { HandOfDayCards } from '../../components/HandOfDay';
import { bossPlayers, isBossEvent } from '../../lib/bossFormat';
import { useWinterTheme } from '../../context/WinterThemeContext';
import { Snowfall } from '../../components/winter/Snowfall';
import { useLocalTournamentTimer } from '../../hooks/useLocalTournamentTimer';

const SETTINGS_ROUTE = '/admin/blinds/settings';
const CIRCLE_SIZE = 420;
const STROKE = 10;
const RADIUS = 194;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GLASS =
  'bg-white/[0.03] border border-white/[0.05] rounded-2xl p-5 backdrop-blur-sm';
/** Same glass, shorter, for the timer's "in play" and average-stack cards. */
const GLASS_TIGHT =
  'bg-white/[0.03] border border-white/[0.05] rounded-2xl px-4 py-2 backdrop-blur-sm';

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function ControlButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="relative z-10 pointer-events-auto bg-white/[0.025] hover:bg-white/15 text-white/45 hover:text-[#D99962] p-4 rounded-full transition-colors active:scale-95 disabled:opacity-30 disabled:hover:bg-white/[0.025] disabled:hover:text-white/45"
    >
      {children}
    </button>
  );
}

export function AdminBlindsTimer() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { equippedChar } = useProfile();
  const { tournaments, refreshParticipants, isLoading: tournamentsLoading } = useTournaments();
  const {
    timerReady,
    structures,
    activeStructure,
    activeStructureId,
    levelIndex,
    secondsLeft,
    levelDurationSeconds,
    isRunning,
    ensureTimer,
    setRunning,
    restartLevel,
    skipLevel,
    adjustSeconds,
    linkedTournamentId,
    installMainTimer,
    chipleaderId,
    setChipleader,
    chipleaderStack,
    liveLevels,
    handOfDay,
    applyLiveLevelDurations,
  } = useBlinds();
  const { transactions, isLoading: financeLoading } = useFinance();

  const { bindTournament } = useBindPokerTimer();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const [paceOpen, setPaceOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [roleOpen, setRoleOpen] = useState(false);
  const controlsDeadline = useRef(0);
  const [fullscreen, setFullscreen] = useState(isAppFullscreen);

  const armControlsIdle = () => {
    controlsDeadline.current = Date.now() + 10_000;
  };

  useEffect(() => {
    if (!controlsOpen) return;
    armControlsIdle();
    const timer = window.setInterval(() => {
      if (Date.now() >= controlsDeadline.current) setControlsOpen(false);
    }, 500);
    return () => window.clearInterval(timer);
  }, [controlsOpen]);

  const pressControl = (action: () => void) => () => {
    armControlsIdle();
    action();
  };
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (!rootEl) return;
    const measure = () => {
      const width = rootEl.clientWidth;
      const height = rootEl.clientHeight;
      setBox((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(rootEl);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, [rootEl]);

  const stage = timerStageFor(box.width, box.height);
  const stageStyle = stage.scaled
    ? {
        left: '50%',
        top: '50%',
        width: stage.width,
        height: stage.height,
        transform: timerStageTransform(stage),
      }
    : undefined;

  const tournamentIdParam = searchParams.get('tournament');
  const structureIdParam = searchParams.get('structure');
  const boundTournament = (() => {
    if (tournamentIdParam) {
      return tournaments.find((row) => row.id === tournamentIdParam);
    }
    const structure =
      structures.find((row) => row.id === (structureIdParam ?? activeStructure?.id ?? '')) ??
      activeStructure;
    return resolveTournamentForTimer(structure, tournaments, linkedTournamentId);
  })();
  const resolvedStructure =
    resolveStructureForTournament(boundTournament, structures) ??
    structures.find((row) => row.id === (structureIdParam ?? activeStructure?.id ?? '')) ??
    activeStructure;

  // Each binding decision is applied once per tab. Re-applying it whenever the
  // shared session changes made two open timer tabs overwrite each other's
  // binding in a loop, and every round trip queued another remote save.
  const appliedBindRef = useRef<string | null>(null);
  const applyBind = useCallback(
    (key: string, tournamentId: string | null) => {
      if (appliedBindRef.current === key) return;
      appliedBindRef.current = key;
      bindTournament(tournamentId);
    },
    [bindTournament],
  );

  const requestedLocal = searchParams.get('local') === '1' && Boolean(tournamentIdParam);
  const viewMode = timerViewMode({
    tournamentId: tournamentIdParam,
    linkedTournamentId,
    requestedLocal,
    requestedCandidate: searchParams.get('candidate') === '1' && Boolean(tournamentIdParam),
    mainRunning: isRunning,
  });
  const candidate = viewMode === 'candidate';
  const followSharedClock = viewMode === 'shared';

  useEffect(() => {
    if (!timerReady) return;
    if (tournamentIdParam) {
      if (!followSharedClock) return;
      applyBind(`tournament:${tournamentIdParam}`, tournamentIdParam);
      return;
    }
    if (!structureIdParam) return;
    ensureTimer(structureIdParam);
    const structure = structures.find((row) => row.id === structureIdParam);
    if (!structure || tournamentsLoading) return;
    const resolved = resolveTournamentForTimer(structure, tournaments, linkedTournamentId);
    if (resolved) {
      if (resolved.id !== linkedTournamentId) {
        applyBind(`structure:${structureIdParam}:${resolved.id}`, resolved.id);
      }
      return;
    }
    if (isRunning || tournaments.length === 0) return;
    if (linkedTournamentId) applyBind(`structure:${structureIdParam}:none`, null);
  }, [
    timerReady,
    tournamentIdParam,
    structureIdParam,
    applyBind,
    ensureTimer,
    tournaments,
    tournamentsLoading,
    linkedTournamentId,
    structures,
    isRunning,
    followSharedClock,
    searchParams,
  ]);

  useEffect(() => {
    const sync = () => setFullscreen(isAppFullscreen());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);

  const liveTournamentId = boundTournament?.id ?? linkedTournamentId;
  useEffect(() => {
    if (!liveTournamentId) return;
    let refreshRequest: Promise<boolean> | null = null;
    const refreshRoster = async () => {
      if (refreshRequest) return await refreshRequest;
      const request = refreshParticipants(liveTournamentId);
      refreshRequest = request;
      try {
        await request;
      } finally {
        if (refreshRequest === request) refreshRequest = null;
      }
    };
    void refreshRoster();
    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refreshRoster();
    }, 2500);
    const channel = supabase
      .channel(`timer-cashier-${liveTournamentId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'participants',
          filter: `tournament_id=eq.${liveTournamentId}`,
        },
        () => {
          void refreshRoster();
        },
      )
      .subscribe();
    return () => {
      window.clearInterval(poll);
      void supabase.removeChannel(channel);
    };
  }, [liveTournamentId, refreshParticipants]);

  const localMode = candidate || (requestedLocal && !followSharedClock);
  const localClock = useLocalTournamentTimer(
    localMode ? tournamentIdParam : null,
    localMode ? resolvedStructure : undefined,
  );
  const viewLevelIndex = localMode ? localClock.levelIndex : levelIndex;
  const viewSecondsLeft = localMode ? localClock.secondsLeft : secondsLeft;
  const viewRunning = localMode ? localClock.isRunning : isRunning;
  const viewHand = localMode ? localClock.handOfDay : handOfDay;
  const viewSetRunning = localMode ? localClock.setRunning : setRunning;
  const viewRestartLevel = localMode ? localClock.restartLevel : restartLevel;
  const viewSkipLevel = localMode ? localClock.skipLevel : skipLevel;
  const viewAdjustSeconds = localMode ? localClock.adjustSeconds : adjustSeconds;
  const mainTimerTitle = tournaments.find((row) => row.id === linkedTournamentId)?.title ?? 'другой турнир';
  const chooseTimerRole = (role: 'main' | 'side') => {
    const snapshot = localClock.snapshot;
    setRoleOpen(false);
    if (!snapshot || !tournamentIdParam) return;
    if (role === 'main') {
      installMainTimer({ ...snapshot, isRunning: true });
      navigate(timerPathForTournament(tournamentIdParam));
      return;
    }
    writeSideTimer(commitLocalTournamentTimer(snapshot, { isRunning: true }));
    navigate(timerPathForTournament(tournamentIdParam, 'local'));
  };
  const pressPlay = () => {
    if (viewRunning) {
      viewSetRunning(false);
      return;
    }
    const choice = candidatePlayChoice({
      candidate,
      running: false,
      tournamentId: tournamentIdParam,
      linkedTournamentId,
    });
    if (choice === 'ask') {
      setRoleOpen(true);
      return;
    }
    if (choice === 'adopt' && localClock.snapshot && tournamentIdParam) {
      installMainTimer({ ...localClock.snapshot, isRunning: true });
      navigate(timerPathForTournament(tournamentIdParam));
      return;
    }
    viewSetRunning(true);
  };
  const viewApplyDurations = localMode ? localClock.applyLevelDurations : applyLiveLevelDurations;
  const viewChipleaderId = localMode ? (localClock.snapshot?.chipleaderId ?? null) : chipleaderId;
  const viewChipleaderStack = localMode ? (localClock.snapshot?.chipleaderStack ?? null) : chipleaderStack;
  useEffect(() => {
    if (viewMode !== 'local' || !tournamentIdParam) return;
    publishSideTimer(tournamentIdParam, viewRunning);
    const timer = window.setInterval(() => publishSideTimer(tournamentIdParam, viewRunning), 2000);
    return () => window.clearInterval(timer);
  }, [tournamentIdParam, viewMode, viewRunning]);
  const sharedStructure = structureWithLiveLevels(resolvedStructure, {
    structureId: activeStructureId,
    levels: liveLevels,
  });
  const structure = localMode
    ? structureWithLiveLevels(resolvedStructure, localClock.snapshot ?? {
        structureId: resolvedStructure?.id ?? null,
        levels: undefined,
      })
    : linkedTournamentId === boundTournament?.id
      ? (activeStructure ?? sharedStructure)
      : sharedStructure;
  const tournament = boundTournament;
  const hand = visibleHand(viewHand);
  const { remaining, registered } = tournamentPlayerCounts(tournament);
  const chipTotals = useMemo(
    () => timerChipTotals(tournament, structure, transactions),
    [tournament, structure, transactions],
  );
  const finish = useMemo(() => {
    if (!tournament) return null;
    return liveForecastEndMinutes({
      tournament,
      tournaments,
      transactions,
      countsKnown: !(financeLoading && transactions.length === 0),
    });
  }, [financeLoading, tournament, tournaments, transactions]);
  useFinishForecastLog(tournament);
  const avgStack = chipTotals.avgStack;
  const visitLine =
    financeLoading && transactions.length === 0 ? '' : timerVisitLine(chipTotals);
  const avgBigBlinds = stackInBigBlinds(avgStack, effectiveBigBlind(structure?.levels, viewLevelIndex));
  const seated = remainingPlayers(tournament);
  const chipleader = seated.find((p) => p.id === viewChipleaderId) ?? null;
  const eventTitle = tournament?.title ?? structure?.name ?? '';

  const timeToNextBreak = useMemo(
    () =>
      structure
        ? secondsUntilNextBreak(structure.levels, viewLevelIndex, viewSecondsLeft)
        : null,
    [structure, viewLevelIndex, viewSecondsLeft],
  );
  const nextBreakNote = useMemo(
    () => (structure ? breakComment(upcomingBreakLevel(structure.levels, viewLevelIndex)) : ''),
    [structure, viewLevelIndex],
  );
  const timeToLateRegEnd = useMemo(
    () =>
      structure
        ? secondsUntilLateRegEnd(structure.levels, viewLevelIndex, viewSecondsLeft)
        : null,
    [structure, viewLevelIndex, viewSecondsLeft],
  );
  const lateRegClosed = useMemo(
    () => (structure ? isLateRegClosed(structure.levels, viewLevelIndex) : false),
    [structure, viewLevelIndex],
  );

  const overlayLive = tournament ? overlayIsLive(tournament) : false;
  const overlayLedgerReady = !(overlayLive && financeLoading && transactions.length === 0);
  const prizePool = useMemo(() => {
    if (!tournament) return structure?.guarantee ?? 0;
    if (tournament.overlayPerHead === 0) return tournament.guarantee;
    if (!overlayLedgerReady) return tournament.overlayBase ?? tournament.guarantee;
    return livePrizePool(tournament, tournaments, transactions);
  }, [overlayLedgerReady, structure?.guarantee, tournament, tournaments, transactions]);
  const overlayBase = tournament?.overlayBase ?? tournament?.guarantee ?? prizePool;
  const overlayAdded =
    overlayLive &&
    overlayLedgerReady &&
    tournament?.overlayPerHead !== 0 &&
    prizePool !== overlayBase;
  const fieldSize = registered;
  const hasEntries = fieldSize > 0;
  const payouts = useMemo(
    () => (hasEntries ? calculatePayouts(fieldSize, prizePool) : []),
    [hasEntries, fieldSize, prizePool],
  );
  const hasField = registered > 0;
  const activePlayersCount = hasField ? remaining : Number.POSITIVE_INFINITY;
  const eliminatedNickByPlace = useMemo(() => nicknamesByPlace(tournament), [tournament]);

  useEffect(() => {
    if (localMode || !chipleaderId || !tournament) return;
    if (!remainingPlayers(tournament).some((p) => p.id === chipleaderId)) {
      setChipleader(null);
    }
  }, [chipleaderId, localMode, tournament, setChipleader]);

  if (localMode && !localClock.ready) {
    return (
      <div className="relative h-full w-full min-h-0 overflow-hidden text-white bg-[#0A0908]">
        <ScreenLoading label="Отдельный таймер…" />
      </div>
    );
  }

  if (!timerReady) {
    return (
      <div className="relative h-full w-full min-h-0 overflow-hidden text-white bg-[#0A0908]">
        <ScreenLoading label="Загрузка таймера…" />
      </div>
    );
  }

  if (!structure && !activeStructureId) return <Navigate to={SETTINGS_ROUTE} replace />;

  const currentLevel = structure?.levels[viewLevelIndex];
  const nextLevel = structure?.levels[viewLevelIndex + 1];
  const levelSeconds = Math.max(1, localMode
    ? (localClock.snapshot?.levelDurations[viewLevelIndex] ?? levelDurationSeconds)
    : levelDurationSeconds);
  const percent = Math.min(100, Math.max(0, (viewSecondsLeft / Math.max(1, levelSeconds)) * 100));
  const dashOffset = CIRCUMFERENCE - (percent / 100) * CIRCUMFERENCE;
  const isBreak = isBreakLevel(currentLevel);
  const currentBreakNote = breakComment(currentLevel);
  const levelNumber = currentLevel?.level ?? viewLevelIndex + 1;
  const blindsLabel = isBreak
    ? 'Перерыв'
    : currentLevel
      ? `${currentLevel.smallBlind.toLocaleString('ru-RU')} / ${currentLevel.bigBlind.toLocaleString('ru-RU')}`
      : '—';
  const anteLabel = isBreak
    ? `${currentLevel?.durationMinutes ?? 20} мин`
    : currentLevel && currentLevel.ante > 0
      ? `Ante ${currentLevel.ante.toLocaleString('ru-RU')}`
      : 'Ante —';
  const catalogForClock = structures.find((row) => row.id === structure?.id);
  const hideAnte = (catalogForClock ?? structure)?.noAnte === true;
  const levelBadge = isBreak
    ? currentLevel?.isLateRegEnd
      ? 'Конец реги'
      : 'Break'
    : `Level ${levelNumber}`;

  const winter = useWinterTheme().enabled;

  return (
    <div ref={setRootEl} className="relative h-full w-full min-h-0 overflow-hidden text-white bg-[#0A0908]">
      {winter ? <Snowfall hall /> : null}
      <div
        className={stage.scaled ? 'timer-stage absolute' : 'absolute inset-0'}
        style={stageStyle}
      >
        <div className="relative flex h-full w-full min-h-0 items-stretch gap-4 overflow-visible p-6 wide:p-8 pb-28">
          <div className="w-[240px] wide:w-[280px] shrink-0 flex flex-col min-h-0">
            <section className={`${GLASS} flex-1 min-h-0 overflow-y-auto`}>
              <p className="text-sm wide:text-lg font-800 uppercase tracking-[0.16em] text-[#D99962]">
                Гарантия очков
              </p>
              <p className="text-4xl wide:text-5xl font-black mt-3 leading-none tabular-nums text-[#F2D8A7]">
                {prizePool.toLocaleString('ru-RU')}
              </p>
              {overlayAdded ? (
                <p className="mt-2 text-xs wide:text-sm font-700 uppercase tracking-[0.14em] text-[#D99962]">
                  + оверлей
                </p>
              ) : null}

              <div className="mt-5 tabular-nums">
                {hasEntries ? (
                  <>
                    <p className="text-xs font-700 uppercase tracking-[0.14em] text-white/40 mb-3">
                      В очках: {payouts.length}{' '}
                      {isTeamBattleEvent(tournament) ? 'мест' : 'чел.'} ({itmSharePercent()}%)
                    </p>
                    {payouts.length === 0 ? (
                      <p className="text-sm font-600 text-white/40">Нет призовых мест</p>
                    ) : (
                      <div className="space-y-2.5">
                        {payouts.map(({ place, points }) => {
                          const teamBattle = isTeamBattleEvent(tournament);
                          const teamRow =
                            teamBattle && tournament
                              ? teamPrizeAtPlace(tournament, place, fieldSize)
                              : undefined;
                          const awarded = teamBattle
                            ? Boolean(teamRow)
                            : place > activePlayersCount;
                          const nickname = teamBattle
                            ? undefined
                            : awarded
                              ? eliminatedNickByPlace.get(place)
                              : undefined;
                          const label = teamBattle
                            ? timerTeamPlaceLabel(place, teamRow?.names)
                            : nickname ?? `${place} место`;
                          const shownPoints = teamBattle
                            ? prizePointsForTimerPlace(tournament, place, points, fieldSize)
                            : points;
                          return (
                            <div
                              key={place}
                              className={`flex justify-between items-baseline gap-3 rounded-lg px-2 py-1 -mx-2 ${
                                awarded ? 'opacity-50 text-[#A39B98] bg-black/20' : ''
                              }`}
                            >
                              <span
                                className={`text-lg wide:text-xl font-700 truncate ${
                                  awarded ? '' : 'text-white/70'
                                }`}
                              >
                                {label}
                              </span>
                              <span
                                className={`text-base wide:text-lg font-black tabular-nums shrink-0 ${
                                  awarded ? '' : 'text-[#D99962]'
                                }`}
                              >
                                {shownPoints.toLocaleString('ru-RU')} очков
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xl font-medium text-white/70">Идет подсчет распределения очков...</p>
                )}
              </div>
            </section>
          </div>

          <div className="flex w-[220px] min-h-0 min-w-0 shrink-0 flex-col gap-4 overflow-visible wide:w-[260px]">
            {tournament && (
              <section className={`${GLASS_TIGHT} text-center min-w-0`}>
                <p className="text-xs wide:text-sm font-800 uppercase tracking-[0.16em] text-white/40">
                  В ИГРЕ
                </p>
                <FitText compact maxPx={32} className="text-white">
                  {remaining}
                  <span className="text-white/35"> / {registered}</span>
                </FitText>
                {visitLine ? (
                  <p className="mt-1 text-xs font-600 text-white/60 wide:text-sm">
                    {visitLine}
                  </p>
                ) : null}
              </section>
            )}

            <section className={`${GLASS_TIGHT} text-center min-w-0`}>
              <p className="text-xs wide:text-sm font-800 uppercase tracking-[0.16em] text-white/40">
                СРЕДНИЙ СТЕК
              </p>
              <FitText compact maxPx={32} className="text-[#F2D8A7]">
                {financeLoading && transactions.length === 0 ? '…' : avgStack.toLocaleString('ru-RU')}
              </FitText>
              {avgBigBlinds != null && !(financeLoading && transactions.length === 0) ? (
                <p className="mt-1 text-base wide:text-lg font-800 leading-none tabular-nums text-[#D99962]">
                  ≈ {formatBigBlinds(avgBigBlinds)}
                </p>
              ) : null}
            </section>

            {chipleader && (
              <div className="relative z-[1] mt-auto w-full min-w-0 shrink-0">
                <img
                  src={characterImageForPlayer(chipleader.id, chipleader.nickname, equippedChar)}
                  alt=""
                  className="pointer-events-none absolute bottom-[calc(100%-12px)] left-1/2 z-20 h-[260px] w-auto max-w-none -translate-x-1/2 object-contain object-bottom"
                />
                <section className="relative z-10 w-full min-w-0 overflow-hidden rounded-2xl border border-white/[0.05] bg-white/[0.03] px-4 pb-3 pt-2 text-center backdrop-blur-sm">
                  <p className="text-[11px] font-800 uppercase tracking-[0.28em] text-[#D99962] wide:text-xs">
                    CHIPLEADER
                  </p>
                  <p className="mt-0.5 w-full truncate px-1 text-center text-lg font-black leading-tight text-white wide:text-xl">
                    {chipleader.nickname}
                  </p>
                  <FitText maxPx={32} className="text-[#D99962]">
                    {viewChipleaderStack != null ? viewChipleaderStack.toLocaleString('ru-RU') : '—'}
                  </FitText>
                </section>
              </div>
            )}
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center px-1 pt-0">
            <p className="mt-1 inline-block bg-gradient-to-r from-[#8C4C27] via-[#F2D8A7] to-[#D99962] bg-[length:200%_auto] bg-clip-text text-xl font-800 uppercase tracking-widest text-transparent animate-gradient wide:text-2xl">
              SHOWDOWN
            </p>
            <h1 className="mt-1 text-center text-2xl font-black uppercase leading-tight tracking-wide text-[#D99962] wide:text-3xl">
              {eventTitle}
            </h1>
            {viewMode === 'local' ? (
              <p className="mt-1 text-center text-sm font-800 uppercase tracking-[0.12em] text-[#F2D8A7]">
                Отдельный таймер
              </p>
            ) : null}

            <div
              className="relative mt-2 flex min-h-0 w-full flex-1 items-center justify-center"
              style={{ containerType: 'size' }}
            >
              <div className="relative aspect-square w-[min(100%,100cqh,38rem)] max-h-full">
                <svg
                  viewBox={`0 0 ${CIRCLE_SIZE} ${CIRCLE_SIZE}`}
                  className="pointer-events-none h-full w-full -rotate-90"
                  aria-hidden
                >
                  <defs>
                    <filter id="timer-glow" x="-20%" y="-20%" width="140%" height="140%">
                      <feGaussianBlur stdDeviation="3" result="blur" />
                      <feMerge>
                        <feMergeNode in="blur" />
                        <feMergeNode in="SourceGraphic" />
                      </feMerge>
                    </filter>
                  </defs>
                  <circle
                    cx={CIRCLE_SIZE / 2}
                    cy={CIRCLE_SIZE / 2}
                    r={RADIUS}
                    fill="none"
                    stroke="rgba(255,255,255,0.08)"
                    strokeWidth={STROKE}
                  />
                  <circle
                    cx={CIRCLE_SIZE / 2}
                    cy={CIRCLE_SIZE / 2}
                    r={RADIUS}
                    fill="none"
                    stroke="#D99962"
                    strokeWidth={STROKE}
                    strokeLinecap="round"
                    strokeDasharray={CIRCUMFERENCE}
                    strokeDashoffset={dashOffset}
                    filter="url(#timer-glow)"
                    className="transition-all duration-1000 linear"
                  />
                </svg>
                {/* Clip to the inner ring so type can be large without leaving the circle. */}
                <div
                  className="pointer-events-none absolute inset-[5%] overflow-hidden rounded-full px-4 text-center"
                  style={{ containerType: 'inline-size' }}
                >
                  <div className="flex h-full w-full origin-center scale-[0.855] flex-col items-center justify-center">
                    {isBreak ? (
                      <>
                        <p className="text-[clamp(1.5rem,18cqi,3.25rem)] font-black uppercase leading-none tracking-[0.12em] text-white">
                          ПЕРЕРЫВ
                        </p>
                        {currentBreakNote ? (
                          <p className="mt-2 max-w-full px-1 text-[clamp(0.95rem,8cqi,1.85rem)] font-800 leading-snug text-[#F2D8A7]">
                            {currentBreakNote}
                          </p>
                        ) : null}
                        <p className="mt-2 text-[clamp(2.4rem,33cqi,6.5rem)] font-black leading-none tabular-nums drop-shadow-[0_0_20px_rgba(217,153,98,0.5)]">
                          {formatClock(viewSecondsLeft)}
                        </p>
                      </>
                    ) : (
                      <>
                        <span className="rounded-full bg-[#D99962]/20 px-5 py-1 text-[clamp(1.05rem,11cqi,2rem)] font-bold uppercase tracking-widest text-[#D99962]">
                          {levelBadge}
                        </span>
                        <p className="mt-2 max-w-full px-0.5 text-[clamp(1.85rem,26cqi,5.5rem)] font-black leading-[1.05] text-white">
                          {blindsLabel}
                        </p>
                        {hideAnte ? null : (
                          <p className="mt-1.5 text-[clamp(1.2rem,14cqi,2.75rem)] font-700 text-[#F2D8A7]">
                            {anteLabel}
                          </p>
                        )}
                        <p className="mt-1.5 text-[clamp(2.4rem,33cqi,6.5rem)] font-black leading-none tabular-nums drop-shadow-[0_0_20px_rgba(217,153,98,0.5)]">
                          {formatClock(viewSecondsLeft)}
                        </p>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="absolute left-0 top-0 z-[1] h-full w-1/2 cursor-pointer bg-transparent"
                  aria-label="Минус одна минута"
                  onClick={() => viewAdjustSeconds(-60)}
                />
                <button
                  type="button"
                  className="absolute right-0 top-0 z-[1] h-full w-1/2 cursor-pointer bg-transparent"
                  aria-label="Плюс одна минута"
                  onClick={() => viewAdjustSeconds(60)}
                />
              </div>
            </div>

            <p className="mt-2.5 mb-1.5 shrink-0 text-center text-[1.24rem] font-bold leading-snug text-white/70 wide:text-[1.38rem]">
              Next Blinds:{' '}
              <span className="text-[#D99962]">
                {formatNextBlinds(nextLevel, { hideAnte })}
              </span>
            </p>
          </div>

          <div className="flex h-full min-h-0 w-64 shrink-0 flex-col items-end gap-2.5 overflow-hidden wide:w-80">
            <img
              src={asset('/SD.png')}
              alt="Showdown"
              className={`w-auto shrink-0 self-end object-contain opacity-90 ${
                hand ? 'h-20 wide:h-28' : 'h-40 wide:h-56'
              }`}
            />
            <section className={`${GLASS} w-full shrink-0 self-end space-y-3 text-right`}>
              {lateRegClosed ? (
                <p className="text-lg font-bold text-red-500">Регистрация закрыта</p>
              ) : timeToLateRegEnd != null ? (
                <div>
                  <p className="text-base wide:text-lg font-800 uppercase tracking-[0.08em] text-white/55">
                    Поздняя регистрация
                  </p>
                  <p className="text-xl wide:text-2xl font-black tabular-nums text-white mt-1">
                    {formatEta(timeToLateRegEnd)}
                  </p>
                </div>
              ) : null}
              {timeToNextBreak != null && (
                <div>
                  <p className="text-base wide:text-lg font-800 uppercase tracking-[0.08em] text-white/55">
                    Перерыв через
                  </p>
                  <p className="text-xl wide:text-2xl font-black tabular-nums text-white mt-1">
                    {formatEta(timeToNextBreak)}
                  </p>
                  {nextBreakNote ? (
                    <p className="mt-1 text-base wide:text-lg font-700 leading-snug text-[#F2D8A7]">
                      {nextBreakNote}
                    </p>
                  ) : null}
                </div>
              )}
              {timeToNextBreak == null && !lateRegClosed && timeToLateRegEnd == null && (
                <p className="text-xl text-white/35">Тайминги не заданы</p>
              )}
              {finish ? (
                <div>
                  <p className="text-base wide:text-lg font-800 uppercase tracking-[0.08em] text-white/55">
                    Конец ≈
                  </p>
                  <p className="text-xl wide:text-2xl font-black tabular-nums text-[#F2D8A7] mt-1">
                    {formatClockMinutes(finish.forecastEnd)}
                  </p>
                </div>
              ) : null}
            </section>
            {hand || (tournament && isBossEvent(tournament) && bossPlayers(tournament.participants).length > 0) ? (
              <section className="flex min-h-0 w-full flex-1 flex-col self-end overflow-hidden rounded-2xl border border-white/[0.05] bg-white/[0.03] px-3 pb-3 pt-3 text-center backdrop-blur-sm">
                {tournament && isBossEvent(tournament) ? (
                  (() => {
                    const bosses = bossPlayers(tournament.participants);
                    if (bosses.length === 0) return null;
                    return (
                      <div className="min-h-0 flex-1 overflow-y-auto text-left">
                        <p className="sticky top-0 bg-[#0A0908]/80 pb-1 text-sm wide:text-base font-800 uppercase tracking-[0.08em] text-[#f87171] backdrop-blur-sm">
                          BOSS · {bosses.length}
                        </p>
                        <ul className="mt-1 space-y-1">
                          {bosses.map((player) => (
                            <li
                              key={player.id}
                              className="truncate text-sm wide:text-base font-700 leading-snug text-white/90"
                            >
                              {player.nickname}
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })()
                ) : null}
                {hand ? (
                  <div className={`flex min-h-0 flex-col ${
                    tournament && isBossEvent(tournament) && bossPlayers(tournament.participants).length > 0
                      ? 'mt-3 shrink-0 border-t border-white/[0.06] pt-3'
                      : 'flex-1'
                  }`}>
                    <p className="shrink-0 text-base wide:text-lg font-800 uppercase tracking-[0.08em] text-white/55">
                      Рука дня
                    </p>
                    <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
                      <HandOfDayCards cards={hand} cardWidth={72} />
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
          </div>
        </div>

        <div className="absolute bottom-8 right-8 z-50 flex items-center pointer-events-auto rounded-2xl border border-white/[0.06] bg-transparent p-1.5">
          <div
            className={`min-w-0 overflow-hidden transition-opacity duration-200 ${
              controlsOpen ? 'w-max opacity-100' : 'pointer-events-none w-0 opacity-0'
            }`}
            inert={controlsOpen ? undefined : true}
          >
            <div className="flex w-max items-center gap-1 pr-1">
                  <ControlButton label="Назад к структурам" onClick={pressControl(() => navigate(SETTINGS_ROUTE))}>
                    <ArrowLeft size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton label="Случайный игрок" onClick={pressControl(() => setDrawOpen(true))}>
                    <Dices size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton label="Настройки" onClick={pressControl(() => setSettingsOpen(true))}>
                    <Settings size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton label="Длительность уровней" onClick={pressControl(() => setPaceOpen(true))} disabled={!structure}>
                    <Rows3 size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton
                    label="Предыдущий уровень"
                    onClick={pressControl(() => viewSkipLevel(-1))}
                    disabled={viewLevelIndex <= 0}
                  >
                    <SkipBack size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton label={viewRunning ? 'Пауза' : 'Запустить'} onClick={pressControl(pressPlay)}>
                    {viewRunning ? (
                      <Pause size={22} strokeWidth={2.2} fill="currentColor" />
                    ) : (
                      <Play size={22} strokeWidth={2.2} fill="currentColor" className="pl-1" />
                    )}
                  </ControlButton>
                  <ControlButton
                    label="Следующий уровень"
                    onClick={pressControl(() => viewSkipLevel(1))}
                    disabled={viewLevelIndex >= (structure?.levels.length ?? 1) - 1}
                  >
                    <SkipForward size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton label="Повторить уровень" onClick={pressControl(viewRestartLevel)}>
                    <RotateCcw size={22} strokeWidth={2.2} />
                  </ControlButton>
                  <ControlButton
                    label={fullscreen ? 'Выйти из полноэкранного режима' : 'Полный экран'}
                    onClick={pressControl(() => {
                      void toggleAppFullscreen().then(() => setFullscreen(isAppFullscreen()));
                    })}
                  >
                    {fullscreen ? (
                      <Minimize size={22} strokeWidth={2.2} />
                    ) : (
                      <Maximize size={22} strokeWidth={2.2} />
                    )}
                  </ControlButton>
            </div>
          </div>
          <ControlButton
            label={controlsOpen ? 'Свернуть управление' : 'Открыть управление'}
            onClick={() => setControlsOpen((open) => !open)}
          >
            {controlsOpen ? (
              <ChevronRight size={22} strokeWidth={2.4} />
            ) : (
              <ChevronLeft size={22} strokeWidth={2.4} />
            )}
          </ControlButton>
        </div>
      </div>

      {roleOpen ? (
        <TimerRoleModal
          title="Таймер"
          body={`Как основной открыт таймер на турнир ${mainTimerTitle}. Сделать этот таймер основным или побочным?`}
          primaryLabel="Основным"
          secondaryLabel="Побочным"
          onPrimary={() => chooseTimerRole('main')}
          onSecondary={() => chooseTimerRole('side')}
          onClose={() => setRoleOpen(false)}
        />
      ) : null}
      {drawOpen && <TimerDrawModal tournament={tournament} onClose={() => setDrawOpen(false)} />}
      {paceOpen && structure && finish ? (
        <BlindPaceModal
          levels={structure.levels}
          currentIndex={viewLevelIndex}
          forecastEnd={finish.forecastEnd}
          targetEnd={finish.targetEnd}
          nowMinutes={finish.nowMinutes}
          onClose={() => setPaceOpen(false)}
          onAccept={(levels) => {
            if (viewApplyDurations(levels)) setPaceOpen(false);
          }}
        />
      ) : null}

      {settingsOpen && (
        <div className="absolute inset-0 z-[60] flex items-end justify-center">
          <button
            type="button"
            className="absolute inset-0 bg-black/65"
            aria-label="Закрыть настройки"
            onClick={() => setSettingsOpen(false)}
          />
          <div
            className="relative w-full max-w-[480px] max-h-[80vh] rounded-t-3xl px-4 pt-4 pb-8 overflow-y-auto"
            style={{ background: '#1A1411', border: '1px solid rgba(217,153,98,0.28)' }}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[15px] font-800 uppercase tracking-wide text-white">Настройки таймера</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center"
                style={{ background: 'rgba(255,255,255,0.06)' }}
                aria-label="Закрыть"
              >
                <X size={16} style={{ color: '#A39B98' }} />
              </button>
            </div>
            {localMode ? (
              <TimerSessionFields
                binding={{
                  tournamentId: tournamentIdParam,
                  chipleaderId: localClock.snapshot?.chipleaderId ?? null,
                  chipleaderStack: localClock.snapshot?.chipleaderStack ?? null,
                  handOfDay: localClock.handOfDay,
                  setChipleader: localClock.setChipleader,
                  setChipleaderStack: localClock.setChipleaderStack,
                  setHandOfDay: localClock.setHandOfDay,
                }}
              />
            ) : (
              <TimerSessionFields />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
