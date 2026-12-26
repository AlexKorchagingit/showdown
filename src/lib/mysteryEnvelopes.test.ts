import { describe, expect, it } from 'vitest';
import {
  MYSTERY_REDRAW_DEFAULT,
  mysteryEnvelopeSet,
  mysterySetIsExact,
} from './mysteryEnvelopes';

describe('mystery envelope set', () => {
  it('matches the 24-envelope base model and the 30-entry budget', () => {
    const base = mysteryEnvelopeSet(24);
    expect(base.counts).toEqual({ 50: 16, 100: 4, 200: 2, 300: 1, 500: 1 });
    expect(base.denominations).toHaveLength(24);
    expect(base.budget).toBe(2400);
    expect(mysterySetIsExact(base)).toBe(true);

    const thirty = mysteryEnvelopeSet(30);
    expect(thirty.entryCount).toBe(30);
    expect(thirty.budget).toBe(3000);
    expect(mysterySetIsExact(thirty)).toBe(true);
    expect(thirty.counts[50]).toBeGreaterThan(thirty.counts[500]);
  });

  it('keeps count, budget, and average exact for every field from 1 to 120', () => {
    for (let n = 1; n <= 120; n += 1) {
      const set = mysteryEnvelopeSet(n);
      expect(mysterySetIsExact(set), `entries ${n}`).toBe(true);
      expect(set.denominations.reduce((sum, value) => sum + value, 0) / n).toBe(100);
    }
  });

  it('simplifies a small field to all +100', () => {
    for (let n = 1; n <= 7; n += 1) {
      expect(mysteryEnvelopeSet(n).counts[100]).toBe(n);
    }
  });

  it('counts rebuys in the entry total rather than unique players', () => {
    const firstEntries = 25;
    const rebuys = 5;
    const set = mysteryEnvelopeSet(firstEntries + rebuys);
    expect(set.entryCount).toBe(30);
    expect(set.budget).toBe(3000);
    expect(mysteryEnvelopeSet(firstEntries).entryCount).toBe(25);
  });

  it('allows redraw by default only for +50 and +100', () => {
    expect(MYSTERY_REDRAW_DEFAULT).toEqual({
      50: true,
      100: true,
      200: false,
      300: false,
      500: false,
    });
  });
});
