import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";

// -----------------------------------------------------------------------------
// change-email — cambiar el correo de la cuenta (Perfil → General → "Cambiar correo").
//
// Deploy con verify_jwt: FALSE (hace su propia auth con getUser sobre el JWT y
// responde el preflight OPTIONS), igual que delete-account.
//
// Paso 1 — probar que quien pide el cambio es el dueño de la cuenta:
//   - código de 6 dígitos al correo ACTUAL (si recibe correos: los relay privados
//     de Apple y los typos rebotan, ver gotchas.md);
//   - o código por WhatsApp (plantilla AUTHENTICATION `codigo_verificacion`) al
//     teléfono de Perfil > Datos personales (users.phone), si no al WhatsApp del
//     registro (user_metadata.store_whatsapp), si no al número de avisos del
//     catálogo (resolve_billing_wa_recipient);
//   - o código por push a la app (send-push-notification);
//   - o volver a entrar con Apple en la app de iOS (idToken firmado por Apple
//     cuyo `sub` coincide con la identidad Apple de la cuenta).
// Paso 2 — código al correo NUEVO; al confirmarlo se cambia el correo en
//   auth.users (ya confirmado) y public.users, y opcionalmente se crea/cambia la
//   contraseña (así quien entró con Apple puede entrar con correo y contraseña
//   desde otro dispositivo). Se avisa al correo viejo si recibe correos.
//
// Body: { action, ... }
//   options                                  → canales disponibles
//   send_current   { channel }               → { requestId, channel, hint }
//   verify_current { requestId, code }       → { ok }
//   verify_apple   { idToken }               → { requestId }
//   send_new       { requestId, newEmail }   → { ok, hint }
//   confirm_new    { requestId, code, password? } → { ok, email }
// Mantenimiento (x-webhook-secret = Vault plan_expiry_webhook_secret):
//   template_setup | template_status         → plantilla de WhatsApp
//
// Errores: { error: <código> } con status 4xx; el front los traduce.
// -----------------------------------------------------------------------------

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

const CODE_TTL_MIN = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_S = 60;
const MAX_CODES_PER_HOUR = 6;
// Tiempo para completar el paso 2 después de verificar el paso 1.
const VERIFIED_WINDOW_MIN = 30;
const APPLE_AUDIENCE = ["com.catalogohoy.app"];
const WA_TEMPLATE = "codigo_verificacion";

// deno-lint-ignore no-explicit-any
type Admin = any;
type Channel = "email" | "whatsapp" | "push";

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

async function sendViaSes(to: string, subject: string, html: string, text: string): Promise<boolean> {
  if (isUndeliverableEmail(to)) return false;
  const region = Deno.env.get("AWS_SES_REGION") ?? "sa-east-1";
  const aws = new AwsClient({
    accessKeyId: Deno.env.get("AWS_SES_ACCESS_KEY_ID")!,
    secretAccessKey: Deno.env.get("AWS_SES_SECRET_ACCESS_KEY")!,
    region,
    service: "ses",
  });
  const res = await aws.fetch(`https://email.${region}.amazonaws.com/v2/email/outbound-emails`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      FromEmailAddress: "CatalogoHoy <noreply@catalogohoy.com>",
      Destination: { ToAddresses: [to] },
      Content: { Simple: {
        Subject: { Data: subject, Charset: "UTF-8" },
        Body: { Html: { Data: html, Charset: "UTF-8" }, Text: { Data: text, Charset: "UTF-8" } },
      } },
      ConfigurationSetName: "catalogohoy-prod",
    }),
  });
  if (!res.ok) console.error("[change-email] SES", res.status, await res.text().catch(() => ""));
  return res.ok;
}

