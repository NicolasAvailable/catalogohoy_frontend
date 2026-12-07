import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
// =============================================================================
// tiktok-webhook — webhook de TikTok Business Messaging para el CRM omnicanal.
// Espejo de ig-webhook. Rutea por el business/open_id de la cuenta conectada →
// social_accounts (channel='tiktok') → tenant, y guarda en la MISMA bandeja con
// channel='tiktok' + external_user_id = conversation_id (clave de respuesta).
//
// Modelo del mensaje entrante (SDK oficial), TikTok Business Messaging:
//   { sender, recipient, conversation_id, message_id, timestamp(ms),
//     message_type, text:{body}, image, video, sticker,
//     from_user:{role:BUSINESS_ACCOUNT|PERSONAL_ACCOUNT, id, display_name,
//                profile_image}, to_user:{...} }
//   is_mine (echo) = from_user.role === 'BUSINESS_ACCOUNT'.
//
// ⚠️ VERIFICAR con el PRIMER payload real (se loguea crudo, siempre):
//   - El ENVOLTORIO exacto del webhook (event/data/array) — el extractor de
//     abajo es defensivo pero hay que confirmar dónde vienen los campos.
//   - La FIRMA del webhook (header + esquema) — hoy permisivo (acepta y loguea),
//     endurecer antes del lanzamiento.
//   - Cómo bajar la media entrante (media_id → /business/message/media/download/).
//
// Tras guardar un mensaje del CLIENTE avisa a inbox-agent ({action:"inbound"})
// para que el agente IA de la bandeja responda (fire-and-forget).
//
// Deploy con verify_jwt=false (TikTok no manda JWT). Siempre responde 200 (o
// TikTok reintenta hasta 72h con backoff).
// =============================================================================
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const VERIFY_TOKEN = Deno.env.get("TIKTOK_WEBHOOK_VERIFY_TOKEN") ?? "catalogohoy-tiktok";
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
/** Cuenta de TikTok conectada (por business/open_id) → tenant + token. */ async function accountForBusinessId(businessId) {
  const { data } = await admin.from("social_accounts").select("tenant_id, access_token").eq("channel", "tiktok").eq("external_account_id", businessId).eq("status", "active").maybeSingle();
  if (!data) return null;
  return {
    tenantId: data.tenant_id,
    token: data.access_token ?? null
  };
}
/** Find-or-create del chat de TikTok: match por (tenant, channel, conversation_id). */ async function findOrCreateChat(tenantId, conversationId, customerOpenId, displayName) {
  const { data: existing } = await admin.from("chats").select("id").eq("tenant_id", tenantId).eq("channel", "tiktok").eq("external_user_id", conversationId).maybeSingle();
  if (existing) return {
    id: existing.id
  };
  const { data: created } = await admin.from("chats").insert({
    tenant_id: tenantId,
    channel: "tiktok",
    external_user_id: conversationId,
    customer_username: customerOpenId,
    customer_name: (displayName ?? "").trim() || "TikTok"
  }).select("id").single();
  return created ? {
    id: created.id
  } : null;
}
async function messageExists(msgId) {
  const { data } = await admin.from("chat_messages").select("id").eq("wa_message_id", msgId).limit(1);
  return (data ?? []).length > 0;
}
/** Avisa al agente IA de la bandeja (inbox-agent) que entró un DM del cliente.
 *  Fire-and-forget: inbox-agent responde 202 y decide (tienda, interruptor,
 *  equipo escribiendo). Nunca bloquea ni rompe el webhook. */ function notifyInboxAgent(chatId) {
  try {
    EdgeRuntime.waitUntil(fetch(`${SUPABASE_URL}/functions/v1/inbox-agent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`
      },
      body: JSON.stringify({ action: "inbound", chatId })
    }).then(() => {}, (e) => console.error("[tiktok-webhook] inbox-agent", e)));
  } catch (e) {
    console.error("[tiktok-webhook] inbox-agent", e);
  }
}
/** Descarga media (URL directa) y la re-hospeda en Storage. */ async function downloadAndStore(url, tenantId) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mime = res.headers.get("content-type") ?? "application/octet-stream";
    const ext = (mime.split("/")[1] ?? "bin").split(";")[0];
    const path = `chat-media/${tenantId}/tt-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const { error } = await admin.storage.from("catalogohoy").upload(path, bytes, {
      contentType: mime,
      upsert: true
    });
    if (error) return null;
    return admin.storage.from("catalogohoy").getPublicUrl(path).data.publicUrl;
  } catch  {
    return null;
  }
}
/** message_type de TikTok → { message_type interno, placeholder }. */ function describeType(t) {
  switch((t ?? "").toUpperCase()){
    case "TEXT":
      return {
        messageType: "text",
        label: ""
      };
    case "IMAGE":
      return {
        messageType: "image",
        label: "📷 Imagen"
      };
    case "VIDEO":
      return {
        messageType: "video",
        label: "🎥 Video"
      };
    case "STICKER":
      return {
        messageType: "image",
        label: "🧡 Sticker"
      };
    case "EMOJI":
      return {
        messageType: "text",
        label: ""
      };
    case "SHARE_POST":
      return {
        messageType: "image",
        label: "🔗 Publicación compartida"
      };
    default:
      return {
        messageType: "text",
        label: ""
      };
  }
}
/**
 * Extrae los eventos de mensaje del envoltorio (defensivo — el shape exacto se
 * confirma con el primer payload real). Busca objetos con `conversation_id` en
 * las ubicaciones más probables.
 */ function extractMessages(body) {
  // Envoltorio real (confirmado 2026-08-06): { event, user_openid, content:"<json string>" }.
  // Solo procesamos eventos de mensaje; el resto (im_mark_read_msg, etc.) se ignora.
  const out = [];
  if (!body) return out;
  const events = Array.isArray(body) ? body : [body];
  for (const ev of events){
    if (!ev || typeof ev !== "object") continue;
    const type = String(ev.event ?? "");
    if (type && type !== "im_receive_msg" && type !== "im_send_msg") continue;
    let msg = ev.content;
    if (typeof msg === "string") {
      try { msg = JSON.parse(msg); } catch { msg = null; }
    }
    if (msg && typeof msg === "object" && msg.conversation_id) {
      // El business open_id viene en el envoltorio (user_openid).
      if (ev.user_openid && !msg.business_id) msg.business_id = ev.user_openid;
      out.push(msg);
    }
  }
  return out;
}
async function processMessage(m) {
  const conversationId = String(m.conversation_id ?? "");
  const msgId = String(m.message_id ?? "");
  if (!conversationId) return;
  const from = m.from_user ?? {};
  const to = m.to_user ?? {};
  const isEcho = String(from.role ?? "").toUpperCase() === "BUSINESS_ACCOUNT";
  // El business es el participante con rol BUSINESS_ACCOUNT.
  const businessId = String((isEcho ? from.id : to.id) ?? m.business_id ?? "");
  const customer = isEcho ? to : from;
  const customerOpenId = String(customer.id ?? "");
  // from_user/to_user solo traen id+role; el @username legible viene en m.from/m.to.
  const customerUsername = String((isEcho ? m.to : m.from) ?? "").trim();
  if (!businessId) return;
  const account = await accountForBusinessId(businessId);
  if (!account) return;
  if (msgId && await messageExists(msgId)) return; // dedupe
  const { messageType, label } = describeType(m.type ?? m.message_type ?? "TEXT");
  let text = String(m.text?.body ?? m.emoji?.emoji ?? "").trim();
  let mediaUrl = null;
  let finalType = "text";
  // Media directa por URL si viene; si solo hay media_id, placeholder (bajar
  // vía /media/download/ es un TODO — necesita token + endpoint).
  const directUrl = m.image?.url ?? m.video?.url ?? m.sticker?.url ?? "";
  if (directUrl) {
    mediaUrl = await downloadAndStore(directUrl, account.tenantId);
    if (mediaUrl) finalType = messageType;
  }
  if (!text) text = label || "📎 Adjunto";
  const chat = await findOrCreateChat(account.tenantId, conversationId, customerUsername || customerOpenId || null, customerUsername || customer.display_name || null);
  if (!chat) return;
  const ts = m.timestamp ? new Date(Number(m.timestamp)).toISOString() : null;
  const { data: inserted } = await admin.from("chat_messages").insert({
    chat_id: chat.id,
    content: text,
    is_mine: isEcho,
    message_type: finalType,
    media_url: mediaUrl,
    wa_message_id: msgId || null,
    ...isEcho ? {
      delivery_status: "sent"
    } : {},
    ...ts ? {
      created_at: ts
    } : {}
  }).select("id").single();
  // TikTok a veces entrega el mismo evento dos veces a la vez y ambas pasan el
  // dedupe de arriba. Se queda la fila más antigua (id menor) y se borran las
  // demás; si la nuestra no es la que queda, esta invocación no sigue.
  // Solo mensajes del cliente: los ecos los deduplica quien envía (tiktok-send /
  // inbox-agent se quedan con SU fila) y dos reglas distintas borrarían ambas.
  if (!isEcho && msgId && inserted) {
    const { data: same } = await admin.from("chat_messages").select("id").eq("chat_id", chat.id).eq("wa_message_id", msgId).order("id").limit(1);
    const keepId = same?.[0]?.id;
    if (keepId) {
      await admin.from("chat_messages").delete().eq("chat_id", chat.id).eq("wa_message_id", msgId).neq("id", keepId);
      if (keepId !== inserted.id) return;
    }
  }
  await admin.from("chats").update({
    last_message: text,
    last_message_at: ts ?? new Date().toISOString(),
    last_message_is_mine: isEcho
  }).eq("id", chat.id);
  if (!isEcho) notifyInboxAgent(chat.id);
}
Deno.serve(async (req)=>{
  const url = new URL(req.url);
  // 1) Handshake de verificación (GET): eco del challenge (varias variantes).
  if (req.method === "GET") {
    const token = url.searchParams.get("verify_token") ?? url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("challenge") ?? url.searchParams.get("hub.challenge") ?? url.searchParams.get("echostr");
    if (challenge && (!token || token === VERIFY_TOKEN)) {
      return new Response(challenge, {
        status: 200
      });
    }
    return new Response("ok", {
      status: 200
    });
  }
  // 2) Eventos (POST): SIEMPRE 200 (TikTok reintenta 72h si no).
  if (req.method === "POST") {
    const raw = await req.text();
    // ⚠️ Se loguea SIEMPRE el payload crudo para confirmar el envoltorio real.
    console.log("[tiktok-webhook] evento", raw.slice(0, 6000), JSON.stringify(Object.fromEntries([
      ...req.headers
    ].filter(([k])=>k.startsWith("x-") || k === "content-type"))));
    // TEMP verify: payload crudo + headers a _debug_logs para confirmar el shape. BORRAR tras verificar.
    try {
      const hdrs = Object.fromEntries([...req.headers].filter(([k]) => k.startsWith("x-") || k === "content-type" || k === "user-agent"));
      await admin.from("_debug_logs").insert({ fn_name: "tiktok-webhook", message: `HDRS=${JSON.stringify(hdrs)} BODY=${raw.slice(0, 5000)}` });
    } catch { /* noop */ }
    // TODO ⚠️ VERIFICAR firma del webhook y endurecer (hoy acepta todo).
    try {
      const body = JSON.parse(raw);
      for (const m of extractMessages(body)){
        try {
          await processMessage(m);
        } catch (err) {
          console.error("[tiktok-webhook] processMessage error", err);
        }
      }
    } catch (err) {
      console.error("[tiktok-webhook] parse error", err);
    }
    return new Response(JSON.stringify({
      ok: true
    }), {
      status: 200,
      headers: {
        "Content-Type": "application/json"
      }
    });
  }
  return new Response("Method Not Allowed", {
    status: 405
  });
});
