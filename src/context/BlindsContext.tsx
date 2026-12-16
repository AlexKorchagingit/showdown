import { useLocation } from 'react-router-dom';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  addBlindStructure,
  BLIND_STRUCTURES_STORAGE_KEY,
  blindStructuresFingerprint,
  durationSeconds,
  isCatalogBlindStructures,
  persistBlindStructuresLocal,
  readBlindStructuresLocalMeta,
  replaceBlindStructure,
  seedBlindStructures,
  withTripleLifeLadderCopyMigration,
  type BlindLevel,
  type BlindStructure,
  type LevelListChange,
} from '../data/blindStructures';
import {
  beginBlindStructuresSave,
  blindStructuresSaveInFlight,
  loadBlindStructuresRevision,
  loadBlindStructuresSnapshot,
  queueBlindStructuresSave,
} from '../lib/blindStructuresApi';
import {
  BLIND_STRUCTURES_CHANNEL,
  BLIND_STRUCTURES_ROW_ID,
  blindStructuresRevisionMatches,
  makeBlindStructuresSnapshot,
  parseBlindStructuresSnapshot,
  parseBlindStructuresStorageSnapshot,
  planBlindStructuresRemoteApply,
  type BlindStructuresRemoteApplyOptions,
  type BlindStructuresSnapshot,
} from '../lib/blindStructuresSync';
import {
  playLevelUp,
  unlockBlindsAudio,
} from '../lib/blindsAudio';
import { BLINDS_SETTINGS_ROUTE, shouldKeepLiveTimer, TIMER_ROUTE, TIMER_SYNC_POLL_MS } from '../lib/timerTournament';
import { normalizeHandCards, type HandOfDay } from '../lib/pokerCards';
import { supabase } from '../lib/supabase';
import { useUser } from './UserContext';
import {
  TIMER_SESSION_CACHE_KEY,
  TIMER_SESSION_CHANNEL,
  TIMER_SESSION_ROW_ID,
  computeLiveClock,
  durationsFromStructure,
  emptyTimerSnapshot,
  freezeTimerSnapshot,
  parseTimerSnapshot,
  readTimerSessionCache,
  shouldApplyRemoteTimer,
  structureWithLiveLevels,
  timerPatchForSavedStructure,
  timerPatchForStructure,
  writeTimerSessionCache,
  cloneTimerLevels,
  type TimerSnapshot,
} from '../lib/timerSession';
import {
  loadTimerSession,
  queueTimerSessionSave,
} from '../lib/timerSessionApi';
import { patchSideTimerForStructure, removeLocalTournamentTimer, writeSideTimer } from '../lib/localTournamentTimer';

interface BlindsState {
  structures: BlindStructure[];
  snapshot: TimerSnapshot;
  levelIndex: number;
  secondsLeft: number;
  isRunning: boolean;
  linkedTournamentId: string | null;
  chipleaderId: string | null;
  chipleaderStack: number | null;
  levelUpNonce: number;
}

type BlindsAction =
  | { type: 'add'; structure: BlindStructure }
  | { type: 'replace'; structure: BlindStructure }
  | { type: 'setStructures'; structures: BlindStructure[] }
  | { type: 'commit'; snapshot: TimerSnapshot; now: number; silent?: boolean }
  | { type: 'tick'; now: number };

function findStructure(state: BlindsState, id: string | null): BlindStructure | undefined {
  if (!id) return undefined;
  return state.structures.find((s) => s.id === id);
}

function applySnapshot(
  state: BlindsState,
  snapshot: TimerSnapshot,
  now: number,
  silent = false,
): BlindsState {
  const live = computeLiveClock(snapshot, now);
  const leveledUp = !silent && live.levelIndex > state.levelIndex;
  return {
    ...state,
    snapshot,
    levelIndex: live.levelIndex,
    secondsLeft: live.secondsLeft,
    isRunning: live.isRunning,
    linkedTournamentId: snapshot.tournamentId,
    chipleaderId: snapshot.chipleaderId,
    chipleaderStack: snapshot.chipleaderStack,
    levelUpNonce: leveledUp ? state.levelUpNonce + 1 : state.levelUpNonce,
  };
}

