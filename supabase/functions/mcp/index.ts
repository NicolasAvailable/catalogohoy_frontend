import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { pickSocialAccount, pickWhatsappAccount } from "../_shared/inbox-accounts.ts";
import { waDestination } from "../_shared/whatsapp-identity.ts";

// =============================================================================
// mcp — Servidor MCP de CatalogoHoy (Model Context Protocol sobre HTTP).
//
// Permite a un agente (Otto en Slack, Claude) gestionar UNA tienda:
//   • Productos: list / get / create / update / delete + list_categories
//   • CRM: list_conversations / get_conversation / send_message (envío REAL) /
//          mark_conversation_read / add_internal_note
//
// Otto (OpenClaw, Slack #soporte) usa este servidor con la key `otto-crm`
// (tabla mcp_api_keys, tenant 6). No confundir con `public-api` (/mcp de la API
// pública con tokens `cht_`), que es el conector de claude.ai.
//
// Auth: header `Authorization: Bearer <token>`. El token se hashea (sha256) y se
// busca en public.mcp_api_keys → { tenant_id, auth_user_id }. Un token = una
// tienda. Todas las ops corren con service-role y se scopean explícitamente a ese
// tenant_id (RLS no aplica al service-role, el scoping es responsabilidad de esta fn).
//
// Envío CRM (send_message): valida que el chat sea del tenant del token y envía
// de verdad por el canal del chat — WhatsApp, Instagram, TikTok y Messenger
// (misma lógica que wa-send / ig-send / tiktok-send / fb-send). Si el canal
// rechaza el envío, devuelve el error al agente y NO guarda el mensaje.
//
// 2026-12-14 (v0.3.0): responde por la cuenta por donde llegó el chat
// (`chats.channel_account_id`, con `pickWhatsappAccount` / `pickSocialAccount`).
// Antes buscaba "la" cuenta activa con `.maybeSingle()`, que falla en cuanto la
// tienda tiene dos números de WhatsApp activos (tenant 6 desde el 2026-12-09:
// soporte + Customer Success) → todo envío de WhatsApp de Otto devolvía "La
// tienda no tiene un número de WhatsApp conectado" (CAT-229 / CAT-247). También
// acepta destinatarios sin teléfono (BSUID, igual que wa-send) y
// `reply_to_message_id` para citar.
//
// Deploy con verify_jwt=false (auth propia por token).
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const SERVER_INFO = { name: "catalogohoy", version: "0.3.0" };
const PROTOCOL_VERSION = "2025-06-18";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, mcp-protocol-version",
};

// ── util ─────────────────────────────────────────────────────────────────────
async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const httpJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors },
  });
const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
const rpcError = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});
// Resultado de una tool: texto (JSON serializado) para el modelo.
const toolText = (data: unknown) => ({
  content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});
const toolError = (msg: string) => ({ content: [{ type: "text", text: msg }], isError: true });

interface Ctx { tenantId: number; authUserId: string; }

