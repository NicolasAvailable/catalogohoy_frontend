import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1";
import { uploadToS3 } from "../_shared/s3.ts";

// Despedida de 2026: WhatsApp (plantilla MARKETING con imagen) a clientes con
// plan pago y a los que dejaron de pagar desde noviembre; correo (SES) y push.
// Auth: x-webhook-secret = Vault `wa_launch_secret`. verify_jwt=false.
//   setup  → { imageUrl } sube la imagen al CDN y crea la plantilla en Meta.
//   status → estado de la plantilla.
//   test   → { phone } solo TEST_PHONES, no registra el envío.
//   send   → { recipients: [{user_id, phone, name, store}] } (máx. 100 por lote).
//            Registra en marketing_sends y no repite teléfono ni usuario.
//   test_email → manda la muestra a TEST_EMAIL.
//   send_email → { limit, userIds? } lote a newsletter_audience (sin bajas ni rebotes);
//                userIds limita a esos usuarios. Repetir hasta remaining = 0.
//   push   → { authUserIds } un solo envío a esas personas. No lleva registro:
//            llamar UNA vez por persona.

const CAMPAIGN = "despedida_2026";
const TEMPLATE = "despedida_2026";
const IMAGE_KEY = "email/despedida-2026.jpg";
const IMAGE_URL = `https://cdn.catalogohoy.com/${IMAGE_KEY}`;
const IMAGE_SRC_PREFIX = "https://raw.githubusercontent.com/NicolasAvailable/catalogohoy_frontend/";
const TEST_PHONES = new Set(["584144893123", "584124807708"]);

const TOKEN = Deno.env.get("WHATSAPP_TOKEN");
const PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
const GRAPH = `https://graph.facebook.com/${Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0"}`;
const WABA_ID = Deno.env.get("WHATSAPP_WABA_ID") ?? "1038950559044032";
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const BODY =
  "¡Hola {{1}}! 🎄✨\n\n" +
  "Se nos va el 2026 y no queríamos cerrarlo sin darte las gracias. Que *{{2}}* haya sido parte de CatalogoHoy este año nos ayudó a crecer y a mejorar cada día. 💙\n\n" +
  "Te deseamos felices fiestas junto a los tuyos y que en 2027 todo fluya: más ventas, mucha salud y muchos motivos para celebrar. 🥂\n\n" +
  "¡Feliz Año Nuevo! 🎆\n" +
  "El equipo de CatalogoHoy";

async function graph(path: string, init?: RequestInit) {
  const res = await fetch(`${GRAPH}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
}

// "LEONARDO URBINA" → "Leonardo". Sin saltos de línea: Meta los rechaza en variables.
function firstName(name: unknown): string {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  if (!/^\p{L}{2,}$/u.test(first)) return "";
  return first[0].toUpperCase() + first.slice(1).toLowerCase();
}
const storeName = (s: unknown) => String(s ?? "").replace(/[\s*]+/g, " ").trim() || "tu tienda";

async function setup(imageUrl: string) {
  if (!imageUrl.startsWith(IMAGE_SRC_PREFIX)) throw new Error("imageUrl");
  const img = await fetch(imageUrl);
  if (!img.ok) throw new Error(`imagen ${img.status}`);
  const bytes = new Uint8Array(await img.arrayBuffer());
  const cdn = await uploadToS3(IMAGE_KEY, bytes, "image/jpeg");
  // Meta pide una muestra de la imagen (header_handle) para revisar la plantilla.
  const session = await graph(`app/uploads?file_length=${bytes.length}&file_type=image/jpeg`, { method: "POST" });
  if (!session.body.id) throw new Error(`upload session: ${JSON.stringify(session.body)}`);
  const up = await fetch(`${GRAPH}/${session.body.id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${TOKEN}`, file_offset: "0", "Content-Type": "application/octet-stream" },
    body: bytes,
  }).then((r) => r.json());
  if (!up.h) throw new Error(`upload: ${JSON.stringify(up)}`);
  const template = await graph(`${WABA_ID}/message_templates`, {
    method: "POST",
    body: JSON.stringify({
      name: TEMPLATE,
      category: "MARKETING",
      language: "es",
      components: [
        { type: "HEADER", format: "IMAGE", example: { header_handle: [up.h] } },
        { type: "BODY", text: BODY, example: { body_text: [["María", "Mi Tienda"]] } },
      ],
    }),
  });
  return { cdn, template: template.body };
}

async function status() {
  const r = await graph(`${WABA_ID}/message_templates?name=${TEMPLATE}&fields=name,status,category,rejected_reason`);
  return r.body?.data?.find((t: { name: string }) => t.name === TEMPLATE) ?? r.body;
}

function sendTemplate(phone: string, name: unknown, store: unknown) {
  return graph(`${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: TEMPLATE,
        language: { code: "es" },
        components: [
          { type: "header", parameters: [{ type: "image", image: { link: IMAGE_URL } }] },
          {
            type: "body",
            parameters: [firstName(name) || "equipo", storeName(store)].map((text) => ({ type: "text", text })),
          },
        ],
      },
    }),
  });
}

