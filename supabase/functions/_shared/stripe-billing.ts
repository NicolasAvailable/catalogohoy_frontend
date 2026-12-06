import Stripe from "npm:stripe@17";

export type BillingAccount = "personal" | "llc";

// PostgREST derives this relationship from the primary-key foreign key.
// Fetch it alongside the customer so both come from one database snapshot.
export function billingAccount(tenant: {
  stripe_customer_id?: string | null;
  stripe_llc_billing_accounts?: unknown;
}): BillingAccount {
  const route = tenant.stripe_llc_billing_accounts;
  if (route === null) return "personal";
  if (typeof route === "object" && route && "customer_id" in route &&
      typeof route.customer_id === "string" && route.customer_id === tenant.stripe_customer_id) {
    return "llc";
  }
  throw new Error("La cuenta de facturación del catálogo requiere revisión");
}

export function billingStripe(account: BillingAccount): Stripe {
  const key = Deno.env.get(account === "llc" ? "STRIPE_LLC_SECRET_KEY" : "STRIPE_SECRET_KEY");
  if (!key) throw new Error("Stripe no está configurado para esta cuenta");
  return new Stripe(key);
}

export function originalPrice(account: BillingAccount, price: Stripe.Price): string {
  return account === "personal" ? price.id : price.metadata.source_price;
}

// Copied prices carry their original ID, even when different legacy prices
// have the same amount. Never substitute a similar price or the original key.
export async function billingPrice(stripe: Stripe, account: BillingAccount, source: string): Promise<string> {
  if (account === "personal") return source;
  const result = await stripe.prices.search({
    query: `active:'true' AND metadata['source_price']:'${source}'`, limit: 2,
  });
  if (result.data.length !== 1 || result.data[0].metadata.source_price !== source) {
    throw new Error("El precio del plan aún no está disponible en la cuenta de la LLC");
  }
  return result.data[0].id;
}
