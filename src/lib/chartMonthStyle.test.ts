import { describe, expect, it } from 'vitest';
import {
  MONTH_CHART_COLORS,
  attachMonthChartStyle,
  monthKeyFromDate,
  monthKeyFromIsoDay,
} from './chartMonthStyle';

describe('chart month style', () => {
  it('keys a day to YYYY-MM', () => {
    expect(monthKeyFromIsoDay('2026-11-30')).toBe('2026-11');
    expect(monthKeyFromDate(new Date(2026, 9, 24))).toBe('2026-10');
  });

  it('paints adjacent months different colours and averages only positive columns', () => {
    const rows = attachMonthChartStyle(
      [
        { monthKey: '2026-10', amount: 1000 },
        { monthKey: '2026-10', amount: 3000 },
        { monthKey: '2026-10', amount: 0 },
        { monthKey: '2026-11', amount: 2000 },
      ],
      (row) => row.amount,
    );
    expect(rows[0]?.fill).toBe(MONTH_CHART_COLORS[0]);
    expect(rows[0]?.fill).toBe(rows[1]?.fill);
    expect(rows[3]?.fill).toBe(MONTH_CHART_COLORS[1]);
    expect(rows[0]?.fill).not.toBe(rows[3]?.fill);
    expect(rows[0]?.monthAverage).toBe(2000);
    expect(rows[3]?.monthAverage).toBe(2000);
  });
});
