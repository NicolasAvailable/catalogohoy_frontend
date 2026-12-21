import type { MetricsPage } from './metrics-page';

/** Qué plan hace falta para ver una pestaña de Métricas (decisión 2026-12-21):
 *  - gratis: nada (mockup bloqueado en todas).
 *  - básico: Ventas y Visitas (lo que ya tenía antes); Visión general y
 *    Productos piden Pro.
 *  - pro, avanzado, enterprise (y cualquier otro pago): todo. */
export type MetricsRequiredPlan = 'paid' | 'pro';

const PRO_PAGES: MetricsPage[] = ['overview', 'products'];

export function metricsPageLock(
  page: MetricsPage,
  plan: { id?: string | null; isFree: boolean }
): MetricsRequiredPlan | null {
  if (plan.isFree) return 'paid';
  if (plan.id === 'basico' && PRO_PAGES.includes(page)) return 'pro';
  return null;
}
