/** Respuesta de `platform_showcase_metrics_admin(p_days)`.
 *  Montos en USD: cada moneda de catálogo convertida con `fx_reference_rates`. */
export interface ShowcaseMetrics {
  from: string;
  to: string;
  launchDate: string;
  bucket: 'day' | 'week';
  /** Ventas completadas (status 'completed'); el crédito va aparte. */
  salesUsd: number;
  salesOrders: number;
  /** Ventas a crédito (status 'credit'). */
  creditUsd: number;
  creditOrders: number;
  /** Ventas completadas de los últimos 30 días y de los 30 anteriores. */
  last30SalesUsd: number;
  prev30SalesUsd: number;
  /** Todo lo no cancelado (sin pendientes de prueba > 5k USD). */
  receivedUsd: number;
  receivedOrders: number;
  unconvertedOrders: number;
  avgTicketUsd: number;
  sellingStores: number;
  countries: number;
  currencies: number;
  totalStores: number;
  newStores: number;
  subscribers: number;
  subscribersByPlan: { plan: string; count: number }[];
  subscribersByChannel: { channel: SubscriberChannel; count: number }[];
  byCurrency: {
    currency: string;
    orders: number;
    stores: number;
    total: number;
    totalUsd: number | null;
  }[];
  byCountry: {
    country: string;
    orders: number;
    stores: number;
    totalUsd: number | null;
  }[];
  series: ShowcasePoint[];
  lastDay: {
    date: string;
    salesUsd: number;
    sales: number;
    received: number;
    stores: number;
    newStores: number;
  };
  fxUpdatedAt: string | null;
}

export interface ShowcasePoint {
  date: string;
  salesUsd: number;
  receivedUsd: number;
  sales: number;
  received: number;
}

export type SubscriberChannel = 'stripe' | 'manual' | 'app_store' | 'play_store';

export type ShowcaseRange = 'all' | '90' | '30';

export const RANGE_OPTIONS: { value: ShowcaseRange; label: string }[] = [
  { value: 'all', label: 'Desde el lanzamiento' },
  { value: '90', label: 'Últimos 90 días' },
  { value: '30', label: 'Últimos 30 días' },
];

export const PLAN_LABELS: Record<string, string> = {
  basico: 'Básico',
  avanzado: 'Avanzado',
  pro: 'Pro',
};

export const CHANNEL_LABELS: Record<SubscriberChannel, string> = {
  stripe: 'Tarjeta (Stripe)',
  manual: 'Pago local',
  app_store: 'App Store',
  play_store: 'Google Play',
};

export const COUNTRY_NAMES: Record<string, string> = {
  VE: 'Venezuela', CO: 'Colombia', MX: 'México', AR: 'Argentina', GT: 'Guatemala',
  HN: 'Honduras', US: 'Estados Unidos', BO: 'Bolivia', EC: 'Ecuador', NI: 'Nicaragua',
  PE: 'Perú', SV: 'El Salvador', GY: 'Guyana', CL: 'Chile', DO: 'Rep. Dominicana',
  CR: 'Costa Rica', ES: 'España', PY: 'Paraguay', PA: 'Panamá', UY: 'Uruguay',
  BR: 'Brasil', HT: 'Haití', PR: 'Puerto Rico', CU: 'Cuba',
};

const usd0 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});
const int = new Intl.NumberFormat('en-US');

export const fmtUsd = (n: number | null | undefined): string => usd0.format(n ?? 0);

/** 883562 → '$884k', 1250000 → '$1.3M', 950 → '$950'. */
export function fmtCompactUsd(n: number | null | undefined): string {
  const v = n ?? 0;
  if (Math.abs(v) >= 1_000_000) return `$${Number((v / 1_000_000).toFixed(1))}M`;
  if (Math.abs(v) >= 10_000) return `$${Math.round(v / 1000)}k`;
  if (Math.abs(v) >= 1000) return `$${Number((v / 1000).toFixed(1))}k`;
  return usd0.format(v);
}

/** Código ISO de 2 letras ('VE') → emoji de bandera; vacío si no aplica. */
export function countryFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(
    ...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)
  );
}
export const fmtInt = (n: number | null | undefined): string => int.format(n ?? 0);

/** '2026-12-19' → '19 dic' (sin desfase de zona: la fecha ya viene en UTC). */
export function fmtShortDate(iso: string, withYear = false): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('es', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })
    .format(date)
    .replace('.', '')
    .replace(/ de /g, ' ');
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(fromIso.slice(0, 10));
  const b = Date.parse(toIso.slice(0, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Tope "lindo" para el eje Y (1, 1.5, 2… 8 × 10^n) justo por encima del máximo. */
export function niceMax(max: number): number {
  if (max <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(max)));
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) {
    if (step * exp >= max) return step * exp;
  }
  return 10 * exp;
}
