/** Distinct fills so neighbouring calendar months read apart on bar charts. */
export const MONTH_CHART_COLORS = [
  '#D99962',
  '#7BA3A8',
  '#C4785A',
  '#8B9B6B',
  '#B08D57',
  '#6D8B74',
  '#A67C52',
  '#5E8B7E',
  '#C4A35A',
  '#7A6F9B',
  '#9B6B6B',
  '#6B8E9B',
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
 */
export function attachMonthChartStyle<T extends { monthKey: string }>(
  rows: readonly T[],
  valueOf: (row: T) => number,
  includeInAverage: (row: T) => boolean = () => true,
): Array<T & { fill: string; monthAverage: number | null }> {
  const sums = new Map<string, { sum: number; count: number }>();
  for (const row of rows) {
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
  return rows.map((row) => ({
    ...row,
    fill: monthChartColor(row.monthKey),
    monthAverage: averages.get(row.monthKey) ?? null,
  }));
}