// --- Correo -------------------------------------------------------------------

const TEST_EMAIL = "nicolas@catalogohoy.com";
const SUBJECT = "Gracias por este 2026 🎄 ¡Feliz 2027!";
const UNSUB_URL = "https://api.catalogohoy.com/functions/v1/send-newsletter";
const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Mismo token de baja que send-newsletter: el link de baja lo atiende esa función.
async function unsubUrl(email: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode("newsletter:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(email)));
  const t = Array.from(mac).slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${UNSUB_URL}?u=${encodeURIComponent(email)}&t=${t}`;
}

function renderEmail(name: unknown, store: unknown, unsub: string) {
  const first = firstName(name);
  const hola = first ? `¡Hola ${first}!` : "¡Hola!";
  const tienda = storeName(store);
  const p = (t: string) => `<p style="margin:0 0 16px;">${t}</p>`;
  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="color-scheme" content="light only" /><title>${esc(SUBJECT)}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;background-color:#eaf1ff;margin:0;padding:0;">
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#eaf1ff;padding:40px 12px;"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:100%;background:#ffffff;border-radius:12px;overflow:hidden;">
<tr><td><img src="${IMAGE_URL}" alt="Gracias por este 2026. ¡Feliz 2027! Que todo fluya este nuevo año" width="560" style="display:block;width:100%;height:auto;border-radius:12px 12px 0 0;" /></td></tr>
<tr><td style="font-size:16px;color:#383838;line-height:1.6;padding:28px 30px 8px;">
${p(`<b style="font-size:20px;color:#16367f;">${esc(hola)} 🎄✨</b>`)}
${p(`Se nos va el 2026 y no queríamos cerrarlo sin darte las gracias. Que <b>${esc(tienda)}</b> haya sido parte de CatalogoHoy este año nos ayudó a crecer y a mejorar cada día. 💙`)}
${p("Te deseamos felices fiestas junto a los tuyos y que en 2027 todo fluya: más ventas, mucha salud y muchos motivos para celebrar. 🥂")}
${p("<b>¡Feliz Año Nuevo!</b> 🎆<br />El equipo de CatalogoHoy")}
</td></tr>
<tr><td style="font-size:12px;color:#a6a6a6;text-align:center;padding:8px 30px 28px;line-height:1.6;">Recibes este correo porque tienes una tienda en CatalogoHoy. <a href="${esc(unsub)}" style="color:#a6a6a6;">Dejar de recibir novedades</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = `${hola}

Se nos va el 2026 y no queríamos cerrarlo sin darte las gracias. Que ${tienda} haya sido parte de CatalogoHoy este año nos ayudó a crecer y a mejorar cada día.

Te deseamos felices fiestas junto a los tuyos y que en 2027 todo fluya: más ventas, mucha salud y muchos motivos para celebrar.

¡Feliz Año Nuevo!
El equipo de CatalogoHoy

Dejar de recibir novedades: ${unsub}`;
  return { html, text };
}

async function sendEmail(to: string, name: unknown, store: unknown) {
  const unsub = await unsubUrl(to);
  const { html, text } = renderEmail(name, store, unsub);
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
      ReplyToAddresses: [TEST_EMAIL],
      Destination: { ToAddresses: [to] },
      Content: { Simple: {
        Subject: { Data: SUBJECT, Charset: "UTF-8" },
        Body: { Html: { Data: html, Charset: "UTF-8" }, Text: { Data: text, Charset: "UTF-8" } },
        Headers: [
          { Name: "List-Unsubscribe", Value: `<${unsub}>` },
          { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
        ],
      } },
      ConfigurationSetName: "catalogohoy-prod",
      EmailTags: [{ Name: "campaign", Value: CAMPAIGN }],
    }),
  });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
}

type EmailRow = { user_id: number; name: string | null; email: string; store: string | null };
async function emailAudience(userIds: number[] | null): Promise<EmailRow[]> {
  const rows: EmailRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.rpc("newsletter_audience", { p_campaign: CAMPAIGN }).range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const only = userIds ? new Set(userIds.map(Number)) : null;
  // El relay de Apple rebota siempre: no se intenta.
  return rows.filter((r) => !r.email.endsWith("@privaterelay.appleid.com") && (!only || only.has(Number(r.user_id))));
}

async function sendEmailBatch(limit: number, userIds: number[] | null) {
  const all = await emailAudience(userIds);
  const rows = all.slice(0, limit);
  let sent = 0, failed = 0;
  const errors: string[] = [];
  for (let k = 0; k < rows.length; k += 8) {
    await Promise.all(rows.slice(k, k + 8).map(async (r) => {
      const { data: row, error } = await admin.from("marketing_sends")
        .insert({ campaign: CAMPAIGN, channel: "email", user_id: r.user_id, recipient: r.email, status: "sending" })
        .select("id").single();
      if (error) return;
      const res = await sendEmail(r.email, r.name, r.store);
      const err = res.ok ? null : JSON.stringify(res.body).slice(0, 500);
      if (res.ok) sent++; else { failed++; if (errors.length < 5) errors.push(err!); }
      await admin.from("marketing_sends")
        .update({ status: res.ok ? "sent" : "failed", message_id: res.body?.MessageId ?? null, error: err })
        .eq("id", row.id);
    }));
  }
  return { sent, failed, remaining: all.length - rows.length, errors };
}

// --- Push -----------------------------------------------------------------------

async function sendPush(authUserIds: string[]) {
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-push-notification`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-webhook-secret": Deno.env.get("PUSH_WEBHOOK_SECRET") ?? "" },
    body: JSON.stringify({
      authUserIds,
      title: "¡Gracias por este 2026! 🎄",
      body: "Gracias por ser parte de CatalogoHoy. Que en 2027 todo fluya: más ventas y mucha salud. ¡Feliz Año Nuevo! 🎆",
      data: { type: "despedida_2026" },
    }),
  });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}

