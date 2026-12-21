// Conversions API de Meta para el PÍXEL PROPIO de CatalogoHoy (el funnel de la
// plataforma: registro, prueba gratis, pago de plan). Distinto de la edge fn
// `meta-capi`, que manda los pedidos de cada TIENDA al píxel de esa tienda.
//
// Token: secret META_PLATFORM_CAPI_TOKEN (Administrador de eventos → píxel →
// Configuración → "Generar token de acceso"). Píxel: META_PLATFORM_PIXEL_ID
// (default el del environment de la app). Sin token = no-op silencioso, así el
// código puede ir a prod antes de cargar el secret.
//
// Nunca lanza ni demora el flujo que lo llama (timeout corto): un fallo de Meta
// jamás puede romper un webhook de pago.
//
// Dedup: el mismo `eventId` que manda el navegador con fbq(..., {eventID}) →
// Meta cuenta una sola conversión.

const META_API_VERSION = Deno.env.get("META_API_VERSION") ?? "v21.0";
const DEFAULT_PIXEL_ID = "965941839155879"; // mismo píxel que la landing y la cuenta publicitaria
const TIMEOUT_MS = 4000;

export interface PlatformEvent {
  eventName: "CompleteRegistration" | "StartTrial" | "Purchase" | "Subscribe" | "InitiateCheckout";
  eventId: string;
  /** "website" (navegador / checkout web) o "other" (compra en la app nativa). */
  actionSource?: "website" | "other" | "system_generated";
  eventTime?: number; // unix seconds; default ahora
  sourceUrl?: string | null;
  email?: string | null;
  phone?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  country?: string | null; // ISO-2
  city?: string | null;
  state?: string | null;
  externalId?: string | null; // auth uuid del dueño (estable entre eventos)
  clientIp?: string | null;
  clientUserAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  value?: number | null;
  currency?: string | null;
  contentName?: string | null; // plan
  purchaseSource?: "stripe" | "pago_movil_whatsapp" | "app_store" | "google_play" | "revenuecat_other";
  predictedLtv?: number | null;
}

