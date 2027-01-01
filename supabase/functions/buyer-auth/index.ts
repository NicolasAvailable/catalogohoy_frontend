import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1";

// -----------------------------------------------------------------------------
// buyer-auth — cuentas de compradores en el catálogo público (CAT-239).
//
// Deploy con verify_jwt: FALSE (la llama el catálogo público, sin sesión de dueño).
//
// El comprador entra con un código de 6 dígitos que le llega al correo. NO usa
// Supabase Auth (auth.users es de los dueños): al validar el código se crea o
// reusa la fila de `customer_accounts` y se emite un token opaco de sesión
// (180 días). En la base solo se guarda su sha256 (`customer_sessions`); el resto
// (perfil, pedidos, salir) lo hacen las RPCs `buyer_*` con ese token.
//
// Solo funciona si la tienda activó "Cuentas de clientes"
// (tenant_ecommerce_config.customer_fields.customerAccounts = true).
//
// Body: { action, tenantId, ... }
//   send_code { email }               → { ok, hint }
//   verify    { email, code }         → { token, isNew, profileComplete }
//   register  { email, name, phone }  → { token, isNew: true, profileComplete }
//
// `register` = alta SIN código. Solo si la tienda apagó la verificación
// (customer_fields.emailVerification === false; por defecto se verifica). Solo
// crea cuentas nuevas (email_verified = false): si el correo ya tiene cuenta
// responde `needs_code` y el front pide el código, así nadie entra a la cuenta
// de otro escribiendo su correo. No liga la ficha de Clientes por correo (eso
// mostraría datos de otro); se liga por teléfono al guardar los datos.
// Errores: { error: <código> } con status 4xx; el front los traduce.
// -----------------------------------------------------------------------------

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const CODE_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_S = 60;
const MAX_CODES_PER_HOUR = 6;
const SESSION_DAYS = 180;

// deno-lint-ignore no-explicit-any
type Admin = any;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });
const fail = (error: string, status = 400, extra: Record<string, unknown> = {}) => json({ error, ...extra }, status);

