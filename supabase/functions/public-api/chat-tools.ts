import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { pickWhatsappAccount } from "../_shared/inbox-accounts.ts";
import { waDestination } from "../_shared/whatsapp-identity.ts";

// =============================================================================
// Herramientas de chats de la API pública.
//
// Lectura (2026-12-04, scope chats:read): un agente (p. ej. Claude con el
// conector MCP) lee la bandeja de la tienda: WhatsApp, Instagram, TikTok,
// Messenger. Leer no cambia unread_count ni nada del chat.
//
// Envío (2026-12-11, scope chats:write): send_chat_message responde un chat de
// WhatsApp igual que el botón Enviar de la bandeja (wa-send): por el número
// donde llegó el chat, texto libre dentro de la ventana de 24 h, y el mensaje
// queda en chat_messages. Solo con tokens que tengan chats:write (permiso
// aparte). Instagram/TikTok/Messenger todavía no.
//
// El tenant sale del token; toda consulta filtra por él.
// =============================================================================

// deno-lint-ignore no-explicit-any
type Schema = Record<string, any>;
interface ChatTool { name: string; description: string; input_schema: Schema }

export const CHAT_TOOLS: ChatTool[] = [
  {
    name: "list_chats",
    description:
      "Lista las conversaciones de la bandeja de la tienda (WhatsApp, Instagram, TikTok, Messenger), la más reciente primero. " +
      "search busca por nombre, @usuario o teléfono (por dígitos: 0424 125 2048 encuentra +584241252048). Solo lectura: no envía " +
      "mensajes ni marca como leído. Para leer una conversación usa get_chat_messages con el id.",
    input_schema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Nombre, @usuario o teléfono del contacto" },
        channel: { type: "string", enum: ["whatsapp", "instagram", "tiktok", "messenger"], description: "Filtrar por canal" },
        unread_only: { type: "boolean", description: "Solo chats con mensajes sin leer" },
        limit: { type: "integer", description: "Máx. resultados (1-100, default 30)" },
        offset: { type: "integer", description: "Para paginar (default 0)" },
      },
    },
  },
  {
    name: "get_chat_messages",
    description:
      "Lee los mensajes de UNA conversación (por chat_id de list_chats, o por phone si no tienes el id). Devuelve los últimos " +
      "`limit` mensajes en orden cronológico (del más viejo al más nuevo): from 'customer' = el cliente, 'store' = la tienda/equipo. " +
      "Incluye tipo (text, image, audio…), media_url, la transcripción de audios y los susurros internos del equipo (internal=true, " +
      "el cliente no los ve). Para ver mensajes más viejos pasa before_id = el id del primer mensaje recibido. Solo lectura.",
    input_schema: {
      type: "object",
      properties: {
        chat_id: { type: "integer", description: "id del chat (de list_chats)" },
        phone: { type: "string", description: "Teléfono del contacto, si no tienes chat_id (busca el chat de WhatsApp por dígitos)" },
        limit: { type: "integer", description: "Cuántos mensajes (1-300, default 100)" },
        before_id: { type: "integer", description: "Solo mensajes anteriores a este id (para paginar hacia atrás)" },
        since: { type: "string", description: "Solo mensajes desde esta fecha/hora ISO (ej. 2026-12-04 o 2026-12-04T08:00:00-04:00)" },
        include_internal: { type: "boolean", description: "Incluir susurros/notas internas del equipo (default true)" },
      },
    },
  },
];

export const CHAT_WRITE_TOOLS: ChatTool[] = [
  {
    name: "send_chat_message",
    description:
      "Envía un mensaje de texto al cliente en UNA conversación de WhatsApp de la bandeja (chat_id de list_chats), " +
      "igual que el botón Enviar: sale por el número de la tienda donde llegó el chat y queda guardado en la conversación. " +
      "Es un mensaje REAL al cliente y no se puede deshacer: envíalo solo si el usuario aprobó ese texto exacto para ese chat. " +
      "WhatsApp solo acepta texto libre dentro de las 24 h desde el último mensaje del cliente; fuera de esa ventana falla. " +
      "reply_to_message_id (opcional) cita un mensaje del chat. Por ahora solo WhatsApp.",
    input_schema: {
      type: "object",
      properties: {
        chat_id: { type: "integer", description: "id del chat (de list_chats)" },
        text: { type: "string", description: "Texto del mensaje (máx. 4096 caracteres)" },
        reply_to_message_id: { type: "integer", description: "id de un mensaje del mismo chat para citarlo (opcional)" },
      },
      required: ["chat_id", "text"],
    },
  },
];

