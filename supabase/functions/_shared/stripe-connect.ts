import Stripe from "npm:stripe@17";

// Stripe Connect para que las tiendas cobren a sus compradores (CAT-163).
//
// Va con su PROPIA llave (STRIPE_CONNECT_SECRET_KEY), separada de la de
// suscripciones (STRIPE_SECRET_KEY): Connect vive en la cuenta de la LLC y las
// suscripciones siguen en la cuenta actual hasta que termine CAT-162.

/** Países donde una tienda puede abrir su cuenta de Stripe y cobrar. */
export const STRIPE_CONNECT_COUNTRIES = ["US", "MX", "BR"] as const;

export function stripeConnectClient(): Stripe | null {
  const key = Deno.env.get("STRIPE_CONNECT_SECRET_KEY");
  return key ? new Stripe(key) : null;
}

export type ConnectStatus = "pending" | "in_review" | "active" | "restricted" | "revoked";

/** Traduce el Account de Stripe al estado que muestra el panel. */
export function connectStatusOf(account: Stripe.Account): ConnectStatus {
  const req = account.requirements;
  if (account.charges_enabled) {
    return (req?.currently_due?.length ?? 0) > 0 || req?.disabled_reason
      ? "restricted"
      : "active";
  }
  if (!account.details_submitted) return "pending";
  if ((req?.currently_due?.length ?? 0) > 0 || (req?.past_due?.length ?? 0) > 0) {
    return "pending";
  }
  if (req?.disabled_reason && !req.disabled_reason.startsWith("requirements.pending")) {
    return "restricted";
  }
  return "in_review";
}

/** Columnas de tenant_payment_accounts que se sincronizan desde el Account. */
export function accountRowFields(account: Stripe.Account) {
  const req = account.requirements;
  return {
    external_account_id: account.id,
    country_code: account.country ?? null,
    default_currency: account.default_currency ?? null,
    status: connectStatusOf(account),
    charges_enabled: !!account.charges_enabled,
    payouts_enabled: !!account.payouts_enabled,
    details_submitted: !!account.details_submitted,
    requirements: req
      ? {
        currently_due: req.currently_due ?? [],
        past_due: req.past_due ?? [],
        eventually_due: req.eventually_due ?? [],
        disabled_reason: req.disabled_reason ?? null,
        current_deadline: req.current_deadline ?? null,
      }
      : null,
    updated_at: new Date().toISOString(),
  };
}

/** Monedas sin decimales en Stripe (el monto va en unidades, no centavos). */
const ZERO_DECIMAL = new Set([
  "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf",
  "ugx", "vnd", "vuv", "xaf", "xof", "xpf",
]);

/** Monto en la unidad mínima de la moneda (centavos, salvo zero-decimal). */
export function toMinorUnits(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toLowerCase())
    ? Math.round(amount)
    : Math.round(amount * 100);
}

export function fromMinorUnits(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toLowerCase()) ? amount : amount / 100;
}

/**
 * Moneda en la que se cobra una orden: la moneda de REFERENCIA del catálogo,
 * que es en la que está `orders.total_usd` (en MX/US/BR = product_currency =
 * display_currency: MXN, USD, BRL). Así no hay conversión de nuestro lado.
 */
export function orderChargeCurrency(cfg: {
  product_currency?: string | null;
  display_currency?: string | null;
  show_dual_currency?: boolean | null;
} | null): string {
  const display = cfg?.display_currency ?? null;
  const product = cfg?.product_currency ?? null;
  const ref = cfg?.show_dual_currency || (display && display !== product)
    ? display
    : product ?? display;
  return (ref ?? "USD").toLowerCase();
}