// --- Layout de marca (copia del de send-trial-ending-reminders) --------------
const BRAND_LOGO_URL = "https://yvkurjivijnhliofmfmj.supabase.co/storage/v1/object/public/catalogohoy/catalogohoy-logo.png";
function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function brandEmail(title: string, bodyHtml: string, note: string): string {
  return `<!DOCTYPE html>
<html lang="es" style="margin:0;padding:0;background:#eaf1ff;">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light only" /><title>${esc(title)}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;background-color:#eaf1ff;margin:0;padding:0;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#eaf1ff;padding:40px 12px;"><tr><td align="center">
<table width="480" cellpadding="0" cellspacing="0" style="max-width:100%;background:#ffffff;border-radius:12px;padding:40px 30px;box-shadow:0 4px 10px rgba(0,0,0,0.06);font-family:Arial,Helvetica,sans-serif;">
<tr><td align="center" style="padding-bottom:20px;"><img src="${BRAND_LOGO_URL}" alt="CatalogoHoy" width="90" style="display:block;" /></td></tr>
<tr><td style="font-size:22px;font-weight:bold;color:#16367f;text-align:center;padding-bottom:10px;">${esc(title)}</td></tr>
<tr><td style="font-size:15px;color:#383838;text-align:left;line-height:1.6;padding-bottom:25px;">${bodyHtml}</td></tr>
<tr><td style="font-size:13px;color:#646464;text-align:center;padding-bottom:15px;line-height:1.5;">${note}</td></tr>
<tr><td style="font-size:12px;color:#a6a6a6;text-align:center;padding-top:25px;line-height:1.6;">© ${new Date().getFullYear()} CatalogoHoy — Todos los derechos reservados.</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}
const codeBox = (code: string) =>
  `<p style="margin:8px 0 0;text-align:center;"><span style="display:inline-block;background:#f4f7ff;border-radius:8px;padding:14px 24px;font-size:30px;font-weight:bold;letter-spacing:8px;color:#16367f;">${esc(code)}</span></p>`;

function codeEmail(code: string, purpose: "current" | "new"): { subject: string; html: string; text: string } {
  const subject = `${code} es tu código para cambiar el correo — CatalogoHoy`;
  const intro = purpose === "current"
    ? "Pediste cambiar el correo de tu cuenta de CatalogoHoy. Para confirmar que eres tú, ingresa este código:"
    : "Para confirmar tu nuevo correo en CatalogoHoy, ingresa este código:";
  const html = brandEmail(
    "Código de verificación",
    `<p style="margin:0 0 12px;">${intro}</p>${codeBox(code)}`,
    `El código vence en ${CODE_TTL_MIN} minutos. Si no fuiste tú, ignora este correo: tu cuenta sigue igual.`,
  );
  const text = `${intro}\n\n${code}\n\nEl código vence en ${CODE_TTL_MIN} minutos. Si no fuiste tú, ignora este correo.`;
  return { subject, html, text };
}

function changedEmail(newEmailMasked: string): { subject: string; html: string; text: string } {
  const subject = "El correo de tu cuenta cambió — CatalogoHoy";
  const body = `El correo de tu cuenta de CatalogoHoy se cambió a <strong>${esc(newEmailMasked)}</strong>. Desde ahora usa ese correo para entrar.`;
  const html = brandEmail("Tu correo cambió", `<p style="margin:0;">${body}</p>`,
    "Si no fuiste tú, escríbenos de inmediato por WhatsApp al soporte de CatalogoHoy.");
  const text = `El correo de tu cuenta de CatalogoHoy se cambió a ${newEmailMasked}. Si no fuiste tú, escríbenos de inmediato por WhatsApp al soporte.`;
  return { subject, html, text };
}

// --- Utilidades ---------------------------------------------------------------
function newCode(): string {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
  return String(n).padStart(6, "0");
}
async function hashCode(requestId: string, code: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${requestId}:${code.trim()}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  const visible = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${visible}${"•".repeat(Math.max(2, Math.min(6, user.length - visible.length)))}@${domain}`;
}
function maskPhone(digits: string): string {
  return `+${digits.slice(0, Math.max(1, digits.length - 9))} ••• ••${digits.slice(-2)}`;
}
const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const isPast = (iso: string | null | undefined) => !iso || new Date(iso).getTime() < Date.now();

