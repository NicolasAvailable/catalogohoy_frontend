export type BillingPeriod = 'monthly' | 'quarterly' | 'annual';

// Every currency supported by Stripe multi-currency Prices for our plans.
// Must stay in sync with `FX_RATES` / `SUPPORTED_CURRENCIES` in the
// `setup-plan-currency-options` / `create-checkout-session` edge functions.
export type PaymentCurrency =
  | 'usd' | 'eur' | 'ars' | 'bob' | 'brl' | 'cad' | 'clp' | 'cop' | 'crc'
  | 'dop' | 'gtq' | 'gyd' | 'htg' | 'hnl' | 'jmd' | 'mxn' | 'nio' | 'pen'
  | 'pyg' | 'uyu' | 'bsd' | 'bbd' | 'bzd' | 'srd' | 'ttd';

/** Base monthly price per plan (USD).
 *  ⚠️ Display/gate only — el cobro real sale del PRICE_MAP hardcodeado en la
 *  edge function `create-checkout-session`. Cambios de precio = actualizar
 *  AMBOS y deployarlos juntos.
 *  Switch 2026-10: precios con decimales (Pro 19.99 / Avanzado 34.99) y el
 *  Básico (11.99) vuelve a ofrecerse en altas nuevas. */
export const PLAN_BASE_PRICES: Record<string, number> = {
  basico: 11.99,
  pro: 19.99,
  avanzado: 34.99,
};

export const BASICO_PLAN_ID = 'basico';
export const AVANZADO_PLAN_ID = 'avanzado';

/** Catalog addon monthly price (USD). Mirror this in Stripe — the actual
 *  charge comes from the price IDs configured in the
 *  `create-checkout-session` / `update-catalog-slots` edge functions. */
export const CATALOG_ADDON_PRICE = 4.99;

/** Miembro de equipo adicional (USD/mes, cada uno). Hoy se cobra por pago
 *  manual (WhatsApp) y se asigna desde el panel interno
 *  (`admin_set_tenant_extra_team_members`). */
export const TEAM_MEMBER_ADDON_PRICE = 4.99;

/** Créditos de IA que se pueden sumar al pago del plan (cargo único).
 *  ⚠️ Display only: misma tabla que `supabase/functions/_shared/credit-pack.ts`
 *  y `create-credit-checkout` (el server calcula el cobro real) y que
 *  `creditQuote` de @catalogohoy/product (no se importa: product → plan). */
export const PLAN_CREDITS_BASE_CENTS = 1.9;
export const PLAN_CREDITS_MIN = 100;
export const PLAN_CREDITS_MAX = 5000;
export const PLAN_CREDITS_STEP = 100;

export function planCreditsDiscount(credits: number): number {
  if (credits >= 2000) return 0.1;
  if (credits >= 1000) return 0.08;
  if (credits >= 600) return 0.06;
  if (credits >= 300) return 0.05;
  return 0;
}

/** Precio del pack en USD (0 si no hay créditos). */
export function planCreditsPriceUsd(credits: number): number {
  if (credits <= 0) return 0;
  return Math.round(credits * PLAN_CREDITS_BASE_CENTS * (1 - planCreditsDiscount(credits))) / 100;
}

// Mirrors the Stripe edge function FX_RATES map. Used client-side so the plans
// page can preview the local amount without a Stripe round-trip. Stripe remains
// the source of truth at checkout; these are display-only.
// ARS y BOB usan tasa PARALELA (no oficial): Argentina blue ~1550, Bolivia
// paralelo ~12.5 (2026-07-28). Debe coincidir con los currency_options de
// Stripe (mismos precios del regen batch parallel-freemonth). Revisar si el
// paralelo se mueve mucho.
export const CHECKOUT_FX_RATES: Record<PaymentCurrency, number> = {
  usd: 1,    eur: 0.88, ars: 1550, bob: 12.5, brl: 6.0,  cad: 1.4,
  clp: 990,  cop: 4200, crc: 520,  dop: 60,   gtq: 7.8,  gyd: 210,
  htg: 130,  hnl: 25,   jmd: 158,  mxn: 20.5, nio: 37,   pen: 3.75,
  pyg: 7800, uyu: 43,   bsd: 1,    bbd: 2,    bzd: 2,    srd: 38,
  ttd: 6.8,
};

/** Currencies without fractional units — rounded to whole tens by Stripe. */
export const ZERO_DECIMAL_CURRENCIES = new Set<PaymentCurrency>(['clp', 'pyg']);