// --- WhatsApp por lotes ---------------------------------------------------------

type Recipient = { user_id: number; phone: string; name: string | null; store: string | null };

async function sendBatch(recipients: Recipient[]) {
  const { data, error } = await admin.from("marketing_sends").select("recipient,user_id")
    .eq("campaign", CAMPAIGN).eq("channel", "whatsapp");
  if (error) throw new Error(error.message);
  const phones = new Set((data ?? []).map((r) => r.recipient));
  const users = new Set((data ?? []).map((r) => Number(r.user_id)));
  let sent = 0, failed = 0, skipped = 0;
  const errors: string[] = [];
  for (const r of recipients) {
    const phone = String(r.phone ?? "").replace(/\D/g, "");
    if (phone.length < 10 || phones.has(phone) || users.has(Number(r.user_id))) { skipped++; continue; }
    phones.add(phone);
    users.add(Number(r.user_id));
    // Se reserva antes de enviar: si el lote se corta, nadie lo recibe dos veces.
    const { data: row, error: insErr } = await admin.from("marketing_sends")
      .insert({ campaign: CAMPAIGN, channel: "whatsapp", user_id: r.user_id, recipient: phone, status: "sending" })
      .select("id").single();
    if (insErr) { skipped++; continue; }
    const res = await sendTemplate(phone, r.name, r.store);
    const err = res.ok ? null : JSON.stringify(res.body?.error ?? res.body).slice(0, 500);
    if (res.ok) sent++; else { failed++; if (errors.length < 5) errors.push(err!); }
    await admin.from("marketing_sends")
      .update({ status: res.ok ? "sent" : "failed", message_id: res.body?.messages?.[0]?.id ?? null, error: err })
      .eq("id", row.id);
  }
  return { sent, failed, skipped, errors };
}

const json = (body: unknown, code = 200) =>
  new Response(JSON.stringify(body), { status: code, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  const { data: secret } = await admin.rpc("internal_get_secret", { p_name: "wa_launch_secret" });
  if (!secret || req.headers.get("x-webhook-secret") !== secret) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    switch (body.action) {
      case "setup":
        return json(await setup(String(body.imageUrl ?? "")));
      case "status":
        return json(await status());
      case "test": {
        const phone = String(body.phone ?? "").replace(/\D/g, "");
        if (!TEST_PHONES.has(phone)) return json({ error: "Solo números de prueba" }, 403);
        return json((await sendTemplate(phone, body.name ?? "Nicolas", body.store ?? "CatalogoHoy")).body);
      }
      case "send": {
        const st = await status();
        if (st?.status !== "APPROVED") return json({ error: "La plantilla no está aprobada", status: st }, 409);
        if (!Array.isArray(body.recipients) || !body.recipients.length) return json({ error: "recipients" }, 400);
        return json(await sendBatch(body.recipients.slice(0, 100)));
      }
      case "test_email":
        return json((await sendEmail(TEST_EMAIL, "Nicolas", body.store ?? "CatalogoHoy")).body);
      case "send_email":
        return json(await sendEmailBatch(
          Math.min(Number(body.limit) || 100, 500),
          Array.isArray(body.userIds) ? body.userIds : null,
        ));
      case "push":
        if (!Array.isArray(body.authUserIds) || !body.authUserIds.length) return json({ error: "authUserIds" }, 400);
        return json(await sendPush(body.authUserIds));
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
