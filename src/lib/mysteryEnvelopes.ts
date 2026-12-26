/** Denominations used by the Mystery envelope set. */
export const MYSTERY_DENOMINATIONS = [50, 100, 200, 300, 500] as const;

export type MysteryDenomination = (typeof MYSTERY_DENOMINATIONS)[number];

/** Base model for 24 envelopes. Shares sum to an average of 100. */
const BASE_SHARES = [16, 4, 2, 1, 1] as const;

/**
 * Default redraw permission. Small envelopes may be redrawn once.
 * Rare large envelopes are final. The admin can change this before the first draw.
 */
export const MYSTERY_REDRAW_DEFAULT: Record<MysteryDenomination, boolean> = {
  50: true,
  100: true,
  200: false,
  300: false,
  500: false,
};

export type MysteryEnvelopeSet = {
  entryCount: number;
  budget: number;
  counts: Record<MysteryDenomination, number>;
  denominations: number[];
};

function emptyCounts(): Record<MysteryDenomination, number> {
  return { 50: 0, 100: 0, 200: 0, 300: 0, 500: 0 };
}

function sumCounts(counts: Record<MysteryDenomination, number>): number {
  return MYSTERY_DENOMINATIONS.reduce((sum, denom) => sum + counts[denom] * denom, 0);
}

function envelopeTotal(counts: Record<MysteryDenomination, number>): number {
  return MYSTERY_DENOMINATIONS.reduce((sum, denom) => sum + counts[denom], 0);
}

function expand(counts: Record<MysteryDenomination, number>): number[] {
  const denominations: number[] = [];
  for (const denom of MYSTERY_DENOMINATIONS) {
    for (let i = 0; i < counts[denom]; i += 1) denominations.push(denom);
  }
  return denominations;
}

function allHundreds(entryCount: number): MysteryEnvelopeSet {
  const counts = emptyCounts();
  counts[100] = entryCount;
  return {
    entryCount,
    budget: entryCount * 100,
    counts,
    denominations: expand(counts),
  };
}

function move(
  counts: Record<MysteryDenomination, number>,
  from: MysteryDenomination,
  to: MysteryDenomination,
): void {
  counts[from] -= 1;
  counts[to] += 1;
}

/**
 * Build an envelope set whose count equals the entry count and whose
 * denominations sum exactly to entries × 100. Rounding never patches a
 * random last envelope: counts are adjusted by moving whole envelopes
 * between denominations, and a small field falls back to all +100.
 */
export function mysteryEnvelopeSet(entryCount: number): MysteryEnvelopeSet {
  const n = Math.trunc(entryCount);
  if (!Number.isFinite(n) || n <= 0) {
    return { entryCount: 0, budget: 0, counts: emptyCounts(), denominations: [] };
  }
  if (n < 8) return allHundreds(n);

  const raw = BASE_SHARES.map((share) => (share / 24) * n);
  const floors = raw.map((value) => Math.floor(value));
  let left = n - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);
  for (let i = 0; i < left; i += 1) floors[order[i].index] += 1;

  const counts = emptyCounts();
  MYSTERY_DENOMINATIONS.forEach((denom, index) => {
    counts[denom] = floors[index];
  });

  const target = n * 100;
  let guard = 0;
  while (sumCounts(counts) !== target && guard < 10_000) {
    guard += 1;
    const sum = sumCounts(counts);
    const need = target - sum;
    let moved = false;
    if (need > 0) {
      for (const delta of [50, 100, 150, 200, 250, 300, 350, 400, 450]) {
        if (delta > need) continue;
        for (const from of MYSTERY_DENOMINATIONS) {
          for (const to of MYSTERY_DENOMINATIONS) {
            if (to <= from || to - from !== delta || counts[from] <= 0) continue;
            move(counts, from, to);
            moved = true;
            break;
          }
          if (moved) break;
        }
        if (moved) break;
      }
    } else {
      const extra = -need;
      for (const delta of [50, 100, 150, 200, 250, 300, 350, 400, 450]) {
        if (delta > extra) continue;
        for (let fromIndex = MYSTERY_DENOMINATIONS.length - 1; fromIndex >= 0; fromIndex -= 1) {
          const from = MYSTERY_DENOMINATIONS[fromIndex];
          for (let toIndex = fromIndex - 1; toIndex >= 0; toIndex -= 1) {
            const to = MYSTERY_DENOMINATIONS[toIndex];
            if (from - to !== delta || counts[from] <= 0) continue;
            move(counts, from, to);
            moved = true;
            break;
          }
          if (moved) break;
        }
        if (moved) break;
      }
    }
    if (!moved) break;
  }

  const small = counts[50] + counts[100];
  if (
    sumCounts(counts) !== target ||
    envelopeTotal(counts) !== n ||
    MYSTERY_DENOMINATIONS.some((denom) => counts[denom] < 0) ||
    small * 2 < n
  ) {
    return allHundreds(n);
  }

  return {
    entryCount: n,
    budget: target,
    counts,
    denominations: expand(counts),
  };
}

export function mysterySetIsExact(set: MysteryEnvelopeSet): boolean {
  return (
    set.denominations.length === set.entryCount &&
    set.denominations.every((value) => value > 0) &&
    set.denominations.reduce((sum, value) => sum + value, 0) === set.budget &&
    set.budget === set.entryCount * 100
  );
}