export const CURRENCY_SYMBOLS: Record<PaymentCurrency, string> = {
  usd: '$',    eur: '€',    ars: '$',    bob: 'Bs',   brl: 'R$',
  cad: 'CA$',  clp: '$',    cop: '$',    crc: '₡',   dop: 'RD$',
  gtq: 'Q',    gyd: 'G$',   hnl: 'L',    htg: 'G',   jmd: 'J$',
  mxn: '$',    nio: 'C$',   pen: 'S/',   pyg: '₲',  uyu: '$U',
  bsd: 'B$',   bbd: 'Bds$', bzd: 'BZ$',  srd: 'Sr$', ttd: 'TT$',
};

// Venezuela pays in USD even though the tenant currency is VES — see user
// requirement: local bolívar is not widely accepted, so plans always bill
// in dollars for VE tenants.
const VE_COUNTRY_CODE = 'VE';

/**
 * Map a tenant's country → the currency we will *charge* them in.
 * - VE is hard-coded to USD.
 * - Unsupported currency codes fall back to USD.
 */
export function resolveCheckoutCurrency(
  countryCode: string | null | undefined,
  countryDefaultCurrency: string | null | undefined
): PaymentCurrency {
  if (countryCode === VE_COUNTRY_CODE) return 'usd';
  const lower = (countryDefaultCurrency ?? 'usd').toLowerCase();
  return (lower in CHECKOUT_FX_RATES ? lower : 'usd') as PaymentCurrency;
}

/** Convert a USD amount to the local currency using the mirrored FX table. */
export function convertUsdToLocal(
  usd: number,
  currency: PaymentCurrency
): number {
  const rate = CHECKOUT_FX_RATES[currency] ?? 1;
  const local = usd * rate;
  if (ZERO_DECIMAL_CURRENCIES.has(currency)) return Math.round(local / 10) * 10;
  return Math.round(local * 100) / 100;
}

export interface CheckoutRequest {
  planId: string;
  billingPeriod: BillingPeriod;
  tenantId: number;
  successUrl: string;
  cancelUrl: string;
  catalogAddonQuantity?: number;
  /** ISO-4217 (lowercase) — defaults to USD if omitted by the edge function. */
  currency?: PaymentCurrency;
  /** Promotion code text (e.g. "AVANZADO24") pre-validated in our UI. The
   *  edge function resolves it to a `promo_xxx` ID and passes it to Stripe
   *  as `discounts: [{ promotion_code }]`. */
  promotionCode?: string;
  /** Créditos de IA extra en el mismo pago (0/undefined = ninguno). */
  credits?: number;
}

export interface CheckoutSession {
  url: string;
  currency?: PaymentCurrency;
}

export interface CancelSubscriptionResult {
  /** 'stripe' = cancelación en Stripe · 'manual' = plan manual/Venezuela. */
  mode: 'stripe' | 'manual';
  /** true si se canceló al instante (past_due/unpaid o plan manual);
   *  false si quedó programada para el fin del período ya pagado. */
  immediate: boolean;
  /** Fecha (ISO) hasta la que el plan sigue activo, cuando aplica. */
  activeUntil: string | null;
}

export interface PromotionCodeValidation {
  promotionCodeId: string;
  code: string;
  percentOff: number | null;
  amountOff: number | null;
  currency: string | null;
}

export interface CatalogCheckoutRequest {
  tenantId: number;
  successUrl: string;
  cancelUrl: string;
}

/** Upgrade de plan con prorrateo (edge fn `change-plan`). Solo aplica cuando el
 *  tenant ya tiene una suscripción de Stripe activa y sube a un plan más caro:
 *  se cobra SOLO la diferencia prorrateada con la tarjeta guardada, sin pasar
 *  por el checkout. Los demás casos siguen por `create-checkout-session`. */
export interface ChangePlanRequest {
  tenantId: number;
  planId: string;
  billingPeriod: BillingPeriod;
  /** Créditos de IA extra cobrados en la misma factura del upgrade. */
  credits?: number;
}

export interface ChangePlanResult {
  success: boolean;
  subscriptionId?: string;
}

/** Monto exacto que cobraría el upgrade HOY (edge fn `change-plan` con
 *  `preview: true`, sale de Stripe). Montos en la moneda de la suscripción
 *  (puede no ser la del país, ej. MXN), ya convertidos a unidades mayores.
 *  Si cambia el período, `charges` es el período nuevo completo y `credit` lo
 *  no usado del plan actual. */
export interface ChangePlanPreview {
  currency: string;
  amountDue: number;
  credit: number;
  charges: number;
  periodChanged: boolean;
}

export interface UpdateCatalogSlotsRequest {
  tenantId: number;
  additionalQuantity: number;
}
