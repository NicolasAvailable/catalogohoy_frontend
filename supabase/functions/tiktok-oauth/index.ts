import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// tiktok-oauth — conexión TikTok Business (flujo ACCOUNT HOLDER, Business
// Messaging). Reescrito 2026-08-06 tras la aprobación de TikTok de los scopes
// message.list.* + "TikTok Accounts". Diagnóstico a _debug_logs para el verify loop.
//
// Cambios vs flujo viejo (advertiser):
//  1) AUTHORIZE_URL = TikTok account holder auth (www.tiktok.com/v2/auth/authorize)
//     con client_key + scope + response_type=code (NO el portal/auth de advertiser).
//  2) Token exchange en /tt_user/oauth2/token/ (NO /oauth2/access_token/) → devuelve
//     open_id (= business_id), access_token 1 día, refresh_token.
//  3) redirect_uri EXACTA registrada en la app (sin barra final).
//
// 2026-12-07 (varias cuentas por tienda): el token no trae el @usuario, así que
// se pide el perfil (/business/get/) al conectar y con POST {action:"profile"}
// para completar las cuentas ya conectadas sin @usuario (lo llama el panel).
// El repo no tenía esta función: se trajo desde producción (v31).

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const TIKTOK_APP_ID = Deno.env.get("TIKTOK_APP_ID") ?? "7665542309496258561";
const TIKTOK_APP_SECRET = Deno.env.get("TIKTOK_APP_SECRET") ?? "";
// Registrada en My Apps → Basic Info → "TikTok account holder redirect URLs" (SIN barra final).
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/tiktok-oauth`;
// Scopes mínimos para el CRM de mensajería (subconjunto de los aprobados).
const SCOPE = "user.info.basic,message.list.read,message.list.send,message.list.manage";
const AUTHORIZE_URL = "https://www.tiktok.com/v2/auth/authorize/";
const TOKEN_URL = "https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/token/";
const TT_API = "https://business-api.tiktok.com/open_api/v1.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

// Diagnóstico legible por SQL (temporal, para el verify loop).
async function logDebug(msg: string): Promise<void> {
  try {
    await admin.from("_debug_logs").insert({ fn_name: "tiktok-oauth", message: msg.slice(0, 3000) });
  } catch { /* noop */ }
}

async function hmac(data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(TIKTOK_APP_SECRET || "dev-secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64urlEncode(s: string): string {
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
function b64urlDecode(s: string): string {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return atob(s.replaceAll("-", "+").replaceAll("_", "/") + pad);
}

async function makeState(tenantId: number, returnUrl: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + 1800; // 30 min
  const payload = `${tenantId}|${exp}|${returnUrl}`;
  return `${b64urlEncode(payload)}.${await hmac(payload)}`;
}

async function parseState(
  state: string,
): Promise<{ tenantId: number; returnUrl: string } | null> {
  const [encoded, sig] = state.split(".");
  if (!encoded || !sig) return null;
  let payload: string;
  try {
    payload = b64urlDecode(encoded);
  } catch {
    return null;
  }
  if ((await hmac(payload)) !== sig) return null;
  const [tenantId, exp, ...rest] = payload.split("|");
  if (Number(exp) < Math.floor(Date.now() / 1000)) return null;
  return { tenantId: Number(tenantId), returnUrl: rest.join("|") };
}

/** Perfil de la cuenta TikTok (best-effort): @usuario y nombre. */
async function fetchProfile(
  token: string,
  businessId: string,
): Promise<{ username: string | null; displayName: string | null }> {
  try {
    const fields = encodeURIComponent(JSON.stringify(["username", "display_name"]));
    const res = await fetch(
      `${TT_API}/business/get/?business_id=${encodeURIComponent(businessId)}&fields=${fields}`,
      { headers: { "Access-Token": token } },
    );
    const json = await res.json().catch(() => null);
    const data = json?.data ?? {};
    const username = String(data.username ?? "").trim().replace(/^@/, "") || null;
    const displayName = String(data.display_name ?? "").trim() || null;
    await logDebug(`profile status=${res.status} code=${json?.code} message=${json?.message} hasUsername=${!!username}`);
    return { username, displayName };
  } catch (err) {
    await logDebug(`profile exception: ${String(err)}`);
    return { username: null, displayName: null };
  }
}

/** Usuario autenticado del JWT que pertenece al tenant (o null). */
async function memberOf(req: Request, tenantId: number): Promise<boolean> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader || !tenantId) return false;
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return false;
  const { data: member } = await admin
    .from("users")
    .select("id, users_tenants!inner(tenant_id)")
    .eq("auth_user_id", user.id)
    .eq("users_tenants.tenant_id", tenantId)
    .maybeSingle();
  return !!member;
}

/** POST {action:"profile", tenantId}: completa @usuario/nombre de las cuentas
 *  de TikTok activas de la tienda que todavía no lo tienen. */
async function handleProfile(req: Request, tenantId: number): Promise<Response> {
  if (!(await memberOf(req, tenantId))) {
    return jsonResponse({ success: false, error: "Forbidden" }, 403);
  }
  const { data: accounts } = await admin
    .from("social_accounts")
    .select("id, external_account_id, access_token")
    .eq("tenant_id", tenantId)
    .eq("channel", "tiktok")
    .eq("status", "active")
    .is("username", null);
  let updated = 0;
  for (const acc of accounts ?? []) {
    if (!acc.access_token || String(acc.access_token).startsWith("DEMO-")) continue;
    const p = await fetchProfile(acc.access_token, String(acc.external_account_id));
    if (!p.username && !p.displayName) continue;
    await admin
      .from("social_accounts")
      .update({ username: p.username, display_name: p.displayName })
      .eq("id", acc.id);
    updated++;
  }
  return jsonResponse({ success: true, updated });
}

async function handleStart(req: Request, body: { tenantId?: number; returnUrl?: string }): Promise<Response> {
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return jsonResponse({ success: false, error: "Unauthorized" }, 401);

  const tenantId = Number(body.tenantId);
  const returnUrl = (body.returnUrl ?? "").trim();
  if (!tenantId || !/^https:\/\//.test(returnUrl)) {
    return jsonResponse({ success: false, error: "Missing tenantId/returnUrl" }, 400);
  }

  if (!(await memberOf(req, tenantId))) {
    return jsonResponse({ success: false, error: "Forbidden" }, 403);
  }

  const state = await makeState(tenantId, returnUrl);
  // Account holder authorization URL (v2): client_key + scope + response_type=code.
  const url =
    `${AUTHORIZE_URL}?client_key=${encodeURIComponent(TIKTOK_APP_ID)}` +
    `&scope=${encodeURIComponent(SCOPE)}` +
    `&response_type=code` +
    `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
    `&state=${encodeURIComponent(state)}`;
  return jsonResponse({ success: true, url });
}

