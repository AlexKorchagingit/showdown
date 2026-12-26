export const RUBY_WHEEL_STORAGE_KEY = 'showdown.ruby-wheel.v1';
export const RUBY_WHEEL_ROW_ID = 'ruby-wheel';
export const RUBY_WHEEL_MAX_WORDS = 80;
export const RUBY_WHEEL_MAX_WORD_LENGTH = 48;

export type RubyWheelWord = {
  id: string;
  text: string;
};

export type RubyWheelHistoryEntry = {
  id: string;
  attempt: number;
  wordId: string;
  wordText: string;
  spunAt: string;
  excluded: boolean;
};

export type RubyWheelLastResult = {
  wordText: string;
  excluded: boolean;
};

export type RubyWheelState = {
  v: 1;
  words: RubyWheelWord[];
  activeIds: string[];
  excludedIds: string[];
  history: RubyWheelHistoryEntry[];
  autoExclude: boolean;
  lastResult: RubyWheelLastResult | null;
};

export type AddWordsResult = {
  state: RubyWheelState;
  added: string[];
  duplicates: string[];
  rejected: string[];
};

function newId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeWordKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru-RU');
}

export function defaultRubyWheelState(): RubyWheelState {
  return {
    v: 1,
    words: [],
    activeIds: [],
    excludedIds: [],
    history: [],
    autoExclude: false,
    lastResult: null,
  };
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function parseWord(raw: unknown): RubyWheelWord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as { id?: unknown; text?: unknown };
  const id = asString(row.id).trim();
  const text = asString(row.text).trim().replace(/\s+/g, ' ');
  if (!id || !text) return null;
  return { id, text: text.slice(0, RUBY_WHEEL_MAX_WORD_LENGTH) };
}

function parseHistoryEntry(raw: unknown, fallbackAttempt: number): RubyWheelHistoryEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const wordText = asString(row.wordText).trim();
  const spunAt = asString(row.spunAt).trim();
  if (!wordText || !spunAt) return null;
  const attempt = Math.trunc(Number(row.attempt));
  return {
    id: asString(row.id).trim() || newId('spin'),
    attempt: Number.isFinite(attempt) && attempt > 0 ? attempt : fallbackAttempt,
    wordId: asString(row.wordId).trim(),
    wordText,
    spunAt,
    excluded: row.excluded === true,
  };
}