const WHATSAPP_API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const MAX_TEXT = 4096;

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");
const clampInt = (v: unknown, min: number, max: number, def: number) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) && v !== undefined && v !== null && v !== "" ? Math.min(max, Math.max(min, n)) : def;
};
/** Valor seguro para un filtro PostgREST dentro de or(): va entre comillas, así que solo se quitan comillas, barras y comodines. */
const orSafe = (s: string) => s.replace(/["\\*%]/g, " ").trim();

// deno-lint-ignore no-explicit-any
function chatSummary(r: Record<string, any>) {
  return {
    id: r.id,
    channel: r.channel ?? "whatsapp",
    name: r.customer_name ?? null,
    phone: r.customer_phone ? `+${digits(r.customer_phone)}` : null,
    username: r.customer_username ?? null,
    last_message: r.last_message ?? null,
    last_message_at: r.last_message_at ?? null,
    last_message_from: r.last_message_is_mine == null ? null : r.last_message_is_mine ? "store" : "customer",
    unread_count: r.unread_count ?? 0,
    pipeline_status: r.pipeline_status ?? null,
    assigned_to_user_id: r.assigned_to_user_id ?? null,
    tags: Array.isArray(r.tags) ? r.tags : [],
    order_id: r.order_id ?? null,
    created_at: r.created_at ?? null,
  };
}

// deno-lint-ignore no-explicit-any
type Args = Record<string, any>;

async function listChats(db: SupabaseClient, tenantId: number, a: Args) {
  const limit = clampInt(a.limit, 1, 100, 30);
  const offset = clampInt(a.offset, 0, 100_000, 0);
  let q = db.from("chats").select("*", { count: "exact" }).eq("tenant_id", tenantId);
  if (a.channel) q = q.eq("channel", String(a.channel));
  if (a.unread_only === true) q = q.gt("unread_count", 0);
  const term = orSafe(String(a.search ?? ""));
  if (term) {
    // Valores entre comillas para que puntos o espacios del nombre queden literales.
    const parts = [`customer_name.ilike."%${term}%"`, `customer_username.ilike."%${term.replace(/^@/, "")}%"`];
    const d = digits(term);
    // Teléfonos: se guardan como dígitos (584241252048). "0424…" local → probar sin el 0 inicial.
    if (d.length >= 4) {
      parts.push(`customer_phone.ilike.*${d}*`);
      if (d.startsWith("0") && d.length >= 7) parts.push(`customer_phone.ilike.*${d.slice(1)}*`);
    }
    q = q.or(parts.join(","));
  }
  const { data, error, count } = await q
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .range(offset, offset + limit - 1);
  if (error) return { error: `No pude leer los chats: ${error.message}` };
  return { total: count ?? data?.length ?? 0, offset, limit, chats: (data ?? []).map(chatSummary) };
}

async function getChatMessages(db: SupabaseClient, tenantId: number, a: Args) {
  // deno-lint-ignore no-explicit-any
  let chat: Record<string, any> | null = null;
  if (a.chat_id !== undefined && a.chat_id !== null && a.chat_id !== "") {
    const { data, error } = await db.from("chats").select("*").eq("tenant_id", tenantId).eq("id", Number(a.chat_id)).maybeSingle();
    if (error) return { error: `No pude leer el chat: ${error.message}` };
    chat = data;
  } else if (digits(a.phone).length >= 7) {
    let d = digits(a.phone);
    if (d.startsWith("0")) d = d.slice(1);
    const { data, error } = await db.from("chats").select("*").eq("tenant_id", tenantId)
      .ilike("customer_phone", `%${d}`).order("last_message_at", { ascending: false, nullsFirst: false }).limit(5);
    if (error) return { error: `No pude leer el chat: ${error.message}` };
    chat = (data ?? []).find((r) => (r.channel ?? "whatsapp") === "whatsapp") ?? data?.[0] ?? null;
  } else {
    return { error: "Indica chat_id (de list_chats) o phone." };
  }
  if (!chat) return { error: "No encontré ese chat en esta tienda." };

  const limit = clampInt(a.limit, 1, 300, 100);
  let q = db.from("chat_messages").select("*").eq("chat_id", chat.id);
  if (a.before_id) q = q.lt("id", Number(a.before_id));
  if (a.since) {
    const t = new Date(String(a.since));
    if (Number.isNaN(t.getTime())) return { error: "since no es una fecha válida (usa ISO, ej. 2026-12-04T08:00:00-04:00)." };
    q = q.gte("created_at", t.toISOString());
  }
  if (a.include_internal === false) q = q.eq("is_internal", false);
  // Los últimos N (desc) y luego se devuelven en orden cronológico.
  const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(limit + 1);
  if (error) return { error: `No pude leer los mensajes: ${error.message}` };
  const rows = data ?? [];
  const hasMore = rows.length > limit;
  const msgs = rows.slice(0, limit).reverse().map((m) => ({
    id: m.id,
    at: m.created_at,
    from: m.is_mine ? "store" : "customer",
    type: m.message_type ?? "text",
    text: m.content ?? "",
    ...(m.media_url ? { media_url: m.media_url } : {}),
    ...(m.transcript ? { transcript: m.transcript } : {}),
    ...(m.is_internal ? { internal: true } : {}),
    ...(m.reply_to_message_id ? { reply_to_id: m.reply_to_message_id } : {}),
    ...(m.is_mine && m.delivery_status ? { delivery_status: m.delivery_status } : {}),
    ...(m.delivery_error ? { delivery_error: m.delivery_error } : {}),
  }));
  return {
    chat: chatSummary(chat),
    internal_notes: Array.isArray(chat.internal_notes) ? chat.internal_notes : [],
    messages: msgs,
    has_more: hasMore,
    ...(hasMore && msgs.length ? { next_before_id: msgs[0].id } : {}),
  };
}

async function sendChatMessage(db: SupabaseClient, tenantId: number, a: Args) {
  const chatId = Number(a.chat_id);
  const text = String(a.text ?? "").trim();
  if (!Number.isInteger(chatId) || chatId <= 0) return { error: "Indica chat_id (de list_chats)." };
  if (!text) return { error: "El texto está vacío." };
  if (text.length > MAX_TEXT) return { error: `El texto pasa de ${MAX_TEXT} caracteres.` };

  const { data: chat, error } = await db.from("chats")
    .select("id, tenant_id, channel, channel_account_id, customer_phone, external_user_id, customer_name")
    .eq("tenant_id", tenantId).eq("id", chatId).maybeSingle();
  if (error) return { error: `No pude leer el chat: ${error.message}` };
  if (!chat) return { error: "No encontré ese chat en esta tienda." };
  const channel = chat.channel ?? "whatsapp";
  if (channel !== "whatsapp") return { error: `Por ahora solo se puede enviar por WhatsApp (este chat es de ${channel}).` };
  const destination = waDestination(chat.customer_phone, chat.external_user_id);
  if (!destination) return { error: "El chat no tiene un destinatario de WhatsApp válido." };

  const account = await pickWhatsappAccount<{ phone_number_id: string; access_token: string }>(
    db, tenantId, chat.channel_account_id,
  );
  if (!account?.phone_number_id || !account?.access_token) {
    return { error: "La tienda no tiene un número de WhatsApp conectado." };
  }

  // Cita: solo mensajes del mismo chat.
  let replyToId: number | null = null;
  let contextWamid: string | null = null;
  if (a.reply_to_message_id !== undefined && a.reply_to_message_id !== null && a.reply_to_message_id !== "") {
    const { data: quoted } = await db.from("chat_messages").select("id, wa_message_id")
      .eq("chat_id", chatId).eq("id", Number(a.reply_to_message_id)).maybeSingle();
    if (!quoted) return { error: "El mensaje a citar no es de este chat." };
    replyToId = quoted.id;
    contextWamid = quoted.wa_message_id ?? null;
  }

  const res = await fetch(`https://graph.facebook.com/${WHATSAPP_API_VERSION}/${account.phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${account.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      ...destination,
      ...(contextWamid ? { context: { message_id: contextWamid } } : {}),
      type: "text",
      text: { body: text },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  // deno-lint-ignore no-explicit-any
  const result: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = result?.error?.code;
    console.error("[public-api] send_chat_message Meta error", res.status, JSON.stringify(result).slice(0, 500));
    if (code === 131047) {
      return { error: "WhatsApp no deja enviar texto libre: pasaron más de 24 h desde el último mensaje del cliente." };
    }
    return { error: `WhatsApp rechazó el mensaje: ${result?.error?.message ?? `HTTP ${res.status}`}` };
  }
  const wamid: string | null = result?.messages?.[0]?.id ?? null;

  const now = new Date().toISOString();
  const { data: inserted, error: insErr } = await db.from("chat_messages").insert({
    chat_id: chatId,
    content: text,
    is_mine: true,
    message_type: "text",
    wa_message_id: wamid,
    reply_to_message_id: replyToId,
    delivery_status: "sent",
  }).select("id, created_at").single();
  await db.from("chats").update({ last_message: text, last_message_at: now, last_message_is_mine: true }).eq("id", chatId);
  if (insErr) console.error("[public-api] send_chat_message insert", insErr.message);

  return {
    sent: true,
    chat_id: chatId,
    to: chat.customer_name ?? (chat.customer_phone ? `+${digits(chat.customer_phone)}` : null),
    message_id: inserted?.id ?? null,
    at: inserted?.created_at ?? now,
    ...(insErr ? { warning: "Se envió, pero no pude guardarlo en la conversación." } : {}),
  };
}

export async function runChatTool(db: SupabaseClient, tenantId: number, name: string, args: Args): Promise<unknown> {
  if (name === "list_chats") return await listChats(db, tenantId, args);
  if (name === "get_chat_messages") return await getChatMessages(db, tenantId, args);
  if (name === "send_chat_message") return await sendChatMessage(db, tenantId, args);
  return { error: `No existe la herramienta ${name}.` };
}
