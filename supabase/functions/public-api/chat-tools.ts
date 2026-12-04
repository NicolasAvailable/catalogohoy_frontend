import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// =============================================================================
// Herramientas de chats de la API pública (2026-12-04) — SOLO LECTURA.
//
// Permiten que un agente (p. ej. Claude con el conector MCP) lea la bandeja de
// la tienda: WhatsApp, Instagram, TikTok, Messenger. No existe ninguna
// herramienta para enviar mensajes ni para marcar como leído: leer por la API
// no cambia unread_count ni nada del chat.
//
// Scope: chats:read. El tenant sale del token; toda consulta filtra por él.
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

export async function runChatTool(db: SupabaseClient, tenantId: number, name: string, args: Args): Promise<unknown> {
  if (name === "list_chats") return await listChats(db, tenantId, args);
  if (name === "get_chat_messages") return await getChatMessages(db, tenantId, args);
  return { error: `No existe la herramienta ${name}.` };
}
