/** High-contrast fills so neighbouring calendar months read apart on bar charts. */
export const MONTH_CHART_COLORS = [
  '#E8A060',
  '#3D9B9B',
  '#D4635A',
  '#7CB068',
  '#C9A227',
  '#6B7FBF',
  '#B86B9A',
  '#5FA87A',
  '#D9883D',
  '#5B8DB8',
  '#A85C5C',
  '#8B9B3D',
] as const;

export function monthKeyFromIsoDay(isoDay: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(isoDay.trim());
  if (match) return `${match[1]}-${match[2]}`;
  const parsed = new Date(isoDay);
  if (Number.isNaN(parsed.getTime())) return isoDay.slice(0, 7) || 'unknown';
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
}

export function monthKeyFromDate(day: Date): string {
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`;
}

/** Stable fill for a month key (tests / single-month views). */
export function monthChartColor(monthKey: string): string {
  let hash = 0;
  for (let i = 0; i < monthKey.length; i += 1) {
    hash = (hash * 31 + monthKey.charCodeAt(i)) >>> 0;
  }
  return MONTH_CHART_COLORS[hash % MONTH_CHART_COLORS.length]!;
}

/**
 * Paint each bar by calendar month and attach that month's average
 * (horizontal step line across the month's columns).
 * Zero / future / excluded rows stay out of the average.
 * Colours are assigned in first-seen month order so adjacent months contrast.
 */
export function attachMonthChartStyle<T extends { monthKey: string }>(
  rows: readonly T[],
  valueOf: (row: T) => number,
  includeInAverage: (row: T) => boolean = () => true,
): Array<T & { fill: string; monthAverage: number | null }> {
  const sums = new Map<string, { sum: number; count: number }>();
  const order: string[] = [];
  for (const row of rows) {
    if (!order.includes(row.monthKey)) order.push(row.monthKey);
    if (!includeInAverage(row)) continue;
    const value = valueOf(row);
    if (!Number.isFinite(value) || value <= 0) continue;
    const slot = sums.get(row.monthKey) ?? { sum: 0, count: 0 };
    slot.sum += value;
    slot.count += 1;
    sums.set(row.monthKey, slot);
  }
  const averages = new Map<string, number>();
  for (const [key, slot] of sums) {
    if (slot.count > 0) averages.set(key, slot.sum / slot.count);
  }
  const colorByMonth = new Map(
    order.map((key, index) => [key, MONTH_CHART_COLORS[index % MONTH_CHART_COLORS.length]!] as const),
  );
  return rows.map((row) => ({
    ...row,
    fill: colorByMonth.get(row.monthKey) ?? monthChartColor(row.monthKey),
    monthAverage: averages.get(row.monthKey) ?? null,
  }));
}
