import { describe, expect, it } from 'vitest';
import { buildSeries, yearColour, type AppMonth, type HistoryRow } from './Finance';

let id = 0;
const row = (kind: 'year' | 'month', start: string, net: number | null, extra: Partial<HistoryRow> = {}): HistoryRow => ({
  id: ++id, source: 'glofox', period_kind: kind, period_start: start, gross_cents: null, net_cents: net, failed_cents: null,
  refunded_cents: null, pending_cents: null, forgiven_cents: null, is_estimate: kind === 'month', note: null, ...extra,
});
const app = (month: string, kind: string, gross: number, refunded = 0, fee = 0): AppMonth => ({ month, kind, sales: 1, gross_cents: gross, refunded_cents: refunded, fee_cents: fee });

describe('finance series', () => {
  it('uses the exact Glofox yearly total, not the sum of chart-read months', () => {
    const s = buildSeries([row('year', '2025-01-01', 7215298), row('month', '2025-01-01', 306000), row('month', '2025-02-01', 550000)], []);
    expect(s.yearly).toEqual([expect.objectContaining({ year: 2025, net: 7215298, partial: false })]);
    expect(s.monthly.get('2025-02')).toBe(550000);
  });

  it('adds the Drop app sales, net of refunds, to the month and the year', () => {
    const s = buildSeries([row('year', '2026-01-01', null, { refunded_cents: 300200 })], [
      app('2026-11-01', 'rental', 208000, 23500, 4290), app('2026-11-01', 'membership', 118500), app('2026-12-01', 'drop_in', 21600),
    ]);
    expect(s.monthly.get('2026-11')).toBe(208000 - 23500 + 118500);
    const y = s.yearly.find((r) => r.year === 2026)!;
    expect(y.app).toBe(208000 - 23500 + 118500 + 21600);
    expect(y.net).toBe(y.app);
    expect(y.partial).toBe(true);
    expect(s.appByMonth.get('2026-11')).toMatchObject({ fees: 4290, refunded: 23500, byKind: { rental: 184500, membership: 118500 } });
  });

  it('falls back to the months when a year has no yearly figure', () => {
    const s = buildSeries([row('month', '2022-01-01', 335000), row('month', '2022-02-01', 303000)], []);
    expect(s.yearly[0]).toMatchObject({ year: 2022, net: 638000, partial: true });
  });

  it('keeps each year on the same colour', () => {
    expect(yearColour(2024)).toBe(yearColour(2024));
    expect(new Set([2022, 2023, 2024, 2025, 2026].map(yearColour)).size).toBe(5);
  });
});

describe('current year', () => {
  it('stays “so far” even with a Glofox total, and adds the app on top', () => {
    const s = buildSeries([row('year', '2026-01-01', 6628600)], [app('2026-12-01', 'membership', 92900)], 2026);
    expect(s.yearly[0]).toMatchObject({ year: 2026, glofox: 6628600, app: 92900, net: 6721500, partial: true });
  });
});