async function handleCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const authCode = url.searchParams.get("code") ?? url.searchParams.get("auth_code") ?? "";
  const stateRaw = url.searchParams.get("state") ?? "";
  const oauthError = url.searchParams.get("error") ?? "";
  const oauthErrorDesc = url.searchParams.get("error_description") ?? "";
  const state = await parseState(stateRaw);

  const back = (suffix: string): Response =>
    new Response(null, {
      status: 302,
      headers: { Location: `${state?.returnUrl ?? "https://catalogohoy.com"}${suffix}` },
    });

  if (oauthError) {
    await logDebug(`oauth denial: error=${oauthError} desc=${oauthErrorDesc}`);
    return back("?tt=error");
  }
  if (!authCode || !state) {
    await logDebug(`callback sin code/state: code=${authCode ? "yes" : "no"} stateOk=${state ? "yes" : "no"} rawParams=${url.search}`);
    return back("?tt=error");
  }

  try {
    // tt_user token exchange. Formato no público → probamos JSON con nombres v2 y
    // logueamos TODO para afinar en el verify loop.
    // /tt_user/oauth2/token/ usa nombres mezclados (client_id + auth_code). Mandamos
    // superset con ambas convenciones para no iterar; los campos extra se ignoran.
    const tokenBody = {
      client_id: TIKTOK_APP_ID,
      client_secret: TIKTOK_APP_SECRET,
      secret: TIKTOK_APP_SECRET,
      auth_code: authCode,
      code: authCode,
      grant_type: "authorization_code",
      redirect_uri: REDIRECT_URI,
    };
    const tokenRes = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tokenBody),
    });
    const tokenJson = await tokenRes.json();
    // No logueamos tokens. Solo el status y el code/message de TikTok.
    await logDebug(`token_exchange status=${tokenRes.status} code=${tokenJson?.code} message=${tokenJson?.message} hasData=${!!tokenJson?.data}`);

    // El business-api envuelve en {data}; el v2 devuelve flat. Cubrimos ambos.
    const data = (tokenJson?.data && Object.keys(tokenJson.data).length ? tokenJson.data : tokenJson) ?? {};
    const accessToken: string = data.access_token ?? "";
    const refreshToken: string | null = data.refresh_token ?? null;
    const externalId = String(data.open_id ?? data.business_id ?? "");
    const expiresIn = Number(data.expires_in ?? 24 * 3600);

    if (!accessToken || !externalId) {
      await logDebug(`token error: accessToken=${accessToken ? "yes" : "no"} externalId=${externalId || "(empty)"} dataKeys=[${Object.keys(data).join(",")}]`);
      return back("?tt=error");
    }

    // @usuario y nombre: el token no los trae → se piden al perfil.
    const profile = data.username || data.display_name
      ? { username: data.username ?? null, displayName: data.display_name ?? null }
      : await fetchProfile(accessToken, externalId);

    const { error: upErr } = await admin.from("social_accounts").upsert(
      {
        tenant_id: state.tenantId,
        channel: "tiktok",
        external_account_id: externalId,
        username: profile.username,
        display_name: profile.displayName,
        access_token: accessToken,
        refresh_token: refreshToken,
        token_expires_at: new Date(Date.now() + expiresIn * 1000).toISOString(),
        status: "active",
      },
      { onConflict: "channel,external_account_id" },
    );
    await logDebug(`upsert externalId=${externalId} hasRefresh=${!!refreshToken} err=${upErr?.message ?? "none"}`);

    return back("?tt=connected");
  } catch (err) {
    await logDebug(`callback exception: ${String(err)}`);
    return back("?tt=error");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method === "POST") {
    let body: { action?: string; tenantId?: number; returnUrl?: string };
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ success: false, error: "Invalid JSON" }, 400);
    }
    if (body.action === "profile") return handleProfile(req, Number(body.tenantId));
    return handleStart(req, body);
  }
  if (req.method === "GET") return handleCallback(req);
  return jsonResponse({ success: false, error: "Method Not Allowed" }, 405);
});
