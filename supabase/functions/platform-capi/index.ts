// platform-capi — eventos del navegador del funnel de CatalogoHoy que también
// mandamos server-side al píxel propio (Conversions API), para no perderlos por
// bloqueadores, iOS/ITP o el webview de la app.
//
// - CompleteRegistration: lo llama el signup justo después de crear la cuenta.
// - Purchase: pago de plan por Pago Móvil (botón "ir a WhatsApp" del checkout
//   venezolano). Stripe y las apps NO pasan por acá (salen de sus webhooks).
// - InitiateCheckout: inicio del checkout de un plan (cualquier medio de pago),
//   con los datos del dueño para subir la calidad de coincidencia.
// Siempre con el MISMO eventId que usa fbq(..., {eventID}) → Meta deduplica.
// Requiere JWT del usuario recién registrado (el email/país salen de la DB, no
// del body). Pagos NO pasan por acá: salen de stripe-webhook / revenuecat-webhook.
//
// Modo servidor (trigger `meta_platform_signup` en users_tenants): cuando se crea
// el PRIMER catálogo de un dueño, la DB llama acá con header x-webhook-secret
// (el mismo secreto de Vault que usa meta-capi) y { mode: "signup", userId }.
// Así cuenta el registro aunque venga de Google, de la app nativa o de una
// versión vieja de la app, que no disparan el evento del navegador.
// eventId = CompleteRegistration-<auth uuid>, el mismo que usa el signup web.
//
// Modo "MatchData" (JWT): el navegador del dueño recién registrado manda sus
// cookies _fbp/_fbc; guardamos eso + IP + user agent en app_metadata.meta_match
// para que el registro server-side (trigger) llegue con los mismos datos del
// navegador. Sin esto, los registros por Google llegaban sin IP, navegador ni
// fbc y Meta los atribuía mal a los anuncios.
//
// Desde 2026-12-21 MatchData se guarda para CUALQUIER cuenta (el panel lo manda
// una vez por día): es "el último navegador visto" del dueño, y
// fetchOwnerMatchData lo usa en las compras de Stripe y de la app, que llegan
// por webhook sin navegador. Además, si la cuenta es nueva y ya creó su primer
// catálogo (el trigger mandó el registro ANTES de tener estos datos: medido,
// solo ~30% de los registros server-side tenían IP/navegador), reenviamos el
// CompleteRegistration con el mismo event_id y los datos completos. Una vez.
//
// Se despliega con verify_jwt = false: la auth se valida acá adentro (JWT del
// usuario o secreto del webhook).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { fetchOwnerMatchData, sendPlatformEvent } from "../_shared/meta-platform-capi.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const DAY_MS = 24 * 3600 * 1000;
const json = (b: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const ALLOWED = new Set(["CompleteRegistration", "Purchase", "InitiateCheckout"]);
const str = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ success: false, error: "method" }, 405);

  const webhookSecret = req.headers.get("x-webhook-secret");
  if (webhookSecret) return handleSignupHook(req, webhookSecret);

  const authHeader = req.headers.get("authorization");
  if (!authHeader) return json({ success: false, error: "Unauthorized" }, 401);
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ success: false, error: "Unauthorized" }, 401);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ success: false, error: "Invalid JSON" }, 400); }

  const eventName = str(body?.eventName, 40);
  const eventId = str(body?.eventId, 100);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  const ua = req.headers.get("user-agent");
  const createdMs = user.created_at ? Date.parse(user.created_at) : 0;
  const isNewAccount = !!createdMs && Date.now() - createdMs <= DAY_MS;
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  if (eventName === "MatchData" || eventName === "CompleteRegistration") {
    const merged = await saveMatchData(admin, user, {
      ip,
      ua,
      fbp: str(body?.fbp, 200),
      fbc: str(body?.fbc, 300),
      sourceUrl: isNewAccount ? str(body?.sourceUrl, 1000) : null,
    });
    if (eventName === "MatchData") {
      const resent = isNewAccount && merged ? await resendRegistration(admin, user, merged) : null;
      return json({ success: true, saved: !!merged, ...(resent ? { resent } : {}) });
    }
  }

  if (!eventName || !ALLOWED.has(eventName) || !eventId) {
    return json({ success: false, error: "bad_event" }, 400);
  }

  // Un registro por cuenta: si la cuenta tiene más de 1 día, no es un registro.
  if (eventName === "CompleteRegistration" && createdMs && !isNewAccount) {
    return json({ success: true, skipped: true, reason: "cuenta antigua" });
  }

  const { data: u } = await admin
    .from("users")
    .select("email, phone, name, last_name, country_code")
    .eq("auth_user_id", user.id)
    .maybeSingle();

  const value = Number(body?.value);
  const isPurchase = eventName === "Purchase";
  if (isPurchase && !(value > 0 && value < 10000)) {
    return json({ success: false, error: "bad_value" }, 400);
  }
  const isCheckout = eventName === "InitiateCheckout";
  // Ciudad/estado del catálogo para pagos y checkout (no para el registro).
  const place = eventName === "CompleteRegistration" ? {} : await ownerPlace(admin, user.id);
  const result = await sendPlatformEvent({
    eventName: eventName as "CompleteRegistration" | "Purchase" | "InitiateCheckout",
    eventId,
    actionSource: "website",
    sourceUrl: str(body?.sourceUrl, 1000),
    email: u?.email ?? user.email ?? null,
    phone: u?.phone ?? null,
    firstName: u?.name ?? null,
    lastName: u?.last_name ?? null,
    country: u?.country_code ?? null,
    externalId: user.id,
    clientIp: ip,
    clientUserAgent: ua,
    fbp: str(body?.fbp, 200),
    fbc: str(body?.fbc, 300),
    ...place,
    ...(isPurchase
      ? { purchaseSource: "pago_movil_whatsapp", value, currency: (str(body?.currency, 3) ?? "USD").toUpperCase(), contentName: str(body?.contentName, 40) }
      : {}),
    ...(isCheckout
      ? {
        value: value > 0 && value < 10000 ? value : null,
        currency: (str(body?.currency, 3) ?? "USD").toUpperCase(),
        contentName: str(body?.contentName, 40),
      }
      : {}),
  });
  return json({ success: true, ...result });
});