function replaceStructureList(structures: BlindStructure[], next: BlindStructure): BlindStructure[] {
  const index = structures.findIndex((row) => row.id === next.id);
  if (index < 0) return [...structures, next];
  return structures.map((row, i) => (i === index ? next : row));
}

function reducer(state: BlindsState, action: BlindsAction): BlindsState {
  switch (action.type) {
    case 'add':
      return { ...state, structures: [...state.structures, action.structure] };
    case 'replace':
      return { ...state, structures: replaceStructureList(state.structures, action.structure) };
    case 'setStructures':
      return { ...state, structures: action.structures };
    case 'commit':
      return applySnapshot(state, action.snapshot, action.now, action.silent);
    case 'tick': {
      const live = computeLiveClock(state.snapshot, action.now);
      if (
        !live.isRunning &&
        !state.isRunning &&
        live.levelIndex === state.levelIndex &&
        live.secondsLeft === state.secondsLeft
      ) {
        return state;
      }
      return applySnapshot(state, state.snapshot, action.now);
    }
    default:
      return state;
  }
}

function bootState(): BlindsState {
  const snapshot = readTimerSessionCache() ?? emptyTimerSnapshot();
  const live = computeLiveClock(snapshot);
  return {
    structures: seedBlindStructures(),
    snapshot,
    levelIndex: live.levelIndex,
    secondsLeft: live.secondsLeft,
    isRunning: live.isRunning,
    linkedTournamentId: snapshot.tournamentId,
    chipleaderId: snapshot.chipleaderId,
    chipleaderStack: snapshot.chipleaderStack,
    levelUpNonce: 0,
  };
}

interface BlindsContextValue {
  timerReady: boolean;
  structures: BlindStructure[];
  activeStructureId: string | null;
  levelIndex: number;
  secondsLeft: number;
  levelDurationSeconds: number;
  isRunning: boolean;
  activeStructure: BlindStructure | undefined;
  addStructure: (structure: BlindStructure) => void;
  /** Removes a structure from the club catalog. Returns false when it is the last one. */
  removeStructure: (structureId: string) => boolean;
  updateStructure: (structure: BlindStructure, change?: LevelListChange) => void;
  updateLevels: (structureId: string, levels: BlindLevel[], change?: LevelListChange) => void;
  /** Tonight's clock only. The shared catalog ladder stays as it was. */
  applyLiveLevelDurations: (levels: BlindLevel[]) => boolean;
  ensureTimer: (structureId: string | null) => void;
  setRunning: (value: boolean) => void;
  restartLevel: () => void;
  skipLevel: (delta: -1 | 1) => void;
  adjustSeconds: (delta: number) => void;
  linkedTournamentId: string | null;
  chipleaderId: string | null;
  chipleaderStack: number | null;
  setLinkedTournament: (tournamentId: string | null) => void;
  /** Make this clock the floor timer. The previous floor clock becomes the only side timer. */
  installMainTimer: (next: TimerSnapshot) => void;
  setChipleader: (userId: string | null) => void;
  setChipleaderStack: (value: number | null) => void;
  liveLevels: BlindLevel[] | undefined;
  handOfDay: HandOfDay | undefined;
  setHandOfDay: (hand: HandOfDay) => void;
}

const BlindsContext = createContext<BlindsContextValue | null>(null);

