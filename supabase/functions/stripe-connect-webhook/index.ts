import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import Stripe from "npm:stripe@17";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { accountRowFields, fromMinorUnits } from "../_shared/stripe-connect.ts";

// Webhook de Stripe Connect (CAT-163). Endpoint SEPARADO del stripe-webhook de
// suscripciones: se registra en la cuenta de la LLC como webhook de "cuentas
// conectadas", con su propio secreto (STRIPE_CONNECT_WEBHOOK_SECRET).
//
// Fase 1: estado de la cuenta de la tienda.
//   - account.updated                    → charges/payouts/requisitos.
//   - account.application.deauthorized   → la tienda desconectó la plataforma.
// Pagos de órdenes del catálogo (direct charges en la cuenta de la tienda):
//   - checkout.session.completed (payment_status = paid) y
//     checkout.session.async_payment_succeeded → orden pagada.
//   - checkout.session.async_payment_failed / checkout.session.expired → failed.
//   - charge.refunded → refunded / partially_refunded.
//   - charge.dispute.created → disputed.
// La orden se identifica por metadata.order_id + tenant_id, y se exige que la
// cuenta conectada del evento sea la de esa tienda.
//
// Idempotencia: cada event.id se registra en stripe_connect_events; si ya
// existe se responde 200 sin volver a procesarlo.


type Admin = ReturnType<typeof createClient>;

/** La orden de metadata existe y pertenece a la tienda dueña de `account`. */
async function orderForEvent(
  admin: Admin,
  account: string | null | undefined,
  metadata: Stripe.Metadata | null | undefined,
): Promise<{ id: number; payment_status: string } | null> {
  if (metadata?.source !== "catalogohoy_checkout") return null;
  const orderId = Number(metadata?.order_id);
  const tenantId = Number(metadata?.tenant_id);
  if (!account || !Number.isInteger(orderId) || !Number.isInteger(tenantId)) return null;
  const { data: acct } = await admin.from("tenant_payment_accounts").select("tenant_id")
    .eq("provider", "stripe").eq("external_account_id", account).maybeSingle();
  if ((acct as { tenant_id?: number } | null)?.tenant_id !== tenantId) return null;
  const { data: order } = await admin.from("orders").select("id, payment_status")
    .eq("id", orderId).eq("tenant_id", tenantId).maybeSingle();
  return order as { id: number; payment_status: string } | null;
}

async function markPaid(admin: Admin, account: string | null | undefined, session: Stripe.Checkout.Session) {
  const order = await orderForEvent(admin, account, session.metadata);
  if (!order || order.payment_status === "paid") return;
  const currency = session.currency ?? "usd";
  const { error } = await admin.from("orders").update({
    payment_status: "paid",
    payment_provider: "stripe",
    payment_session_id: session.id,
    payment_intent_id: typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null,
    paid_at: new Date().toISOString(),
    amount_paid: fromMinorUnits(session.amount_total ?? 0, currency),
    paid_currency: currency.toUpperCase(),
  }).eq("id", order.id).neq("payment_status", "paid");
  if (error) throw new Error(error.message);
}

async function markFailed(admin: Admin, account: string | null | undefined, session: Stripe.Checkout.Session) {
  const order = await orderForEvent(admin, account, session.metadata);
  if (!order) return;
  // Solo si esta sesión es la vigente de la orden y no se pagó con otra.
  const { error } = await admin.from("orders").update({ payment_status: "failed" })
    .eq("id", order.id).eq("payment_session_id", session.id).eq("payment_status", "pending");
  if (error) throw new Error(error.message);
}

async function chargeOrder(admin: Admin, account: string | null | undefined, charge: Stripe.Charge) {
  return orderForEvent(admin, account, charge.metadata);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const secret = Deno.env.get("STRIPE_CONNECT_WEBHOOK_SECRET");
  const key = Deno.env.get("STRIPE_CONNECT_SECRET_KEY");
  if (!secret || !key) return new Response("Not configured", { status: 500 });

  const stripe = new Stripe(key);
  const sig = req.headers.get("stripe-signature") ?? "";
  const body = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, sig, secret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid signature";
    return new Response(`Webhook Error: ${msg}`, { status: 400 });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { error: dupErr } = await admin.from("stripe_connect_events").insert({
    event_id: event.id,
    type: event.type,
    account_id: event.account ?? null,
  });
  if (dupErr) {
    // 23505 = ya procesado → OK idempotente.
    if (dupErr.code === "23505") return new Response(JSON.stringify({ received: true, duplicate: true }), { status: 200 });
    console.error("stripe-connect-webhook dedupe:", dupErr.message);
    return new Response("DB error", { status: 500 });
  }

  try {
    if (event.type === "account.updated") {
      const account = event.data.object as Stripe.Account;
      const fields = accountRowFields(account);
      // Si la cuenta deja de poder cobrar, se apaga el cobro con tarjeta.
      const patch = fields.charges_enabled ? fields : { ...fields, is_enabled: false };
      const { error } = await admin.from("tenant_payment_accounts")
        .update(patch)
        .eq("provider", "stripe")
        .eq("external_account_id", account.id);
      if (error) throw new Error(error.message);
    } else if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "paid") await markPaid(admin, event.account, session);
      // "unpaid" = método diferido (OXXO): la orden sigue pending hasta el async_*.
    } else if (event.type === "checkout.session.async_payment_succeeded") {
      await markPaid(admin, event.account, event.data.object as Stripe.Checkout.Session);
    } else if (
      event.type === "checkout.session.async_payment_failed" ||
      event.type === "checkout.session.expired"
    ) {
      await markFailed(admin, event.account, event.data.object as Stripe.Checkout.Session);
    } else if (event.type === "charge.refunded") {
      const charge = event.data.object as Stripe.Charge;
      const order = await chargeOrder(admin, event.account, charge);
      if (order) {
        const full = charge.amount_refunded >= charge.amount;
        const { error } = await admin.from("orders")
          .update({ payment_status: full ? "refunded" : "partially_refunded" })
          .eq("id", order.id);
        if (error) throw new Error(error.message);
      }
    } else if (event.type === "charge.dispute.created") {
      const dispute = event.data.object as Stripe.Dispute;
      const chargeId = typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id;
      const charge = await stripe.charges.retrieve(chargeId, {}, { stripeAccount: event.account ?? undefined });
      const order = await chargeOrder(admin, event.account, charge);
      if (order) {
        const { error } = await admin.from("orders").update({ payment_status: "disputed" }).eq("id", order.id);
        if (error) throw new Error(error.message);
      }
    } else if (event.type === "account.application.deauthorized") {
      if (event.account) {
        const { error } = await admin.from("tenant_payment_accounts")
          .update({
            status: "revoked",
            is_enabled: false,
            charges_enabled: false,
            updated_at: new Date().toISOString(),
          })
          .eq("provider", "stripe")
          .eq("external_account_id", event.account);
        if (error) throw new Error(error.message);
      }
    }
  } catch (err) {
    // Se borra la marca para que el reintento de Stripe vuelva a procesarlo.
    await admin.from("stripe_connect_events").delete().eq("event_id", event.id);
    console.error(`stripe-connect-webhook ${event.type} (${event.id}):`, err);
    return new Response("Handler error", { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), { status: 200 });
});
