import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { pickSocialAccount } from "../_shared/inbox-accounts.ts";

// =============================================================================
// tiktok-send — respuesta del agente por TikTok (CRM → cliente), espejo de
// ig-send. Envía por la TikTok Business Messaging API (v1.3):
//   • Texto:  POST /business/message/send/  (message_type TEXT)
//   • Imagen: POST /business/message/media/upload/ (multipart) → media_id
//             → POST /business/message/send/ (message_type IMAGE)
//   • Modo DEMO: token con prefijo "DEMO-" → inserta directo (catálogo demo).
// Auth: header `Access-Token` (token del tt_user, se renueva a diario con
// tiktok-refresh-tokens). business_id = social_accounts.external_account_id
// (open_id). recipient = chats.external_user_id (conversation_id).
// El webhook recibe el eco (im_send_msg) casi al instante y deduplica por
// wa_message_id; acá hacemos lo mismo para no duplicar si el eco llega antes.
// Habilitado 2026-12-01 tras la aprobación de la cuenta business.
// Varias cuentas (2026-12-07): responde por chats.channel_account_id (o la
// cuenta principal, la activa más antigua).
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const TT_API = "https://business-api.tiktok.com/open_api/v1.3";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

type Payload = { chatId: number; text?: string; mediaUrl?: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method Not Allowed" }, 405);
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  let body: Payload;
  try {
    body = (await req.json()) as Payload;
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON" }, 400);
  }

  const chatId = Number(body.chatId);
  const text = (body.text ?? "").trim();
  const mediaUrl = (body.mediaUrl ?? "").trim();
  if (!chatId || (!text && !mediaUrl)) {
    return jsonResponse({ success: false, error: "Missing chatId or content" }, 400);
  }

  // 1) Autorización vía RLS: el agente solo puede leer chats de su tenant.
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: chat, error: chatErr } = await userClient
    .from("chats")
    .select("id, tenant_id, channel, external_user_id, channel_account_id")
    .eq("id", chatId)
    .maybeSingle();
  if (chatErr) {
    return jsonResponse({ success: false, error: "chat lookup failed" }, 500);
  }
  if (!chat) {
    return jsonResponse({ success: false, error: "Chat not found or forbidden" }, 403);
  }
  if (chat.channel !== "tiktok" || !chat.external_user_id) {
    return jsonResponse({ success: false, error: "El chat no es de TikTok" }, 400);
  }

  // 2) Token de la cuenta del chat (service role — RLS oculta los tokens).
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const account = await pickSocialAccount<{
    access_token: string | null;
    external_account_id: string | null;
  }>(
    admin,
    chat.tenant_id,
    "tiktok",
    chat.channel_account_id,
    "access_token, external_account_id",
  );
  const token = account?.access_token;
  if (!token) {
    return jsonResponse(
      { success: false, error: "El comerciante no tiene TikTok conectado" },
      409,
    );
  }

  // 2b) Modo DEMO: token con prefijo "DEMO-" → insertar directo.
  if (token.startsWith("DEMO-")) {
    const persistContent = text || "📷 Imagen";
    const { data: inserted, error: insErr } = await admin
      .from("chat_messages")
      .insert({
        chat_id: chatId,
        content: persistContent,
        is_mine: true,
        message_type: mediaUrl ? "image" : "text",
        media_url: mediaUrl || null,
        delivery_status: "sent",
      })
      .select()
      .single();
    if (insErr) {
      return jsonResponse({ success: false, error: insErr.message }, 500);
    }
    await admin
      .from("chats")
      .update({
        last_message: persistContent,
        last_message_at: new Date().toISOString(),
        last_message_is_mine: true,
      })
      .eq("id", chatId);
    return jsonResponse({ success: true, messageId: null, message: inserted });
  }

  // 3) Envío real por TikTok Business Messaging API.
  const businessId = String(account?.external_account_id ?? "");
  if (!businessId) {
    return jsonResponse(
      { success: false, error: "La cuenta de TikTok no tiene business_id" },
      409,
    );
  }

  let messageId: string | null = null;
  try {
    let payload: Record<string, unknown>;
    if (mediaUrl) {
      const media = await uploadImage(token, businessId, mediaUrl);
      if ("error" in media) {
        return jsonResponse({ success: false, error: media.error }, 502);
      }
      payload = { message_type: "IMAGE", image: { media_id: media.mediaId } };
    } else {
      payload = { message_type: "TEXT", text: { body: text } };
    }

    const res = await fetch(`${TT_API}/business/message/send/`, {
      method: "POST",
      headers: { "Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({
        business_id: businessId,
        recipient_type: "CONVERSATION",
        recipient: chat.external_user_id,
        ...payload,
      }),
    });
    const result = await res.json().catch(() => null);
    if (!res.ok || result?.code !== 0) {
      console.error("TikTok send error:", res.status, JSON.stringify(result));
      return jsonResponse(
        { success: false, error: friendlyError(result?.message) },
        502,
      );
    }
    messageId = result?.data?.message?.message_id ?? null;
  } catch (err) {
    console.error("tiktok-send fetch error:", err);
    return jsonResponse({ success: false, error: String(err) }, 500);
  }

  // 4) Persistir + preview (mismo contrato que ig-send / wa-send).
  const persistContent = text || "📷 Imagen";
  const row = {
    chat_id: chatId,
    content: persistContent,
    is_mine: true,
    message_type: mediaUrl ? "image" : "text",
    media_url: mediaUrl || null,
    wa_message_id: messageId,
    delivery_status: "sent",
  };

  // Si el eco del webhook ya guardó el mensaje, completamos esa fila (la del
  // eco no trae la URL de la imagen) en vez de insertar otra.
  let saved: Record<string, unknown> | null = null;
  if (messageId) {
    const { data: echoed } = await admin
      .from("chat_messages")
      .update({ content: persistContent, message_type: row.message_type, media_url: row.media_url })
      .eq("chat_id", chatId)
      .eq("wa_message_id", messageId)
      .select();
    saved = echoed?.[0] ?? null;
  }
  if (!saved) {
    const { data: inserted, error: insErr } = await admin
      .from("chat_messages")
      .insert(row)
      .select()
      .single();
    if (insErr) {
      console.error("chat_messages insert error:", insErr.message);
      return jsonResponse(
        { success: true, messageId, persisted: false, error: insErr.message },
        200,
      );
    }
    saved = inserted;
    // Carrera con el eco (ambos insertaron a la vez): dejar solo nuestra fila.
    if (messageId) {
      await admin
        .from("chat_messages")
        .delete()
        .eq("chat_id", chatId)
        .eq("wa_message_id", messageId)
        .neq("id", inserted.id);
    }
  }

  await admin
    .from("chats")
    .update({
      last_message: persistContent,
      last_message_at: new Date().toISOString(),
      last_message_is_mine: true,
    })
    .eq("id", chatId);

  return jsonResponse({ success: true, messageId, message: saved });
});