function uniqueIds(ids: unknown, known: Set<string>): string[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of ids) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || !known.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Keep a stored snapshot usable even if a field is missing or stale. */
export function parseRubyWheelState(raw: unknown): RubyWheelState {
  const empty = defaultRubyWheelState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return empty;
  const row = raw as Record<string, unknown>;
  const words: RubyWheelWord[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  if (Array.isArray(row.words)) {
    for (const item of row.words) {
      const word = parseWord(item);
      if (!word || seenIds.has(word.id)) continue;
      const key = normalizeWordKey(word.text);
      if (seenKeys.has(key)) continue;
      seenIds.add(word.id);
      seenKeys.add(key);
      words.push(word);
      if (words.length >= RUBY_WHEEL_MAX_WORDS) break;
    }
  }
  const known = new Set(words.map((word) => word.id));
  let activeIds = uniqueIds(row.activeIds, known);
  let excludedIds = uniqueIds(row.excludedIds, known).filter((id) => !activeIds.includes(id));
  const placed = new Set([...activeIds, ...excludedIds]);
  for (const word of words) {
    if (!placed.has(word.id)) activeIds.push(word.id);
  }
  const history: RubyWheelHistoryEntry[] = [];
  if (Array.isArray(row.history)) {
    row.history.forEach((item, index) => {
      const entry = parseHistoryEntry(item, index + 1);
      if (entry) history.push(entry);
    });
  }
  const lastRaw = row.lastResult;
  let lastResult: RubyWheelLastResult | null = null;
  if (lastRaw && typeof lastRaw === 'object' && !Array.isArray(lastRaw)) {
    const wordText = asString((lastRaw as { wordText?: unknown }).wordText).trim();
    if (wordText) {
      lastResult = {
        wordText,
        excluded: (lastRaw as { excluded?: unknown }).excluded === true,
      };
    }
  } else if (history.length > 0) {
    const last = history[history.length - 1]!;
    lastResult = { wordText: last.wordText, excluded: last.excluded };
  }
  return {
    v: 1,
    words,
    activeIds,
    excludedIds,
    history,
    autoExclude: row.autoExclude === true,
    lastResult,
  };
}

export function rubyWheelWordMap(state: RubyWheelState): Map<string, RubyWheelWord> {
  return new Map(state.words.map((word) => [word.id, word]));
}

export function activeRubyWheelWords(state: RubyWheelState): RubyWheelWord[] {
  const map = rubyWheelWordMap(state);
  return state.activeIds.map((id) => map.get(id)).filter((word): word is RubyWheelWord => Boolean(word));
}

export function excludedRubyWheelWords(state: RubyWheelState): RubyWheelWord[] {
  const map = rubyWheelWordMap(state);
  return state.excludedIds.map((id) => map.get(id)).filter((word): word is RubyWheelWord => Boolean(word));
}

export function splitWordInput(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter((line) => line.length > 0);
}

export function addRubyWheelWords(state: RubyWheelState, raw: string): AddWordsResult {
  const added: string[] = [];
  const duplicates: string[] = [];
  const rejected: string[] = [];
  const existing = new Set(state.words.map((word) => normalizeWordKey(word.text)));
  const nextWords = [...state.words];
  const nextActive = [...state.activeIds];

  for (const line of splitWordInput(raw)) {
    if (line.length > RUBY_WHEEL_MAX_WORD_LENGTH) {
      rejected.push(line);
      continue;
    }
    const key = normalizeWordKey(line);
    if (existing.has(key)) {
      duplicates.push(line);
      continue;
    }
    if (nextWords.length >= RUBY_WHEEL_MAX_WORDS) {
      rejected.push(line);
      continue;
    }
    const word = { id: newId('word'), text: line };
    nextWords.push(word);
    nextActive.push(word.id);
    existing.add(key);
    added.push(line);
  }

  return {
    state: { ...state, words: nextWords, activeIds: nextActive },
    added,
    duplicates,
    rejected,
  };
}

export function setRubyWheelAutoExclude(state: RubyWheelState, autoExclude: boolean): RubyWheelState {
  return { ...state, autoExclude };
}

export function excludeRubyWheelWord(state: RubyWheelState, wordId: string): RubyWheelState {
  if (!state.activeIds.includes(wordId)) return state;
  return {
    ...state,
    activeIds: state.activeIds.filter((id) => id !== wordId),
    excludedIds: state.excludedIds.includes(wordId) ? state.excludedIds : [...state.excludedIds, wordId],
  };
}

export function restoreRubyWheelWord(state: RubyWheelState, wordId: string): RubyWheelState {
  if (!state.excludedIds.includes(wordId)) return state;
  return {
    ...state,
    excludedIds: state.excludedIds.filter((id) => id !== wordId),
    activeIds: state.activeIds.includes(wordId) ? state.activeIds : [...state.activeIds, wordId],
  };
}

export function restoreAllRubyWheelWords(state: RubyWheelState): RubyWheelState {
  if (state.excludedIds.length === 0) return state;
  const active = [...state.activeIds];
  for (const id of state.excludedIds) {
    if (!active.includes(id)) active.push(id);
  }
  return { ...state, activeIds: active, excludedIds: [] };
}

export function clearRubyWheelHistory(state: RubyWheelState): RubyWheelState {
  return { ...state, history: [] };
}

export type RubyWheelSpinPick = {
  word: RubyWheelWord;
  index: number;
};

/** Choose the winner before the animation starts. */
export function pickRubyWheelWord(
  state: RubyWheelState,
  random: () => number = Math.random,
): RubyWheelSpinPick | null {
  const active = activeRubyWheelWords(state);
  if (active.length === 0) return null;
  const roll = random();
  const unit = Number.isFinite(roll) ? Math.min(0.999999999, Math.max(0, roll)) : 0;
  const index = Math.floor(unit * active.length);
  return { word: active[index]!, index };
}

export function applyRubyWheelSpin(
  state: RubyWheelState,
  pick: RubyWheelSpinPick,
  spunAt = new Date().toISOString(),
): RubyWheelState {
  const excluded = state.autoExclude;
  const next: RubyWheelState = {
    ...state,
    history: [
      ...state.history,
      {
        id: newId('spin'),
        attempt: state.history.length + 1,
        wordId: pick.word.id,
        wordText: pick.word.text,
        spunAt,
        excluded,
      },
    ],
    lastResult: { wordText: pick.word.text, excluded },
  };
  return excluded ? excludeRubyWheelWord(next, pick.word.id) : next;
}

export function rubyWheelHasSavedData(state: RubyWheelState): boolean {
  return (
    state.words.length > 0 ||
    state.history.length > 0 ||
    state.autoExclude ||
    state.lastResult !== null
  );
}

/** Extra turns plus the clockwise angle that parks `index` under the top pointer. */
export function rubyWheelTargetRotation(
  currentRotation: number,
  index: number,
  count: number,
  extraTurns = 6,
): number {
  if (count <= 0) return currentRotation;
  const slice = 360 / count;
  const sectorCenter = (index + 0.5) * slice;
  const desiredMod = (360 - sectorCenter) % 360;
  const currentMod = ((currentRotation % 360) + 360) % 360;
  let delta = desiredMod - currentMod;
  if (delta <= 0.001) delta += 360;
  return currentRotation + extraTurns * 360 + delta;
}

export function formatRubyWheelTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
