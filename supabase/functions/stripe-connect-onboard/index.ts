import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  accountRowFields,
  STRIPE_CONNECT_COUNTRIES,
  stripeConnectClient,
} from "../_shared/stripe-connect.ts";

// Onboarding de Stripe Connect para una tienda (CAT-163, fase 1).
//
// Acciones (body.action):
//   - "onboard"     → crea la cuenta conectada si no existe y devuelve la URL
//                     de un Account Link (onboarding hospedado por Stripe).
//   - "sync"        → relee la cuenta en Stripe y actualiza el estado (al volver
//                     del onboarding, sin esperar al webhook).
//   - "set_enabled" → prende/apaga "Ofrecer pago con tarjeta" (solo si la
//                     cuenta ya puede cobrar).
//
// Solo el dueño de la tienda (users_tenants.role = 'owner') puede usarla.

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

// Evita open-redirect: solo dominios catalogohoy o localhost (dev).
function safeReturn(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const ok = (u.protocol === "https:" &&
      (u.hostname === "catalogohoy.com" || u.hostname.endsWith(".catalogohoy.com"))) ||
      u.hostname === "localhost";
    return ok ? url : null;
  } catch {
    return null;
  }
}

function withParam(url: string, key: string, value: string): string {
  const u = new URL(url);
  u.searchParams.set(key, value);
  return u.toString();
}

type Body = {
  action?: "onboard" | "sync" | "set_enabled";
  tenantId?: number | string;
  returnUrl?: string;
  enabled?: boolean;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("authorization");
  if (!authHeader) return json({ success: false, error: "Unauthorized" }, 401);
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: "Unauthorized" }, 401);

  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ success: false, error: "Invalid JSON" }, 400);
  }
  const tenantId = Number(body.tenantId);
  if (!Number.isInteger(tenantId) || tenantId <= 0) {
    return json({ success: false, error: "tenantId inválido" }, 400);
  }

  const stripe = stripeConnectClient();
  if (!stripe) return json({ success: false, error: "Stripe Connect no configurado" }, 500);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Solo el dueño de la tienda.
  const { data: userRow } = await admin
    .from("users").select("id").eq("auth_user_id", user.id).maybeSingle();
  const userId = (userRow as { id?: number } | null)?.id;
  if (!userId) return json({ success: false, error: "Usuario no encontrado" }, 403);
  const { data: membership } = await admin
    .from("users_tenants").select("role")
    .eq("tenant_id", tenantId).eq("user_id", userId).maybeSingle();
  if ((membership as { role?: string } | null)?.role !== "owner") {
    return json({ success: false, error: "Solo el dueño de la tienda puede conectar Stripe" }, 403);
  }

  const { data: existing } = await admin
    .from("tenant_payment_accounts")
    .select("id, external_account_id, charges_enabled")
    .eq("tenant_id", tenantId).eq("provider", "stripe").maybeSingle();
  const row = existing as
    | { id: number; external_account_id: string | null; charges_enabled: boolean }
    | null;

  const action = body.action ?? "onboard";

  try {
    if (action === "sync") {
      if (!row?.external_account_id) return json({ success: true, account: null });
      const account = await stripe.accounts.retrieve(row.external_account_id);
      const fields = accountRowFields(account);
      await admin.from("tenant_payment_accounts").update(fields).eq("id", row.id);
      return json({ success: true, account: fields });
    }

    if (action === "set_enabled") {
      if (!row) return json({ success: false, error: "La tienda no tiene Stripe conectado" }, 400);
      const enabled = body.enabled === true;
      if (enabled && !row.charges_enabled) {
        return json({ success: false, error: "La cuenta de Stripe todavía no puede cobrar" }, 400);
      }
      await admin.from("tenant_payment_accounts")
        .update({ is_enabled: enabled, updated_at: new Date().toISOString() })
        .eq("id", row.id);
      return json({ success: true, enabled });
    }

    // onboard
    const base = safeReturn(body.returnUrl);
    if (!base) return json({ success: false, error: "returnUrl inválida" }, 400);

    let accountId = row?.external_account_id ?? null;
    if (!accountId) {
      const { data: tenant } = await admin
        .from("tenants").select("id, name, slug, country_code").eq("id", tenantId).maybeSingle();
      const t = tenant as
        | { id: number; name: string | null; slug: string | null; country_code: string | null }
        | null;
      if (!t) return json({ success: false, error: "Tienda no encontrada" }, 404);
      const country = (t.country_code ?? "").toUpperCase();
      if (!(STRIPE_CONNECT_COUNTRIES as readonly string[]).includes(country)) {
        return json({
          success: false,
          error: "Stripe no permite abrir cuentas para cobrar en el país de esta tienda",
          code: "country_not_supported",
        }, 400);
      }

      // Equivalente a una cuenta "Standard": dashboard completo de Stripe,
      // Stripe asume las pérdidas y la tienda paga sus comisiones.
      const account = await stripe.accounts.create({
        country,
        email: user.email ?? undefined,
        controller: {
          fees: { payer: "account" },
          losses: { payments: "stripe" },
          stripe_dashboard: { type: "full" },
        },
        business_profile: t.slug
          ? { url: `https://${t.slug}.catalogohoy.com`, name: t.name ?? undefined }
          : undefined,
        metadata: { tenant_id: String(tenantId), tenant_slug: t.slug ?? "" },
      }, { idempotencyKey: `connect-account-${tenantId}` });
      accountId = account.id;

      const fields = accountRowFields(account);
      const { error: upsertErr } = await admin.from("tenant_payment_accounts").upsert({
        tenant_id: tenantId,
        provider: "stripe",
        connection_type: "connect",
        livemode: !!(account as unknown as { livemode?: boolean }).livemode,
        is_enabled: false,
        ...fields,
      }, { onConflict: "tenant_id,provider" });
      if (upsertErr) {
        console.error("stripe-connect-onboard upsert:", upsertErr.message);
        return json({ success: false, error: "No se pudo guardar la cuenta" }, 500);
      }
    }

    const link = await stripe.accountLinks.create({
      account: accountId,
      type: "account_onboarding",
      refresh_url: withParam(base, "stripe_connect", "refresh"),
      return_url: withParam(base, "stripe_connect", "return"),
    });
    return json({ success: true, url: link.url });
  } catch (err) {
    console.error("stripe-connect-onboard error:", err);
    return json({ success: false, error: "No se pudo completar la acción con Stripe." }, 500);
  }
});