// ── tools: definiciones (schema) ─────────────────────────────────────────────
const TOOLS = [
  {
    name: "list_products",
    description: "Lista productos de la tienda. Filtros opcionales por texto (nombre/desc/sku) y categoría, con paginación.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Busca en nombre, descripción y SKU" },
        category_id: { type: "number", description: "Filtra por id de categoría" },
        limit: { type: "number", description: "Máximo de resultados (default 50)" },
        offset: { type: "number", description: "Desplazamiento para paginar" },
      },
    },
  },
  {
    name: "get_product",
    description: "Obtiene un producto completo por id o por SKU (incluye tallas, variantes y adicionales).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "number" }, sku: { type: "string" } },
    },
  },
  {
    name: "create_product",
    description: "Crea un producto en la tienda. 'name' y 'price' recomendados. Fotos = array de URLs. sizes/variants/addons/wholesale_tiers son opcionales.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        price: { type: "number" },
        description: { type: "string" },
        photos: { type: "array", items: { type: "string" } },
        sku: { type: "string" },
        stock: { type: "number" },
        price_promotional: { type: "number" },
        production_cost: { type: "number" },
        category_ids: { type: "array", items: { type: "number" } },
        sizes: { type: "array", description: "[{name, stock?, sku?}]", items: { type: "object" } },
        variants: { type: "array", description: "[{name, price?, originalPrice?, sku?, photos?[], sizes?[]}]", items: { type: "object" } },
        addons: { type: "array", description: "[{name, price?, photo?, isDefault?}]", items: { type: "object" } },
        wholesale_tiers: { type: "array", description: "[{title, price}]", items: { type: "object" } },
        is_hidden: { type: "boolean" },
        is_sold_out: { type: "boolean" },
      },
      required: ["name"],
    },
  },
  {
    name: "update_product",
    description: "Actualiza campos de un producto (parcial). Solo se cambian los campos enviados. Si mandás category_ids se reemplazan las categorías.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "number" },
        name: { type: "string" },
        price: { type: "number" },
        description: { type: "string" },
        photos: { type: "array", items: { type: "string" } },
        sku: { type: "string" },
        stock: { type: "number" },
        price_promotional: { type: "number" },
        production_cost: { type: "number" },
        category_ids: { type: "array", items: { type: "number" } },
        sizes: { type: "array", items: { type: "object" } },
        variants: { type: "array", items: { type: "object" } },
        addons: { type: "array", items: { type: "object" } },
        wholesale_tiers: { type: "array", items: { type: "object" } },
        is_hidden: { type: "boolean" },
        is_sold_out: { type: "boolean" },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_product",
    description: "Elimina un producto por id (o varios con 'ids'). Acción destructiva e irreversible.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "number" }, ids: { type: "array", items: { type: "number" } } },
    },
  },
  {
    name: "list_categories",
    description: "Lista las categorías de la tienda (id, nombre, visible).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_conversations",
    description:
      "Lista conversaciones del CRM (chats). Filtros: canal, solo no leídas, búsqueda por nombre o teléfono del cliente " +
      "(por dígitos: 0424 125 2048 encuentra +584241252048). channel_account_id = número/cuenta por donde llegó el chat.",
    inputSchema: {
      type: "object",
      properties: {
        channel: { type: "string", description: "whatsapp | instagram | telegram | tiktok | messenger" },
        only_unread: { type: "boolean" },
        search: { type: "string", description: "Nombre o teléfono del cliente" },
        limit: { type: "number", description: "default 30" },
      },
    },
  },
  {
    name: "get_conversation",
    description: "Devuelve una conversación con todos sus mensajes ordenados. is_mine=true es del negocio; is_internal=true es nota interna (no se envió al cliente).",
    inputSchema: { type: "object", properties: { chat_id: { type: "number" } }, required: ["chat_id"] },
  },
  {
    name: "send_message",
    description:
      "ENVÍA un mensaje REAL al cliente en una conversación (WhatsApp, Instagram, TikTok o Messenger). Requiere que el chat pertenezca a la tienda. text y/o media_url. " +
      "Sale por el mismo número/cuenta por donde llegó el chat (si la tienda tiene varios números de WhatsApp, responde por el correcto). " +
      "reply_to_message_id (opcional, solo WhatsApp) cita un mensaje del chat. " +
      "Si la plataforma rechaza el envío (p. ej. ventana de 24 h en WhatsApp/Messenger, 48 h y máx. 10 mensajes en TikTok) devuelve error y el mensaje NO queda guardado: avísale al dueño en vez de reintentar.",
    inputSchema: {
      type: "object",
      properties: {
        chat_id: { type: "number" },
        text: { type: "string" },
        media_url: { type: "string" },
        media_type: { type: "string", description: "image | document (document solo en WhatsApp)" },
        reply_to_message_id: { type: "number", description: "id de un mensaje del mismo chat para citarlo (solo WhatsApp)" },
      },
      required: ["chat_id"],
    },
  },
  {
    name: "mark_conversation_read",
    description: "Marca una conversación como leída (unread_count = 0).",
    inputSchema: { type: "object", properties: { chat_id: { type: "number" } }, required: ["chat_id"] },
  },
  {
    name: "add_internal_note",
    description: "Agrega una nota interna a una conversación (NO se envía al cliente; is_internal=true).",
    inputSchema: {
      type: "object",
      properties: { chat_id: { type: "number" }, note: { type: "string" } },
      required: ["chat_id", "note"],
    },
  },
];

