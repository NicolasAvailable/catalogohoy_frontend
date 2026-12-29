import { AnalyticsData } from '../domain';
import { cacheSlot, readCache, writeCache } from './analytics-cache';

const H = 3600000;
const NOW = new Date('2026-12-28T15:00:00Z').getTime();
const range = (start: string, end: string) => ({ start: `${start}T04:00:00.000Z`, end: `${end}T04:00:00.000Z` });
const data = { users: { amount: 1 } } as AnalyticsData;

describe('analytics-cache', () => {
  beforeEach(() => localStorage.clear());

  it('"últimos 30 días" usa el mismo casillero al día siguiente', () => {
    const today = cacheSlot('demo', range('2026-11-29', '2026-12-29'), NOW);
    const tomorrow = cacheSlot('demo', range('2026-11-30', '2026-12-30'), NOW + 24 * H);
    expect(today).toBe(tomorrow);
  });

  it('"hoy" y los rangos pasados no se mezclan con otros días', () => {
    expect(cacheSlot('demo', range('2026-12-28', '2026-12-29'), NOW)).not.toBe(
      cacheSlot('demo', range('2026-12-29', '2026-12-30'), NOW + 24 * H)
    );
    expect(cacheSlot('demo', range('2026-11-01', '2026-12-01'), NOW)).not.toBe(
      cacheSlot('demo', range('2026-11-29', '2026-12-29'), NOW)
    );
  });

  it('separa las tiendas', () => {
    const r = range('2026-11-29', '2026-12-29');
    expect(cacheSlot('a', r, NOW)).not.toBe(cacheSlot('b', r, NOW));
  });

  it('descarta y limpia lo vencido', () => {
    writeCache('metrics.visits.x', { data, savedAt: NOW, rangeKey: 'k' });
    expect(readCache('metrics.visits.x', NOW + H)?.data).toEqual(data);
    expect(readCache('metrics.visits.x', NOW + 49 * H)).toBeNull();
    writeCache('metrics.visits.y', { data, savedAt: NOW + 49 * H, rangeKey: 'k' });
    expect(localStorage.getItem('metrics.visits.x')).toBeNull();
  });

  it('un valor corrupto no rompe', () => {
    localStorage.setItem('metrics.visits.z', '{mal');
    expect(readCache('metrics.visits.z', NOW)).toBeNull();
  });
});
