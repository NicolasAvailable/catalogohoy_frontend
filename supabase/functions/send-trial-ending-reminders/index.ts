import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1";

// Avisos de fin de la prueba gratis sin tarjeta (prueba de 7 días de Avanzado
// al terminar el onboarding y free trials manuales del interno).
// Cron diario 13:00 UTC = 9:00 Venezuela (pg_cron `send-trial-ending-reminders-daily`).
//
// Etapas (días que faltan en hora de Venezuela):
//   d3    → faltan 3 días      "Tu prueba gratis termina en 3 días"
//   d1    → falta 1 día        "Tu prueba gratis termina mañana"
//   d0    → termina hoy        "Tu prueba gratis termina hoy"
//   ended → ya terminó (pasó a Gratis en las últimas 36 h)
//   started → "Te activamos tu prueba gratis" (solo a pedido, nunca por el cron:
//             { action: "trial_activated", tenantIds: [...] }; email + push,
//             sin WhatsApp). Se usó para el trial retroactivo de las tiendas
//             creadas del 27 nov al 5 dic de 2026, antes del trial automático.
// Desde 2026-12-23 el cron solo manda d3 y d1 (las elige trial_reminder_candidates).
// d0 y ended quedan solo para pruebas manuales con `stage`.
// Canales: email (AWS SES), WhatsApp (plantillas UTILITY `trial_ending` /
// `trial_ended`, directo a la Cloud API) y push a la app (send-push-notification). Cada
// canal es idempotente por fila en trial_reminders (tenant, etapa, fin de la
// prueba): un reintento del cron el mismo día no duplica nada.
//
// Respeta users.notify_plan_expiry (Mi Perfil → Notificaciones) para email y
// WhatsApp; el push sigue la config de push del dispositivo.
//
// Prueba manual: body { tenantId, stage, dryRun? } manda solo a ese catálogo
// (para probar con la cuenta demo, nunca con clientes reales).
//
// Auth del cron: x-webhook-secret contra el secret `plan_expiry_webhook_secret`
// en Supabase Vault (el mismo de send-plan-expiry-warning).

// deno-lint-ignore no-explicit-any
type Admin = any;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

type Stage = "d3" | "d1" | "d0" | "ended" | "started";
const STAGES: Stage[] = ["d3", "d1", "d0", "ended"];

interface Candidate {
  tenant_id: number;
  tenant_name: string;
  slug: string;
  custom_domain: string | null;
  plan_id: string | null;
  trial_ends_at: string;
  stage: Stage;
  owner_user_id: number;
  owner_auth_user_id: string | null;
  owner_email: string;
  owner_name: string | null;
  notify_plan_expiry: boolean;
}