async function ownerTenantId(admin: Admin, authUserId: string): Promise<number | null> {
  const { data: u } = await admin.from("users").select("id").eq("auth_user_id", authUserId).maybeSingle();
  if (!u?.id) return null;
  const { data: ut } = await admin.from("users_tenants").select("tenant_id")
    .eq("user_id", u.id).eq("role", "owner").order("tenant_id", { ascending: true }).limit(1).maybeSingle();
  return ut?.tenant_id ?? null;
}

// Número al que mandamos el código por WhatsApp. Orden:
//  1) users.phone: el "Teléfono (WhatsApp)" de Perfil > General > Datos personales.
//  2) user_metadata.store_whatsapp: el WhatsApp obligatorio del registro
//     (cuentas que nunca guardaron el campo del perfil).
//  3) El número de avisos de su tienda (resolve_billing_wa_recipient).
async function whatsappTarget(
  admin: Admin,
  authUserId: string,
  metadata?: Record<string, unknown> | null,
): Promise<string | null> {
  const valid = (v: unknown) => {
    const digits = String(v ?? "").replace(/\D/g, "");
    return digits.length >= 8 ? digits : null;
  };
  const { data: row } = await admin.from("users").select("phone").eq("auth_user_id", authUserId).maybeSingle();
  const fromProfile = valid(row?.phone);
  if (fromProfile) return fromProfile;
  const fromSignup = valid(metadata?.store_whatsapp);
  if (fromSignup) return fromSignup;
  const tenantId = await ownerTenantId(admin, authUserId);
  if (!tenantId) return null;
  const { data } = await admin.rpc("resolve_billing_wa_recipient", { p_tenant_id: tenantId, p_type: "plan_expiring" });
  return valid(data);
}

async function hasPush(admin: Admin, authUserId: string): Promise<boolean> {
  const { count } = await admin.from("device_push_tokens").select("token", { count: "exact", head: true })
    .eq("auth_user_id", authUserId);
  return (count ?? 0) > 0;
}

async function sendWhatsAppCode(admin: Admin, to: string, code: string, tenantId: number | null): Promise<boolean> {
  const token = Deno.env.get("WHATSAPP_TOKEN");
  const phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return false;
  const version = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
  let status: "sent" | "failed" = "failed";
  let messageId: string | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: WA_TEMPLATE,
          language: { code: "es" },
          components: [
            { type: "body", parameters: [{ type: "text", text: code }] },
            { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
          ],
        },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) { status = "sent"; messageId = body?.messages?.[0]?.id ?? null; }
    else error = body?.error?.message ?? `HTTP ${res.status}`;
  } catch (e) {
    error = (e as Error).message;
  }
  if (error) console.error("[change-email] whatsapp", error);
  try {
    // El código NO se guarda en el log.
    await admin.from("whatsapp_notification_logs").insert({
      tenant_id: tenantId, template_type: WA_TEMPLATE, recipient: to,
      status, message_id: messageId, error, variables: ["••••••"], url_button_param: null,
    });
  } catch { /* noop */ }
  return status === "sent";
}

async function sendPushCode(authUserId: string, code: string): Promise<boolean> {
  const secret = Deno.env.get("PUSH_WEBHOOK_SECRET");
  if (!secret) return false;
  try {
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-push-notification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": secret },
      body: JSON.stringify({
        authUserIds: [authUserId],
        title: "Código para cambiar tu correo",
        body: `Tu código es ${code}. Vence en ${CODE_TTL_MIN} minutos. Si no fuiste tú, ignóralo.`,
        route: "/admin/profile",
        data: { type: "email_change_code" },
      }),
    });
    const result = await res.json().catch(() => null);
    return res.ok && (result?.sent ?? 0) > 0;
  } catch {
    return false;
  }
}

