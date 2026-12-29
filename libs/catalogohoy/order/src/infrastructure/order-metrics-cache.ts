import { Injectable } from '@angular/core';
import { Order, OrderMetrics } from '../domain/order';

/**
 * Últimos números de órdenes vistos en Métricas, en memoria. Al volver a una
 * pestaña se pintan de una vez y se vuelven a pedir por detrás: nunca
 * reemplazan a la consulta, solo evitan la pantalla de carga.
 */
@Injectable({ providedIn: 'root' })
export class OrderMetricsCache {
  overview: { key: string; current: OrderMetrics; previous: OrderMetrics | null } | null = null;
  orders: { key: string; orders: Order[] } | null = null;
  metricsKey: string | null = null;
}

export const orderMetricsKey = (
  tenantId: number | string | null | undefined,
  range: { start: string; end: string },
  useBs: boolean
): string | null => (tenantId ? [tenantId, range.start, range.end, useBs].join('|') : null);