function openBroadcastChannel(name: string): BroadcastChannel | null {
  try {
    if (typeof BroadcastChannel === 'undefined') return null;
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

export function BlindsProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const onTimerScreen = location.pathname === TIMER_ROUTE;
  const privateClock = /(?:^|[?&])(?:local|candidate)=1(?:&|$)/.test(location.search);
  const onStructuresScreen = location.pathname === BLINDS_SETTINGS_ROUTE;
  const syncScreenRef = useRef({ timer: onTimerScreen, structures: onStructuresScreen });
  syncScreenRef.current = { timer: onTimerScreen, structures: onStructuresScreen };
  const refreshTimerRef = useRef<() => void>(() => {});
  const refreshStructuresRef = useRef<(forceFull: boolean) => void>(() => {});
  const { isAdmin } = useUser();
  const [state, dispatch] = useReducer(reducer, undefined, bootState);
  const [timerReady, setTimerReady] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const readyRef = useRef(false);
  const lastWriteIdRef = useRef(state.snapshot.writeId);
  const persistTimerRef = useRef<number | null>(null);
  const persistStructuresTimerRef = useRef<number | null>(null);
  const pendingStructuresRef = useRef<BlindStructuresSnapshot | null>(null);
  const prevNonceRef = useRef(0);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const structuresChannelRef = useRef<BroadcastChannel | null>(null);
  const structuresMetaRef = useRef(readBlindStructuresLocalMeta());
  const lastStructuresWriteIdRef = useRef(structuresMetaRef.current.writeId);

  const publish = useCallback((snapshot: TimerSnapshot, persist: 'now' | 'debounce' | 'none') => {
    lastWriteIdRef.current = snapshot.writeId;
    writeTimerSessionCache(snapshot);
    try {
      channelRef.current?.postMessage(snapshot);
    } catch {
      /* channel closed */
    }
    if (persist === 'none') return;
    if (persistTimerRef.current) {
      window.clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    }
    if (persist === 'debounce') {
      persistTimerRef.current = window.setTimeout(() => {
        persistTimerRef.current = null;
        queueTimerSessionSave(snapshot);
      }, 400);
      return;
    }
    queueTimerSessionSave(snapshot);
  }, []);

  const commit = useCallback(
    (patch: Partial<TimerSnapshot>, options?: { persist?: 'now' | 'debounce' | 'none'; silent?: boolean }) => {
      const now = Date.now();
      const snapshot = freezeTimerSnapshot(stateRef.current.snapshot, patch, now);
      dispatch({ type: 'commit', snapshot, now, silent: options?.silent });
      publish(snapshot, options?.persist ?? 'now');
    },
    [publish],
  );

  const applyRemote = useCallback((snapshot: TimerSnapshot, silent: boolean) => {
    if (snapshot.writeId === lastWriteIdRef.current) return;
    if (!shouldApplyRemoteTimer(stateRef.current.snapshot, snapshot)) return;
    lastWriteIdRef.current = snapshot.writeId;
    writeTimerSessionCache(snapshot);
    dispatch({ type: 'commit', snapshot, now: Date.now(), silent });
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      readyRef.current = true;
      setTimerReady(true);
      return;
    }
    setTimerReady(false);
    let cancelled = false;
    let remoteRequest: Promise<TimerSnapshot | null> | null = null;
    const refreshRemote = async () => {
      if (remoteRequest) return await remoteRequest;
      const request = loadTimerSession();
      remoteRequest = request;
      try {
        return await request;
      } finally {
        if (remoteRequest === request) remoteRequest = null;
      }
    };
    const channel = openBroadcastChannel(TIMER_SESSION_CHANNEL);
    channelRef.current = channel;
    if (channel) {
      channel.onmessage = (event) => {
        const snapshot = parseTimerSnapshot(event.data);
        if (snapshot) applyRemote(snapshot, true);
      };
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== TIMER_SESSION_CACHE_KEY || !event.newValue) return;
      const snapshot = parseTimerSnapshot(event.newValue);
      if (snapshot) applyRemote(snapshot, true);
    };
    window.addEventListener('storage', onStorage);

    void (async () => {
      try {
        const remote = await refreshRemote();
        if (cancelled) return;
        if (remote) applyRemote(remote, true);
      } catch (error) {
        console.error(error);
      } finally {
        if (!cancelled) {
          readyRef.current = true;
          setTimerReady(true);
        }
      }
    })();

    const pullTimer = () => {
      void refreshRemote()
        .then((remote) => {
          if (remote) applyRemote(remote, true);
        })
        .catch((error) => {
          console.error(error);
        });
    };
    refreshTimerRef.current = pullTimer;

    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pullTimer();
    }, TIMER_SYNC_POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') pullTimer();
    };
    document.addEventListener('visibilitychange', onVisible);

    let realtime: ReturnType<typeof supabase.channel> | null = null;
    realtime = supabase
      .channel('blinds-timer-session')
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'timer_sessions', filter: `id=eq.${TIMER_SESSION_ROW_ID}` },
        (payload) => {
          const row = payload.new as { payload?: unknown } | undefined;
          const snapshot = parseTimerSnapshot(row?.payload);
          if (snapshot) applyRemote(snapshot, true);
        })
      .subscribe();

    return () => {
      cancelled = true;
      refreshTimerRef.current = () => {};
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(poll);
      if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
      channel?.close();
      channelRef.current = null;
      if (realtime) void supabase.removeChannel(realtime);
    };
  }, [applyRemote, isAdmin]);

  useEffect(() => {
    const id = window.setInterval(() => {
      dispatch({ type: 'tick', now: Date.now() });
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (state.levelUpNonce === 0 || state.levelUpNonce === prevNonceRef.current) return;
    prevNonceRef.current = state.levelUpNonce;
    if (!onTimerScreen || privateClock) return;
    playLevelUp();
  }, [state.levelUpNonce, onTimerScreen, privateClock]);

  const syncTimerToStructure = useCallback(
    (structure: BlindStructure, change?: LevelListChange) => {
      const snapshot = stateRef.current.snapshot;
      const patch = timerPatchForSavedStructure(snapshot, structure, change);
      if (patch) commit(patch, { persist: 'now', silent: true });
      patchSideTimerForStructure(structure, change, Date.now(), snapshot.tournamentId);
    },
    [commit],
  );

  const publishStructures = useCallback(
    (structures: BlindStructure[], persist: 'now' | 'debounce') => {
      const migrated = withTripleLifeLadderCopyMigration(
        structures,
        structuresMetaRef.current.migrations ?? [],
      );
      const snapshot = makeBlindStructuresSnapshot(
        migrated.structures,
        structuresMetaRef.current.revision,
        migrated.migrations,
      );
      structuresMetaRef.current = {
        revision: snapshot.revision,
        writeId: snapshot.writeId,
        updatedAt: snapshot.updatedAt,
        migrations: snapshot.migrations,
      };
      lastStructuresWriteIdRef.current = snapshot.writeId;
      persistBlindStructuresLocal(migrated.structures, structuresMetaRef.current);
      pendingStructuresRef.current = snapshot;
      try {
        structuresChannelRef.current?.postMessage(snapshot);
      } catch {
        /* channel closed */
      }
      if (persistStructuresTimerRef.current) {
        window.clearTimeout(persistStructuresTimerRef.current);
        persistStructuresTimerRef.current = null;
      }
      if (persist === 'debounce') {
        persistStructuresTimerRef.current = window.setTimeout(() => {
          persistStructuresTimerRef.current = null;
          beginBlindStructuresSave();
          pendingStructuresRef.current = null;
          queueBlindStructuresSave(snapshot);
        }, 400);
        return;
      }
      beginBlindStructuresSave();
      pendingStructuresRef.current = null;
      queueBlindStructuresSave(snapshot);
    },
    [],
  );

  const applyRemoteStructures = useCallback(
    (snapshot: BlindStructuresSnapshot, options?: BlindStructuresRemoteApplyOptions) => {
      if (snapshot.writeId === lastStructuresWriteIdRef.current) return;
      const current = stateRef.current.structures;
      const plan = planBlindStructuresRemoteApply(
        {
          ...structuresMetaRef.current,
          custom: !isCatalogBlindStructures(current),
          fingerprint: blindStructuresFingerprint(current),
        },
        snapshot,
        options,
      );
      if (plan.kind === 'keep') return;
      if (
        plan.kind === 'replace' &&
        (blindStructuresSaveInFlight() || pendingStructuresRef.current)
      ) {
        return;
      }
      if (plan.kind === 'upload') {
        publishStructures(current, 'now');
        return;
      }
      lastStructuresWriteIdRef.current = plan.writeId;
      structuresMetaRef.current = {
        revision: plan.revision,
        writeId: plan.writeId,
        updatedAt: plan.updatedAt,
        migrations: plan.migrations,
      };
      if (plan.kind === 'meta') {
        persistBlindStructuresLocal(current, structuresMetaRef.current);
      } else {
        persistBlindStructuresLocal(plan.structures, structuresMetaRef.current);
        dispatch({ type: 'setStructures', structures: plan.structures });
      }
      if (plan.republish) {
        publishStructures(plan.kind === 'replace' ? plan.structures : current, 'now');
      }
    },
    [publishStructures],
  );

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    let remoteRequest: Promise<BlindStructuresSnapshot | null> | null = null;
    const refreshRemote = async (forceFull: boolean) => {
      if (remoteRequest) return await remoteRequest;
      const request = (async () => {
        if (!forceFull) {
          const probe = await loadBlindStructuresRevision();
          if (probe && blindStructuresRevisionMatches(structuresMetaRef.current, probe)) {
            return null;
          }
        }
        return loadBlindStructuresSnapshot();
      })();
      remoteRequest = request;
      try {
        return await request;
      } finally {
        if (remoteRequest === request) remoteRequest = null;
      }
    };
    const pullStructures = (forceFull: boolean) => {
      void refreshRemote(forceFull)
        .then((remote) => {
          if (remote) applyRemoteStructures(remote);
        })
        .catch((error) => {
          console.error(error);
        });
    };
    refreshStructuresRef.current = pullStructures;
    const channel = openBroadcastChannel(BLIND_STRUCTURES_CHANNEL);
    structuresChannelRef.current = channel;
    if (channel) {
      channel.onmessage = (event) => {
        const snapshot = parseBlindStructuresSnapshot(event.data);
        if (snapshot) applyRemoteStructures(snapshot);
      };
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== BLIND_STRUCTURES_STORAGE_KEY || !event.newValue) return;
      const snapshot = parseBlindStructuresStorageSnapshot(event.newValue);
      if (snapshot) applyRemoteStructures(snapshot);
    };
    window.addEventListener('storage', onStorage);

    void refreshRemote(true)
      .then((remote) => {
        if (cancelled) return;
        if (!remote) {
          publishStructures(stateRef.current.structures, 'now');
          return;
        }
        applyRemoteStructures(remote, { allowUpload: true, allowRepublishMigration: true });
      })
      .catch((error) => {
        console.error(error);
    });

    const poll = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      pullStructures(syncScreenRef.current.structures);
    }, TIMER_SYNC_POLL_MS);

    const realtime = supabase
      .channel('blinds-structures-sync')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'timer_sessions',
          filter: `id=eq.${BLIND_STRUCTURES_ROW_ID}`,
        },
        (payload) => {
          const row = payload.new as { payload?: unknown } | undefined;
          const snapshot = parseBlindStructuresSnapshot(row?.payload);
          if (snapshot) applyRemoteStructures(snapshot);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      refreshStructuresRef.current = () => {};
      window.removeEventListener('storage', onStorage);
      window.clearInterval(poll);
      if (persistStructuresTimerRef.current) {
        window.clearTimeout(persistStructuresTimerRef.current);
        persistStructuresTimerRef.current = null;
      }
      const pending = pendingStructuresRef.current;
      if (pending) {
        pendingStructuresRef.current = null;
        beginBlindStructuresSave();
        queueBlindStructuresSave(pending);
      }
      channel?.close();
      structuresChannelRef.current = null;
      void supabase.removeChannel(realtime);
    };
  }, [applyRemoteStructures, isAdmin, publishStructures]);

  useEffect(() => {
    if (!isAdmin || !onTimerScreen) return;
    refreshTimerRef.current();
  }, [isAdmin, onTimerScreen]);

  useEffect(() => {
    if (!isAdmin || !onStructuresScreen) return;
    refreshStructuresRef.current(true);
  }, [isAdmin, onStructuresScreen]);

  const addStructure = useCallback(
    (structure: BlindStructure) => {
      addBlindStructure(structure);
      dispatch({ type: 'add', structure });
      publishStructures([...stateRef.current.structures, structure], 'now');
    },
    [publishStructures],
  );

  const removeStructure = useCallback(
    (structureId: string): boolean => {
      const current = stateRef.current.structures;
      if (current.length <= 1 || !current.some((row) => row.id === structureId)) return false;
      const next = current.filter((row) => row.id !== structureId);
      dispatch({ type: 'setStructures', structures: next });
      publishStructures(next, 'now');
      // A stopped timer must not keep pointing at a ladder that no longer exists.
      const snapshot = stateRef.current.snapshot;
      if (snapshot.structureId === structureId && !computeLiveClock(snapshot).isRunning) {
        commit(
          {
            structureId: null,
            tournamentId: null,
            levelIndex: 0,
            secondsLeft: 20 * 60,
            isRunning: false,
            levelDurations: [20 * 60],
            levels: undefined,
            chipleaderId: null,
            chipleaderStack: null,
            handOfDay: undefined,
          },
          { persist: 'now', silent: true },
        );
      }
      return true;
    },
    [commit, publishStructures],
  );

  const updateStructure = useCallback(
    (structure: BlindStructure, change?: LevelListChange) => {
      replaceBlindStructure(structure);
      dispatch({ type: 'replace', structure });
      publishStructures(replaceStructureList(stateRef.current.structures, structure), 'debounce');
      syncTimerToStructure(structure, change);
    },
    [publishStructures, syncTimerToStructure],
  );

  const updateLevels = useCallback(
    (structureId: string, levels: BlindLevel[], change?: LevelListChange) => {
      const current = stateRef.current.structures.find((row) => row.id === structureId);
      if (!current) return;
      const next = { ...current, levels };
      replaceBlindStructure(next);
      dispatch({ type: 'replace', structure: next });
      publishStructures(replaceStructureList(stateRef.current.structures, next), 'debounce');
      syncTimerToStructure(next, change);
    },
    [publishStructures, syncTimerToStructure],
  );

  const applyLiveLevelDurations = useCallback((levels: BlindLevel[]) => {
    const snapshot = stateRef.current.snapshot;
    const structure = stateRef.current.structures.find((row) => row.id === snapshot.structureId);
    if (!structure) return false;
    const next = { ...structure, levels: cloneTimerLevels(levels) };
    const patch = timerPatchForStructure(snapshot, next) ?? {
      levelDurations: durationsFromStructure(next),
      levels: next.levels,
    };
    commit(patch, { persist: 'now' });
    return true;
  }, [commit]);

  const ensureTimer = useCallback(
    (structureId: string | null) => {
      if (!structureId || !readyRef.current) return;
      const current = stateRef.current;
      const live = computeLiveClock(current.snapshot);
      const structure = current.structures.find((row) => row.id === structureId);
      if (!structure) return;
      if (current.snapshot.structureId === structureId) {
        if (!current.snapshot.levels?.length) syncTimerToStructure(structure);
        return;
      }
      if (live.isRunning) return;
      const durations = durationsFromStructure(structure);
      const liveLadder = cloneTimerLevels(structure.levels);
      commit(
        {
          structureId,
          levelIndex: 0,
          secondsLeft: durations[0] ?? 20 * 60,
          isRunning: false,
          levelDurations: durations,
          ...(liveLadder.length ? { levels: liveLadder } : {}),
        },
        { persist: 'now', silent: true },
      );
    },
    [commit, syncTimerToStructure],
  );

  const setRunning = useCallback(
    (value: boolean) => {
      if (value) unlockBlindsAudio();
      commit({ isRunning: value });
    },
    [commit],
  );

  const restartLevel = useCallback(() => {
    const current = stateRef.current;
    const live = computeLiveClock(current.snapshot);
    const duration = current.snapshot.levelDurations[live.levelIndex] ?? 20 * 60;
    commit({
      levelIndex: live.levelIndex,
      secondsLeft: duration,
      isRunning: false,
    });
  }, [commit]);

  const skipLevel = useCallback(
    (delta: -1 | 1) => {
      const current = stateRef.current;
      const live = computeLiveClock(current.snapshot);
      const last = Math.max(0, current.snapshot.levelDurations.length - 1);
      const nextIndex = Math.min(last, Math.max(0, live.levelIndex + delta));
      if (nextIndex === live.levelIndex) {
        if (delta < 0) {
          commit({
            secondsLeft: current.snapshot.levelDurations[nextIndex] ?? live.secondsLeft,
            isRunning: false,
          });
        }
        return;
      }
      commit({
        levelIndex: nextIndex,
        secondsLeft: current.snapshot.levelDurations[nextIndex] ?? 20 * 60,
      });
    },
    [commit],
  );

  const adjustSeconds = useCallback(
    (delta: number) => {
      const live = computeLiveClock(stateRef.current.snapshot);
      commit({ secondsLeft: Math.max(0, live.secondsLeft + delta) });
    },
    [commit],
  );

  const installMainTimer = useCallback((next: TimerSnapshot) => {
    if (!next.tournamentId) return;
    const current = stateRef.current.snapshot;
    if (current.tournamentId && current.tournamentId !== next.tournamentId) {
      writeSideTimer(freezeTimerSnapshot(current, {}));
    }
    removeLocalTournamentTimer(next.tournamentId);
    if (next.isRunning) unlockBlindsAudio();
    const sameEvent = next.tournamentId === current.tournamentId;
    commit({
      tournamentId: next.tournamentId,
      structureId: next.structureId,
      levelIndex: next.levelIndex,
      secondsLeft: next.secondsLeft,
      isRunning: next.isRunning,
      levelDurations: next.levelDurations,
      levels: next.levels,
      handOfDay: next.handOfDay,
      chipleaderId: sameEvent ? current.chipleaderId : null,
      chipleaderStack: sameEvent ? current.chipleaderStack : null,
      avgStackOverride: sameEvent ? current.avgStackOverride : null,
      totalEntries: sameEvent ? current.totalEntries : null,
      rebuyCount: sameEvent ? current.rebuyCount : null,
    }, { persist: 'now', silent: true });
  }, [commit]);

  const setLinkedTournament = useCallback(
    (tournamentId: string | null) => {
      const current = stateRef.current.snapshot;
      const live = computeLiveClock(current);
      if (shouldKeepLiveTimer({
        liveTournamentId: current.tournamentId,
        nextTournamentId: tournamentId,
        isRunning: live.isRunning,
      })) return;
      commit({
        tournamentId,
        chipleaderId: tournamentId === current.tournamentId ? current.chipleaderId : null,
        chipleaderStack: tournamentId === current.tournamentId ? current.chipleaderStack : null,
        handOfDay: tournamentId === current.tournamentId ? current.handOfDay : undefined,
      });
    },
    [commit],
  );

  const setHandOfDay = useCallback(
    (hand: HandOfDay) => {
      commit({ handOfDay: { on: hand.on, cards: normalizeHandCards(hand.cards) } });
    },
    [commit],
  );

  const setChipleader = useCallback(
    (userId: string | null) => {
      const current = stateRef.current.snapshot;
      commit({
        chipleaderId: userId,
        chipleaderStack: userId === current.chipleaderId ? current.chipleaderStack : null,
      });
    },
    [commit],
  );

  const setChipleaderStack = useCallback(
    (value: number | null) => {
      commit({ chipleaderStack: value }, { persist: 'debounce' });
    },
    [commit],
  );

  const catalogActive = findStructure(state, state.snapshot.structureId);
  const activeStructure = structureWithLiveLevels(catalogActive, state.snapshot);
  const levelDurationSeconds =
    state.snapshot.levelDurations[state.levelIndex] ??
    durationSeconds(activeStructure?.levels[state.levelIndex], activeStructure?.levelDuration);

  const value = useMemo<BlindsContextValue>(
    () => ({
      timerReady,
      structures: state.structures,
      activeStructureId: state.snapshot.structureId,
      levelIndex: state.levelIndex,
      secondsLeft: state.secondsLeft,
      levelDurationSeconds,
      isRunning: state.isRunning,
      activeStructure,
      addStructure,
      removeStructure,
      updateStructure,
      updateLevels,
      applyLiveLevelDurations,
      ensureTimer,
      setRunning,
      restartLevel,
      skipLevel,
      adjustSeconds,
      linkedTournamentId: state.linkedTournamentId,
      chipleaderId: state.chipleaderId,
      chipleaderStack: state.chipleaderStack,
      setLinkedTournament,
      installMainTimer,
      setChipleader,
      setChipleaderStack,
      liveLevels: state.snapshot.levels,
      handOfDay: state.snapshot.handOfDay,
      setHandOfDay,
    }),
    [
      timerReady,
      state,
      levelDurationSeconds,
      activeStructure,
      addStructure,
      removeStructure,
      updateStructure,
      updateLevels,
      applyLiveLevelDurations,
      ensureTimer,
      setRunning,
      restartLevel,
      skipLevel,
      adjustSeconds,
      setLinkedTournament,
      installMainTimer,
      setChipleader,
      setChipleaderStack,
      setHandOfDay,
    ],
  );

  return <BlindsContext.Provider value={value}>{children}</BlindsContext.Provider>;
}

export function useBlinds() {
  const ctx = useContext(BlindsContext);
  if (!ctx) throw new Error('useBlinds must be used within BlindsProvider');
  return ctx;
}
