import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { uploadToS3 } from "../_shared/s3.ts";

// Despedida de 2026 por WhatsApp (plantilla MARKETING con imagen) a clientes
// con plan pago y a los que dejaron de pagar desde noviembre.
// Auth: x-webhook-secret = Vault `wa_launch_secret`. verify_jwt=false.
//   setup  → { imageUrl } sube la imagen al CDN y crea la plantilla en Meta.
//   status → estado de la plantilla.
//   test   → { phone } solo TEST_PHONES, no registra el envío.
//   send   → { recipients: [{user_id, phone, name, store}] } (máx. 100 por lote).
//            Registra en marketing_sends y no repite teléfono ni usuario.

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

type Recipient = { user_id: number; phone: string; name: string | null; store: string | null };

async function sendBatch(recipients: Recipient[]) {
  const { data, error } = await admin.from("marketing_sends").select("recipient,user_id").eq("campaign", CAMPAIGN);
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
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
