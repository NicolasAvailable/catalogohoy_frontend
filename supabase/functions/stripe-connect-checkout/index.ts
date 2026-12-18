import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  orderChargeCurrency,
  stripeConnectClient,
  toMinorUnits,
} from "../_shared/stripe-connect.ts";

// Crea la Checkout Session de Stripe para pagar una orden del catálogo con
// tarjeta (CAT-163). La llama el checkout PÚBLICO (comprador anónimo).
//
// - Direct charge: la sesión se crea EN la cuenta conectada de la tienda
//   (header Stripe-Account). La tienda es el comercio ante el comprador, paga
//   sus comisiones de Stripe y maneja sus disputas. CatalogoHoy no toca el
//   dinero y no cobra comisión (sin application_fee_amount).
// - El monto sale SIEMPRE de la orden guardada (orders.total_usd), nunca del
//   navegador. La orden ya pasó por el trigger que valida precios y stock.
// - Doble click / reintentos: si la orden ya tiene una sesión abierta se
//   devuelve esa misma; la creación usa una idempotency key por orden + sesión
//   anterior.
// - La confirmación del pago la hace stripe-connect-webhook, no el retorno.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

/** Solo se vuelve a un catálogo de CatalogoHoy (o al dominio propio de la tienda). */
function safeReturn(url: string | undefined, customDomain: string | null): URL | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const cd = (customDomain ?? "").toLowerCase();
    const ok = (u.protocol === "https:" &&
      (host === "catalogohoy.com" || host.endsWith(".catalogohoy.com") ||
        (!!cd && (host === cd || host === `www.${cd}`)))) ||
      host === "localhost" || host === "127.0.0.1";
    return ok ? u : null;
  } catch {
    return null;
  }
}

const PAYABLE = new Set(["unpaid", "pending", "failed"]);
const MAX_ORDER_AGE_MS = 24 * 60 * 60 * 1000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  let body: { orderId?: number | string; returnUrl?: string };
  try {
    body = await req.json();
  } catch {
    return json({ success: false, error: "Invalid JSON" }, 400);
  }
  const orderId = Number(body.orderId);
  if (!Number.isInteger(orderId) || orderId <= 0) {
    return json({ success: false, error: "Orden inválida" }, 400);
  }

  const stripe = stripeConnectClient();
  if (!stripe) return json({ success: false, error: "Pago con tarjeta no disponible" }, 503);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: orderRow } = await admin
    .from("orders")
    .select("id, order_number, tenant_id, total_usd, email, status, payment_status, payment_session_id, created_at")
    .eq("id", orderId)
    .maybeSingle();
  const order = orderRow as {
    id: number;
    order_number: number | null;
    tenant_id: number;
    total_usd: number | string | null;
    email: string | null;
    status: string;
    payment_status: string;
    payment_session_id: string | null;
    created_at: string;
  } | null;
  if (!order) return json({ success: false, error: "Orden no encontrada" }, 404);
  if (!PAYABLE.has(order.payment_status) || order.status === "cancelled") {
    return json({ success: false, error: "Esta orden ya no se puede pagar", code: "not_payable" }, 409);
  }
  if (Date.now() - new Date(order.created_at).getTime() > MAX_ORDER_AGE_MS) {
    return json({ success: false, error: "Esta orden venció. Haz un pedido nuevo.", code: "expired" }, 409);
  }

  // ¿La tienda puede cobrar con tarjeta ahora? (cuenta lista + interruptor + plan pago)
  const { data: available } = await admin.rpc("get_card_checkout_available", {
    p_tenant_id: order.tenant_id,
  });
  if (available !== true) {
    return json({ success: false, error: "Esta tienda no acepta tarjeta en este momento", code: "unavailable" }, 409);
  }

  const [{ data: account }, { data: tenant }, { data: currencyCfg }] = await Promise.all([
    admin.from("tenant_payment_accounts").select("external_account_id")
      .eq("tenant_id", order.tenant_id).eq("provider", "stripe").maybeSingle(),
    admin.from("tenants").select("name, slug, custom_domain")
      .eq("id", order.tenant_id).maybeSingle(),
    admin.from("tenant_currency_config")
      .select("product_currency, display_currency, show_dual_currency")
      .eq("tenant_id", order.tenant_id).maybeSingle(),
  ]);
  const acct = (account as { external_account_id: string | null } | null)?.external_account_id;
  if (!acct) return json({ success: false, error: "Esta tienda no acepta tarjeta en este momento" }, 409);
  const t = tenant as { name: string | null; slug: string | null; custom_domain: string | null } | null;

  const ret = safeReturn(body.returnUrl, t?.custom_domain ?? null);
  if (!ret) return json({ success: false, error: "returnUrl inválida" }, 400);

  const total = Number(order.total_usd);
  if (!Number.isFinite(total) || total <= 0) {
    return json({ success: false, error: "El total de la orden no es válido" }, 400);
  }
  const currency = orderChargeCurrency(currencyCfg as Parameters<typeof orderChargeCurrency>[0]);
  const amount = toMinorUnits(total, currency);

  try {
    // Reusar la sesión abierta (doble click, volver atrás desde Stripe).
    if (order.payment_session_id) {
      try {
        const prev = await stripe.checkout.sessions.retrieve(
          order.payment_session_id,
          {},
          { stripeAccount: acct },
        );
        if (prev.status === "open" && prev.url && prev.amount_total === amount) {
          return json({ success: true, url: prev.url });
        }
        if (prev.status === "complete") {
          return json({ success: false, error: "Esta orden ya se está pagando", code: "not_payable" }, 409);
        }
      } catch {
        // sesión inexistente en esta cuenta → se crea otra
      }
    }

    const success = new URL(ret.toString());
    success.searchParams.set("stripe_order", String(order.id));
    success.searchParams.set("stripe_result", "success");
    const cancel = new URL(ret.toString());
    cancel.searchParams.set("stripe_order", String(order.id));
    cancel.searchParams.set("stripe_result", "cancel");

    const label = order.order_number ? `Pedido #${order.order_number}` : `Pedido ${order.id}`;
    const metadata = {
      order_id: String(order.id),
      tenant_id: String(order.tenant_id),
      source: "catalogohoy_checkout",
    };

    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [{
          quantity: 1,
          price_data: {
            currency,
            unit_amount: amount,
            product_data: { name: t?.name ? `${label} · ${t.name}` : label },
          },
        }],
        customer_email: order.email ?? undefined,
        client_reference_id: String(order.id),
        metadata,
        payment_intent_data: { metadata },
        // Mínimo permitido por Stripe: 30 minutos.
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
        success_url: success.toString(),
        cancel_url: cancel.toString(),
      },
      {
        stripeAccount: acct,
        idempotencyKey: `order-${order.id}-after-${order.payment_session_id ?? "none"}`,
      },
    );

    const { error: updErr } = await admin.from("orders").update({
      payment_status: "pending",
      payment_provider: "stripe",
      payment_session_id: session.id,
    }).eq("id", order.id).in("payment_status", [...PAYABLE]);
    if (updErr) console.error("stripe-connect-checkout order update:", updErr.message);

    return json({ success: true, url: session.url });
  } catch (err) {
    console.error("stripe-connect-checkout error:", err);
    return json({ success: false, error: "No se pudo iniciar el pago con tarjeta." }, 500);
  }
});
