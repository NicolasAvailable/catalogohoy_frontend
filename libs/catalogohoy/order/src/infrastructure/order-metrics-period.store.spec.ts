import { addDays, OrderMetricsPeriodStore, previousRange, startOfDay } from './order-metrics-period.store';

describe('OrderMetricsPeriodStore', () => {
  const today = startOfDay(new Date());

  it('defaults to the last 30 days, end exclusive (tomorrow)', () => {
    const p = new OrderMetricsPeriodStore();
    const r = p.range()!;
    expect(r.start).toBe(addDays(today, -29).toISOString());
    expect(r.end).toBe(addDays(today, 1).toISOString());
    expect(r.todayStart).toBe(today.toISOString());
  });

  it('custom range waits for both dates', () => {
    const p = new OrderMetricsPeriodStore();
    p.preset.set('custom');
    expect(p.range()).toBeNull();
    p.customFrom.set(new Date(2026, 11, 1, 15));
    p.customTo.set(new Date(2026, 11, 3, 9));
    const r = p.range()!;
    expect(r.start).toBe(new Date(2026, 11, 1).toISOString());
    expect(r.end).toBe(new Date(2026, 11, 4).toISOString());
  });

  it('previousRange es el periodo inmediatamente anterior del mismo largo', () => {
    const start = addDays(today, -6).toISOString();
    const end = addDays(today, 1).toISOString();
    expect(previousRange({ start, end })).toEqual({ start: addDays(today, -13).toISOString(), end: start });
  });
});
