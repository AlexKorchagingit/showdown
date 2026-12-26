import { safeLocalStorage } from './safeStorage';
import { createLatestWriteQueue } from './latestWriteQueue';
import {
  defaultRubyWheelState,
  parseRubyWheelState,
  rubyWheelHasSavedData,
  RUBY_WHEEL_STORAGE_KEY,
  type RubyWheelState,
} from './rubyWheel';
import {
  loadRubyWheelSnapshot,
  RubyWheelUnavailableError,
  saveRubyWheelSnapshot,
} from './rubyWheelApi';

export function readLocalRubyWheel(): RubyWheelState {
  const raw = safeLocalStorage.getItem(RUBY_WHEEL_STORAGE_KEY);
  if (!raw) return defaultRubyWheelState();
  try {
    return parseRubyWheelState(JSON.parse(raw) as unknown);
  } catch {
    return defaultRubyWheelState();
  }
}

export function writeLocalRubyWheel(state: RubyWheelState): void {
  safeLocalStorage.setItem(RUBY_WHEEL_STORAGE_KEY, JSON.stringify(state));
}

let remoteAvailable: boolean | null = null;
let saveErrorHandler: ((error: unknown) => void) | null = null;

export function onRubyWheelSaveError(handler: ((error: unknown) => void) | null): void {
  saveErrorHandler = handler;
}

const queueRemoteSave = createLatestWriteQueue<RubyWheelState>(async (state) => {
  if (remoteAvailable === false) return;
  const saved = await saveRubyWheelSnapshot(state);
  remoteAvailable = true;
  writeLocalRubyWheel(saved);
}, (error) => {
  if (error instanceof RubyWheelUnavailableError) {
    remoteAvailable = false;
    return;
  }
  saveErrorHandler?.(error);
});

/** Server is the club copy; the local cache keeps the last confirmed wheel after a reload. */
export async function loadRubyWheel(): Promise<RubyWheelState> {
  const local = readLocalRubyWheel();
  try {
    const remote = await loadRubyWheelSnapshot();
    remoteAvailable = true;
    if (!rubyWheelHasSavedData(remote) && rubyWheelHasSavedData(local)) {
      writeLocalRubyWheel(local);
      queueRemoteSave(local);
      return local;
    }
    writeLocalRubyWheel(remote);
    return remote;
  } catch (error) {
    if (error instanceof RubyWheelUnavailableError) remoteAvailable = false;
    return local;
  }
}

export function persistRubyWheel(state: RubyWheelState): void {
  writeLocalRubyWheel(state);
  queueRemoteSave(state);
}