// ── helpers de producto ──────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
function buildProductWrite(a: Record<string, any>): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) p[k] = v; };
  set("name", a.name);
  set("description", a.description);
  if (a.price !== undefined) p.price = Number(a.price) || 0;
  set("price_promotional", a.price_promotional);
  set("production_cost", a.production_cost);
  set("photos", Array.isArray(a.photos) ? a.photos : undefined);
  set("stock", a.stock);
  set("sku", a.sku);
  set("is_hidden", a.is_hidden);
  set("is_sold_out", a.is_sold_out);
  if (a.sizes !== undefined) { p.sizes = a.sizes; p.is_sized = Array.isArray(a.sizes) && a.sizes.length > 0; }
  if (a.variants !== undefined) {
    // deno-lint-ignore no-explicit-any
    p.variants = (a.variants ?? []).map((v: any) => ({ id: v.id ?? crypto.randomUUID(), ...v }));
    p.is_variant = Array.isArray(a.variants) && a.variants.length > 0;
  }
  if (a.addons !== undefined) {
    // deno-lint-ignore no-explicit-any
    p.addons = (a.addons ?? []).map((x: any) => ({ id: x.id ?? crypto.randomUUID(), ...x }));
  }
  if (a.wholesale_tiers !== undefined) {
    p.wholesale_tiers = a.wholesale_tiers;
    p.is_wholesale = Array.isArray(a.wholesale_tiers) && a.wholesale_tiers.length > 0;
  }
  return p;
}

async function relinkCategories(productId: number, categoryIds: number[]) {
  await admin.from("product_categories").delete().eq("product_id", productId);
  if (categoryIds?.length) {
    await admin.from("product_categories").insert(
      categoryIds.map((cid, i) => ({ product_id: productId, category_id: cid, position: i })),
    );
  }
}

// ── envío por canal (replica wa-send / ig-send / tiktok-send / fb-send) ──────
const WA_API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const TT_API = "https://business-api.tiktok.com/open_api/v1.3";
const digits = (s: string) => (s ?? "").replace(/\D/g, "");
// demo=true → cuenta de demostración (token "DEMO-"): no hay plataforma real.
type SendRes = { ok: boolean; error?: string; wamid?: string | null; demo?: boolean };

async function sendWhatsApp(
  tenantId: number,
  // deno-lint-ignore no-explicit-any
  chat: any,
  text: string,
  mediaUrl: string,
  mediaType: string,
  contextWamid: string | null,
): Promise<SendRes> {
  const destination = waDestination(chat.customer_phone, chat.external_user_id);
  if (!destination) return { ok: false, error: "El chat no tiene un destinatario de WhatsApp válido" };
  // Responde por el número donde llegó el chat; si no tiene, por el principal.
  const acc = await pickWhatsappAccount<{ phone_number_id: string; access_token: string }>(
    admin, tenantId, chat.channel_account_id,
  );
  if (!acc?.phone_number_id || !acc?.access_token) {
    return { ok: false, error: "La tienda no tiene un número de WhatsApp conectado" };
  }
  const payload: Record<string, unknown> = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    ...destination,
    ...(contextWamid ? { context: { message_id: contextWamid } } : {}),
    ...(mediaUrl
      ? { type: mediaType, [mediaType]: { link: mediaUrl, ...(text ? { caption: text } : {}) } }
      : { type: "text", text: { body: text } }),
  };
  const res = await fetch(`https://graph.facebook.com/${WA_API_VERSION}/${acc.phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${acc.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[mcp] WhatsApp send error:", res.status, JSON.stringify(r).slice(0, 500));
    if (r?.error?.code === 131047) {
      return { ok: false, error: "Pasaron más de 24 h desde el último mensaje del cliente: WhatsApp no deja enviar texto libre (hace falta una plantilla)." };
    }
    return { ok: false, error: r?.error?.message ?? JSON.stringify(r?.error ?? r) };
  }
  return { ok: true, wamid: r?.messages?.[0]?.id ?? null };
}

// deno-lint-ignore no-explicit-any
async function sendInstagram(tenantId: number, chat: any, text: string, mediaUrl: string): Promise<SendRes> {
  if (!chat.external_user_id) return { ok: false, error: "Falta external_user_id del chat de Instagram" };
  const acc = await pickSocialAccount<{ access_token: string | null }>(
    admin, tenantId, "instagram", chat.channel_account_id, "access_token",
  );
  if (!acc?.access_token) return { ok: false, error: "La tienda no tiene Instagram conectado" };
  const message = mediaUrl ? { attachment: { type: "image", payload: { url: mediaUrl } } } : { text: (text ?? "").slice(0, 1000) };
  const res = await fetch(`https://graph.instagram.com/v23.0/me/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${acc.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { id: chat.external_user_id }, message }),
  });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: r?.error?.message ?? JSON.stringify(r?.error ?? r) };
  return { ok: true, wamid: r?.message_id ?? null };
}