async function sha256(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

export function platformCapiConfigured(): boolean {
  return !!Deno.env.get("META_PLATFORM_CAPI_TOKEN");
}

/** Nombre y apellido para Meta. `users.last_name` casi nunca viene (el
 *  registro guarda el nombre completo en `name`), así que si falta el apellido
 *  y el nombre tiene varias palabras, la última es el apellido. */
export function splitName(
  first: string | null | undefined,
  last: string | null | undefined,
): { fn: string; ln: string } {
  const words = norm(first).split(/\s+/).filter(Boolean);
  const fn = words[0] ?? "";
  let ln = norm(last).split(/\s+/).filter(Boolean)[0] ?? "";
  if (!ln && words.length >= 2) ln = words[words.length - 1];
  return { fn, ln };
}

/** Ciudad / estado como pide Meta: minúsculas a-z, sin acentos, espacios ni puntuación. */
export function normPlace(v: string | null | undefined): string {
  return norm(v).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
}

/** Arma el user_data hasheado como exige Meta. Exportado para tests. */
export async function buildUserData(e: PlatformEvent): Promise<Record<string, unknown>> {
  const ud: Record<string, unknown> = {};
  const email = norm(e.email);
  if (email.includes("@")) ud["em"] = [await sha256(email)];
  const phone = (e.phone ?? "").replace(/\D/g, "");
  if (phone.length >= 8) ud["ph"] = [await sha256(phone)];
  const { fn, ln } = splitName(e.firstName, e.lastName);
  if (fn) ud["fn"] = [await sha256(fn)];
  if (ln) ud["ln"] = [await sha256(ln)];
  const ct = normPlace(e.city);
  if (ct) ud["ct"] = [await sha256(ct)];
  const st = normPlace(e.state);
  if (st) ud["st"] = [await sha256(st)];
  const country = norm(e.country);
  if (/^[a-z]{2}$/.test(country)) ud["country"] = [await sha256(country)];
  if (e.externalId) ud["external_id"] = [await sha256(String(e.externalId))];
  if (e.clientIp) ud["client_ip_address"] = e.clientIp;
  if (e.clientUserAgent) ud["client_user_agent"] = e.clientUserAgent;
  if (e.fbp) ud["fbp"] = e.fbp;
  if (e.fbc) ud["fbc"] = e.fbc;
  return ud;
}

/** Manda un evento al píxel propio. Devuelve un resumen (para logs), nunca lanza. */
export async function sendPlatformEvent(e: PlatformEvent): Promise<Record<string, unknown>> {
  const token = Deno.env.get("META_PLATFORM_CAPI_TOKEN");
  if (!token) return { skipped: true, reason: "sin META_PLATFORM_CAPI_TOKEN" };
  const pixelId = Deno.env.get("META_PLATFORM_PIXEL_ID") || DEFAULT_PIXEL_ID;
  const testCode = Deno.env.get("META_PLATFORM_TEST_EVENT_CODE");

  try {
    const customData: Record<string, unknown> = {};
    if (e.value != null && Number.isFinite(e.value)) customData["value"] = Math.round(e.value * 100) / 100;
    if (e.currency) customData["currency"] = e.currency.toUpperCase();
    if (e.contentName) customData["content_name"] = e.contentName;
    if (e.eventName === "Purchase" && e.purchaseSource) customData["purchase_source"] = e.purchaseSource;
    if (e.predictedLtv != null && Number.isFinite(e.predictedLtv)) customData["predicted_ltv"] = e.predictedLtv;

    const actionSource = e.actionSource ?? "website";
    const body = {
      data: [{
        event_name: e.eventName,
        event_time: e.eventTime ?? Math.floor(Date.now() / 1000),
        event_id: e.eventId,
        action_source: actionSource,
        ...(e.sourceUrl ? { event_source_url: e.sourceUrl } : {}),
        user_data: await buildUserData(e),
        custom_data: customData,
      }],
      ...(testCode ? { test_event_code: testCode } : {}),
    };

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const res = await fetch(
      `https://graph.facebook.com/${META_API_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(token)}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctrl.signal },
    ).finally(() => clearTimeout(timer));
    const out = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn("[meta-platform-capi]", e.eventName, res.status, out?.error?.message);
      return { ok: false, status: res.status, error: out?.error?.message ?? "Meta error" };
    }
    if (e.eventName === "Purchase" && e.purchaseSource && out?.events_received === 1) {
      console.info("[meta-platform-capi] Purchase recibido", { event_id: e.eventId, purchase_source: e.purchaseSource });
    }
    return { ok: true, events_received: out?.events_received ?? null };
  } catch (err) {
    console.warn("[meta-platform-capi]", e.eventName, String(err));
    return { ok: false, error: String(err) };
  }
}

export type OwnerMatch = Pick<
  PlatformEvent,
  | "email" | "phone" | "firstName" | "lastName" | "country" | "externalId"
  | "city" | "state" | "clientIp" | "clientUserAgent" | "fbp" | "fbc"
>;

/** Datos del dueño de un tenant para el matching: email, teléfono, nombre,
 *  país, auth uuid, ciudad/estado del catálogo y el último navegador visto
 *  (IP, user agent, _fbp/_fbc que `platform-capi` guarda en
 *  app_metadata.meta_match cada vez que el dueño entra al panel). Sin esto las
 *  compras de Stripe y de la app llegaban a Meta sin IP ni navegador. */
export async function fetchOwnerMatchData(
  // deno-lint-ignore no-explicit-any
  admin: any,
  tenantId: number,
): Promise<OwnerMatch> {
  try {
    const { data } = await admin
      .from("users_tenants")
      .select("users!inner(email, phone, name, last_name, country_code, auth_user_id)")
      .eq("tenant_id", tenantId)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle();
    // deno-lint-ignore no-explicit-any
    const u = (data as any)?.users ?? null;
    if (!u) return {};
    const [place, browser] = await Promise.all([
      fetchTenantPlace(admin, tenantId),
      u.auth_user_id ? fetchBrowserMatch(admin, u.auth_user_id) : Promise.resolve({}),
    ]);
    return {
      email: u.email ?? null,
      phone: u.phone ?? null,
      firstName: u.name ?? null,
      lastName: u.last_name ?? null,
      country: u.country_code ?? null,
      externalId: u.auth_user_id ?? null,
      ...place,
      ...browser,
    };
  } catch {
    return {};
  }
}

// deno-lint-ignore no-explicit-any
async function fetchTenantPlace(admin: any, tenantId: number): Promise<Pick<PlatformEvent, "city" | "state">> {
  try {
    const { data } = await admin
      .from("tenant_ecommerce_config")
      .select("city, state")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    return { city: data?.city ?? null, state: data?.state ?? null };
  } catch {
    return {};
  }
}

/** Último navegador del usuario guardado en app_metadata.meta_match. */
export async function fetchBrowserMatch(
  // deno-lint-ignore no-explicit-any
  admin: any,
  authUserId: string,
): Promise<Pick<PlatformEvent, "clientIp" | "clientUserAgent" | "fbp" | "fbc">> {
  try {
    const { data } = await admin.auth.admin.getUserById(authUserId);
    const m = data?.user?.app_metadata?.meta_match;
    if (!m || typeof m !== "object") return {};
    const s = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
    return { clientIp: s(m.ip, 100), clientUserAgent: s(m.ua, 1000), fbp: s(m.fbp, 200), fbc: s(m.fbc, 300) };
  } catch {
    return {};
  }
}