// --- Plantilla de WhatsApp (AUTHENTICATION, botón "Copiar código") ------------
async function waGraph(path: string, init?: RequestInit) {
  const version = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
  const res = await fetch(`https://graph.facebook.com/${version}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${Deno.env.get("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
  });
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => ({})) };
}
async function templateAction(action: string): Promise<Response> {
  const waba = Deno.env.get("WHATSAPP_WABA_ID") ?? "1038950559044032";
  const status = async () => {
    const r = await waGraph(`${waba}/message_templates?name=${WA_TEMPLATE}&fields=name,status,category,language,rejected_reason`);
    return r.body?.data?.[0] ?? null;
  };
  let current = await status();
  let created: unknown = null;
  if (action === "template_setup" && !current) {
    const r = await waGraph(`${waba}/message_templates`, {
      method: "POST",
      body: JSON.stringify({
        name: WA_TEMPLATE,
        category: "AUTHENTICATION",
        language: "es",
        components: [
          { type: "BODY", add_security_recommendation: true },
          { type: "FOOTER", code_expiration_minutes: CODE_TTL_MIN },
          { type: "BUTTONS", buttons: [{ type: "OTP", otp_type: "COPY_CODE", text: "Copiar código" }] },
        ],
      }),
    });
    created = r.body;
    current = await status();
  }
  return json({ ok: true, template: current, created });
}

// --- Rate limit ----------------------------------------------------------------
async function tooManyCodes(admin: Admin, authUserId: string): Promise<string | null> {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { data } = await admin.from("email_change_requests")
    .select("created_at, new_code_sent_at").eq("auth_user_id", authUserId).gte("created_at", since)
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as { created_at: string; new_code_sent_at: string | null }[];
  const sends = rows.length + rows.filter((r) => r.new_code_sent_at).length;
  if (sends >= MAX_CODES_PER_HOUR) return "too_many_codes";
  const last = rows[0]?.created_at;
  if (last && Date.now() - new Date(last).getTime() < RESEND_COOLDOWN_S * 1000) return "wait_before_resend";
  return null;
}

// --- Handler -------------------------------------------------------------------
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("method_not_allowed", 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const input = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = String(input.action ?? "");

  if (action === "template_setup" || action === "template_status") {
    // Mismo secret que los avisos de plan/prueba (Vault `plan_expiry_webhook_secret`).
    let secret = Deno.env.get("PLAN_EXPIRY_WEBHOOK_SECRET") ?? null;
    if (!secret) {
      const { data } = await admin.rpc("internal_get_secret", { p_name: "plan_expiry_webhook_secret" });
      secret = (data as string | null) ?? null;
    }
    if (!secret || req.headers.get("x-webhook-secret") !== secret) return fail("unauthorized", 401);
    return await templateAction(action);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return fail("unauthorized", 401);
  const jwt = authHeader.replace(/^Bearer\s+/i, "");
  const { data: { user }, error: authError } = await admin.auth.getUser(jwt);
  if (authError || !user) return fail("unauthorized", 401);
  const uid = user.id;
  const currentEmail = String(user.email ?? "");
  const identities = (user.identities ?? []) as { provider: string; id?: string; identity_data?: Record<string, unknown> }[];
  const appleIdentity = identities.find((i) => i.provider === "apple") ?? null;

  const loadRequest = async () => {
    const id = String(input.requestId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const { data } = await admin.from("email_change_requests").select("*")
      .eq("id", id).eq("auth_user_id", uid).is("completed_at", null).maybeSingle();
    return data;
  };

  try {
    // ── Opciones ──────────────────────────────────────────────────────────────
    if (action === "options") {
      const emailOk = !isUndeliverableEmail(currentEmail);
      const wa = await whatsappTarget(admin, uid, user.user_metadata);
      const push = await hasPush(admin, uid);
      const channels: { id: Channel; hint: string }[] = [];
      if (emailOk) channels.push({ id: "email", hint: maskEmail(currentEmail) });
      if (wa) channels.push({ id: "whatsapp", hint: maskPhone(wa) });
      if (push) channels.push({ id: "push", hint: "" });
      return json({
        email: currentEmail,
        emailDeliverable: emailOk,
        isAppleRelay: /@privaterelay\.appleid\.com$/i.test(currentEmail),
        apple: !!appleIdentity,
        hasPassword: identities.some((i) => i.provider === "email"),
        channels,
      });
    }

    // ── Paso 1: mandar código al canal actual ─────────────────────────────────
    if (action === "send_current") {
      const channel = String(input.channel ?? "") as Channel;
      if (!["email", "whatsapp", "push"].includes(channel)) return fail("invalid_channel");
      const limited = await tooManyCodes(admin, uid);
      if (limited) return fail(limited, 429);

      let waTo: string | null = null;
      if (channel === "email" && isUndeliverableEmail(currentEmail)) return fail("channel_unavailable");
      if (channel === "whatsapp") {
        waTo = await whatsappTarget(admin, uid, user.user_metadata);
        if (!waTo) return fail("channel_unavailable");
      }
      if (channel === "push" && !(await hasPush(admin, uid))) return fail("channel_unavailable");

      const { data: row, error } = await admin.from("email_change_requests").insert({
        auth_user_id: uid, current_channel: channel, old_email: currentEmail,
        current_expires_at: minutesFromNow(CODE_TTL_MIN),
      }).select("id").single();
      if (error || !row) throw new Error(error?.message ?? "insert_failed");
      const code = newCode();
      await admin.from("email_change_requests").update({ current_code_hash: await hashCode(row.id, code) }).eq("id", row.id);

      let sent = false;
      let hint = "";
      if (channel === "email") { const m = codeEmail(code, "current"); sent = await sendViaSes(currentEmail, m.subject, m.html, m.text); hint = maskEmail(currentEmail); }
      if (channel === "whatsapp" && waTo) { sent = await sendWhatsAppCode(admin, waTo, code, await ownerTenantId(admin, uid)); hint = maskPhone(waTo); }
      if (channel === "push") sent = await sendPushCode(uid, code);
      if (!sent) {
        await admin.from("email_change_requests").delete().eq("id", row.id);
        return fail("send_failed", 502);
      }
      return json({ requestId: row.id, channel, hint });
    }

    // ── Paso 1: verificar código ──────────────────────────────────────────────
    if (action === "verify_current") {
      const r = await loadRequest();
      if (!r || !r.current_code_hash) return fail("request_not_found", 404);
      if (r.current_verified_at) return json({ ok: true });
      if (r.current_attempts >= MAX_ATTEMPTS) return fail("too_many_attempts", 429);
      if (isPast(r.current_expires_at)) return fail("code_expired");
      const ok = (await hashCode(r.id, String(input.code ?? ""))) === r.current_code_hash;
      if (!ok) {
        await admin.from("email_change_requests").update({ current_attempts: r.current_attempts + 1 }).eq("id", r.id);
        return fail("invalid_code", 400, { attemptsLeft: Math.max(0, MAX_ATTEMPTS - r.current_attempts - 1) });
      }
      await admin.from("email_change_requests").update({ current_verified_at: new Date().toISOString(), current_code_hash: null }).eq("id", r.id);
      return json({ ok: true });
    }

    // ── Paso 1 (app iOS): volver a entrar con Apple ───────────────────────────
    if (action === "verify_apple") {
      if (!appleIdentity) return fail("channel_unavailable");
      const idToken = String(input.idToken ?? "");
      if (!idToken) return fail("invalid_token");
      let sub: string | null = null;
      try {
        const jwks = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
        const { payload } = await jwtVerify(idToken, jwks, {
          issuer: "https://appleid.apple.com",
          audience: APPLE_AUDIENCE,
          maxTokenAge: "10m",
        });
        sub = String(payload.sub ?? "");
      } catch (e) {
        console.warn("[change-email] apple token", (e as Error).message);
        return fail("invalid_token");
      }
      const appleSub = String(appleIdentity.identity_data?.["sub"] ?? appleIdentity.id ?? "");
      if (!sub || sub !== appleSub) return fail("apple_account_mismatch");
      const { data: row, error } = await admin.from("email_change_requests").insert({
        auth_user_id: uid, current_channel: "apple", old_email: currentEmail,
        current_verified_at: new Date().toISOString(),
      }).select("id").single();
      if (error || !row) throw new Error(error?.message ?? "insert_failed");
      return json({ requestId: row.id });
    }

    // ── Paso 2: código al correo nuevo ────────────────────────────────────────
    if (action === "send_new") {
      const r = await loadRequest();
      if (!r) return fail("request_not_found", 404);
      if (!r.current_verified_at) return fail("not_verified", 403);
      if (Date.now() - new Date(r.current_verified_at).getTime() > VERIFIED_WINDOW_MIN * 60_000) return fail("verification_expired");
      const newEmail = String(input.newEmail ?? "").trim().toLowerCase();
      if (!EMAIL_RE.test(newEmail)) return fail("invalid_email");
      if (newEmail === currentEmail.toLowerCase()) return fail("same_email");
      if (isUndeliverableEmail(newEmail)) return fail("undeliverable_email");
      const { data: taken } = await admin.rpc("email_change_email_taken", { p_email: newEmail, p_except: uid });
      if (taken) return fail("email_taken");
      if (r.new_code_sent_at && Date.now() - new Date(r.new_code_sent_at).getTime() < RESEND_COOLDOWN_S * 1000) {
        return fail("wait_before_resend", 429);
      }
      const code = newCode();
      await admin.from("email_change_requests").update({
        new_email: newEmail, new_code_hash: await hashCode(r.id, code), new_attempts: 0,
        new_expires_at: minutesFromNow(CODE_TTL_MIN), new_code_sent_at: new Date().toISOString(),
      }).eq("id", r.id);
      const m = codeEmail(code, "new");
      if (!(await sendViaSes(newEmail, m.subject, m.html, m.text))) return fail("send_failed", 502);
      return json({ ok: true, hint: newEmail });
    }

    // ── Paso 2: confirmar y cambiar ───────────────────────────────────────────
    if (action === "confirm_new") {
      const r = await loadRequest();
      if (!r || !r.new_code_hash || !r.new_email) return fail("request_not_found", 404);
      if (!r.current_verified_at) return fail("not_verified", 403);
      if (r.new_attempts >= MAX_ATTEMPTS) return fail("too_many_attempts", 429);
      if (isPast(r.new_expires_at)) return fail("code_expired");
      const ok = (await hashCode(r.id, String(input.code ?? ""))) === r.new_code_hash;
      if (!ok) {
        await admin.from("email_change_requests").update({ new_attempts: r.new_attempts + 1 }).eq("id", r.id);
        return fail("invalid_code", 400, { attemptsLeft: Math.max(0, MAX_ATTEMPTS - r.new_attempts - 1) });
      }
      const password = typeof input.password === "string" ? input.password : "";
      if (password && (password.length < 6 || /\s/.test(password))) return fail("weak_password");
      const { data: taken } = await admin.rpc("email_change_email_taken", { p_email: r.new_email, p_except: uid });
      if (taken) return fail("email_taken");

      const { error: upErr } = await admin.auth.admin.updateUserById(uid, {
        email: r.new_email,
        email_confirm: true,
        ...(password ? { password } : {}),
      });
      if (upErr) {
        console.error("[change-email] updateUserById", upErr.message);
        return fail(/already/i.test(upErr.message) ? "email_taken" : "update_failed", 400);
      }
      await admin.from("users").update({ email: r.new_email, updated_at: new Date().toISOString() }).eq("auth_user_id", uid);
      await admin.from("email_change_requests").update({ completed_at: new Date().toISOString(), new_code_hash: null }).eq("id", r.id);

      // Aviso al correo viejo (si recibe correos), por seguridad.
      if (r.old_email && !isUndeliverableEmail(r.old_email)) {
        const m = changedEmail(maskEmail(r.new_email));
        await sendViaSes(r.old_email, m.subject, m.html, m.text).catch(() => false);
      }
      return json({ ok: true, email: r.new_email, passwordSet: !!password });
    }

    return fail("unknown_action");
  } catch (e) {
    console.error("[change-email]", action, (e as Error).message);
    return fail("server_error", 500);
  }
});