// --- Correos que no se pueden entregar ---------------------------------------
// Copia de isUndeliverableEmail() (ver gotchas.md "Emails a direcciones que no
// se pueden entregar"): hay una por cada función que manda email; si cambiás
// algo acá, cambialo en todas.
const UNDELIVERABLE_EMAIL_DOMAINS = new Set([
  "privaterelay.appleid.com",
  "example.com", "example.org", "example.net",
  "gmail.comm", "gmail.co.com", "gmail.vom", "gmail.con", "gmail.cm", "gmailcom",
  "gamil.com", "gmial.com", "hitmail.com", "hotmal.com", "hotmail.con",
  "gmail.ocm", "gmail.comj", "gmail.com.ni", "gmal.com", "gmaill.com", "gamail.com", "hormail.com", "hotmeil.com",
]);
function isUndeliverableEmail(email: unknown): boolean {
  const e = String(email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return true;
  const domain = e.slice(at + 1);
  if (!domain.includes(".")) return true;
  if (UNDELIVERABLE_EMAIL_DOMAINS.has(domain)) return true;
  return /\.(test|invalid|local|localhost|example)$/.test(domain);
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function sendViaSes(to: string, fromName: string, subject: string, html: string, text: string): Promise<boolean> {
  if (isUndeliverableEmail(to)) return false;
  const region = Deno.env.get("AWS_SES_REGION") ?? "sa-east-1";
  const aws = new AwsClient({
    accessKeyId: Deno.env.get("AWS_SES_ACCESS_KEY_ID")!,
    secretAccessKey: Deno.env.get("AWS_SES_SECRET_ACCESS_KEY")!,
    region,
    service: "ses",
  });
  // El nombre visible es el de la tienda: el comprador no conoce CatalogoHoy.
  const safeName = fromName.replace(/["<>\r\n]/g, "").slice(0, 60) || "CatalogoHoy";
  const res = await aws.fetch(`https://email.${region}.amazonaws.com/v2/email/outbound-emails`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      FromEmailAddress: `"${safeName}" <noreply@catalogohoy.com>`,
      Destination: { ToAddresses: [to] },
      Content: { Simple: {
        Subject: { Data: subject, Charset: "UTF-8" },
        Body: { Html: { Data: html, Charset: "UTF-8" }, Text: { Data: text, Charset: "UTF-8" } },
      } },
      ConfigurationSetName: "catalogohoy-prod",
    }),
  });
  if (!res.ok) console.error("[buyer-auth] SES", res.status, await res.text().catch(() => ""));
  return res.ok;
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function codeEmail(code: string, storeName: string, logo: string | null): { subject: string; html: string; text: string } {
  const subject = `${code} es tu código para entrar a ${storeName}`;
  const logoRow = logo
    ? `<tr><td align="center" style="padding-bottom:20px;"><img src="${esc(logo)}" alt="${esc(storeName)}" width="72" style="display:block;border-radius:12px;" /></td></tr>`
    : "";
  const html = `<!DOCTYPE html>
<html lang="es" style="margin:0;padding:0;background:#f4f5f7;">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light only" /><title>${esc(subject)}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;background-color:#f4f5f7;margin:0;padding:0;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f5f7;padding:40px 12px;"><tr><td align="center">
<table width="480" cellpadding="0" cellspacing="0" style="max-width:100%;background:#ffffff;border-radius:12px;padding:36px 30px;box-shadow:0 4px 10px rgba(0,0,0,0.06);">
${logoRow}
<tr><td style="font-size:21px;font-weight:bold;color:#111827;text-align:center;padding-bottom:10px;">${esc(storeName)}</td></tr>
<tr><td style="font-size:15px;color:#383838;text-align:center;line-height:1.6;padding-bottom:18px;">Usa este código para entrar a tu cuenta:</td></tr>
<tr><td align="center" style="padding-bottom:22px;"><span style="display:inline-block;background:#f3f4f6;border-radius:8px;padding:14px 24px;font-size:30px;font-weight:bold;letter-spacing:8px;color:#111827;">${esc(code)}</span></td></tr>
<tr><td style="font-size:13px;color:#646464;text-align:center;line-height:1.5;">El código vence en ${CODE_TTL_MIN} minutos. Si no lo pediste, ignora este correo.</td></tr>
<tr><td style="font-size:11px;color:#a6a6a6;text-align:center;padding-top:24px;">Catálogo hecho con CatalogoHoy</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
  const text = `${storeName}\n\nUsa este código para entrar a tu cuenta: ${code}\n\nEl código vence en ${CODE_TTL_MIN} minutos. Si no lo pediste, ignora este correo.`;
  return { subject, html, text };
}

function newCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, "0");
}
async function sha256Hex(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const visible = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${visible}${"•".repeat(Math.max(2, Math.min(6, user.length - visible.length)))}@${domain}`;
}

/** Planes con registro de clientes. Misma lista que CUSTOMER_TOOLS_PLANS (libs/catalogohoy/plan). */
const ACCOUNT_PLANS = ["pro", "avanzado", "enterprise"];

/** Tienda con "Cuentas de clientes" activo y un plan que lo incluye, o null. */
async function storeFor(admin: Admin, tenantId: number): Promise<{ name: string; logo: string | null; verifyEmail: boolean } | null> {
  const { data: t } = await admin.from("tenants").select("id, name, plan_id").eq("id", tenantId).maybeSingle();
  if (!t?.id || !ACCOUNT_PLANS.includes(String(t.plan_id ?? ""))) return null;
  const { data: cfg } = await admin.from("tenant_ecommerce_config")
    .select("logo, customer_fields").eq("tenant_id", tenantId).maybeSingle();
  const fields = cfg?.customer_fields as { customerAccounts?: boolean; emailVerification?: boolean } | null;
  if (fields?.customerAccounts !== true) return null;
  return {
    name: String(t.name ?? "").trim() || "Tu tienda",
    logo: (cfg?.logo as string | null) ?? null,
    // Por defecto se verifica: solo `false` explícito lo apaga.
    verifyEmail: fields?.emailVerification !== false,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const input = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = String(input.action ?? "");
  const tenantId = Number(input.tenantId);
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!Number.isFinite(tenantId) || tenantId <= 0) return fail("invalid_tenant");
  if (!EMAIL_RE.test(email) || email.length > 200) return fail("invalid_email");

  const store = await storeFor(admin, tenantId);
  if (!store) return fail("accounts_disabled", 403);

  if (action === "send_code") {
    if (isUndeliverableEmail(email)) return fail("undeliverable_email");
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { data: recent } = await admin.from("customer_login_codes")
      .select("created_at").eq("tenant_id", tenantId).ilike("email", email)
      .gte("created_at", hourAgo).order("created_at", { ascending: false });
    const list = (recent ?? []) as { created_at: string }[];
    if (list.length >= MAX_CODES_PER_HOUR) return fail("too_many_codes", 429);
    if (list[0] && Date.now() - new Date(list[0].created_at).getTime() < RESEND_COOLDOWN_S * 1000) {
      const wait = Math.ceil(RESEND_COOLDOWN_S - (Date.now() - new Date(list[0].created_at).getTime()) / 1000);
      return fail("cooldown", 429, { retryAfter: wait });
    }

    const id = crypto.randomUUID();
    const code = newCode();
    const { error } = await admin.from("customer_login_codes").insert({
      id, tenant_id: tenantId, email,
      code_hash: await sha256Hex(`${id}:${code}`),
      expires_at: new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString(),
    });
    if (error) {
      console.error("[buyer-auth] insert code", error.message);
      return fail("server_error", 500);
    }
    const mail = codeEmail(code, store.name, store.logo);
    const sent = await sendViaSes(email, store.name, mail.subject, mail.html, mail.text);
    if (!sent) return fail("send_failed", 502);
    return json({ ok: true, hint: maskEmail(email) });
  }

  if (action === "verify") {
    const code = String(input.code ?? "").replace(/\D/g, "");
    if (code.length !== 6) return fail("invalid_code");
    const { data: row } = await admin.from("customer_login_codes")
      .select("id, code_hash, attempts, expires_at, consumed_at")
      .eq("tenant_id", tenantId).ilike("email", email)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!row || row.consumed_at || new Date(row.expires_at).getTime() < Date.now()) return fail("code_expired");
    if (row.attempts >= MAX_ATTEMPTS) return fail("too_many_attempts", 429);
    if (await sha256Hex(`${row.id}:${code}`) !== row.code_hash) {
      await admin.from("customer_login_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
      return fail("wrong_code", 400, { attemptsLeft: Math.max(0, MAX_ATTEMPTS - row.attempts - 1) });
    }
    await admin.from("customer_login_codes").update({ consumed_at: new Date().toISOString() }).eq("id", row.id);

    // Cuenta: reusar o crear. Si es nueva, se precarga con la ficha de Clientes que
    // tenga ese correo (el comprador que ya pidió antes no vuelve a escribir todo).
    let isNew = false;
    let { data: acc } = await admin.from("customer_accounts")
      .select("id, name, phone").eq("tenant_id", tenantId).ilike("email", email).maybeSingle();
    if (!acc) {
      isNew = true;
      const { data: c } = await admin.from("customers")
        .select("id, name, phone, address, document").eq("tenant_id", tenantId).ilike("email", email)
        .order("updated_at", { ascending: false }).limit(1).maybeSingle();
      const { data: created, error: accErr } = await admin.from("customer_accounts").insert({
        tenant_id: tenantId, email,
        name: c?.name && c.name !== "Cliente" ? c.name : null,
        phone: c?.phone ?? null, address: c?.address ?? null, document: c?.document ?? null,
        customer_id: c?.id ?? null,
      }).select("id, name, phone").single();
      if (accErr || !created) {
        console.error("[buyer-auth] create account", accErr?.message);
        return fail("server_error", 500);
      }
      acc = created;
    }

    const token = newToken();
    const { error: sErr } = await admin.from("customer_sessions").insert({
      token_hash: await sha256Hex(token),
      account_id: acc.id,
      tenant_id: tenantId,
      expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
    });
    if (sErr) {
      console.error("[buyer-auth] session", sErr.message);
      return fail("server_error", 500);
    }
    // Entró con el código: el correo es suyo.
    await admin.from("customer_accounts")
      .update({ last_login_at: new Date().toISOString(), email_verified: true }).eq("id", acc.id);
    return json({ token, isNew, profileComplete: !!(acc.name && acc.phone) });
  }

  if (action === "register") {
    if (store.verifyEmail) return fail("verification_required", 403);
    const name = String(input.name ?? "").trim().slice(0, 120);
    const phone = String(input.phone ?? "").trim().slice(0, 40);
    if (!name || phone.replace(/\D/g, "").length < 6) return fail("invalid_profile");

    // Correo con cuenta → a entrar con código (no se entra a la cuenta de otro).
    const { data: existing } = await admin.from("customer_accounts")
      .select("id").eq("tenant_id", tenantId).ilike("email", email).maybeSingle();
    if (existing) return fail("needs_code", 409);

    // Freno a altas en masa: máximo 20 cuentas sin verificar por hora y tienda.
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { count } = await admin.from("customer_accounts")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenantId).eq("email_verified", false).gte("created_at", hourAgo);
    if ((count ?? 0) >= 20) return fail("too_many_signups", 429);

    const { data: created, error: accErr } = await admin.from("customer_accounts").insert({
      tenant_id: tenantId, email, name, phone, email_verified: false,
    }).select("id").single();
    if (accErr || !created) {
      // Carrera con otra alta del mismo correo (índice único) → pedir código.
      if (accErr?.code === "23505") return fail("needs_code", 409);
      console.error("[buyer-auth] register", accErr?.message);
      return fail("server_error", 500);
    }

    const token = newToken();
    const { error: sErr } = await admin.from("customer_sessions").insert({
      token_hash: await sha256Hex(token),
      account_id: created.id,
      tenant_id: tenantId,
      expires_at: new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString(),
    });
    if (sErr) {
      console.error("[buyer-auth] session", sErr.message);
      return fail("server_error", 500);
    }
    // Igual que al guardar los datos: crea/actualiza la ficha de Clientes por
    // teléfono y la liga a la cuenta (así aparece "Con cuenta").
    const { error: uErr } = await admin.rpc("buyer_account_update", {
      p_token: token, p_name: name, p_phone: phone, p_address: null, p_document: null,
    });
    if (uErr) console.error("[buyer-auth] link customer", uErr.message);
    await admin.from("customer_accounts").update({ last_login_at: new Date().toISOString() }).eq("id", created.id);
    return json({ token, isNew: true, profileComplete: true });
  }

  return fail("unknown_action");
});
