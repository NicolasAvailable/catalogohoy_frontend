import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1";

// =============================================================================
// quarterly-launch — correo "volvió el plan trimestral" (2026-12-14) a:
//   mensual     → dueños con plan pago vigente que pagan por mes.
//   ex_cliente  → buenos clientes viejos (≥ 20 órdenes o ≥ 2 meses pagados).
// Audiencia, exclusiones y deduplicación en SQL: quarterly_launch_audience(campaign)
// + tabla marketing_sends. Bajas: mismo link HMAC que send-newsletter
// (newsletter_unsubscribes), así una baja sirve para los dos.
//
// Auth: x-webhook-secret = secret `wa_launch_secret` del Vault (el de campañas
// de marketing). verify_jwt=false. Body { action }:
//   audience → cuántos recibirían, por segmento y plan (sin enviar).
//   test     → { email, segment?, tier?, name?, store? } manda una muestra sin
//              registrar el envío.
//   send     → { limit? } manda un lote a los que aún no lo recibieron. Repetir
//              hasta remaining = 0.
// =============================================================================

const CAMPAIGN = "quarterly_return_2026_12";
const FROM = "CatalogoHoy <novedades@catalogohoy.com>";
const REPLY_TO = "nicolas@catalogohoy.com";
const LOGIN_URL = "https://auth.catalogohoy.com";
const NEWSLETTER_FN_URL = "https://api.catalogohoy.com/functions/v1/send-newsletter";

// Precios del trimestral (USD). Deben coincidir con PRICE_MAP de
// create-checkout-session y con QUARTERLY_PRICE_USD de la app/landing.
const PLANS: { id: string; label: string; quarter: string; perMonth: string; save: string }[] = [
  { id: "basico", label: "Básico", quarter: "$32.37", perMonth: "$10.79", save: "10%" },
  { id: "pro", label: "Pro", quarter: "$53.97", perMonth: "$17.99", save: "10%" },
  { id: "avanzado", label: "Avanzado", quarter: "$80.97", perMonth: "$26.99", save: "23%" },
];

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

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

