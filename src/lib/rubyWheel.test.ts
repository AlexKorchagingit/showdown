import { describe, expect, it } from 'vitest';
import {
  addRubyWheelWords,
  applyRubyWheelSpin,
  clearRubyWheelHistory,
  defaultRubyWheelState,
  excludeRubyWheelWord,
  parseRubyWheelState,
  pickRubyWheelWord,
  restoreAllRubyWheelWords,
  restoreRubyWheelWord,
  rubyWheelTargetRotation,
  setRubyWheelAutoExclude,
} from './rubyWheel';

describe('ruby wheel words', () => {
  it('adds one word per line and ignores empty lines', () => {
    const result = addRubyWheelWords(defaultRubyWheelState(), 'Анна\n\n  Борис  \n');
    expect(result.added).toEqual(['Анна', 'Борис']);
    expect(result.state.activeIds).toHaveLength(2);
    expect(result.state.words.map((word) => word.text)).toEqual(['Анна', 'Борис']);
  });

  it('rejects an accidental duplicate of the same word', () => {
    const first = addRubyWheelWords(defaultRubyWheelState(), 'Анна');
    const second = addRubyWheelWords(first.state, '  анна \nВера');
    expect(second.duplicates).toEqual(['анна']);
    expect(second.added).toEqual(['Вера']);
    expect(second.state.words).toHaveLength(2);
  });
});

describe('ruby wheel spins', () => {
  it('picks the winner before any animation and can repeat when exclusion is off', () => {
    const added = addRubyWheelWords(defaultRubyWheelState(), 'Анна\nБорис').state;
    const pick = pickRubyWheelWord(added, () => 0);
    expect(pick?.word.text).toBe('Анна');
    const after = applyRubyWheelSpin(added, pick!, '2026-12-26T10:00:00.000Z');
    expect(after.activeIds).toHaveLength(2);
    expect(after.history).toHaveLength(1);
    expect(after.history[0]).toMatchObject({
      attempt: 1,
      wordText: 'Анна',
      excluded: false,
    });
    const again = pickRubyWheelWord(after, () => 0);
    expect(again?.word.text).toBe('Анна');
  });

  it('removes the drawn word only when the toggle is on', () => {
    const added = addRubyWheelWords(defaultRubyWheelState(), 'Анна\nБорис').state;
    const armed = setRubyWheelAutoExclude(added, true);
    const pick = pickRubyWheelWord(armed, () => 0)!;
    const after = applyRubyWheelSpin(armed, pick, '2026-12-26T10:00:00.000Z');
    expect(after.activeIds).toHaveLength(1);
    expect(after.excludedIds).toHaveLength(1);
    expect(after.history[0]?.excluded).toBe(true);
    const off = setRubyWheelAutoExclude(after, false);
    expect(off.excludedIds).toHaveLength(1);
    expect(off.activeIds).toHaveLength(1);
  });

  it('cannot spin an empty list', () => {
    expect(pickRubyWheelWord(defaultRubyWheelState())).toBeNull();
  });

  it('keeps a history snapshot after the live word is excluded', () => {
    const added = addRubyWheelWords(defaultRubyWheelState(), 'Анна').state;
    const pick = pickRubyWheelWord(added, () => 0)!;
    const spun = applyRubyWheelSpin(setRubyWheelAutoExclude(added, true), pick, '2026-12-26T10:00:00.000Z');
    const restored = restoreRubyWheelWord(spun, pick.word.id);
    expect(restored.history[0]?.wordText).toBe('Анна');
    expect(restored.activeIds).toContain(pick.word.id);
  });
});

describe('ruby wheel history and restore', () => {
  it('clears history without returning excluded words', () => {
    const added = addRubyWheelWords(defaultRubyWheelState(), 'Анна\nБорис').state;
    const excluded = excludeRubyWheelWord(added, added.words[0]!.id);
    const withHistory = applyRubyWheelSpin(
      excluded,
      pickRubyWheelWord(excluded, () => 0)!,
      '2026-12-26T10:00:00.000Z',
    );
    const cleared = clearRubyWheelHistory(withHistory);
    expect(cleared.history).toEqual([]);
    expect(cleared.excludedIds).toEqual(excluded.excludedIds);
    expect(cleared.activeIds).toEqual(excluded.activeIds);
  });

  it('returns every excluded word without deleting history', () => {
    const added = addRubyWheelWords(defaultRubyWheelState(), 'Анна\nБорис').state;
    const armed = setRubyWheelAutoExclude(added, true);
    const spun = applyRubyWheelSpin(armed, pickRubyWheelWord(armed, () => 0)!, '2026-12-26T10:00:00.000Z');
    const restored = restoreAllRubyWheelWords(spun);
    expect(restored.excludedIds).toEqual([]);
    expect(restored.activeIds).toHaveLength(2);
    expect(restored.history).toHaveLength(1);
  });

  it('records each repeat of the same word as its own history row', () => {
    const added = addRubyWheelWords(defaultRubyWheelState(), 'Анна').state;
    const first = applyRubyWheelSpin(added, pickRubyWheelWord(added, () => 0)!, '2026-12-26T10:00:00.000Z');
    const second = applyRubyWheelSpin(first, pickRubyWheelWord(first, () => 0)!, '2026-12-26T10:01:00.000Z');
    expect(second.history.map((row) => row.attempt)).toEqual([1, 2]);
    expect(second.history.every((row) => row.wordText === 'Анна')).toBe(true);
  });
});

describe('ruby wheel persistence parse', () => {
  it('restores lists, history snapshots and the toggle after a reload payload', () => {
    const parsed = parseRubyWheelState({
      words: [{ id: 'w1', text: 'Анна' }, { id: 'w2', text: 'Борис' }],
      activeIds: ['w2'],
      excludedIds: ['w1'],
      autoExclude: true,
      history: [{
        id: 's1',
        attempt: 1,
        wordId: 'w1',
        wordText: 'Анна',
        spunAt: '2026-12-26T10:00:00.000Z',
        excluded: true,
      }],
    });
    expect(parsed.activeIds).toEqual(['w2']);
    expect(parsed.excludedIds).toEqual(['w1']);
    expect(parsed.autoExclude).toBe(true);
    expect(parsed.history[0]?.wordText).toBe('Анна');
    expect(parsed.lastResult).toEqual({ wordText: 'Анна', excluded: true });
  });

  it('lands the chosen sector under the pointer', () => {
    const next = rubyWheelTargetRotation(0, 0, 4, 1);
    expect(next).toBeGreaterThan(360);
    const landed = ((next % 360) + 360) % 360;
    expect(landed).toBeCloseTo(315, 5);
  });
});