/** Registro server-side disparado por la DB al crear el primer catálogo. */
async function handleSignupHook(req: Request, secret: string): Promise<Response> {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: expected } = await admin.rpc("meta_capi_shared_secret");
  if (!expected || secret !== expected) return json({ success: false, error: "Unauthorized" }, 401);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ success: false, error: "Invalid JSON" }, 400); }
  const userId = Number(body?.userId);
  if (body?.mode !== "signup" || !Number.isFinite(userId) || userId <= 0) {
    return json({ success: false, error: "bad_request" }, 400);
  }

  const { data: u } = await admin
    .from("users")
    .select("email, phone, name, last_name, country_code, auth_user_id")
    .eq("id", userId)
    .maybeSingle();
  if (!u?.auth_user_id) return json({ success: true, skipped: true, reason: "sin usuario" });

  const { data: au } = await admin.auth.admin.getUserById(u.auth_user_id);
  const createdMs = au?.user?.created_at ? Date.parse(au.user.created_at) : 0;
  if (!createdMs || Date.now() - createdMs > DAY_MS) {
    return json({ success: true, skipped: true, reason: "cuenta antigua" });
  }

  // Datos del navegador guardados por el modo MatchData (signup web u
  // onboarding tras Google). Con user agent el evento es "website"; sin
  // navegador conocido (app nativa) queda system_generated.
  const m = readMatchData(au?.user?.app_metadata);
  const result = await sendPlatformEvent({
    eventName: "CompleteRegistration",
    eventId: `CompleteRegistration-${u.auth_user_id}`,
    // Meta deduplica por event_name + event_id con el evento del navegador.
    actionSource: m?.ua ? "website" : "system_generated",
    ...(m?.ua
      ? { clientIp: m.ip, clientUserAgent: m.ua, fbp: m.fbp, fbc: m.fbc, sourceUrl: m.sourceUrl }
      : {}),
    email: u.email ?? au?.user?.email ?? null,
    phone: u.phone ?? null,
    firstName: u.name ?? null,
    lastName: u.last_name ?? null,
    country: u.country_code ?? null,
    externalId: u.auth_user_id,
  });
  // Ya salió con los datos del navegador: el onboarding no lo reenvía.
  if (m?.ua && (result as { ok?: boolean })?.ok && au?.user) {
    await admin.auth.admin.updateUserById(au.user.id, {
      app_metadata: { ...(au.user.app_metadata ?? {}), meta_match: { ...m, regResent: true } },
    }).catch(() => undefined);
  }
  return json({ success: true, mode: "signup", ...result });
}