const UNDELIVERABLE_EMAIL_DOMAINS = new Set([
  "privaterelay.appleid.com",
  "example.com", "example.org", "example.net",
  "gmail.comm", "gmail.co.com", "gmail.vom", "gmail.con", "gmail.cm", "gmailcom",
  "gamil.com", "gmial.com", "hitmail.com", "hotmal.com", "hotmail.con"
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
function firstName(name: string | null): string {
  const f = (name ?? "").trim().split(/\s+/)[0] ?? "";
  // Nombres en MAYÚSCULAS o minúsculas → "Nombre".
  return f ? f.charAt(0).toUpperCase() + f.slice(1).toLowerCase() : "";
}

// Mismo token que send-newsletter (HMAC del correo con la service key).
async function unsubUrl(email: string): Promise<string> {
  const e = email.trim().toLowerCase();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("newsletter:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(e));
  const t = Array.from(new Uint8Array(mac)).slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${NEWSLETTER_FN_URL}?u=${encodeURIComponent(e)}&t=${t}`;
}

type Row = { user_id: number; name: string | null; email: string; store: string | null; segment: string; tier: string | null };

function renderEmail(r: Row, unsubscribe: string) {
  const first = firstName(r.name);
  const hello = first ? `¡Hola ${brandEsc(first)}!` : "¡Hola!";
  const store = (r.store ?? "").trim();
  const plan = PLANS.find((p) => p.id === r.tier);
  const isEx = r.segment === "ex_cliente";

  const subject = isEx
    ? "Volvió el plan trimestral a CatalogoHoy"
    : "Volvió el plan trimestral: paga cada 3 meses y ahorra";

  const intro = isEx
    ? `${hello} Hace un tiempo usaste ${plan ? `el plan <b>${plan.label}</b>` : "un plan pago"}${store ? ` con <b>${brandEsc(store)}</b>` : ""} y queríamos contarte algo: <b>volvió el plan trimestral</b>. Pagas 3 meses juntos y te sale más barato que pagar mes a mes.`
    : `${hello} Hoy pagas ${plan ? `el plan <b>${plan.label}</b>` : "tu plan"}${store ? ` de <b>${brandEsc(store)}</b>` : ""} cada mes. Te contamos que <b>volvió el plan trimestral</b>: pagas 3 meses juntos y ahorras.`;

  const mine = isEx ? "tu plan anterior" : "tu plan";
  const rows = brandRows(PLANS.map((p) => ({
    labelHtml: p.id === r.tier ? `<b>${p.label}</b> (${mine})` : p.label,
    valueHtml: `${p.quarter} <span style="font-weight:normal;color:#646464;">cada 3 meses</span><br /><span style="font-weight:normal;font-size:12px;color:#646464;">${p.perMonth}/mes · ahorras ${p.save}</span>`,
    color: p.id === r.tier ? "#3e7bfa" : undefined,
  })));

  const how = isEx
    ? `<p style="margin:16px 0 0;">Tu tienda sigue en CatalogoHoy. Para volver, entra a tu panel, ve a <b>Planes</b>, elige <b>Trimestral</b> y el plan que quieras.</p>`
    : `<p style="margin:16px 0 0;">Para cambiarte, entra a tu panel, ve a <b>Planes</b>, elige <b>Trimestral</b> y tu plan. Puedes hacerlo cuando quieras.</p>`;

  const html = brandEmail({
    title: "Volvió el plan trimestral",
    subtitle: "Paga cada 3 meses y ahorra",
    bodyHtml: `<p style="margin:0 0 14px;">${intro}</p>${rows}${how}`,
    buttons: [{ label: isEx ? "Volver a CatalogoHoy" : "Ver planes", url: LOGIN_URL }],
    note: "¿Dudas? Responde a este correo y te ayudamos.",
    footer: `Recibes este correo porque tienes una tienda en CatalogoHoy. <a href="${brandEsc(unsubscribe)}" style="color:#a6a6a6;">Dejar de recibir novedades</a>`,
  });

  const plain = (s: string) => s.replace(/<[^>]+>/g, "");
  const text = `${plain(intro)}

${PLANS.map((p) => `- ${p.label}${p.id === r.tier ? ` (${mine})` : ""}: ${p.quarter} cada 3 meses (${p.perMonth}/mes, ahorras ${p.save})`).join("\n")}

${plain(how).trim()}
${LOGIN_URL}

¿Dudas? Responde a este correo y te ayudamos.

Dejar de recibir novedades: ${unsubscribe}
© ${new Date().getFullYear()} CatalogoHoy`;
  return { subject, html, text };
}

async function sendEmail(r: Row) {
  if (isUndeliverableEmail(r.email)) return { ok: false, body: { error: "undeliverable recipient" } };
  const unsubscribe = await unsubUrl(r.email);
  const { subject, html, text } = renderEmail(r, unsubscribe);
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
      FromEmailAddress: FROM,
      ReplyToAddresses: [REPLY_TO],
      Destination: { ToAddresses: [r.email] },
      Content: { Simple: {
        Subject: { Data: subject, Charset: "UTF-8" },
        Body: { Html: { Data: html, Charset: "UTF-8" }, Text: { Data: text, Charset: "UTF-8" } },
        Headers: [
          { Name: "List-Unsubscribe", Value: `<${unsubscribe}>` },
          { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
        ],
      } },
      ConfigurationSetName: "catalogohoy-prod",
      EmailTags: [{ Name: "type", Value: "marketing" }, { Name: "campaign", Value: CAMPAIGN }],
    }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, body };
}

async function audience(): Promise<Row[]> {
  const { data, error } = await admin.rpc("quarterly_launch_audience", { p_campaign: CAMPAIGN });
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

async function sendBatch(limit: number) {
  const rows = (await audience()).slice(0, limit);
  let sent = 0, failed = 0;
  const errors: string[] = [];
  const CONCURRENCY = 10;
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    await Promise.all(rows.slice(i, i + CONCURRENCY).map(async (r) => {
      const res = await sendEmail(r);
      const err = res.ok ? null : JSON.stringify(res.body?.error ?? res.body).slice(0, 500);
      if (res.ok) sent++; else { failed++; if (errors.length < 5) errors.push(err!); }
      await admin.from("marketing_sends").insert({
        campaign: CAMPAIGN,
        channel: "email",
        user_id: r.user_id,
        recipient: r.email,
        status: res.ok ? "sent" : "failed",
        message_id: res.body?.MessageId ?? null,
        error: err,
      });
    }));
  }
  const remaining = (await audience()).length;
  return { sent, failed, remaining, errors };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  const { data: secret } = await admin.rpc("internal_get_secret", { p_name: "wa_launch_secret" });
  if (!secret || req.headers.get("x-webhook-secret") !== secret) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    switch (body.action) {
      case "audience": {
        const rows = await audience();
        const by: Record<string, number> = {};
        for (const r of rows) by[`${r.segment}:${r.tier}`] = (by[`${r.segment}:${r.tier}`] ?? 0) + 1;
        return json({ total: rows.length, by });
      }
      case "test": {
        if (!body.email) return json({ error: "email" }, 400);
        const r: Row = {
          user_id: 0,
          email: String(body.email),
          name: body.name ?? "Nicolas",
          store: body.store ?? "CatalogoHoy Company",
          segment: body.segment === "ex_cliente" ? "ex_cliente" : "mensual",
          tier: body.tier ?? "pro",
        };
        return json((await sendEmail(r)).body);
      }
      case "send":
        return json(await sendBatch(Math.min(Number(body.limit) || 50, 200)));
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