/** Baja la imagen y la sube a TikTok → media_id para el mensaje IMAGE. */
async function uploadImage(
  token: string,
  businessId: string,
  url: string,
): Promise<{ mediaId: string } | { error: string }> {
  const img = await fetch(url);
  if (!img.ok) return { error: "No se pudo leer la imagen a enviar" };
  const blob = await img.blob();
  const ext = (blob.type.split("/")[1] ?? "jpg").split(";")[0];
  const form = new FormData();
  form.append("business_id", businessId);
  form.append("media_type", "IMAGE");
  form.append("file", blob, `image.${ext}`);
  const res = await fetch(`${TT_API}/business/message/media/upload/`, {
    method: "POST",
    headers: { "Access-Token": token },
    body: form,
  });
  const result = await res.json().catch(() => null);
  const mediaId = result?.data?.media_id;
  if (!res.ok || result?.code !== 0 || !mediaId) {
    console.error("TikTok media upload error:", res.status, JSON.stringify(result));
    return { error: friendlyError(result?.message, "No se pudo subir la imagen a TikTok") };
  }
  return { mediaId: String(mediaId) };
}

/** Error de TikTok → texto entendible para el agente en la bandeja. */
function friendlyError(raw: unknown, fallback = "No se pudo enviar el mensaje por TikTok"): string {
  const msg = String(raw ?? "").trim();
  if (!msg) return fallback;
  const low = msg.toLowerCase();
  if (low.includes("48") || low.includes("window")) {
    return `TikTok rechazó el envío: ${msg}. En TikTok solo puedes responder dentro de las 48 h desde el último mensaje del cliente (máx. 10 mensajes).`;
  }
  if (low.includes("token") || low.includes("auth")) {
    return `TikTok rechazó el token (${msg}). Reconecta TikTok desde Conectar canales.`;
  }
  return `TikTok: ${msg}`;
}
