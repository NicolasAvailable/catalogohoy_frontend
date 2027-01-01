import { AnalyticsData, AnalyticsRange } from '../domain';

/** Últimas visitas guardadas en el dispositivo: Métricas abre al instante con
 *  ellas y las actualiza por detrás (PostHog tarda segundos en responder). */
export interface CachedAnalytics {
  data: AnalyticsData;
  /** Cuándo se pidieron (ms). */
  savedAt: number;
  rangeKey: string;
}

const PREFIX = 'metrics.visits.';
const DAY = 86400000;
/** Pasado este tiempo ya no se muestran, ni siquiera mientras se actualizan. */
const MAX_AGE = 2 * DAY;

export const rangeKeyOf = (range?: AnalyticsRange | null): string =>
  range ? `${range.start}|${range.end}` : 'default';

/**
 * Casillero del periodo. Los que terminan hoy se guardan por LARGO ("últimos 30
 * días"), así sirven también al día siguiente. "Hoy" y los rangos que ya
 * pasaron van por fecha exacta: los de ayer no valen como los de hoy.
 */
export function cacheSlot(slug: string, range: AnalyticsRange | null | undefined, now = Date.now()): string {
  if (!range) return `${PREFIX}${slug}.default`;
  const end = new Date(range.end).getTime();
  const days = Math.round((end - new Date(range.start).getTime()) / DAY);
  const endsToday = end > now && end - now <= DAY + 3600000;
  return `${PREFIX}${slug}.${endsToday && days > 1 ? `last${days}` : rangeKeyOf(range)}`;
}

export function readCache(slot: string, now = Date.now()): CachedAnalytics | null {
  try {
    const c = JSON.parse(localStorage.getItem(slot) ?? 'null') as CachedAnalytics | null;
    return c?.data && now - c.savedAt < MAX_AGE ? c : null;
  } catch {
    return null;
  }
}

export function writeCache(slot: string, entry: CachedAnalytics): void {
  try {
    // Se queda con los periodos vigentes: los vencidos no deben acumularse.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(PREFIX) && !readCache(k, entry.savedAt)) localStorage.removeItem(k);
    }
    localStorage.setItem(slot, JSON.stringify(entry));
  } catch {
    /* sin espacio o sin localStorage: solo se pierde el arranque rápido */
  }
}
