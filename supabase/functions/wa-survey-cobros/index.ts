import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// =============================================================================
// wa-survey-cobros — encuesta "¿Cómo te gustaría cobrar en tu catálogo?"
// (cobros en bolívares: Pago Móvil, débito inmediato, transferencia; cuenta
// natural o jurídica) a los clientes de Venezuela con plan pago. Sale por
// plantilla MARKETING desde el número de la PLATAFORMA (Avisos, WABA
// 1038950559044032), con un botón URL al Google Form.
//
// La primera ronda (30-nov-2026) salió a mano desde el número de Soporte como
// texto con el link; esta función es la segunda ronda, a los que faltan.
//
// Auth: x-webhook-secret = secret `wa_launch_secret` del Vault (el mismo de
// wa-assistant-launch). verify_jwt=false.
// Body { action }:
//   setup   → crea la plantilla en la WABA.
//   status  → estado de la plantilla (PENDING / APPROVED / REJECTED).
//   test    → { phone, name?, store? } manda una muestra SIN registrar el envío.
//             Solo a TEST_PHONES (Nicolas).
//   send    → { recipients: [{ user_id, phone, name, store }] } manda a cada uno
//             salvo que ya tenga un envío "sent" de esta campaña (marketing_sends).
// =============================================================================

const CAMPAIGN = "encuesta_cobros_ve_2026_12";
// v2: agrega "si lo usarías en tu tienda" (pedido de Nicolas 21-dic). La v1
// (encuesta_cobros_ve) quedó sin usar.
const TEMPLATE = "encuesta_cobros_ve_v2";
const FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSc0J4xkrB-0gLsIDbzfdjFU_ffmKbjjYHgUTkdC5sREuDHAEg/viewform";
const TEST_PHONES = new Set(["584144893123", "584124807708"]);

const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN");
const WHATSAPP_PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
const WHATSAPP_API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const GRAPH = `https://graph.facebook.com/${WHATSAPP_API_VERSION}`;
const WABA_ID = Deno.env.get("WHATSAPP_WABA_ID") ?? "1038950559044032";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

export const TEMPLATE_HEADER = "Encuesta: cobros en bolívares";
export const TEMPLATE_BODY =
  "Hola {{1}}, estamos evaluando que los clientes de *{{2}}* puedan pagarte con Pago Móvil, " +
  "débito inmediato o transferencia desde tu catálogo, y que el pedido se confirme solo al recibir el pago.\n\n" +
  "Antes de construirlo queremos saber si lo usarías en tu tienda, qué tipo de cuenta usas para cobrar " +
  "(personal o jurídica) y qué comisión te parecería justa. Son pocas preguntas y toma menos de 2 minutos.\n\n" +
  "Si ya la respondiste, ¡gracias! Puedes ignorar este mensaje.";
export const TEMPLATE_FOOTER = "CatalogoHoy";
export const BUTTON_TEXT = "Ir al formulario";

function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

function cleanPhone(p: unknown): string {
  return String(p ?? "").replace(/\D/g, "");
}

async function graph(path: string, init?: RequestInit) {
  const res = await fetch(`${GRAPH}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
  });
  return { ok: res.ok, body: await res.json().catch(() => ({})) };
}

function createTemplate() {
  return graph(`${WABA_ID}/message_templates`, {
    method: "POST",
    body: JSON.stringify({
      name: TEMPLATE,
      category: "MARKETING",
      language: "es",
      components: [
        { type: "HEADER", format: "TEXT", text: TEMPLATE_HEADER },
        { type: "BODY", text: TEMPLATE_BODY, example: { body_text: [["María", "Mi Tienda"]] } },
        { type: "FOOTER", text: TEMPLATE_FOOTER },
        { type: "BUTTONS", buttons: [{ type: "URL", text: BUTTON_TEXT, url: FORM_URL }] },
      ],
    }),
  });
}

async function templateStatus() {
  const r = await graph(`${WABA_ID}/message_templates?name=${TEMPLATE}&fields=name,status,category,rejected_reason`);
  return r.body?.data?.[0] ?? r.body;
}

function sendTemplate(phone: string, name: string | null, store: string | null) {
  return graph(`${WHATSAPP_PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: TEMPLATE,
        language: { code: "es" },
        components: [{
          type: "body",
          parameters: [firstName(name) || "equipo", (store ?? "").trim() || "tu tienda"]
            .map((text) => ({ type: "text", text })),
        }],
      },
    }),
  });
}

type Recipient = { user_id: number; phone: string; name: string | null; store: string | null };

async function alreadySent(): Promise<Set<string>> {
  const { data, error } = await admin.from("marketing_sends")
    .select("recipient").eq("campaign", CAMPAIGN).eq("status", "sent");
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((r: { recipient: string }) => r.recipient));
}

async function sendBatch(recipients: Recipient[]) {
  const done = await alreadySent();
  let sent = 0, failed = 0, skipped = 0;
  const errors: string[] = [];
  for (const r of recipients) {
    const phone = cleanPhone(r.phone);
    if (!phone || done.has(phone)) { skipped++; continue; }
    done.add(phone);
    const res = await sendTemplate(phone, r.name, r.store);
    const err = res.ok ? null : JSON.stringify(res.body?.error ?? res.body).slice(0, 500);
    if (res.ok) sent++; else { failed++; if (errors.length < 5) errors.push(`${phone}: ${err}`); }
    await admin.from("marketing_sends").insert({
      campaign: CAMPAIGN,
      channel: "whatsapp",
      user_id: r.user_id,
      recipient: phone,
      status: res.ok ? "sent" : "failed",
      message_id: res.body?.messages?.[0]?.id ?? null,
      error: err,
    });
  }
  return { sent, failed, skipped, errors };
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
      case "setup":
        return json((await createTemplate()).body);
      case "status":
        return json(await templateStatus());
      case "test": {
        const phone = cleanPhone(body.phone);
        if (!TEST_PHONES.has(phone)) return json({ error: "Solo números de prueba" }, 403);
        return json((await sendTemplate(phone, body.name ?? "Nicolas", body.store ?? "CatalogoHoy")).body);
      }
      case "send": {
        const st = await templateStatus();
        if (st?.status !== "APPROVED") return json({ error: "La plantilla aún no está aprobada", status: st }, 409);
        if (!Array.isArray(body.recipients) || !body.recipients.length) return json({ error: "recipients" }, 400);
        return json(await sendBatch((body.recipients as Recipient[]).slice(0, 200)));
      }
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