interface MatchData {
  ip: string | null;
  ua: string | null;
  fbp: string | null;
  fbc: string | null;
  sourceUrl: string | null;
  /** El registro ya se reenvió con estos datos (una sola vez por cuenta). */
  regResent?: boolean;
}

/** Ciudad/estado del primer catálogo del usuario (dueño). */
// deno-lint-ignore no-explicit-any
async function ownerPlace(admin: any, authUserId: string): Promise<{ city?: string | null; state?: string | null }> {
  try {
    const { data } = await admin
      .from("users_tenants")
      .select("tenant_id, users!inner(auth_user_id)")
      .eq("users.auth_user_id", authUserId)
      .eq("role", "owner")
      .order("tenant_id", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (!data?.tenant_id) return {};
    const m = await fetchOwnerMatchData(admin, data.tenant_id);
    return { city: m.city ?? null, state: m.state ?? null };
  } catch {
    return {};
  }
}

/** Cuenta nueva que ya tiene catálogo: el trigger mandó el registro, casi
 *  siempre antes de que llegaran estos datos del navegador. Lo reenviamos con
 *  el MISMO event_id (Meta deduplica y se queda con los datos completos). */
// deno-lint-ignore no-explicit-any
async function resendRegistration(admin: any, user: any, m: MatchData): Promise<string | null> {
  try {
    if (m.regResent || !m.ua) return null;
    const { data: u } = await admin
      .from("users")
      .select("id, email, phone, name, last_name, country_code")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    if (!u?.id) return null;
    const { data: owner } = await admin
      .from("users_tenants")
      .select("tenant_id")
      .eq("user_id", u.id)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle();
    if (!owner?.tenant_id) return null; // aún sin catálogo: el trigger lo mandará con estos datos
    const result = await sendPlatformEvent({
      eventName: "CompleteRegistration",
      eventId: `CompleteRegistration-${user.id}`,
      actionSource: "website",
      sourceUrl: m.sourceUrl,
      email: u.email ?? user.email ?? null,
      phone: u.phone ?? null,
      firstName: u.name ?? null,
      lastName: u.last_name ?? null,
      country: u.country_code ?? null,
      externalId: user.id,
      clientIp: m.ip,
      clientUserAgent: m.ua,
      fbp: m.fbp,
      fbc: m.fbc,
    });
    if (result?.ok) {
      await admin.auth.admin.updateUserById(user.id, {
        app_metadata: { ...(user.app_metadata ?? {}), meta_match: { ...m, regResent: true } },
      });
      return "CompleteRegistration";
    }
    return null;
  } catch (err) {
    console.warn("[platform-capi] resendRegistration", String(err));
    return null;
  }
}

/** Guarda (o completa) los datos del navegador en app_metadata.meta_match.
 *  Un valor nuevo vacío nunca pisa uno ya guardado. Nunca lanza. */
// deno-lint-ignore no-explicit-any
async function saveMatchData(admin: any, user: any, next: MatchData): Promise<MatchData | null> {
  try {
    const prev = readMatchData(user.app_metadata) ?? ({} as Partial<MatchData>);
    const merged: MatchData = {
      ip: next.ip ?? prev.ip ?? null,
      ua: next.ua ?? prev.ua ?? null,
      fbp: next.fbp ?? prev.fbp ?? null,
      fbc: next.fbc ?? prev.fbc ?? null,
      sourceUrl: next.sourceUrl ?? prev.sourceUrl ?? null,
      regResent: prev.regResent === true,
    };
    const same = (["ip", "ua", "fbp", "fbc", "sourceUrl"] as const).every((k) => (prev[k] ?? null) === merged[k]);
    if (!same) {
      await admin.auth.admin.updateUserById(user.id, {
        app_metadata: { ...(user.app_metadata ?? {}), meta_match: merged },
      });
      user.app_metadata = { ...(user.app_metadata ?? {}), meta_match: merged };
    }
    return merged;
  } catch (err) {
    console.warn("[platform-capi] saveMatchData", String(err));
    return null;
  }
}

// deno-lint-ignore no-explicit-any
function readMatchData(appMetadata: any): MatchData | null {
  const m = appMetadata?.meta_match;
  if (!m || typeof m !== "object") return null;
  return {
    ip: str(m.ip, 100),
    ua: str(m.ua, 1000),
    fbp: str(m.fbp, 200),
    fbc: str(m.fbc, 300),
    sourceUrl: str(m.sourceUrl, 1000),
    regResent: m.regResent === true,
  };
}
