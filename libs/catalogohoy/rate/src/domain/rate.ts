export type RateType = 'bcv_usd' | 'bcv_eur' | 'custom';

export interface ExchangeRate {
  id: number;
  bcv_usd: number;
  bcv_eur: number;
  custom_rate: number;
  active_rate: RateType;
  updated_at?: string;
}

export interface RateHistory {
  id: number;
  rate_type: RateType;
  value: number;
  created_at: string;
}

/** Snapshot del histórico BCV para la calculadora: la tasa más reciente
 *  y la del día anterior (para mostrar la variación diaria). */
export interface BcvDailyChange {
  /** Fecha (ISO) en que se tomó la tasa más reciente. */
  fetchedAt: string;
  /** Tasas del día anterior; null si no hay histórico suficiente. */
  previous: { usd: number; eur: number } | null;
}