/** Error de TikTok → texto entendible (mismo criterio que tiktok-send). */
function tiktokFriendlyError(raw: unknown, fallback = "TikTok rechazó el envío"): string {
  const msg = String(raw ?? "").trim();
  if (!msg) return fallback;
  const low = msg.toLowerCase();
  if (low.includes("48") || low.includes("window")) {
    return `${msg}. En TikTok solo se puede responder dentro de las 48 h desde el último mensaje del cliente (máx. 10 mensajes).`;
  }
  if (low.includes("token") || low.includes("auth") || low.includes("permission") || low.includes("scope")) {
    return `${msg}. Reconecta TikTok desde Chat → Conectar.`;
  }
  return msg;
}

// TikTok Business Messaging API v1.3 (igual que tiktok-send):
//   texto  → POST /business/message/send/ (TEXT)
//   imagen → POST /business/message/media/upload/ → media_id → send (IMAGE)
// deno-lint-ignore no-explicit-any
async function sendTikTok(tenantId: number, chat: any, text: string, mediaUrl: string): Promise<SendRes> {
  if (!chat.external_user_id) return { ok: false, error: "Falta el conversation_id del chat de TikTok" };
  const acc = await pickSocialAccount<{ access_token: string | null; external_account_id: string | null }>(
    admin, tenantId, "tiktok", chat.channel_account_id,
  );
  const token = acc?.access_token;
  if (!token) return { ok: false, error: "La tienda no tiene TikTok conectado" };
  if (token.startsWith("DEMO-")) return { ok: true, demo: true, wamid: null };
  const businessId = String(acc?.external_account_id ?? "");
  if (!businessId) return { ok: false, error: "La cuenta de TikTok no tiene business_id. Reconecta TikTok." };

  let payload: Record<string, unknown>;
  if (mediaUrl) {
    const img = await fetch(mediaUrl);
    if (!img.ok) return { ok: false, error: "No se pudo leer la imagen a enviar" };
    const blob = await img.blob();
    const ext = (blob.type.split("/")[1] ?? "jpg").split(";")[0];
    const form = new FormData();
    form.append("business_id", businessId);
    form.append("media_type", "IMAGE");
    form.append("file", blob, `image.${ext}`);
    const up = await fetch(`${TT_API}/business/message/media/upload/`, {
      method: "POST",
      headers: { "Access-Token": token },
      body: form,
    });
    const ur = await up.json().catch(() => null);
    const mediaId = ur?.data?.media_id;
    if (!up.ok || ur?.code !== 0 || !mediaId) {
      console.error("[mcp] TikTok media upload error:", up.status, JSON.stringify(ur));
      return { ok: false, error: tiktokFriendlyError(ur?.message, "No se pudo subir la imagen a TikTok") };
    }
    payload = { message_type: "IMAGE", image: { media_id: String(mediaId) } };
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
  const r = await res.json().catch(() => null);
  if (!res.ok || r?.code !== 0) {
    console.error("[mcp] TikTok send error:", res.status, JSON.stringify(r));
    return { ok: false, error: tiktokFriendlyError(r?.message) };
  }
  return { ok: true, wamid: r?.data?.message?.message_id ?? null };
}

// Messenger: Graph API /me/messages con el page token (igual que fb-send).
// deno-lint-ignore no-explicit-any
async function sendMessenger(tenantId: number, chat: any, text: string, mediaUrl: string): Promise<SendRes> {
  if (!chat.external_user_id) return { ok: false, error: "Falta external_user_id del chat de Messenger" };
  if (text.length > 2000) return { ok: false, error: "Messenger permite máximo 2000 caracteres por mensaje" };
  const acc = await pickSocialAccount<{ access_token: string | null }>(
    admin, tenantId, "messenger", chat.channel_account_id, "access_token",
  );
  const token = acc?.access_token;
  if (!token) return { ok: false, error: "La tienda no tiene Messenger conectado" };
  if (token.startsWith("DEMO-")) return { ok: true, demo: true, wamid: null };
  const message = mediaUrl
    ? { attachment: { type: "image", payload: { url: mediaUrl, is_reusable: true } } }
    : { text };
  const res = await fetch(`https://graph.facebook.com/v23.0/me/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: { id: chat.external_user_id }, messaging_type: "RESPONSE", message }),
  });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = String(r?.error?.message ?? "No se pudo enviar el mensaje");
    const windowErr = err.includes("outside of allowed window") || err.includes("24h") || r?.error?.code === 10;
    return {
      ok: false,
      error: windowErr
        ? "Fuera de la ventana de 24 h: en Messenger solo se puede responder hasta 24 h después del último mensaje del cliente."
        : err,
    };
  }
  return { ok: true, wamid: r?.message_id ?? null };
}

// ── dispatch de tools ────────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
async function callTool(name: string, args: Record<string, any>, ctx: Ctx): Promise<unknown> {
  const { tenantId, authUserId } = ctx;

  switch (name) {
    // ---- PRODUCTOS ----
    case "list_products": {
      let q = admin
        .from("products")
        .select("id,name,price,price_promotional,sku,stock,photos,is_hidden,is_sold_out,position, product_categories(categories(id,name))")
        .eq("tenant_id", tenantId)
        .order("position", { ascending: true });
      if (args.search?.trim()) q = q.ilike("search_blob", `%${args.search.trim()}%`);
      const limit = Math.min(Number(args.limit) || 50, 200);
      const offset = Number(args.offset) || 0;
      q = q.range(offset, offset + limit - 1);
      const { data, error } = await q;
      if (error) return toolError(error.message);
      let rows = data ?? [];
      if (args.category_id) {
        // deno-lint-ignore no-explicit-any
        rows = rows.filter((r: any) =>
          // deno-lint-ignore no-explicit-any
          (r.product_categories ?? []).some((pc: any) => pc.categories?.id === Number(args.category_id)));
      }
      return toolText({ count: rows.length, products: rows });
    }
    case "get_product": {
      let q = admin.from("products").select("*, product_categories(categories(id,name))").eq("tenant_id", tenantId);
      if (args.id) q = q.eq("id", Number(args.id));
      else if (args.sku) q = q.eq("sku", String(args.sku));
      else return toolError("Indicá id o sku");
      const { data, error } = await q.maybeSingle();
      if (error) return toolError(error.message);
      if (!data) return toolError("Producto no encontrado");
      return toolText(data);
    }
    case "create_product": {
      if (!args.name?.trim()) return toolError("El nombre es obligatorio");
      const { data: maxRow } = await admin
        .from("products").select("position").eq("tenant_id", tenantId)
        .order("position", { ascending: false }).limit(1).maybeSingle();
      // deno-lint-ignore no-explicit-any
      const position = (Number((maxRow as any)?.position) || 0) + 1;
      const payload = {
        ...buildProductWrite(args),
        tenant_id: tenantId,
        auth_user_id: authUserId,
        position,
        price: Number(args.price) || 0,
      };
      const { data, error } = await admin.from("products").insert(payload).select("*").single();
      if (error) return toolError(error.message);
      if (Array.isArray(args.category_ids)) await relinkCategories(data.id, args.category_ids.map(Number));
      return toolText({ created: true, product: data });
    }
    case "update_product": {
      if (!args.id) return toolError("Falta id");
      // verificar pertenencia
      const { data: own } = await admin.from("products").select("id").eq("id", Number(args.id)).eq("tenant_id", tenantId).maybeSingle();
      if (!own) return toolError("Producto no encontrado en esta tienda");
      const payload = buildProductWrite(args);
      const { data, error } = await admin.from("products").update(payload).eq("id", Number(args.id)).eq("tenant_id", tenantId).select("*").single();
      if (error) return toolError(error.message);
      if (Array.isArray(args.category_ids)) await relinkCategories(Number(args.id), args.category_ids.map(Number));
      return toolText({ updated: true, product: data });
    }
    case "delete_product": {
      const ids = Array.isArray(args.ids) ? args.ids.map(Number) : args.id ? [Number(args.id)] : [];
      if (!ids.length) return toolError("Indicá id o ids");
      const { error, count } = await admin.from("products").delete({ count: "exact" }).in("id", ids).eq("tenant_id", tenantId);
      if (error) return toolError(error.message);
      return toolText({ deleted: count ?? ids.length });
    }
    case "list_categories": {
      const { data, error } = await admin
        .from("categories").select("id,name,position,is_visible").eq("tenant_id", tenantId)
        .order("position", { ascending: true });
      if (error) return toolError(error.message);
      return toolText({ count: data?.length ?? 0, categories: data ?? [] });
    }

    // ---- CRM ----
    case "list_conversations": {
      let q = admin.from("chats").select("id,channel,channel_account_id,customer_name,customer_username,customer_phone,last_message,last_message_at,last_message_is_mine,unread_count,pipeline_status,external_user_id,agent_enabled").eq("tenant_id", tenantId);
      if (args.channel) q = q.eq("channel", String(args.channel));
      if (args.only_unread) q = q.gt("unread_count", 0);
      const search = String(args.search ?? "").trim();
      if (search) {
        // Teléfono por dígitos (0424… local también); si no, por nombre/@usuario.
        let d = digits(search);
        if (d.startsWith("0")) d = d.slice(1);
        if (d.length >= 7 && d.length >= search.replace(/[\s()+.-]/g, "").length) q = q.ilike("customer_phone", `%${d}`);
        else {
          const s = search.replace(/[%,()]/g, " ");
          q = q.or(`customer_name.ilike.%${s}%,customer_username.ilike.%${s.replace(/^@/, "")}%`);
        }
      }
      const limit = Math.min(Number(args.limit) || 30, 100);
      const { data, error } = await q.order("last_message_at", { ascending: false, nullsFirst: false }).limit(limit);
      if (error) return toolError(error.message);
      return toolText({ count: data?.length ?? 0, conversations: data ?? [] });
    }
    case "get_conversation": {
      const chatId = Number(args.chat_id);
      const { data: chat } = await admin.from("chats").select("*").eq("id", chatId).eq("tenant_id", tenantId).maybeSingle();
      if (!chat) return toolError("Conversación no encontrada en esta tienda");
      const { data: messages, error } = await admin
        .from("chat_messages").select("id,content,is_mine,is_internal,message_type,media_url,transcript,delivery_status,delivery_error,reply_to_message_id,created_at")
        .eq("chat_id", chatId).order("created_at", { ascending: true });
      if (error) return toolError(error.message);
      return toolText({ chat, messages: messages ?? [] });
    }
    case "send_message": {
      const chatId = Number(args.chat_id);
      const text = (args.text ?? "").toString().trim();
      const mediaUrl = (args.media_url ?? "").toString().trim();
      if (!chatId || (!text && !mediaUrl)) return toolError("Falta chat_id y contenido (text o media_url)");
      const { data: chat } = await admin.from("chats")
        .select("id,tenant_id,channel,channel_account_id,customer_phone,external_user_id")
        .eq("id", chatId).eq("tenant_id", tenantId).maybeSingle();
      if (!chat) return toolError("Conversación no encontrada en esta tienda");

      const channel = chat.channel ?? "whatsapp";
      const mediaType = args.media_type === "document" ? "document" : "image";
      if (mediaUrl && mediaType === "document" && channel !== "whatsapp") {
        return toolError(`No se pudo enviar por ${channel}: solo WhatsApp permite documentos; envía una imagen o un enlace.`);
      }

      // Cita (solo WhatsApp): el mensaje tiene que ser de este chat.
      let replyToId: number | null = null;
      let contextWamid: string | null = null;
      if (args.reply_to_message_id !== undefined && args.reply_to_message_id !== null && args.reply_to_message_id !== "") {
        const { data: quoted } = await admin.from("chat_messages").select("id, wa_message_id")
          .eq("chat_id", chatId).eq("id", Number(args.reply_to_message_id)).maybeSingle();
        if (!quoted) return toolError("El mensaje a citar no es de esta conversación");
        replyToId = quoted.id;
        contextWamid = channel === "whatsapp" ? quoted.wa_message_id ?? null : null;
      }

      // Envío real por el canal del chat. Sin envío real no se guarda nada:
      // un mensaje que aparece "enviado" en la bandeja tiene que haber salido.
      let sendRes: SendRes;
      if (channel === "whatsapp") sendRes = await sendWhatsApp(tenantId, chat, text, mediaUrl, mediaType, contextWamid);
      else if (channel === "instagram") sendRes = await sendInstagram(tenantId, chat, text, mediaUrl);
      else if (channel === "tiktok") sendRes = await sendTikTok(tenantId, chat, text, mediaUrl);
      else if (channel === "messenger") sendRes = await sendMessenger(tenantId, chat, text, mediaUrl);
      else return toolError(`No se pudo enviar: el canal "${channel}" no soporta envío desde el MCP.`);
      if (!sendRes.ok) return toolError(`No se pudo enviar por ${channel}: ${sendRes.error}`);

      const content = text || (mediaUrl ? (mediaType === "document" ? "📎 Documento" : "📷 Imagen") : "");
      const row = {
        chat_id: chatId, content, is_mine: true,
        message_type: mediaUrl ? mediaType : "text", media_url: mediaUrl || null,
        wa_message_id: sendRes.wamid ?? null,
        reply_to_message_id: replyToId,
        delivery_status: "sent",
      };

      // TikTok/Instagram mandan el eco del mensaje al webhook casi al instante
      // (dedupe por wa_message_id). Si el eco ya lo guardó, completamos esa fila.
      // deno-lint-ignore no-explicit-any
      let saved: any = null;
      if (sendRes.wamid) {
        const { data: echoed } = await admin.from("chat_messages")
          .update({ content, message_type: row.message_type, media_url: row.media_url })
          .eq("chat_id", chatId).eq("wa_message_id", sendRes.wamid).select();
        saved = echoed?.[0] ?? null;
      }
      if (!saved) {
        const { data: inserted, error } = await admin.from("chat_messages").insert(row).select().single();
        if (error) {
          // El mensaje SÍ salió; solo falló guardarlo en la bandeja.
          return toolText({ sent: true, channel, persisted: false, wamid: sendRes.wamid ?? null, warning: error.message });
        }
        saved = inserted;
        if (sendRes.wamid) {
          // Carrera con el eco (ambos insertaron a la vez): dejar solo nuestra fila.
          await admin.from("chat_messages").delete()
            .eq("chat_id", chatId).eq("wa_message_id", sendRes.wamid).neq("id", inserted.id);
        }
      }
      await admin.from("chats").update({ last_message: content, last_message_at: new Date().toISOString(), last_message_is_mine: true }).eq("id", chatId);
      return toolText({
        sent: true, channel,
        mode: sendRes.demo ? "demo (cuenta de demostración, no sale a ninguna plataforma)" : "enviado por el canal",
        wamid: sendRes.wamid ?? null, message: saved,
      });
    }
    case "mark_conversation_read": {
      const chatId = Number(args.chat_id);
      const { error } = await admin.from("chats").update({ unread_count: 0 }).eq("id", chatId).eq("tenant_id", tenantId);
      if (error) return toolError(error.message);
      return toolText({ ok: true });
    }
    case "add_internal_note": {
      const chatId = Number(args.chat_id);
      const note = (args.note ?? "").toString().trim();
      if (!note) return toolError("Nota vacía");
      const { data: chat } = await admin.from("chats").select("id").eq("id", chatId).eq("tenant_id", tenantId).maybeSingle();
      if (!chat) return toolError("Conversación no encontrada en esta tienda");
      const { data, error } = await admin.from("chat_messages").insert({
        chat_id: chatId, content: note, is_mine: true, is_internal: true, message_type: "text",
      }).select().single();
      if (error) return toolError(error.message);
      return toolText({ ok: true, note: data });
    }
    default:
      return toolError(`Tool desconocida: ${name}`);
  }
}

// ── autenticación por token ──────────────────────────────────────────────────
async function authenticate(req: Request): Promise<Ctx | null> {
  const h = req.headers.get("Authorization") ?? "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const hash = await sha256Hex(m[1].trim());
  const { data } = await admin
    .from("mcp_api_keys").select("id,tenant_id,auth_user_id,active").eq("token_hash", hash).maybeSingle();
  if (!data || !data.active) return null;
  admin.from("mcp_api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id).then(() => {});
  return { tenantId: data.tenant_id, authUserId: data.auth_user_id };
}

// ── manejo de una request JSON-RPC ───────────────────────────────────────────
// deno-lint-ignore no-explicit-any
async function handleRpc(msg: any, ctx: Ctx): Promise<unknown | null> {
  const { id, method, params } = msg ?? {};
  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: params?.protocolVersion ?? PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });
    case "notifications/initialized":
    case "notifications/cancelled":
      return null; // notification → sin respuesta
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOLS });
    case "tools/call": {
      const name = params?.name;
      const args = params?.arguments ?? {};
      if (!name) return rpcError(id, -32602, "Falta params.name");
      try {
        const result = await callTool(name, args, ctx);
        return rpcResult(id, result);
      } catch (e) {
        return rpcResult(id, toolError(`Error ejecutando ${name}: ${(e as Error).message}`));
      }
    }
    default:
      if (id === undefined) return null; // notification desconocida
      return rpcError(id, -32601, `Método no soportado: ${method}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method === "GET") {
    // Streamable HTTP GET (SSE server→cliente): no lo usamos (tools request/response).
    return httpJson({ error: "Use POST (JSON-RPC). SSE no soportado." }, 405);
  }
  if (req.method !== "POST") return httpJson({ error: "Method Not Allowed" }, 405);

  const ctx = await authenticate(req);
  if (!ctx) {
    return new Response(
      JSON.stringify(rpcError(null, -32001, "Unauthorized: token MCP inválido o inactivo")),
      { status: 401, headers: { "Content-Type": "application/json", "WWW-Authenticate": "Bearer", ...cors } },
    );
  }

  // deno-lint-ignore no-explicit-any
  let payload: any;
  try { payload = await req.json(); }
  catch { return httpJson(rpcError(null, -32700, "Parse error"), 400); }

  // Batch o request único.
  if (Array.isArray(payload)) {
    const out = [];
    for (const m of payload) { const r = await handleRpc(m, ctx); if (r) out.push(r); }
    return out.length ? httpJson(out) : new Response(null, { status: 202, headers: cors });
  }
  const r = await handleRpc(payload, ctx);
  if (r === null) return new Response(null, { status: 202, headers: cors });
  return httpJson(r);
});