function escape(input: string | null | undefined): string {
  if (input == null) return "";
  return String(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

/** dd/mm/aaaa — el formato del {{3}} del template de WhatsApp. */
function formatDateShort(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function planLabel(planId: string | null | undefined): string {
  if (!planId) return "—";
  return planId.charAt(0).toUpperCase() + planId.slice(1);
}

// --- Layout de marca de emails ----------------------------------------------
// Mismo diseño que las plantillas de Supabase Auth (reset de contraseña, etc.):
// fondo #eaf1ff, card blanca con radio 12px, logo, título #16367f, texto
// #383838 en Arial y botón #3e7bfa con radio 8px. Copia idéntica en cada
// función que manda email: si cambiás algo acá, cambialo en todas.
const BRAND_LOGO_URL = "https://yvkurjivijnhliofmfmj.supabase.co/storage/v1/object/public/catalogohoy/catalogohoy-logo.png";
const BRAND_BLUE = "#3e7bfa";
type BrandButton = { label: string; url: string; secondary?: boolean };
type BrandRow = { label?: string; labelHtml?: string; value?: string; valueHtml?: string; color?: string };
type BrandEmailOpts = { title: string; subtitle?: string; bodyHtml: string; buttons?: BrandButton[]; note?: string; footer?: string; width?: number };
function brandEsc(v: unknown): string {
  if (v == null) return "";
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
// Botón principal (azul lleno) o secundario (borde azul).
function brandButton(b: BrandButton): string {
  const style = b.secondary
    ? `background-color:#ffffff;color:${BRAND_BLUE};border:2px solid ${BRAND_BLUE};padding:12px 24px;`
    : `background-color:${BRAND_BLUE};color:#ffffff;padding:14px 26px;`;
  return `<a href="${brandEsc(b.url)}" style="${style}text-decoration:none;border-radius:8px;font-size:16px;font-weight:bold;display:inline-block;margin:4px;">${brandEsc(b.label)}</a>`;
}
// Bloque de datos "etiqueta → valor" en caja celeste (para resúmenes).
function brandRows(rows: BrandRow[]): string {
  const trs = rows.map((r: BrandRow, i: number) => `<tr><td style="padding:10px 0;font-size:14px;color:#383838;${i < rows.length - 1 ? "border-bottom:1px solid #dfe8fb;" : ""}">${r.labelHtml ?? brandEsc(r.label)}</td><td align="right" style="padding:10px 0;font-size:14px;font-weight:bold;color:${r.color || "#16367f"};${i < rows.length - 1 ? "border-bottom:1px solid #dfe8fb;" : ""}">${r.valueHtml ?? brandEsc(r.value)}</td></tr>`).join("");
  return `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7ff;border-radius:8px;padding:6px 16px;margin:4px 0 8px;">${trs}</table>`;
}
// Subtítulo de sección dentro del cuerpo.
function brandSection(title: string): string {
  return `<p style="margin:22px 0 8px;font-size:13px;font-weight:bold;color:#16367f;text-transform:uppercase;letter-spacing:.04em;">${brandEsc(title)}</p>`;
}
// opts: { title, subtitle?, bodyHtml, buttons?: [{label,url,secondary?}], note?, footer?, width? }
function brandEmail(opts: BrandEmailOpts): string {
  const width = opts.width || 480;
  const subtitle = opts.subtitle
    ? `<tr><td style="font-size:13px;color:#646464;text-align:center;padding-bottom:20px;">${brandEsc(opts.subtitle)}</td></tr>`
    : "";
  const buttons = opts.buttons && opts.buttons.length
    ? `<tr><td align="center" style="padding-bottom:30px;">${opts.buttons.map(brandButton).join("")}</td></tr>`
    : "";
  const note = opts.note
    ? `<tr><td style="font-size:13px;color:#646464;text-align:center;padding-bottom:15px;line-height:1.5;">${opts.note}</td></tr>`
    : "";
  const footerExtra = opts.footer ? `${opts.footer}<br />` : "";
  return `<!DOCTYPE html>
<html lang="es" style="margin:0;padding:0;background:#eaf1ff;">
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light only" /><title>${brandEsc(opts.title)}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;background-color:#eaf1ff;margin:0;padding:0;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#eaf1ff;padding:40px 12px;"><tr><td align="center">
<table width="${width}" cellpadding="0" cellspacing="0" style="max-width:100%;background:#ffffff;border-radius:12px;padding:40px 30px;box-shadow:0 4px 10px rgba(0,0,0,0.06);font-family:Arial,Helvetica,sans-serif;">
<tr><td align="center" style="padding-bottom:20px;"><img src="${BRAND_LOGO_URL}" alt="CatalogoHoy" width="90" style="display:block;" /></td></tr>
<tr><td style="font-size:22px;font-weight:bold;color:#16367f;text-align:center;padding-bottom:${opts.subtitle ? "6px" : "10px"};">${brandEsc(opts.title)}</td></tr>
${subtitle}
<tr><td style="font-size:15px;color:#383838;text-align:left;line-height:1.6;padding-bottom:25px;">${opts.bodyHtml}</td></tr>
${buttons}
${note}
<tr><td style="font-size:12px;color:#a6a6a6;text-align:center;padding-top:25px;line-height:1.6;">${footerExtra}© ${new Date().getFullYear()} CatalogoHoy — Todos los derechos reservados.</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}
// ---------------------------------------------------------------------------

function copyFor(stage: Stage, planLbl: string): {
  subject: string; headline: string; body: string; cta: string; push: string; color: string;
} {
  switch (stage) {
    case "started":
      return {
        subject: `Te activamos 7 días gratis del plan ${planLbl} — CatalogoHoy`,
        headline: `Tienes 7 días gratis del plan ${planLbl}`,
        body: `Te activamos una prueba gratis del plan ${planLbl} por 7 días, sin tarjeta y sin compromiso. Ya puedes usar todas sus funciones, con más productos y más créditos de IA. Al terminar, tu catálogo vuelve al plan Gratis si no eliges un plan, y tus productos y pedidos siguen guardados.`,
        cta: "Ir a mi panel",
        push: `Te activamos 7 días gratis del plan ${planLbl}. Ya puedes usar todas sus funciones.`,
        color: "#16a34a",
      };
    case "d3":
      return {
        subject: "Tu prueba gratis termina en 3 días — CatalogoHoy",
        headline: "Tu prueba gratis se está acabando",
        body: `Te quedan 3 días de prueba gratis del plan ${planLbl}. Elige tu plan para no perder lo que ya configuraste: si pagas ahora, tu plan empieza cuando termina la prueba y no pierdes días gratis.`,
        cta: "Comprar plan",
        push: `Te quedan 3 días de prueba gratis del plan ${planLbl}. ¿Quieres adquirir un plan?`,
        color: "#dc2626",
      };
    case "d1":
      return {
        subject: "Tu prueba gratis termina mañana — CatalogoHoy",
        headline: "Tu prueba gratis termina mañana",
        body: `Mañana termina tu prueba gratis del plan ${planLbl} y tu catálogo pasa al plan Gratis. Elige tu plan hoy para seguir usando todas las funciones.`,
        cta: "Comprar plan",
        push: `Mañana termina tu prueba gratis del plan ${planLbl}. Elige tu plan para no perder funciones.`,
        color: "#dc2626",
      };
    case "d0":
      return {
        subject: "Tu prueba gratis termina hoy — CatalogoHoy",
        headline: "Tu prueba gratis termina hoy",
        body: `Hoy es el último día de tu prueba gratis del plan ${planLbl}. Al terminar, tu catálogo pasa al plan Gratis. Elige tu plan para seguir sin cortes.`,
        cta: "Comprar plan",
        push: `Hoy termina tu prueba gratis del plan ${planLbl}. Elige tu plan para seguir sin cortes.`,
        color: "#dc2626",
      };
    case "ended":
      return {
        subject: "Tu prueba gratis terminó — CatalogoHoy",
        headline: "Tu prueba gratis terminó",
        body: `Tu prueba gratis del plan ${planLbl} terminó y tu catálogo pasó al plan Gratis. Tus productos y pedidos siguen ahí: elige un plan para recuperar todas las funciones.`,
        cta: "Elegir plan",
        push: `Tu prueba gratis terminó y tu catálogo pasó al plan Gratis. Elige un plan para recuperar todas las funciones.`,
        color: "#dc2626",
      };
  }
}

const PUSH_TITLE: Record<Stage, string> = {
  started: "¡Tienes 7 días gratis!",
  d3: "Tu prueba gratis se está acabando",
  d1: "Tu prueba gratis termina mañana",
  d0: "Tu prueba gratis termina hoy",
  ended: "Tu prueba gratis terminó",
};

/** Texto de "cuándo termina" para el {{2}} del template de WhatsApp. */
function whenLabel(stage: Stage, iso: string): string {
  if (stage === "d0") return "hoy";
  if (stage === "d1") return "mañana";
  if (stage === "d3") return `el ${formatDateShort(iso)}`;
  return `el ${formatDateShort(iso)}`;
}

function renderEmail(cand: Candidate): { subject: string; html: string; text: string } {
  const planLbl = planLabel(cand.plan_id ?? "avanzado");
  const copy = copyFor(cand.stage, planLbl);
  const host = cand.custom_domain ?? `${cand.slug}.catalogohoy.com`;
  const plansUrl = `https://${host}${cand.stage === "started" ? "/admin" : "/admin/plans"}`;
  const greeting = cand.owner_name ? `Hola ${escape(cand.owner_name.split(" ")[0])},` : "Hola,";
  const html = brandEmail({
    title: copy.headline,
    subtitle: cand.tenant_name,
    bodyHtml: `<p style="margin:0 0 12px;">${greeting}</p>
<p style="margin:0 0 18px;">${escape(copy.body)}</p>
${brandRows([
  { label: "Catálogo", value: cand.tenant_name },
  { label: "Prueba gratis", value: `Plan ${planLbl}` },
  { label: cand.stage === "ended" ? "Terminó el" : "Termina el", value: formatDate(cand.trial_ends_at), color: cand.stage === "started" ? undefined : copy.color },
])}`,
    buttons: [{ label: copy.cta, url: plansUrl }],
    footer: `Recibiste este email porque eres dueño del catálogo <strong>${escape(cand.tenant_name)}</strong>. Puedes desactivar estos avisos desde Mi Perfil → Notificaciones.`,
  });
  const text = [copy.headline, "", copy.body, "", `Catálogo: ${cand.tenant_name}`,
    `Termina: ${formatDate(cand.trial_ends_at)}`, "", `${copy.cta}: ${plansUrl}`].join("\n");
  return { subject: copy.subject, html, text };
}

async function logDebug(admin: Admin, msg: string): Promise<void> {
  try {
    await admin.from("_debug_logs").insert({ fn_name: "send-trial-ending-reminders", message: msg });
  } catch {
    /* noop */
  }
}

/** WhatsApp con las plantillas UTILITY de la plataforma, directo a la Cloud API
 *  (mismo número y log que send-whatsapp-notification):
 *  trial_ending: {{1}} nombre, {{2}} plan, {{3}} cuándo ("hoy", "mañana", "el dd/mm/aaaa").
 *  trial_ended:  {{1}} nombre, {{2}} plan. */
async function sendWhatsApp(admin: Admin, cand: Candidate): Promise<boolean> {
  const token = Deno.env.get("WHATSAPP_TOKEN");
  const phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return false;
  const { data: recipient } = await admin.rpc("resolve_billing_wa_recipient", {
    p_tenant_id: cand.tenant_id, p_type: "plan_expiring",
  });
  const to = String(recipient ?? "").replace(/\D/g, "");
  if (to.length < 8) return false;
  const firstName = (cand.owner_name ?? "").trim().split(" ")[0] || cand.tenant_name;
  const plan = planLabel(cand.plan_id ?? "avanzado");
  const templateType = cand.stage === "ended" ? "trial_ended" : "trial_ending";
  const variables = cand.stage === "ended"
    ? [firstName, plan]
    : [firstName, plan, whenLabel(cand.stage, cand.trial_ends_at)];
  let status: "sent" | "failed" = "failed";
  let messageId: string | null = null;
  let error: string | null = null;
  try {
    const version = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
    const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: templateType,
          language: { code: "es" },
          components: [{ type: "body", parameters: variables.map((text) => ({ type: "text", text })) }],
        },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) { status = "sent"; messageId = body?.messages?.[0]?.id ?? null; }
    else error = body?.error?.message ?? `HTTP ${res.status}`;
  } catch (e) {
    error = (e as Error).message;
  }
  try {
    await admin.from("whatsapp_notification_logs").insert({
      tenant_id: cand.tenant_id, template_type: templateType, recipient: to,
      status, message_id: messageId, error, variables, url_button_param: null,
    });
  } catch { /* noop */ }
  return status === "sent";
}

/** Push a la app móvil (todos los dispositivos del equipo del catálogo). */
async function sendPush(cand: Candidate): Promise<boolean> {
  const secret = Deno.env.get("PUSH_WEBHOOK_SECRET");
  if (!secret) return false;
  const copy = copyFor(cand.stage, planLabel(cand.plan_id ?? "avanzado"));
  try {
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-push-notification`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-webhook-secret": secret },
      body: JSON.stringify({
        tenantId: cand.tenant_id,
        title: PUSH_TITLE[cand.stage],
        body: copy.push,
        route: cand.stage === "started" ? "/admin" : "/admin/plans",
        data: { type: cand.stage === "started" ? "trial_started" : "trial_ending", stage: cand.stage },
      }),
    });
    const result = await res.json().catch(() => null);
    return res.ok && (result?.sent ?? 0) > 0;
  } catch {
    return false;
  }
}

// Destinatarios que SES no puede entregar y se saltan sin llamar a SES (cada
// intento suma un rebote a la reputación de la cuenta): el relay de Apple
// "Ocultar mi correo" (@privaterelay.appleid.com rechaza a remitentes no
// registrados en Apple con "550 unauthorized sender"), dominios de prueba y
// typos frecuentes de gmail/hotmail. Copia idéntica en cada función que manda
// email: si cambiás algo acá, cambialo en todas.
const UNDELIVERABLE_EMAIL_DOMAINS = new Set([
  "privaterelay.appleid.com",
  "example.com", "example.org", "example.net",
  "gmail.comm", "gmail.co.com", "gmail.vom", "gmail.con", "gmail.cm", "gmailcom",
  "gamil.com", "gmial.com", "hitmail.com", "hotmal.com", "hotmail.con",
  "gmail.ocm", "gmail.comj", "gmail.com.ni", "gmal.com", "gmaill.com", "gamail.com", "hormail.com", "hotmeil.com"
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
// Envío por AWS SES (v2 SendEmail, firma SigV4 con aws4fetch). Región
// sa-east-1, config set catalogohoy-prod (eventos → ses-events).
async function sendViaSes(to: string, subject: string, html: string, text: string): Promise<{ ok: boolean; error?: string; status: number; skipped?: boolean }> {
  if (isUndeliverableEmail(to)) return { ok: false, status: 0, skipped: true, error: "undeliverable recipient" };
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
  if (!res.ok) return { ok: false, status: res.status, error: await res.text().catch(() => "") };
  return { ok: true, status: res.status };
}

// --- Plantillas de WhatsApp de la plataforma --------------------------------
// UTILITY, es, en la WABA de CatalogoHoy. Se crean y se consultan con
// { action: "template_setup" | "template_status" } (mismo secret). Informan el
// estado de la cuenta (cuándo termina la prueba), sin promociones, para que
// Meta las apruebe como UTILITY (el número no manda MARKETING).
const WA_TEMPLATES = [
  {
    name: "trial_ending",
    body: "Hola {{1}}, tu prueba gratis del plan {{2}} en CatalogoHoy termina {{3}}. " +
      "Al terminar, tu catálogo pasa al plan Gratis. Puedes elegir tu plan desde tu panel, en Planes.",
    example: [["María", "Avanzado", "mañana"]],
  },
  {
    name: "trial_ended",
    body: "Hola {{1}}, tu prueba gratis del plan {{2}} en CatalogoHoy terminó y tu catálogo pasó al plan Gratis. " +
      "Tus productos y pedidos siguen guardados. Puedes elegir tu plan desde tu panel, en Planes.",
    example: [["María", "Avanzado"]],
  },
];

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
  const out: Record<string, unknown> = {};
  for (const t of WA_TEMPLATES) {
    const status = async () => {
      const r = await waGraph(`${waba}/message_templates?name=${t.name}&fields=name,status,category,language,rejected_reason`);
      return r.body?.data?.[0] ?? null;
    };
    let current = await status();
    let created: unknown = null;
    if (action === "template_setup" && !current) {
      const r = await waGraph(`${waba}/message_templates`, {
        method: "POST",
        body: JSON.stringify({
          name: t.name,
          category: "UTILITY",
          language: "es",
          components: [
            { type: "BODY", text: t.body, example: { body_text: t.example } },
            { type: "FOOTER", text: "CatalogoHoy" },
          ],
        }),
      });
      created = r.body;
      current = await status();
    }
    out[t.name] = { template: current, created };
  }
  return Response.json({ ok: true, ...out }, { headers: CORS });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let expectedSecret = Deno.env.get("PLAN_EXPIRY_WEBHOOK_SECRET") ?? null;
  if (!expectedSecret) {
    const { data } = await admin.rpc("internal_get_secret", { p_name: "plan_expiry_webhook_secret" });
    expectedSecret = (data as string | null) ?? null;
  }
  if (!expectedSecret || req.headers.get("x-webhook-secret") !== expectedSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401, headers: CORS });
  }

  const input = await req.json().catch(() => ({})) as {
    tenantId?: number; tenantIds?: number[]; stage?: Stage; dryRun?: boolean; action?: string;
  };
  if (input.action === "template_setup" || input.action === "template_status") return await templateAction(input.action);
  const dryRun = input.dryRun === true;

  let rows: Candidate[] = [];
  if (input.action === "trial_activated") {
    // "Te activamos tu prueba gratis": solo los catálogos pedidos (máx. 100 por llamada).
    const ids = (input.tenantIds ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100);
    for (const id of ids) {
      const { data, error } = await admin.rpc("trial_reminder_candidates", { p_tenant_id: id, p_force_stage: "started" });
      if (error) {
        await logDebug(admin, `RPC trial_reminder_candidates(${id}, started) failed: ${error.message}`);
        continue;
      }
      for (const c of (data ?? []) as Candidate[]) {
        // Un catálogo de prueba sin trial real: se muestra el fin como si arrancara hoy.
        if (new Date(c.trial_ends_at).getTime() <= Date.now()) {
          c.trial_ends_at = new Date(Date.now() + 7 * 86400_000).toISOString();
        }
        rows.push(c);
      }
    }
  } else {
    const onlyTenant = typeof input.tenantId === "number" ? input.tenantId : null;
    const forcedStage = input.stage && STAGES.includes(input.stage) ? input.stage : null;
    const { data, error } = await admin.rpc("trial_reminder_candidates", {
      p_tenant_id: onlyTenant,
      p_force_stage: forcedStage,
    });
    if (error) {
      await logDebug(admin, `RPC trial_reminder_candidates failed: ${error.message}`);
      return Response.json({ error: error.message }, { status: 500, headers: CORS });
    }
    rows = (data ?? []) as Candidate[];
  }

  const summary: Array<Record<string, unknown>> = [];
  for (const cand of rows) {
    const key = { tenant_id: cand.tenant_id, stage: cand.stage, trial_ends_at: cand.trial_ends_at };
    const { data: existing } = await admin.from("trial_reminders")
      .select("id, email_sent_at, whatsapp_sent_at, push_sent_at")
      .match(key).maybeSingle();
    const row = existing as { id: number; email_sent_at: string | null; whatsapp_sent_at: string | null; push_sent_at: string | null } | null;

    if (dryRun) {
      summary.push({ ...key, dryRun: true, email: cand.owner_email, notify: cand.notify_plan_expiry, already: row });
      continue;
    }

    const now = new Date().toISOString();
    const done: Record<string, string> = {};
    const optedIn = cand.notify_plan_expiry !== false;

    if (optedIn && !row?.email_sent_at && cand.owner_email) {
      const { subject, html, text } = renderEmail(cand);
      const ses = await sendViaSes(cand.owner_email, subject, html, text);
      if (ses.ok) done.email_sent_at = now;
      else if (!ses.skipped) await logDebug(admin, `SES ${ses.status} tenant ${cand.tenant_id} ${cand.stage}: ${ses.error}`);
    }
    if (cand.stage !== "started" && optedIn && !row?.whatsapp_sent_at && await sendWhatsApp(admin, cand)) done.whatsapp_sent_at = now;
    if (!row?.push_sent_at && await sendPush(cand)) done.push_sent_at = now;

    if (row) {
      if (Object.keys(done).length) await admin.from("trial_reminders").update(done).eq("id", row.id);
    } else {
      const { error: insErr } = await admin.from("trial_reminders").insert({ ...key, ...done });
      if (insErr) await logDebug(admin, `insert trial_reminders ${cand.tenant_id}: ${insErr.message}`);
    }
    summary.push({ ...key, ...done, optedIn });
  }

  await logDebug(admin, `Summary: ${JSON.stringify(summary)}`);
  return Response.json({ summary }, { headers: CORS });
});
