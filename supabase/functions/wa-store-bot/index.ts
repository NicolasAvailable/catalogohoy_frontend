import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@0.132.1";
import * as XLSX from "npm:xlsx@0.18.5";
import QRCode from "npm:qrcode@1.5.4";
import { notifySupport } from "./support-feedback.ts";
import { buildReport, createSheet, inventoryFields, renderReport } from "./reports.ts";
import { INVOICE_ORDER_FIELDS, loadInvoiceStore, orderRate, renderInvoice } from "./invoice.ts";
import { uploadToS3 } from "../_shared/s3.ts";

// =============================================================================
// wa-store-bot — Bot de WhatsApp para comerciantes (CAT-78, v1).
//
// El dueño de una tienda escribe al número de AVISOS de la plataforma y
// gestiona su catálogo conversando: crea/edita productos (con fotos), ajusta
// precios, crea categorías y consulta órdenes. Un agente (Claude + tools
// scopeadas al tenant) interpreta cada mensaje.
//
// Dos entradas:
//   1. Interna (wa-webhook): header `x-internal-secret` = service-role key.
//      Body { message, profileName } con el mensaje crudo de Meta. Responde 202
//      al toque y procesa en background (EdgeRuntime.waitUntil).
//   2. Panel (JWT del usuario): { action: 'status' | 'create_code' | 'unlink' | 'activity',
//      tenantId, linkId? }. Genera el código de vinculación (8 dígitos, 15 min)
//      que el dueño manda por WhatsApp ("Vincular 12345678").
//
// Seguridad: un teléfono queda ligado a UNA tienda solo con un código generado
// por un owner/admin logueado. Toda tool filtra por ese tenant_id. Además:
// máx. LINK_MAX_FAILS intentos fallidos de código por teléfono y hora, el
// vínculo caduca tras LINK_IDLE_DAYS sin uso, se revoca si quien lo creó deja
// de tener permiso (owner/admin o equipo con asistente:connect), los otros números conectados reciben un aviso, y cada
// tienda tiene como máximo MAX_LINKS números conectados. Un código nuevo anula
// los anteriores sin usar.
// Abierto a todas las tiendas desde 2026-10-22 (antes solo la 6).
// Costo: se cobra lo que de verdad gastó la IA en cada mensaje, 1 crédito por
// cada CREDIT_USD (mínimo 1). Si el trabajo pasa del saldo, el agente se detiene
// y avisa. Cada CREDIT_NOTICE_EVERY mensajes (o con saldo bajo) se recuerda el saldo.
// Deploy con verify_jwt=false (auth propia en ambas entradas).
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN")?.trim() ?? "";
const NOTIFY_PNID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim() ?? "";
const API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const FAL_KEY = Deno.env.get("FAL_KEY");
const POSTHOG_KEY = Deno.env.get("POSTHOG_PERSONAL_KEY")?.trim() ?? "";
const MODEL = Deno.env.get("WA_BOT_MODEL") ?? "claude-sonnet-5-5";
const ALLOWED_TENANTS = ["*"];
const CREDIT_USD = Number(Deno.env.get("WA_BOT_CREDIT_USD") ?? 0.01); // costo de IA que cubre 1 crédito
const CREDIT_AVG = 2; // créditos de un mensaje típico (solo para mostrar en el panel)
const CREDIT_CONFIRM = 10; // por encima de esto el agente pide confirmación antes de hacerlo
const CREDIT_NOTICE_EVERY = 10; // mensajes entre recordatorios de saldo
const CREDIT_LOW = 20; // con este saldo o menos, se avisa en cada respuesta
const NO_CREDITS_NOTICE_GAP_MS = 2 * 60_000; // sin créditos: no repetir el aviso dentro de este lapso
const HISTORY_MAX = 16;
const MAX_AGENT_STEPS = 16;
const PHOTO_ACK_DELAY_MS = 5000;
const MAX_VISIBLE_PHOTOS = 10; // fotos pendientes que ve el modelo en cada mensaje (numeradas)
const PHOTO_BURST_POLL_MS = 1500; // revisa si siguen llegando fotos de la misma ráfaga
const PHOTO_BURST_MAX_MS = 15000;
const CONTEXT_WINDOW_MS = 10 * 60_000; // fotos sin texto dentro de esta ventana siguen la conversación
const CODE_TTL_MIN = 10;
const CODE_DIGITS = 8;
const LINK_MAX_FAILS = 5; // intentos fallidos de código por teléfono y hora
const LINK_IDLE_DAYS = 30; // un vínculo sin uso por más tiempo pide vincular de nuevo
const MAX_LINKS = Number(Deno.env.get("WA_BOT_MAX_LINKS") ?? 2); // números conectados por tienda
const LIST_MAX = 100;
const BULK_MAX = 500; // productos por llamada de bulk_edit_products

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });

const digits = (s: string) => (s ?? "").replace(/\D/g, "");
const tenantAllowed = (tenantId: number) =>
  ALLOWED_TENANTS.includes("*") || ALLOWED_TENANTS.includes(String(tenantId));

// ── WhatsApp (número de avisos) ─────────────────────────────────────────────
async function graph(path: string, body?: unknown) {
  const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) console.error("[wa-store-bot] graph", path, res.status, JSON.stringify(data).slice(0, 300));
  return { ok: res.ok, data };
}

/** Envía un texto y devuelve el id del mensaje (wamid) o null. */
async function sendText(to: string, text: string): Promise<string | null> {
  // WhatsApp corta en 4096 caracteres.
  const body = text.trim().slice(0, 4000) || "👍";
  const { data } = await graph(`${NOTIFY_PNID}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { body, preview_url: true },
  });
  return data?.messages?.[0]?.id ?? null;
}

/** Envía una imagen por URL (solo JPG/PNG) con caption opcional. Devuelve el wamid o null. */
async function sendImage(to: string, link: string, caption?: string): Promise<string | null> {
  const { ok, data } = await graph(`${NOTIFY_PNID}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "image",
    image: caption ? { link, caption: caption.slice(0, 1024) } : { link },
  });
  return ok ? data?.messages?.[0]?.id ?? null : null;
}

const isWaImage = (url: string) => /\.(jpe?g|png)(\?|$)/i.test(url);
/** Misma regla que el panel (libs/shared/domain media-type.ts): fotos y videos
 *  van juntos en products.photos y el catálogo distingue por la extensión. */
const isVideoUrl = (url: string) => /\.(mp4|webm|ogg|ogv)(?:\?|$|#)/i.test(url);
/** "1 foto", "3 fotos", "2 fotos y 1 video"… (con `the`: "la foto", "el video"). */
function mediaCount(urls: string[], the = false): string {
  const vids = urls.filter(isVideoUrl).length;
  const pics = urls.length - vids;
  if (the && urls.length === 1) return vids ? "el video" : "la foto";
  const parts: string[] = [];
  if (pics) parts.push(`${pics} foto${pics === 1 ? "" : "s"}`);
  if (vids) parts.push(`${vids} video${vids === 1 ? "" : "s"}`);
  return parts.join(" y ");
}
/** Fotos primero y videos al final: la portada (photos[0]) siempre es una foto. */
const imagesFirst = (urls: string[]) => [...urls.filter((u) => !isVideoUrl(u)), ...urls.filter(isVideoUrl)];

/** Descripción HTML del panel → texto con formato de WhatsApp. */
function htmlToWa(html: string): string {
  const entities: Record<string, string> = {
    nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í",
    oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
    Ntilde: "Ñ", uuml: "ü", iexcl: "¡", iquest: "¿", deg: "°", bull: "•", hellip: "…", ndash: "–", mdash: "—",
  };
  const wrap = (mark: string) => (_: string, inner: string) => {
    const t = inner.trim();
    return t ? `${mark}${t}${mark}` : "";
  };
  return (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<(?:strong|b)(?:\s[^>]*)?>([\s\S]*?)<\/(?:strong|b)>/gi, wrap("*"))
    .replace(/<(?:em|i)(?:\s[^>]*)?>([\s\S]*?)<\/(?:em|i)>/gi, wrap("_"))
    .replace(/<(?:s|del|strike)(?:\s[^>]*)?>([\s\S]*?)<\/(?:s|del|strike)>/gi, wrap("~"))
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => entities[name] ?? m)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Marca el mensaje como leído y muestra "escribiendo…" mientras pensamos. */
async function markReadTyping(messageId: string) {
  if (!messageId) return;
  await graph(`${NOTIFY_PNID}/messages`, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: messageId,
    typing_indicator: { type: "text" },
  });
}

let botPhoneCache: string | null = null;
async function botPhone(): Promise<string> {
  if (botPhoneCache) return botPhoneCache;
  const { data } = await graph(`${NOTIFY_PNID}?fields=display_phone_number`);
  botPhoneCache = digits(data?.display_phone_number ?? "");
  return botPhoneCache;
}

/** Descarga la media de Meta y la sube a S3. Devuelve la URL del CDN. */
async function storeMedia(mediaId: string, mime: string, prefix: string): Promise<string | null> {
  try {
    const { ok, data: meta } = await graph(mediaId);
    if (!ok || !meta?.url) return null;
    const fileRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${WHATSAPP_TOKEN}` } });
    if (!fileRes.ok) return null;
    const bytes = new Uint8Array(await fileRes.arrayBuffer());
    const type = (mime || meta.mime_type || "application/octet-stream").split(";")[0];
    const ext = type.split("/")[1] ?? "bin";
    const key = `${prefix}${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    return await uploadToS3(key, bytes, type);
  } catch (e) {
    console.error("[wa-store-bot] storeMedia", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Máximo de texto de una planilla que se le pasa al modelo (≈ 15k tokens). */
const SHEET_MAX_CHARS = 60_000;

/** Excel/CSV → texto CSV (una sección por hoja, filas vacías fuera) para que
 *  el modelo lo lea igual que un PDF. Corta en SHEET_MAX_CHARS. */
async function spreadsheetToText(url: string): Promise<{ text: string; truncated: boolean } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const wb = XLSX.read(new Uint8Array(await res.arrayBuffer()), { type: "array" });
    let out = "";
    for (const name of wb.SheetNames) {
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false }).trim();
      if (!csv) continue;
      out += `${wb.SheetNames.length > 1 ? `### Hoja "${name}"\n` : ""}${csv}\n\n`;
    }
    out = out.trim();
    if (!out) return null;
    const truncated = out.length > SHEET_MAX_CHARS;
    return { text: truncated ? out.slice(0, SHEET_MAX_CHARS) : out, truncated };
  } catch (e) {
    console.error("[wa-store-bot] spreadsheetToText", e instanceof Error ? e.message : String(e));
    return null;
  }
}

async function transcribe(audioUrl: string): Promise<string> {
  if (!FAL_KEY) return "";
  const res = await fetch("https://fal.run/fal-ai/whisper", {
    method: "POST",
    headers: { Authorization: `Key ${FAL_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ audio_url: audioUrl, task: "transcribe" }),
  });
  if (!res.ok) return "";
  const out = (await res.json().catch(() => ({}))) as { text?: string };
  return (out.text ?? "").trim();
}

// ── Vínculo teléfono ↔ tienda ───────────────────────────────────────────────
interface Link {
  id: number;
  tenant_id: number;
  user_id: number;
  auth_user_id: string;
  phone: string;
  created_at?: string;
  last_used_at?: string | null;
}

async function getLink(phone: string): Promise<Link | null> {
  const { data } = await admin.from("wa_bot_links")
    .select("id, tenant_id, user_id, auth_user_id, phone, created_at, last_used_at").eq("phone", phone).maybeSingle();
  return (data as Link | null) ?? null;
}

async function tenantInfo(tenantId: number) {
  const { data } = await admin.from("tenants").select("name, slug, custom_domain").eq("id", tenantId).maybeSingle();
  const domain = data?.custom_domain?.trim() || (data?.slug ? `${data.slug}.catalogohoy.com` : "");
  return { name: data?.name ?? "tu tienda", url: domain ? `https://${domain}` : "" };
}

const WELCOME_HELP =
  "Puedes pedirme cosas como:\n" +
  "📸 Mandar una foto + \"Zapato rojo, $25, stock 10\" → creo el producto\n" +
  "✏️ \"El zapato rojo ahora cuesta $22\"\n" +
  "🏷️ \"Sube 10% todos los productos de la categoría Zapatos\"\n" +
  "📦 \"¿Qué órdenes tengo pendientes?\"\n" +
  "🎤 También entiendo notas de voz.";

async function tooManyFails(phone: string): Promise<boolean> {
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin.from("wa_bot_link_attempts").select("phone", { count: "exact", head: true })
    .eq("phone", phone).gte("created_at", since);
  return (count ?? 0) >= LINK_MAX_FAILS;
}

async function linkCount(tenantId: number, exceptPhone?: string): Promise<number> {
  let q = admin.from("wa_bot_links").select("id", { count: "exact", head: true }).eq("tenant_id", tenantId);
  if (exceptPhone) q = q.neq("phone", exceptPhone);
  const { count } = await q;
  return count ?? 0;
}

async function linkWithCode(phone: string, code: string): Promise<"ok" | "invalid" | "blocked" | "full"> {
  if (await tooManyFails(phone)) return "blocked";
  const { data: row } = await admin.from("wa_bot_link_codes")
    .select("code, tenant_id, user_id, auth_user_id, expires_at, used_at").eq("code", code).maybeSingle();
  if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
    await admin.from("wa_bot_link_attempts").insert({ phone });
    return "invalid";
  }
  // Tope de números por tienda (reconectar el mismo número no cuenta).
  if (await linkCount(row.tenant_id, phone) >= MAX_LINKS) return "full";
  // Marca de uso atómica: si dos mensajes llegan con el mismo código, solo uno gana.
  const { data: claimed } = await admin.from("wa_bot_link_codes").update({ used_at: new Date().toISOString() })
    .eq("code", code).is("used_at", null).select("code");
  if (!claimed?.length) return "invalid";
  await admin.from("wa_bot_links").upsert({
    phone, tenant_id: row.tenant_id, user_id: row.user_id, auth_user_id: row.auth_user_id,
    created_at: new Date().toISOString(),
  }, { onConflict: "phone" });
  // Cambiar de tienda reinicia la memoria de la conversación.
  await admin.from("wa_bot_sessions").upsert({
    phone, tenant_id: row.tenant_id, history: [], pending_photos: [], updated_at: new Date().toISOString(),
  }, { onConflict: "phone" });
  const t = await tenantInfo(row.tenant_id);
  await sendText(phone, `✅ ¡Listo! Este WhatsApp quedó conectado a *${t.name}*.\n\n${WELCOME_HELP}`);
  await logMsg(row.tenant_id, phone, "system", `+${phone} se conectó al asistente.`);
  // Aviso a los demás números ya conectados a la tienda.
  const { data: others } = await admin.from("wa_bot_links").select("phone")
    .eq("tenant_id", row.tenant_id).neq("phone", phone);
  for (const o of others ?? []) {
    await sendText(
      o.phone,
      `🔐 Se conectó un nuevo número a *${t.name}*: +${phone}.\nSi no lo reconoces, desconéctalo desde tu panel (menú Gestión → Asistente WhatsApp).`,
    );
  }
  return "ok";
}

/** Acceso al asistente: owner/admin de la tienda, o miembro del equipo con
 *  permiso `asistente:view` (ver el panel) / `asistente:connect` (conectar números). */
async function assistantAccess(userId: number, tenantId: number): Promise<{ view: boolean; connect: boolean }> {
  const { data: ut } = await admin.from("users_tenants").select("role")
    .eq("user_id", userId).eq("tenant_id", tenantId).maybeSingle();
  if (ut && ["owner", "admin"].includes(ut.role)) return { view: true, connect: true };
  const { data: teams } = await admin.from("teams").select("id").eq("tenant_id", tenantId);
  const teamIds = (teams ?? []).map((t) => t.id);
  if (!teamIds.length) return { view: false, connect: false };
  const { data: members } = await admin.from("team_members").select("id")
    .eq("user_id", userId).eq("status", "accepted").in("team_id", teamIds);
  const memberIds = (members ?? []).map((m) => m.id);
  if (!memberIds.length) return { view: false, connect: false };
  const { data: perms } = await admin.from("team_member_permissions").select("action")
    .in("team_member_id", memberIds).eq("module", "asistente");
  const actions = new Set((perms ?? []).map((p) => p.action));
  return { view: actions.has("view") || actions.has("connect"), connect: actions.has("connect") };
}

/** El vínculo sigue vigente: uso reciente y quien lo creó todavía puede conectar números. */
async function linkStillValid(link: Link): Promise<boolean> {
  const lastUse = new Date(link.last_used_at ?? link.created_at ?? 0).getTime();
  if (Date.now() - lastUse > LINK_IDLE_DAYS * 86400_000) return false;
  return (await assistantAccess(link.user_id, link.tenant_id)).connect;
}

// ── Sesión (memoria corta) ──────────────────────────────────────────────────
interface Turn { role: "user" | "assistant"; content: string }
interface Session { history: Turn[]; pending_photos: string[] }

async function loadSession(phone: string, tenantId: number): Promise<Session> {
  const { data } = await admin.from("wa_bot_sessions")
    .select("tenant_id, history, pending_photos").eq("phone", phone).maybeSingle();
  if (!data || data.tenant_id !== tenantId) return { history: [], pending_photos: [] };
  return { history: (data.history ?? []) as Turn[], pending_photos: (data.pending_photos ?? []) as string[] };
}

// Espera hasta que las fotos pendientes dejen de crecer (dos revisiones seguidas sin cambios).
async function waitPhotoBurst(phone: string) {
  const count = async () => {
    const { data } = await admin.from("wa_bot_sessions").select("pending_photos").eq("phone", phone).maybeSingle();
    return ((data?.pending_photos ?? []) as string[]).length;
  };
  let prev = await count();
  let stable = 0;
  for (let waited = 0; waited < PHOTO_BURST_MAX_MS && stable < 2; waited += PHOTO_BURST_POLL_MS) {
    await new Promise((r) => setTimeout(r, PHOTO_BURST_POLL_MS));
    const n = await count();
    stable = n === prev ? stable + 1 : 0;
    prev = n;
  }
}

async function saveSession(phone: string, tenantId: number, history: Turn[], pendingPhotos: string[]) {
  let trimmed = history.slice(-HISTORY_MAX);
  while (trimmed.length && trimmed[0].role !== "user") trimmed = trimmed.slice(1);
  await admin.from("wa_bot_sessions").upsert({
    phone, tenant_id: tenantId, history: trimmed, pending_photos: pendingPhotos,
    updated_at: new Date().toISOString(),
  }, { onConflict: "phone" });
}

// ── Tools del agente (todas scopeadas al tenant) ────────────────────────────
const TOOLS: Anthropic.Tool[] = [
  {
    name: "suggest_assistant_improvement",
    description: "Avisa a soporte si el comerciante propone una mejora del asistente o necesita una capacidad que falta. Resume el objetivo y la limitación en español, sin copiar el chat ni incluir datos personales, importes, enlaces o credenciales.",
    input_schema: { type: "object", properties: {
      summary: { type: "string", description: "Síntesis de la mejora concreta y para qué la necesita el comercio." },
    }, required: ["summary"], additionalProperties: false },
  },
  {
    name: "send_order_invoice",
    description: "Genera la factura (recibo/nota de entrega) de UNA orden en PDF, igual a la del panel, y la envía como documento a este chat (al dueño, nunca al cliente). currency=bs pone todos los montos en bolívares; reference usa la moneda del catálogo (con el equivalente en Bs si la tienda es de doble moneda). Busca antes el número con list_orders si solo te dan el nombre del cliente.",
    input_schema: { type: "object", properties: {
      order_number: { type: "number" },
      id: { type: "number" },
      currency: { type: "string", enum: ["reference", "bs"], description: "Por defecto reference." },
      bs_rate: { type: "string", enum: ["order", "current"], description: "Tasa para los bolívares: la guardada en la orden (default) o la tasa actual de la tienda." },
    }, additionalProperties: false },
  },
  {
    name: "send_report",
    description: "Genera y entrega al WhatsApp conectado ventas diarias y los diez productos más vendidos (órdenes completadas), o el inventario actual. Para ventas indica ambas fechas inclusivas en hora de Caracas. Google Sheets se comparte con el correo verificado del usuario vinculado.",
    input_schema: { type: "object", properties: {
      kind: { type: "string", enum: ["sales", "inventory"] },
      format: { type: "string", enum: ["pdf", "xlsx", "google_sheets"] },
      fields: { type: "array", items: { type: "string", enum: inventoryFields },
        description: "Columnas del inventario en el orden solicitado. Por defecto name, price, stock. variants y addons incluyen nombres y precios. Si pide agregar, conserva las columnas anteriores y añade las nuevas; si pide solo algunas, envía exactamente esas." },
      from: { type: "string", description: "AAAA-MM-DD, inicio de ventas" },
      to: { type: "string", description: "AAAA-MM-DD, fin de ventas" },
    }, required: ["kind", "format"], additionalProperties: false },
  },
  {
    name: "list_products",
    description:
      "Busca y filtra los productos de la tienda. Todos los filtros son opcionales y se combinan. " +
      "Devuelve total (cuántos cumplen), los productos de esta página (con photos = cantidad de fotos) y next_offset si hay más. " +
      "Úsala también para contar (ej. cuántos no tienen foto) y para encontrar el id antes de editar.",
    input_schema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Texto en nombre, descripción o SKU" },
        category_id: { type: "number" },
        has_photos: { type: "boolean", description: "true = solo con foto, false = solo sin foto" },
        stock: { type: "string", enum: ["in_stock", "out_of_stock", "low", "unlimited"], description: "low = 1 a 5 unidades" },
        hidden: { type: "boolean", description: "true = solo ocultos, false = solo visibles" },
        on_sale: { type: "boolean", description: "true = solo con precio de oferta" },
        min_price: { type: "number" },
        max_price: { type: "number" },
        no_category: { type: "boolean", description: "true = solo productos sin ninguna categoría" },
        sort: { type: "string", enum: ["catalog", "newest", "price_asc", "price_desc", "name"] },
        offset: { type: "number" },
        limit: { type: "number", description: `Máximo ${LIST_MAX} (default 50)` },
        include_description: { type: "boolean", description: "true = trae también la descripción de cada producto (para revisar textos de muchos a la vez)" },
      },
    },
  },
  {
    name: "get_product",
    description:
      "Detalle completo de un producto por id (precio, stock, tallas, fotos, categorías). " +
      "Para varios, pasa ids (hasta 20) en UNA llamada en vez de llamarla muchas veces.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, ids: { type: "array", items: { type: "number" } } },
    },
  },
  {
    name: "bulk_edit_products",
    description:
      "Edita MUCHOS productos en una sola llamada (todo se hace en el servidor). Úsala SIEMPRE que el cambio aplique a más de 2 productos " +
      "en vez de update_product uno por uno. Destino: all=true (toda la tienda), product_ids, o los mismos filtros de list_products. " +
      "Cambios de descripción: find + replace_with (reemplaza ese texto exacto), remove_text, append_text (lo agrega al final; si ya está, no lo repite), " +
      "prepend_text, o description (reemplaza la descripción completa). Otros: is_hidden, is_sold_out, price_promotional (0 quita la oferta), " +
      "add_category_ids, remove_category_ids. Ofertas con el precio normal tachado: discount_amount (resta un monto, ej. 1.5) o discount_percent " +
      "(ej. 15) desde el precio normal de cada producto, o price_promotional (precio fijo). Las ofertas se aplican también a las VARIANTES " +
      "(su precio baja y el normal queda tachado; conserva fotos, tallas y stock) salvo include_variants=false; price_promotional=0 quita " +
      "también las de las variantes. Para subir o bajar precios normales usa adjust_prices. " +
      "confirmed=false devuelve una vista previa (cuántos cambian, un ejemplo antes/después y cuáles no contienen el texto); confirmed=true lo aplica. " +
      "Para reemplazar un aviso que ya está en las descripciones, copia el texto EXACTO de una descripción actual (get_product o list_products con include_description) en find.",
    input_schema: {
      type: "object",
      properties: {
        all: { type: "boolean" },
        product_ids: { type: "array", items: { type: "number" } },
        search: { type: "string" },
        category_id: { type: "number" },
        has_photos: { type: "boolean" },
        stock: { type: "string", enum: ["in_stock", "out_of_stock", "low", "unlimited"] },
        hidden: { type: "boolean" },
        on_sale: { type: "boolean" },
        no_category: { type: "boolean" },
        min_price: { type: "number" },
        max_price: { type: "number" },
        find: { type: "string" },
        replace_with: { type: "string" },
        remove_text: { type: "string" },
        append_text: { type: "string" },
        prepend_text: { type: "string" },
        description: { type: "string" },
        is_hidden: { type: "boolean" },
        is_sold_out: { type: "boolean" },
        price_promotional: { type: "number" },
        discount_amount: { type: "number", description: "Oferta = precio normal menos este monto (producto y variantes)" },
        discount_percent: { type: "number", description: "Oferta = precio normal menos este % (producto y variantes)" },
        include_variants: { type: "boolean", description: "Default true: la oferta también va a las variantes" },
        add_category_ids: { type: "array", items: { type: "number" } },
        remove_category_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["confirmed"],
    },
  },
  {
    name: "create_product",
    description:
      "Crea un producto. Fotos: photo_numbers elige cuáles de las fotos pendientes van (Foto 1, Foto 2…); sin photo_numbers " +
      "se le asignan todas, y use_pending_photos=false no le pone ninguna. Para tallas con stock usa sizes [{name, stock}] y no mandes stock. " +
      "Si las opciones tienen precios distintos usa variants (no sizes).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        price: { type: "number", description: "Precio en USD" },
        description: { type: "string" },
        stock: { type: "number", description: "Omitir = stock ilimitado" },
        price_promotional: { type: "number", description: "Precio de oferta (menor al precio)" },
        category_ids: { type: "array", items: { type: "number" } },
        sizes: { type: "array", items: { type: "object", properties: { name: { type: "string" }, stock: { type: "number" } } } },
        wholesale_tiers: {
          type: "array",
          description: "Precios al mayor, ej. [{title:'3 piezas', price:15}]. [] los quita.",
          items: { type: "object", properties: { title: { type: "string" }, price: { type: "number" } } },
        },
        use_pending_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        variants: {
          type: "array",
          description: "Variantes con precio propio (ej. medidas o colores que cuestan distinto): [{name:'36 cm', price:650}, {name:'40 cm', price:750}]. " +
            "Reemplaza las variantes actuales; [] las quita. photo_numbers da a la variante su(s) foto(s).",
          items: {
            type: "object",
            properties: {
              name: { type: "string" }, price: { type: "number" }, stock: { type: "number", description: "Omitir = ilimitado" },
              original_price: { type: "number", description: "Precio normal tachado (antes) si la variante está en oferta: price = precio de oferta. 0 lo quita; omitir lo conserva." },
              photo_numbers: { type: "array", items: { type: "number" } },
            },
          },
        },
        is_hidden: { type: "boolean" },
      },
      required: ["name", "price"],
    },
  },
  {
    name: "update_product",
    description:
      "Edita un producto (solo los campos enviados). add_pending_photos agrega las fotos pendientes del chat (todas, o solo " +
      "las de photo_numbers); replace_photos=true las usa en lugar de las actuales. category_ids reemplaza las categorías. " +
      "variants reemplaza las variantes (cada una con su precio).",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number" },
        name: { type: "string" },
        price: { type: "number" },
        description: { type: "string" },
        stock: { type: "number" },
        unlimited_stock: { type: "boolean", description: "true = sin control de stock (ilimitado): borra el número de unidades" },
        price_promotional: { type: "number", description: "0 quita la oferta" },
        category_ids: { type: "array", items: { type: "number" } },
        sizes: { type: "array", items: { type: "object", properties: { name: { type: "string" }, stock: { type: "number" } } } },
        is_hidden: { type: "boolean" },
        is_sold_out: { type: "boolean" },
        wholesale_tiers: {
          type: "array",
          description: "Precios al mayor, ej. [{title:'3 piezas', price:15}]. [] los quita.",
          items: { type: "object", properties: { title: { type: "string" }, price: { type: "number" } } },
        },
        add_pending_photos: { type: "boolean" },
        replace_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        variants: {
          type: "array",
          description: "Variantes con precio propio (ej. medidas o colores que cuestan distinto): [{name:'36 cm', price:650}, {name:'40 cm', price:750}]. " +
            "Reemplaza las variantes actuales; [] las quita. photo_numbers da a la variante su(s) foto(s).",
          items: {
            type: "object",
            properties: {
              name: { type: "string" }, price: { type: "number" }, stock: { type: "number", description: "Omitir = ilimitado" },
              original_price: { type: "number", description: "Precio normal tachado (antes) si la variante está en oferta: price = precio de oferta. 0 lo quita; omitir lo conserva." },
              photo_numbers: { type: "array", items: { type: "number" } },
            },
          },
        },
      },
      required: ["id"],
    },
  },
  {
    name: "discard_photos",
    description:
      "Descarta fotos pendientes del chat que ya no se van a usar (repetidas, equivocadas o que el dueño ya subió por el panel). " +
      "photo_numbers = cuáles; omitir = todas.",
    input_schema: {
      type: "object",
      properties: { photo_numbers: { type: "array", items: { type: "number" } } },
    },
  },
  {
    name: "send_products",
    description:
      "Envía al dueño, por WhatsApp, la ficha de cada producto (fotos + toda su información) como mensajes separados, uno por producto. " +
      "Úsala cuando pida ver productos con sus fotos, \"uno por uno\", \"la ficha\" o \"mándame el producto\". " +
      "El dueño puede responder (citar) cualquiera de esos mensajes para editar ese producto. Máximo 10 por llamada; para más, llama de nuevo con los siguientes.",
    input_schema: {
      type: "object",
      properties: {
        product_ids: { type: "array", items: { type: "number" } },
        max_photos: { type: "number", description: "Fotos por producto (1 a 4, default 4)" },
      },
      required: ["product_ids"],
    },
  },
  {
    name: "delete_product",
    description: "Elimina un producto. Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó en el chat.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["id", "confirmed"],
    },
  },
  {
    name: "adjust_prices",
    description:
      "Sube o baja precios en porcentaje (percent=10 sube 10%, -15 baja 15%) para una categoría o una lista de productos. " +
      "Primero llama con confirmed=false para ver cuántos productos afecta, pregunta al dueño, y aplica con confirmed=true.",
    input_schema: {
      type: "object",
      properties: {
        percent: { type: "number" },
        category_id: { type: "number" },
        product_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["percent", "confirmed"],
    },
  },
  {
    name: "list_categories",
    description: "Lista las categorías de la tienda (id, nombre).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_category",
    description: "Crea una categoría nueva.",
    input_schema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "update_category",
    description: "Renombra una categoría, o la oculta / muestra en el catálogo. Busca el id con list_categories.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, name: { type: "string" }, is_visible: { type: "boolean" } },
      required: ["id"],
    },
  },
  {
    name: "delete_category",
    description: "Elimina una categoría. Los productos NO se borran: solo dejan de estar en esa categoría. " +
      "Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó en el chat.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["id", "confirmed"],
    },
  },
  {
    name: "reorder_catalog",
    description:
      "Cambia el orden en que se ven los productos o las categorías en el catálogo público. " +
      "target=products: sort name_asc (A a la Z), name_desc, price_asc, price_desc, newest; o sort=custom con product_ids " +
      "(esos van primero, en ese orden; el resto queda después). Ordena también dentro de cada categoría. " +
      "target=categories: sort name_asc / name_desc, o sort=custom con category_ids en el orden deseado (las que falten quedan al final). " +
      "confirmed=false devuelve una vista previa (los primeros 10); confirmed=true lo aplica.",
    input_schema: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["products", "categories"] },
        sort: { type: "string", enum: ["name_asc", "name_desc", "price_asc", "price_desc", "newest", "custom"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["target", "sort", "confirmed"],
    },
  },
  {
    name: "update_stock",
    description:
      "Actualiza el stock de MUCHOS productos a la vez (por ejemplo desde un Excel o una lista de inventario). " +
      "items: [{id | sku | name, stock, size?, variant?}] (name debe coincidir con el nombre exacto, sin importar mayúsculas). " +
      "stock = unidades nuevas (no suma). Para tallas o variantes indica size o variant. " +
      "confirmed=false devuelve una vista previa (cuántos coinciden, cuáles no se encontraron y ejemplos antes/después). " +
      "Para aplicar lo que el dueño confirmó, llama con confirmed=true y use_last_preview=true (sin items): aplica EXACTAMENTE las filas de esa vista previa. " +
      `Máximo ${BULK_MAX} filas por llamada.`,
    input_schema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "number" }, sku: { type: "string" }, name: { type: "string" },
              stock: { type: "number" }, size: { type: "string" }, variant: { type: "string" },
            },
            required: ["stock"],
          },
        },
        confirmed: { type: "boolean" },
        use_last_preview: { type: "boolean", description: "true = aplicar las filas de la última vista previa (con confirmed=true)" },
      },
      required: ["confirmed"],
    },
  },
  {
    name: "get_inventory_value",
    description:
      "Valor total del inventario: unidades en stock × precio (y × costo, si los productos tienen costo), " +
      "en total y por categoría. Los productos con stock ilimitado no suman (se informa cuántos son).",
    input_schema: {
      type: "object",
      properties: { category_id: { type: "number", description: "Solo esa categoría" } },
    },
  },
  {
    name: "get_stock_history",
    description:
      "Historial de stock de un producto: cada movimiento (venta por orden, ajuste manual, cambio desde el panel o el asistente) " +
      "con fecha, antes → después y motivo, y el stock inicial. Si el producto es anterior al registro, estima el stock inicial con las ventas.",
    input_schema: {
      type: "object",
      properties: { product_id: { type: "number" }, limit: { type: "number", description: "Movimientos (default 20, máx. 50)" } },
      required: ["product_id"],
    },
  },
  {
    name: "send_catalog_qr",
    description: "Envía al dueño, por este chat, la imagen del código QR de su catálogo (para imprimir o compartir). " +
      "product_id opcional = QR de la ficha de ese producto.",
    input_schema: { type: "object", properties: { product_id: { type: "number" } } },
  },
  {
    name: "change_catalog_link",
    description:
      "Cambia la dirección (link) del catálogo: https://<slug>.catalogohoy.com. Solo el dueño, máx. 2 cambios cada 30 días " +
      "(mismas reglas que el panel). El link viejo, los QR y los links ya compartidos dejan de funcionar. " +
      "confirmed=false valida y muestra cómo quedaría; confirmed=true lo aplica.",
    input_schema: {
      type: "object",
      properties: {
        new_slug: {
          type: "string",
          description: "Dirección nueva completa (se normaliza sola: minúsculas, números y guiones). Si pide AGREGAR una palabra " +
            "(\"que diga al mayor\"), es la actual + la palabra (ej. mitienda → mitienda-al-mayor), no solo la palabra.",
        },
        confirmed: { type: "boolean" },
      },
      required: ["new_slug", "confirmed"],
    },
  },
  {
    name: "get_catalog_visits",
    description:
      "Visitas del catálogo público en los últimos días: vistas de página, visitantes únicos, sesiones, visitas por día " +
      "y los productos más vistos (cuántas personas abrieron cada ficha). Solo se miden en planes pagos.",
    input_schema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Días hacia atrás contando hoy (default 30, máx. 90; 1 = hoy)" },
        from_date: { type: "string", description: "YYYY-MM-DD: desde ese día (hora de Venezuela) hasta hoy, ej. el día 1 para \"este mes\". Gana sobre days." },
      },
    },
  },
  {
    name: "list_orders",
    description:
      "Lista órdenes recientes con totales. status: pending | completed | credit | cancelled o el nombre de un estado propio de la tienda " +
      "(cada orden trae status_label, el nombre con que la tienda ve su estado). days = ventana hacia atrás (default 7; 90 si filtras por producto). " +
      "Para \"¿en qué órdenes se vendió X?\" o \"¿cuántas unidades de X vendí?\" filtra por product_id (búscalo antes con list_products) " +
      "o por product_name: devuelve solo las órdenes que llevan ese producto, con las unidades de ese producto en cada una y el total de unidades.",
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string" },
        days: { type: "number" },
        search: { type: "string", description: "Nombre o teléfono del cliente" },
        product_id: { type: "number" },
        product_name: { type: "string", description: "Parte del nombre del producto (si no tienes el id)" },
        limit: { type: "number", description: "Máximo 30 (default 10)" },
      },
    },
  },
  {
    name: "get_metrics",
    description:
      "Métricas de ventas de la tienda en un período: total vendido, cantidad de órdenes por estado, ventas por método de pago " +
      "y los productos más vendidos. days = días hacia atrás (default 30; 1 = hoy), o from_date/to_date (YYYY-MM-DD, hora de Venezuela) " +
      "para un mes o rango exacto. source: pos | public | manual (opcional). by_category=true agrega unidades y monto vendidos por " +
      "categoría (órdenes pagadas). category_id = solo esa categoría, con todos sus productos vendidos.",
    input_schema: {
      type: "object",
      properties: {
        days: { type: "number" },
        from_date: { type: "string", description: "YYYY-MM-DD" },
        to_date: { type: "string", description: "YYYY-MM-DD (incluido; default hoy)" },
        source: { type: "string", enum: ["pos", "public", "manual"] },
        by_category: { type: "boolean" },
        category_id: { type: "number" },
      },
    },
  },
  {
    name: "create_order",
    description:
      "Registra una orden manual (venta por WhatsApp, en tienda, etc.). No le avisa al cliente. " +
      "El precio de cada producto sale del catálogo (oferta si tiene) salvo que mandes price. " +
      "status completed o credit descuenta stock. Devuelve la orden creada con su número.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Nombre del cliente" },
        phone: { type: "string" },
        items: {
          type: "array",
          description: "Productos de la orden. Del catálogo: {product_id, quantity, size?, variant?}. Ítem libre (fuera del catálogo): {name, price, quantity}.",
          items: {
            type: "object",
            properties: {
              product_id: { type: "number" },
              quantity: { type: "number" },
              size: { type: "string", description: "Nombre de la talla" },
              variant: { type: "string", description: "Nombre de la variante" },
              name: { type: "string", description: "Solo ítem libre" },
              price: { type: "number", description: "Ítem libre, o para cambiar el precio unitario" },
            },
          },
        },
        status: { type: "string", enum: ["pending", "completed", "credit"], description: "Default pending" },
        payment_method: { type: "string" },
        shipping_fee: { type: "number" },
        comments: { type: "string" },
      },
      required: ["name", "items"],
    },
  },
  {
    name: "update_order",
    description:
      "Edita una orden por su número: datos del cliente, método de pago, envío, comentarios o sus productos " +
      "(items reemplaza la lista completa y recalcula el total). Para cambiar solo el estado usa set_order_status.",
    input_schema: {
      type: "object",
      properties: {
        order_number: { type: "number" },
        name: { type: "string" },
        phone: { type: "string" },
        items: {
          type: "array",
          description: "Productos de la orden. Del catálogo: {product_id, quantity, size?, variant?}. Ítem libre (fuera del catálogo): {name, price, quantity}.",
          items: {
            type: "object",
            properties: {
              product_id: { type: "number" },
              quantity: { type: "number" },
              size: { type: "string", description: "Nombre de la talla" },
              variant: { type: "string", description: "Nombre de la variante" },
              name: { type: "string", description: "Solo ítem libre" },
              price: { type: "number", description: "Ítem libre, o para cambiar el precio unitario" },
            },
          },
        },
        payment_method: { type: "string" },
        shipping_fee: { type: "number" },
        comments: { type: "string" },
      },
      required: ["order_number"],
    },
  },
  {
    name: "set_order_status",
    description:
      "Cambia el estado de una orden: pending (pendiente), completed (pagada/entregada), credit (entregada a crédito, por cobrar), cancelled (cancelada) " +
      "o un estado propio de la tienda por su nombre (ej. \"Despachado\"; ver list_order_statuses). " +
      "Mueve el stock igual que el panel. Si la orden vino del catálogo público, el cliente recibe el aviso por WhatsApp.",
    input_schema: {
      type: "object",
      properties: {
        order_number: { type: "number" },
        status: { type: "string", description: "pending | completed | credit | cancelled, o el nombre/key de un estado propio" },
      },
      required: ["order_number", "status"],
    },
  },
  {
    name: "list_order_statuses",
    description:
      "Estados de orden de la tienda en el orden del tablero: los 4 base (con el nombre que les puso la tienda) y los propios " +
      "(ej. \"Despachado\"). Cada uno dice cómo se comporta: si cuenta como venta, si descuenta stock y si queda pagada.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "manage_order_status",
    description:
      "Crea, edita o elimina estados de orden (son las columnas del tablero de Órdenes). " +
      "create: name y cómo se comporta con counts_as_sale / deducts_stock / paid (escalonados: pagada ⇒ descuenta stock ⇒ cuenta como venta; " +
      "sin flags = como Pendiente: no descuenta stock). Si no te dijeron si descuenta stock, pregunta antes de crearlo. " +
      "update: status (nombre actual) + lo que cambia (name, color, hidden, flags). A los base solo se les cambia nombre, color y si se ocultan " +
      "(Pendiente no se oculta); el comportamiento de un propio con órdenes no se cambia. " +
      "delete: solo estados propios, con confirmed=true después de que el dueño lo confirmó; sus órdenes vuelven a su estado base.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        status: { type: "string", description: "update/delete: nombre o key del estado" },
        name: { type: "string", description: "create: nombre; update: nombre nuevo (máx. 40)" },
        color: { type: "string", description: "Hex #rrggbb o nombre (naranja, verde, azul, rojo, morado, rosado, celeste, turquesa, amarillo, indigo, gris, marrón)" },
        counts_as_sale: { type: "boolean" },
        deducts_stock: { type: "boolean" },
        paid: { type: "boolean" },
        hidden: { type: "boolean", description: "true = no aparece en el tablero ni en los selectores" },
        confirmed: { type: "boolean" },
      },
      required: ["action"],
    },
  },
  {
    name: "delete_order",
    description: "Elimina una orden (si había descontado stock, lo repone). Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó.",
    input_schema: {
      type: "object",
      properties: { order_number: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["order_number", "confirmed"],
    },
  },
  {
    name: "get_order",
    description: "Detalle de una orden por su número (#) o id: cliente, productos, pagos, envío.",
    input_schema: {
      type: "object",
      properties: { order_number: { type: "number" }, id: { type: "number" } },
    },
  },
  {
    name: "get_exchange_rate",
    description:
      "Tasa de cambio de la tienda (Venezuela): la que usa hoy para mostrar precios en Bs (BCV dólar, BCV euro o una tasa propia), " +
      "las tasas BCV del día con su fecha y la tasa propia guardada. Úsala para \"¿cuál es la tasa?\" o para pasar montos de $ a Bs.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "set_exchange_rate",
    description:
      "Cambia la tasa que usa la tienda: type bcv_usd (BCV dólar), bcv_eur (BCV euro) o custom (tasa propia, con custom_rate en Bs por $). " +
      "Si solo da un número (\"pon la tasa en 1000\"), es type custom con ese custom_rate.",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["bcv_usd", "bcv_eur", "custom"] },
        custom_rate: { type: "number", description: "Bs por 1 $ (solo con type custom)" },
      },
      required: ["type"],
    },
  },
  {
    name: "get_store_settings",
    description:
      "Toda la configuración de la tienda: nombre, país, descripción, logo, banner, color, si acepta pedidos / está visible, " +
      "vendedores de WhatsApp, mensaje de WhatsApp del pedido, redes sociales, ubicación, zona horaria, idioma, impuesto, " +
      "horario por día, métodos de pago (con sus datos y descuento/recargo), métodos de envío, notificaciones de WhatsApp y moneda. " +
      "Úsala antes de cambiar algo para ver cómo está.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "update_store_settings",
    description:
      "Cambia ajustes generales de la tienda. Manda solo los campos a cambiar. logo_from_photo / banner_from_photo usan la " +
      "primera foto pendiente del chat (o la de logo_photo_number / banner_photo_number). description es texto (se guarda como párrafos). theme_color en hex (#0f402c). " +
      "whatsapp_order_message admite {nombre} {telefono} {productos} {total} {totalBs} {envio} {direccion} {comentarios} {metodoPago} (máx. 1000). " +
      "social_links: solo las redes a cambiar; url vacía la oculta. product_currency / display_currency: código ISO (USD, VES, COP, EUR…).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        description: { type: "string" },
        logo_from_photo: { type: "boolean" },
        banner_from_photo: { type: "boolean" },
        logo_photo_number: { type: "number" },
        banner_photo_number: { type: "number" },
        remove_banner: { type: "boolean" },
        theme_color: { type: "string" },
        is_accepting_orders: { type: "boolean" },
        is_visible: { type: "boolean" },
        whatsapp_order_message: { type: "string" },
        social_links: {
          type: "object",
          properties: { instagram: { type: "string" }, facebook: { type: "string" }, tiktok: { type: "string" } },
        },
        country_code: { type: "string", description: "ISO 2 letras (VE, CO, MX…)" },
        state: { type: "string" },
        city: { type: "string" },
        timezone: { type: "string", description: "IANA, ej. America/Caracas" },
        default_language: { type: "string", enum: ["es", "en", "pt", "fr"] },
        tax_rate: { type: "number", description: "% de impuesto; 0 lo quita" },
        tax_label: { type: "string" },
        product_currency: { type: "string" },
        display_currency: { type: "string" },
        show_dual_currency: { type: "boolean" },
        show_prices: { type: "boolean", description: "false = catálogo sin precios (oculta el precio en las tarjetas de productos); true lo vuelve a mostrar" },
        show_stock: { type: "boolean", description: "true = el catálogo muestra cuántas unidades quedan; false las oculta" },
        notify_weekly_report: { type: "boolean" },
      },
    },
  },
  {
    name: "set_business_hours",
    description:
      "Horario de la tienda. days: [{day 0=domingo…6=sábado, open \"08:00\", close \"20:00\", is_open}]. " +
      "all_days aplica el mismo horario a toda la semana. open_24h=true deja todos los días abierta 24 horas.",
    input_schema: {
      type: "object",
      properties: {
        days: {
          type: "array",
          items: {
            type: "object",
            properties: { day: { type: "number" }, open: { type: "string" }, close: { type: "string" }, is_open: { type: "boolean" } },
            required: ["day"],
          },
        },
        all_days: { type: "object", properties: { open: { type: "string" }, close: { type: "string" } } },
        open_24h: { type: "boolean" },
      },
    },
  },
  {
    name: "set_whatsapp_sellers",
    description:
      "Reemplaza los vendedores de WhatsApp del catálogo (los botones a los que el cliente escribe; máx. 3). " +
      "sellers: [{name, number con código de país, ej. +584141234567}]. Para agregar uno, manda los actuales + el nuevo.",
    input_schema: {
      type: "object",
      properties: {
        sellers: {
          type: "array",
          items: { type: "object", properties: { name: { type: "string" }, number: { type: "string" } }, required: ["name", "number"] },
        },
      },
      required: ["sellers"],
    },
  },
  {
    name: "set_order_notifications",
    description:
      "Notificaciones de WhatsApp de la tienda: order_received = aviso al dueño cuando entra un pedido (a recipient_number y, " +
      "si su plan lo permite, recipient_number_2); order_completed = aviso al cliente cuando su orden se marca pagada. " +
      "Manda solo lo que cambia.",
    input_schema: {
      type: "object",
      properties: {
        order_received: { type: "boolean" },
        order_completed: { type: "boolean" },
        recipient_number: { type: "string" },
        recipient_number_2: { type: "string", description: "vacío lo quita" },
      },
    },
  },
  {
    name: "manage_payment_method",
    description:
      "Métodos de pago del checkout. action: create (name, opcional details/discount), update (id o name), delete (id o name, con confirmación). " +
      "details según el método: transferencia {banco, numeroCuenta, tipoCuenta, titular, documento}; pago móvil {telefono, banco, documento}; " +
      "zelle {email, titular}; binance/paypal {email, titular}; efectivo/tarjeta {instrucciones}; otro {titular, numeroCuenta, instrucciones}. " +
      "adjustment: descuento o recargo al elegir ese método: {type: discount|surcharge|none, mode: percent|fixed, value}.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "number" },
        name: { type: "string" },
        new_name: { type: "string" },
        is_active: { type: "boolean" },
        details: { type: "object", additionalProperties: { type: "string" } },
        adjustment: {
          type: "object",
          properties: {
            type: { type: "string", enum: ["discount", "surcharge", "none"] },
            mode: { type: "string", enum: ["percent", "fixed"] },
            value: { type: "number" },
          },
        },
      },
      required: ["action"],
    },
  },
  {
    name: "manage_shipping_method",
    description:
      "Métodos de envío del checkout. action: create, update (id o name), delete (id o name). type: pickup (retiro en tienda), " +
      "delivery (delivery local) o shipping (envío nacional). fee en la moneda de la tienda. request_address pide la dirección al cliente.",
    input_schema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        id: { type: "string" },
        name: { type: "string" },
        new_name: { type: "string" },
        type: { type: "string", enum: ["pickup", "delivery", "shipping"] },
        fee: { type: "number" },
        instructions: { type: "string" },
        address: { type: "string" },
        is_active: { type: "boolean" },
        is_default: { type: "boolean" },
        request_address: { type: "boolean" },
      },
      required: ["action"],
    },
  },
  {
    name: "list_customers",
    description:
      "Clientes de la tienda: busca por nombre, apodo o teléfono (query) y devuelve sus datos de contacto, notas, " +
      "cuántas órdenes tiene, cuánto ha comprado y su última compra. Sin query lista los más recientes.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" }, limit: { type: "number", description: "máx. 20, default 10" } },
    },
  },
  {
    name: "list_expenses",
    description:
      "Gastos y facturas de proveedores de la tienda (sección Gastos y facturas): por mes (YYYY-MM, default el actual), " +
      "estado (pending = por pagar, paid = pagada, o el nombre de un estado propio de la tienda como \"A crédito\"), " +
      "búsqueda por proveedor/descripción/nº de factura, o solo las vencidas. Devuelve cada gasto (id, proveedor, monto, " +
      "abonado, falta, moneda, categoría, fechas, estado con su nombre en la tienda, archivos), totales por moneda " +
      "(pagado incluye abonos) y los estados que tiene la tienda.",
    input_schema: {
      type: "object",
      properties: {
        month: { type: "string", description: "YYYY-MM" },
        status: { type: "string", description: "pending, paid o el nombre de un estado propio" },
        query: { type: "string" },
        overdue_only: { type: "boolean", description: "solo por pagar con vencimiento pasado (de cualquier mes)" },
      },
    },
  },
  {
    name: "create_expense",
    description:
      "Registra un gasto o factura de proveedor. Si mandó la foto o el PDF de la factura, lee de ahí proveedor, nº, fecha, " +
      "monto y moneda, y adjúntala: attach_pending_photos usa las fotos pendientes del chat; attachment_urls son las URLs " +
      "de PDFs/planillas que vienen en el mensaje ([Adjuntó … url: …]). Categorías: mercancia, servicios, transporte, " +
      "alquiler, sueldos, impuestos, publicidad, otros. Moneda ISO (USD, VES, EUR, COP…), default la de la tienda.",
    input_schema: {
      type: "object",
      properties: {
        supplier: { type: "string" },
        amount: { type: "number" },
        currency: { type: "string" },
        category: { type: "string", enum: ["mercancia", "servicios", "transporte", "alquiler", "sueldos", "impuestos", "publicidad", "otros"] },
        description: { type: "string" },
        invoice_number: { type: "string" },
        issue_date: { type: "string", description: "YYYY-MM-DD, default hoy" },
        status: { type: "string", description: "pending, paid o el nombre de un estado propio de la tienda (ej. \"A crédito\"), default paid" },
        paid_amount: { type: "number", description: "total abonado hasta ahora de una factura por pagar (pagos por partes)" },
        due_date: { type: "string", description: "YYYY-MM-DD, solo si está por pagar" },
        notes: { type: "string" },
        attach_pending_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        attachment_urls: { type: "array", items: { type: "string" } },
      },
      required: ["supplier", "amount"],
    },
  },
  {
    name: "update_expense",
    description:
      "Edita un gasto (por su id de list_expenses): manda solo los campos a cambiar. Para marcar como pagada: status paid " +
      "(paid_at = hoy si no se indica). Para un pago parcial usa add_payment (o paid_amount con el total abonado); si con " +
      "eso se completa el monto, queda pagada. attach_pending_photos / attachment_urls agregan archivos.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        supplier: { type: "string" },
        amount: { type: "number" },
        currency: { type: "string" },
        category: { type: "string", enum: ["mercancia", "servicios", "transporte", "alquiler", "sueldos", "impuestos", "publicidad", "otros"] },
        description: { type: "string" },
        invoice_number: { type: "string" },
        issue_date: { type: "string" },
        status: { type: "string", description: "pending, paid o el nombre de un estado propio de la tienda (ej. \"A crédito\")" },
        paid_amount: { type: "number", description: "total abonado hasta ahora de una factura por pagar (pagos por partes)" },
        add_payment: { type: "number", description: "suma un abono a lo ya abonado (\"le pagué 200 más a X\")" },
        due_date: { type: "string", description: "YYYY-MM-DD, vacío para quitarla" },
        paid_at: { type: "string" },
        notes: { type: "string" },
        attach_pending_photos: { type: "boolean" },
        photo_numbers: { type: "array", items: { type: "number" }, description: "Números de las fotos pendientes a usar (Foto 1, Foto 2…). Omitir = todas." },
        attachment_urls: { type: "array", items: { type: "string" } },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_expense",
    description: "Elimina un gasto por su id (solo con confirmación explícita del dueño).",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
  // ── Descuentos y cupones (Productos → Descuentos en el panel) ──────────────
  {
    name: "apply_discount",
    description:
      "Descuento masivo con el precio normal tachado (lo mismo que Productos → Descuentos en el panel). " +
      "mode: percent (value = % de descuento, ej. 20), amount (value = monto a restar, ej. 1.5) o clear (quita las ofertas). " +
      "Alcance: todo el catálogo (sin category_ids ni product_ids), unas categorías (category_ids) o unos productos (product_ids). " +
      "Se calcula siempre desde el precio normal (no acumula) y también aplica a las variantes. " +
      "Primero llama con confirmed=false: devuelve cuántos productos cambian y ejemplos; díselo al dueño y aplica con confirmed=true. " +
      "Los productos en oferta salen en la pestaña Ofertas del catálogo (offers_url).",
    input_schema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["percent", "amount", "clear"] },
        value: { type: "number" },
        category_ids: { type: "array", items: { type: "number" } },
        product_ids: { type: "array", items: { type: "number" } },
        confirmed: { type: "boolean" },
      },
      required: ["mode", "confirmed"],
    },
  },
  {
    name: "list_offers",
    description: "Lista los productos que hoy tienen oferta (precio normal tachado), con su precio y precio de oferta, y el link a la pestaña Ofertas del catálogo.",
    input_schema: { type: "object", properties: { limit: { type: "number" } } },
  },
  {
    name: "list_coupons",
    description: "Lista los cupones de descuento de la tienda: código, % o monto, compra mínima, vencimiento, usos y si está activo.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_coupon",
    description:
      "Crea un cupón que el comprador escribe en el checkout del catálogo (o el vendedor en el POS). " +
      "code: 3 a 30 letras, números, - o _ (se guarda en mayúsculas). value_type: percent (value = %, 1 a 100) o fixed (value = monto). " +
      "Opcionales: min_order (compra mínima), min_items (mínimo de artículos), usage_limit (máximo de usos en total), usage_limit_per_customer (usos por cliente, según su teléfono), " +
      "max_discount_total (tope del monto total descontado), applies_to (order = todo el pedido; products + product_ids o categories + category_ids = solo esos productos), " +
      "ends_at (fecha de vencimiento YYYY-MM-DD, vence al final de ese día), name (título que ve el cliente).",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        usage_limit: { type: "number" },
        ends_at: { type: "string" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["order", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        usage_limit_per_customer: { type: "number" },
        max_discount_total: { type: "number" },
        name: { type: "string" },
      },
      required: ["code", "value_type", "value"],
    },
  },
  {
    name: "update_coupon",
    description:
      "Edita un cupón por su código: is_active (pausar/activar), value_type, value, min_order, min_items, usage_limit (0 = ilimitado), usage_limit_per_customer (0 = sin límite), " +
      "max_discount_total (0 = sin tope), applies_to (+ product_ids / category_ids), ends_at (YYYY-MM-DD o \"\" para quitar el vencimiento), new_code, name.",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string" },
        is_active: { type: "boolean" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        usage_limit: { type: "number" },
        ends_at: { type: "string" },
        new_code: { type: "string" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["order", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        usage_limit_per_customer: { type: "number" },
        max_discount_total: { type: "number" },
        name: { type: "string" },
      },
      required: ["code"],
    },
  },
  {
    name: "delete_coupon",
    description: "Elimina un cupón por su código. Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó (para dejar de usarlo basta pausarlo con update_coupon is_active=false).",
    input_schema: {
      type: "object",
      properties: { code: { type: "string" }, confirmed: { type: "boolean" } },
      required: ["code", "confirmed"],
    },
  },
  {
    name: "list_discounts",
    description:
      "Lista TODOS los descuentos de la tienda (Productos → Descuentos): cupones (code), descuento por valor del pedido (order_value), " +
      "descuento automático (automatic: pone en oferta los productos mientras está vigente) y entrega gratuita (free_shipping), con su estado, " +
      "a qué aplican, requisitos, usos y fechas.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "create_discount",
    description:
      "Crea un descuento que no es cupón (para cupones usa create_coupon). type: " +
      "order_value = se descuenta solo en el checkout cuando el pedido llega a min_order y/o min_items (pide al menos uno); " +
      "automatic = pone en oferta (precio normal tachado) todos los productos (applies_to=all) o product_ids / category_ids mientras esté vigente, y los devuelve a su precio al terminar o pausarse; " +
      "free_shipping = el envío sale gratis si el pedido llega a min_order / min_items (sin value). " +
      "value_type percent (value 1-100; automatic 1-99) o fixed (monto). name es el título que ve el cliente. " +
      "Opcionales: starts_at / ends_at (YYYY-MM-DD; empieza al inicio y vence al final de ese día en la zona de la tienda).",
    input_schema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["order_value", "automatic", "free_shipping"] },
        name: { type: "string" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["all", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        starts_at: { type: "string" },
        ends_at: { type: "string" },
      },
      required: ["type", "name"],
    },
  },
  {
    name: "update_discount",
    description:
      "Edita un descuento por su id (de list_discounts): is_active (pausar/activar), name, value_type, value, min_order, min_items, applies_to, product_ids, category_ids, starts_at, ends_at (\"\" quita el vencimiento). " +
      "Un descuento automático actualiza sus ofertas al guardar. Para cupones también sirve update_coupon.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "number" },
        is_active: { type: "boolean" },
        name: { type: "string" },
        value_type: { type: "string", enum: ["percent", "fixed"] },
        value: { type: "number" },
        min_order: { type: "number" },
        min_items: { type: "number" },
        applies_to: { type: "string", enum: ["order", "all", "products", "categories"] },
        product_ids: { type: "array", items: { type: "number" } },
        category_ids: { type: "array", items: { type: "number" } },
        starts_at: { type: "string" },
        ends_at: { type: "string" },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_discount",
    description: "Elimina un descuento por su id. Irreversible: SOLO con confirmed=true después de que el dueño lo confirmó (para dejar de usarlo basta pausarlo con update_discount is_active=false). Un automático devuelve sus productos al precio normal.",
    input_schema: {
      type: "object",
      properties: { id: { type: "number" }, confirmed: { type: "boolean" } },
      required: ["id", "confirmed"],
    },
  },
];

interface Ctx {
  supportFeedback?: Awaited<ReturnType<typeof notifySupport>>;
  reports: Map<string, { sent: true; filename: string } | { created: true; url: string }>;
  link: Link;
  shopName: string;
  shopUrl: string;
  pendingPhotos: string[];
  /** Fotos pendientes que alguna tool ya usó (salen de pendientes al terminar). */
  usedPhotos: Set<string>;
  /** Fotos que el bot mandó al chat (send_products), para el registro del panel. */
  sentMedia: Media[];
}

/** Subdominios/rutas que no pueden ser slug (misma lista que la RPC change_tenant_slug). */
const RESERVED_SLUGS = new Set([
  "www", "api", "app", "auth", "admin", "mail", "blog", "help", "ayuda", "docs",
  "landing", "internal", "static", "cdn", "status", "dev", "test", "staging",
  "soporte", "support", "checkout", "order", "product", "pago", "pagos", "cuenta",
]);

/** "Tienda Al Mayor" → "tienda-al-mayor" (sin acentos, solo a-z 0-9 y guiones). */
function slugify(v: unknown): string {
  return String(v ?? "").trim().toLowerCase()
    .replace(/^https?:\/\//, "").replace(/\.catalogohoy\.com.*$/, "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ñ/g, "n")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Consulta HogQL a PostHog (mismo proyecto y llave que posthog-analytics). */
// deno-lint-ignore no-explicit-any
async function hogql(query: string): Promise<any[][]> {
  const res = await fetch("https://us.posthog.com/api/projects/@current/query/", {
    method: "POST",
    headers: { Authorization: `Bearer ${POSTHOG_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
  });
  if (!res.ok) throw new Error(`PostHog ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).results ?? [];
}

const totalStock = (p: { stock: number | null; sizes?: { stock?: number }[]; is_sized?: boolean }) =>
  p.is_sized ? (p.sizes ?? []).reduce((acc, s) => acc + (Number(s.stock) || 0), 0) : p.stock;

/** Todos los productos de la tienda (pagina de a 1000: PostgREST corta ahí aunque pidas más). */
// deno-lint-ignore no-explicit-any
async function allProducts(tenantId: number, cols: string, max = 10000): Promise<{ rows: any[] } | { error: string }> {
  // deno-lint-ignore no-explicit-any
  const rows: any[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await admin.from("products").select(cols).eq("tenant_id", tenantId)
      .order("position", { ascending: true, nullsFirst: false }).order("id").range(from, from + 999);
    if (error) return { error: error.message };
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return { rows };
}

/** Ids (de los dados) que están en al menos una categoría real (no "Ver todo"). */
async function idsWithCategory(ids: number[]): Promise<Set<number>> {
  const out = new Set<number>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from("product_categories").select("product_id, categories!inner(is_view_all)")
      .in("product_id", ids.slice(i, i + 300)).eq("categories.is_view_all", false);
    for (const l of data ?? []) out.add(l.product_id);
  }
  return out;
}

/** Productos de la tienda que cumplen los filtros de list_products (todos combinados). */
// deno-lint-ignore no-explicit-any
async function findProducts(tenantId: number, a: Record<string, any>, extraCols = ""): Promise<{ rows: any[] } | { error: string }> {
  const sorts: Record<string, [string, boolean]> = {
    catalog: ["position", true], newest: ["created_at", false], price_asc: ["price", true],
    price_desc: ["price", false], name: ["name", true],
  };
  const [col, asc] = sorts[String(a.sort)] ?? sorts.catalog;
  const cat = Number(a.category_id) || 0;
  let q = admin.from("products")
    .select(`id, name, price, price_promotional, stock, is_sized, sizes, is_hidden, is_sold_out, photos${extraCols ? `, ${extraCols}` : ""}${cat ? ", product_categories!inner(category_id)" : ""}`)
    .eq("tenant_id", tenantId).order(col, { ascending: asc }).limit(2000);
  if (cat) q = q.eq("product_categories.category_id", cat);
  if (a.search?.trim()) q = q.ilike("search_blob", `%${a.search.trim()}%`);
  if (typeof a.hidden === "boolean") q = q.eq("is_hidden", a.hidden);
  if (a.min_price !== undefined) q = q.gte("price", Number(a.min_price));
  if (a.max_price !== undefined) q = q.lte("price", Number(a.max_price));
  const { data, error } = await q;
  if (error) return { error: error.message };
  // deno-lint-ignore no-explicit-any
  let rows = (data ?? []) as any[];
  if (typeof a.has_photos === "boolean") rows = rows.filter((r) => ((r.photos ?? []).length > 0) === a.has_photos);
  if (a.on_sale === true) rows = rows.filter((r) => Number(r.price_promotional) > 0);
  if (a.no_category === true) {
    const withCat = await idsWithCategory(rows.map((r) => r.id));
    rows = rows.filter((r) => !withCat.has(r.id));
  }
  if (a.stock) {
    rows = rows.filter((r) => {
      const s = totalStock(r);
      if (a.stock === "unlimited") return s === null;
      if (a.stock === "out_of_stock") return r.is_sold_out || s === 0;
      if (a.stock === "low") return s !== null && s > 0 && s <= 5;
      return !r.is_sold_out && (s === null || s > 0); // in_stock
    });
  }
  return { rows };
}

/** Links al producto: ficha pública del catálogo y edición en el panel. */
function productLinks(shopUrl: string, id: number) {
  return shopUrl ? { public_url: `${shopUrl}/product/${id}`, admin_url: `${shopUrl}/admin/products/edit/${id}` } : {};
}

async function relinkCategories(productId: number, categoryIds: number[]) {
  await admin.from("product_categories").delete().eq("product_id", productId);
  if (categoryIds.length) {
    await admin.from("product_categories").insert(
      categoryIds.map((cid, i) => ({ product_id: productId, category_id: cid, position: i })),
    );
  }
}

async function ownCategoryIds(tenantId: number, ids: unknown): Promise<number[]> {
  if (!Array.isArray(ids) || !ids.length) return [];
  const { data } = await admin.from("categories").select("id").eq("tenant_id", tenantId).in("id", ids.map(Number));
  return (data ?? []).map((c) => c.id);
}

// ── Órdenes: mismas reglas que el panel (order.service.ts) ──────────────────
// completed y credit ya sacaron la mercancía del inventario; pending y
// cancelled no lo tocan. Cruzar esa frontera descuenta o repone stock.
const deductsStock = (status?: string | null) => status === "completed" || status === "credit";
const ORDER_FIELDS =
  "id, order_number, name, phone, email, status, stage_id, source, products, total_usd, total_bs, payment_method, payments, shipping_method, shipping_address, shipping_fee, discount_amount, comments, created_at";

// ── Estados de orden de la tienda (order_stages, igual que el panel) ─────────
// Los 4 base (con el nombre/color/orden que les puso la tienda) + los propios.
// Un estado propio se comporta como su base_status (stock, métricas, avisos):
// la orden guarda status = base y stage_id = el propio.
const BASE_STATUSES = ["pending", "completed", "credit", "cancelled"];
const BASE_STATUS_META: Record<string, { label: string; color: string }> = {
  pending: { label: "Pendiente", color: "#fb923c" },
  completed: { label: "Completada", color: "#22c55e" },
  credit: { label: "A crédito", color: "#3b82f6" },
  cancelled: { label: "Cancelada", color: "#ef4444" },
};
const STAGE_COLORS = [
  "#fb923c", "#22c55e", "#3b82f6", "#ef4444", "#8b5cf6", "#ec4899",
  "#06b6d4", "#14b8a6", "#eab308", "#6366f1", "#64748b", "#a16207",
];
const COLOR_NAMES: Record<string, string> = {
  naranja: "#fb923c", verde: "#22c55e", azul: "#3b82f6", rojo: "#ef4444", morado: "#8b5cf6", violeta: "#8b5cf6",
  rosado: "#ec4899", rosa: "#ec4899", celeste: "#06b6d4", cian: "#06b6d4", turquesa: "#14b8a6", amarillo: "#eab308",
  indigo: "#6366f1", gris: "#64748b", marron: "#a16207", cafe: "#a16207",
};
/** Otros nombres con los que el dueño llama a los estados base. */
const BASE_ALIASES: Record<string, string> = {
  pendiente: "pending", nueva: "pending", completada: "completed", pagada: "completed", entregada: "completed",
  "a credito": "credit", credito: "credit", "por cobrar": "credit", fiada: "credit", cancelada: "cancelled", anulada: "cancelled",
};

interface StatusDef {
  key: string; label: string; color: string; base_status: string; custom: boolean; hidden: boolean; position: number;
  row_id: string | null;
}

const statusBehavior = (status: string) => ({
  counts_as_sale: status !== "cancelled", deducts_stock: deductsStock(status), paid: status === "completed",
});

/** Comportamiento escalonado como los checks del panel: pagada ⇒ descuenta stock ⇒ cuenta como venta. */
function statusFromFlags(a: Record<string, unknown>): string {
  if (a.paid === true) return "completed";
  if (a.deducts_stock === true) return "credit";
  if (a.counts_as_sale === false) return "cancelled";
  return "pending";
}

async function statusDefs(tenantId: number): Promise<StatusDef[]> {
  const { data } = await admin.from("order_stages")
    .select("id, label, color, base_status, position, is_hidden, system_status").eq("tenant_id", tenantId);
  const rows = data ?? [];
  const defs: StatusDef[] = BASE_STATUSES.map((status, i) => {
    const row = rows.find((r) => r.system_status === status);
    return {
      key: status, label: row?.label ?? BASE_STATUS_META[status].label, color: row?.color ?? BASE_STATUS_META[status].color,
      base_status: status, custom: false, hidden: status === "pending" ? false : !!row?.is_hidden,
      position: row?.position ?? (i === 0 ? -1000 : 1000 + i), row_id: row?.id ?? null,
    };
  });
  for (const r of rows) {
    if (r.system_status) continue;
    defs.push({
      key: r.id, label: r.label, color: r.color, base_status: r.base_status, custom: true, hidden: !!r.is_hidden,
      position: r.position, row_id: r.id,
    });
  }
  return defs.sort((x, y) => x.position - y.position);
}

/** Busca un estado por su clave (pending…/id) o por su nombre (el de la tienda o el de siempre). */
function findStatus(defs: StatusDef[], input: unknown): StatusDef | null {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  const n = normLabel(raw);
  return defs.find((d) => d.key === raw)
    ?? defs.find((d) => normLabel(d.label) === n)
    ?? defs.find((d) => !d.custom && d.key === BASE_ALIASES[n])
    ?? null;
}

/** Nombre con que la tienda ve el estado de una orden. */
function statusLabel(defs: StatusDef[], status: string, stageId?: string | null): string {
  const def = (stageId && defs.find((d) => d.custom && d.key === stageId)) || defs.find((d) => d.key === status);
  return def?.label ?? status;
}

const statusView = (d: StatusDef) => ({
  key: d.key, name: d.label, color: d.color, custom: d.custom, hidden: d.hidden,
  behaves_like: d.base_status, ...statusBehavior(d.base_status),
});

/** Guarda el orden completo de los estados (mismo formato que el editor del panel). */
async function saveStatusOrder(tenantId: number, defs: StatusDef[]) {
  for (const [position, d] of defs.entries()) {
    const row = { label: d.label, color: d.color, base_status: d.base_status, position, is_hidden: d.hidden };
    const { error } = d.row_id
      ? await admin.from("order_stages").update(row).eq("id", d.row_id).eq("tenant_id", tenantId)
      : await admin.from("order_stages").insert({ ...row, tenant_id: tenantId, system_status: d.custom ? null : d.base_status });
    if (error) return error.message;
  }
  return null;
}

// deno-lint-ignore no-explicit-any
async function moveStock(tenantId: number, items: any[], dir: "deduct" | "restore") {
  if (!items?.length) return;
  const payload = items.map((it) => ({
    productId: it.productId, quantity: it.quantity ?? 0, size: it.size ?? null, variantId: it.variantId ?? null,
  }));
  const { error } = await admin.rpc(dir === "deduct" ? "decrement_product_stock" : "increment_product_stock", {
    p_tenant_id: tenantId, p_items: payload,
  });
  if (error) console.error("[wa-store-bot] stock", dir, error.message);
}

/** Tasa activa del tenant si usa doble moneda (Venezuela); 0 si no aplica. */
async function dualRate(tenantId: number): Promise<number> {
  const [{ data: cfg }, { data: t }, { data: rates }] = await Promise.all([
    admin.from("tenant_currency_config").select("show_dual_currency, exchange_rate_type, custom_rate").eq("tenant_id", tenantId).maybeSingle(),
    admin.from("tenants").select("country_code").eq("id", tenantId).maybeSingle(),
    admin.from("exchange_rates").select("bcv_usd, bcv_eur").eq("id", 1).maybeSingle(),
  ]);
  const dual = cfg ? !!cfg.show_dual_currency : t?.country_code === "VE";
  if (!dual) return 0;
  const type = cfg?.exchange_rate_type ?? "bcv_usd";
  const rate = type === "custom" ? cfg?.custom_rate : type === "bcv_eur" ? rates?.bcv_eur : rates?.bcv_usd;
  return Number(rate) || 0;
}

/** Arma los ítems de la orden con el formato del panel a partir de lo que pidió el dueño. */
// deno-lint-ignore no-explicit-any
async function buildOrderItems(tenantId: number, raw: any[]): Promise<{ items?: any[]; error?: string }> {
  const ids = raw.map((r) => Number(r.product_id)).filter(Boolean);
  const { data } = ids.length
    ? await admin.from("products").select("id, name, price, price_promotional, photos, sku, is_sized, sizes, is_variant, variants")
      .eq("tenant_id", tenantId).in("id", ids)
    : { data: [] };
  // deno-lint-ignore no-explicit-any
  const byId = new Map((data ?? []).map((p: any) => [p.id, p]));
  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  for (const r of raw) {
    const quantity = Math.max(Number(r.quantity) || 1, 1);
    if (!r.product_id) {
      const name = String(r.name ?? "").trim();
      if (!name) return { error: "Cada ítem necesita product_id o un nombre" };
      const price = Number(r.price) || 0;
      items.push({
        sku: null, name, size: null, photo: null, price, total: price * quantity, addons: null, quantity,
        productId: null, isCustom: true, tierTitle: null, variantId: null, variantName: null,
      });
      continue;
    }
    const p = byId.get(Number(r.product_id));
    if (!p) return { error: `Producto ${r.product_id} no encontrado en esta tienda` };
    // deno-lint-ignore no-explicit-any
    let variant: any = null;
    if (r.variant) {
      const v = String(r.variant).trim().toLowerCase();
      // deno-lint-ignore no-explicit-any
      variant = (p.variants ?? []).find((x: any) => String(x.name ?? "").trim().toLowerCase() === v);
      // deno-lint-ignore no-explicit-any
      if (!variant) return { error: `«${p.name}» no tiene la variante «${r.variant}». Tiene: ${(p.variants ?? []).map((x: any) => x.name).join(", ") || "ninguna"}` };
    } else if (p.is_variant && (p.variants ?? []).length) {
      // deno-lint-ignore no-explicit-any
      return { error: `Indica la variante de «${p.name}»: ${(p.variants ?? []).map((x: any) => x.name).join(", ")}` };
    }
    // deno-lint-ignore no-explicit-any
    const sizes = (variant ? variant.sizes : p.is_sized ? p.sizes : []) as any[] ?? [];
    let size: string | null = null;
    if (r.size) {
      const sz = String(r.size).trim().toLowerCase();
      size = sizes.find((x) => String(x.name ?? "").trim().toLowerCase() === sz)?.name ?? null;
      if (!size) return { error: `«${p.name}» no tiene la talla «${r.size}». Tiene: ${sizes.map((x) => x.name).join(", ") || "ninguna"}` };
    } else if (sizes.length) {
      return { error: `Indica la talla de «${p.name}»: ${sizes.map((x) => x.name).join(", ")}` };
    }
    const catalogPrice = variant
      ? Number(variant.price) || Number(p.price) || 0
      : Number(p.price_promotional) > 0 ? Number(p.price_promotional) : Number(p.price) || 0;
    const price = r.price !== undefined ? Number(r.price) || 0 : catalogPrice;
    items.push({
      sku: (variant?.sku ?? p.sku) || null, name: p.name, size,
      photo: ((variant?.photos ?? p.photos ?? []) as string[]).find((u) => !isVideoUrl(u)) ?? null,
      price, total: Math.round(price * quantity * 100) / 100, addons: null, quantity,
      productId: p.id, isCustom: false, tierTitle: null,
      variantId: variant?.id ?? null, variantName: variant?.name ?? null,
    });
  }
  return { items };
}

// deno-lint-ignore no-explicit-any
const itemsTotal = (items: any[]) => Math.round(items.reduce((acc, it) => acc + (Number(it.total) || 0), 0) * 100) / 100;

// deno-lint-ignore no-explicit-any
function orderView(o: any, shopUrl: string) {
  return {
    ...o,
    // deno-lint-ignore no-explicit-any
    products: ((o.products ?? []) as any[]).map((p) => ({
      product_id: p.productId ?? null, name: p.name, quantity: p.quantity, price: p.price, total: p.total,
      size: p.size ?? undefined, variant: p.variantName ?? undefined,
    })),
    admin_url: shopUrl ? `${shopUrl}/admin/orders` : undefined,
  };
}

/** Sube un archivo a WhatsApp y lo manda como documento. Devuelve el error, o null si salió. */
async function sendDocument(phone: string, file: Blob, filename: string): Promise<{ error: string } | null> {
  const form = new FormData();
  form.set("messaging_product", "whatsapp");
  form.set("type", file.type);
  form.set("file", file, filename);
  const uploaded = await fetch(`https://graph.facebook.com/${API_VERSION}/${NOTIFY_PNID}/media`, {
    method: "POST", headers: { Authorization: "Bearer " + WHATSAPP_TOKEN }, body: form,
  });
  if (!uploaded.ok) return { error: "WhatsApp no pudo cargar el archivo." };
  const { id } = await uploaded.json();
  if (!id) return { error: "WhatsApp no devolvió el identificador del documento." };
  const { ok, data } = await graph(`${NOTIFY_PNID}/messages`, {
    messaging_product: "whatsapp", to: phone, type: "document", document: { id, filename },
  });
  if (!ok || !data.messages?.[0]?.id) return { error: "WhatsApp no confirmó el envío del documento." };
  return null;
}

async function findOrder(tenantId: number, a: Record<string, unknown>) {
  let q = admin.from("orders").select(ORDER_FIELDS).eq("tenant_id", tenantId);
  if (a.order_number) q = q.eq("order_number", Number(a.order_number));
  else if (a.id) q = q.eq("id", Number(a.id));
  else return null;
  const { data } = await q.maybeSingle();
  return data;
}

/**
 * Fotos pendientes a usar: las de `nums` (1 = Foto 1 del mensaje) o todas si no
 * se indican. Así cada foto de una ráfaga puede ir a un producto distinto.
 */
function pickPhotos(ctx: Ctx, nums?: unknown): string[] {
  const list = Array.isArray(nums) && nums.length
    ? [...new Set(nums.map(Number))].map((n) => ctx.pendingPhotos[n - 1]).filter((u): u is string => !!u)
    : ctx.pendingPhotos;
  list.forEach((u) => ctx.usedPhotos.add(u));
  return [...list];
}

/** Números de foto fuera de rango (para avisarle al modelo en vez de ignorarlos). */
function badPhotoNumbers(ctx: Ctx, ...groups: unknown[]): number[] {
  const bad: number[] = [];
  for (const g of groups) {
    for (const n of Array.isArray(g) ? g.map(Number) : []) {
      if (!Number.isInteger(n) || n < 1 || n > ctx.pendingPhotos.length) bad.push(n);
    }
  }
  return bad;
}

/** variants [{name, price, stock?, photo_numbers?}] → formato de products.variants (conserva ids por nombre). */
// deno-lint-ignore no-explicit-any
function buildVariants(ctx: Ctx, input: any[], current: any[] = []): Record<string, unknown>[] {
  return input.filter((v) => String(v?.name ?? "").trim()).map((v) => {
    const name = String(v.name).trim();
    const prev = current.find((x) => String(x?.name ?? "").trim().toLowerCase() === name.toLowerCase());
    const photos = Array.isArray(v.photo_numbers) && v.photo_numbers.length ? imagesFirst(pickPhotos(ctx, v.photo_numbers)) : (prev?.photos ?? []);
    return {
      id: prev?.id ?? crypto.randomUUID(),
      sku: prev?.sku ?? null,
      name,
      price: Number(v.price) || 0,
      originalPrice: v.original_price === undefined || v.original_price === null
        ? (prev?.originalPrice ?? 0)
        : (Number(v.original_price) > (Number(v.price) || 0) ? Number(v.original_price) : 0),
      photos,
      stock: v.stock === undefined || v.stock === null ? (prev?.stock ?? null) : Number(v.stock),
      sizes: prev?.sizes ?? [],
      isHidden: prev?.isHidden ?? false,
    };
  });
}

/** Ventas pagadas agrupadas por categoría (unidades, monto y órdenes). Un producto en varias categorías suma en cada una. */
// deno-lint-ignore no-explicit-any
async function salesByCategory(tenantId: number, orders: any[], onlyCategory: number) {
  const ids = [...new Set(orders.flatMap((o) => (o.products ?? []).map((it: { productId?: unknown }) => Number(it.productId)).filter(Boolean)))];
  const cats = new Map<number, { id: number; name: string }[]>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data } = await admin.from("product_categories").select("product_id, categories!inner(id, name, tenant_id, is_view_all)")
      .in("product_id", ids.slice(i, i + 300)).eq("categories.tenant_id", tenantId).eq("categories.is_view_all", false);
    // deno-lint-ignore no-explicit-any
    for (const r of (data ?? []) as any[]) {
      const list = cats.get(r.product_id) ?? [];
      list.push({ id: r.categories.id, name: r.categories.name });
      cats.set(r.product_id, list);
    }
  }
  const NONE = { id: 0, name: "Sin categoría (o producto borrado)" };
  const groups = new Map<number, { category_id: number | null; category: string; units: number; total: number; orders: Set<number>; products: Map<string, { name: string; units: number; total: number }> }>();
  for (const o of orders) {
    // deno-lint-ignore no-explicit-any
    for (const it of (o.products ?? []) as any[]) {
      const list = cats.get(Number(it.productId)) ?? [NONE];
      for (const c of list) {
        if (onlyCategory && c.id !== onlyCategory) continue;
        const g = groups.get(c.id) ?? { category_id: c.id || null, category: c.name, units: 0, total: 0, orders: new Set<number>(), products: new Map() };
        const q = Number(it.quantity) || 0;
        const t = Number(it.total) || 0;
        g.units += q;
        g.total += t;
        g.orders.add(o.id);
        const key = String(it.productId ?? it.name);
        const p = g.products.get(key) ?? { name: it.name, units: 0, total: 0 };
        p.units += q;
        p.total += t;
        g.products.set(key, p);
        groups.set(c.id, g);
      }
    }
  }
  const out = [...groups.values()].sort((x, y) => y.total - x.total).map((g) => ({
    category_id: g.category_id, category: g.category, units: g.units, total: Math.round(g.total * 100) / 100, orders: g.orders.size,
    products: [...g.products.values()].sort((x, y) => y.units - x.units).slice(0, onlyCategory ? 50 : 3)
      .map((p) => ({ ...p, total: Math.round(p.total * 100) / 100 })),
  }));
  return {
    sales_by_category: out,
    category_note: "Órdenes pagadas del período. Un producto que está en varias categorías suma en cada una, así que las categorías no se suman entre sí. " +
      "units = unidades vendidas; orders = órdenes con al menos un producto de la categoría.",
  };
}

type OfferOp = { kind: "clear" } | { kind: "fixed"; price: number } | { kind: "percent"; value: number } | { kind: "amount"; value: number };
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Oferta pedida en bulk_edit_products: discount_amount, discount_percent o price_promotional (0 = quitar). */
// deno-lint-ignore no-explicit-any
function offerOp(a: Record<string, any>): OfferOp | { error: string } | null {
  const given = ["discount_amount", "discount_percent", "price_promotional"].filter((k) => a[k] !== undefined && a[k] !== null);
  if (given.length > 1) return { error: "Usa solo uno: discount_amount, discount_percent o price_promotional" };
  if (a.discount_percent !== undefined && a.discount_percent !== null) {
    const v = Number(a.discount_percent);
    if (!(v > 0 && v < 100)) return { error: "discount_percent debe estar entre 0 y 100" };
    return { kind: "percent", value: v };
  }
  if (a.discount_amount !== undefined && a.discount_amount !== null) {
    const v = Number(a.discount_amount);
    if (!(v > 0)) return { error: "discount_amount debe ser mayor que 0" };
    return { kind: "amount", value: v };
  }
  if (a.price_promotional !== undefined && a.price_promotional !== null) {
    const v = Number(a.price_promotional);
    return v > 0 ? { kind: "fixed", price: v } : { kind: "clear" };
  }
  return null;
}

/** Precio de oferta desde un precio normal; undefined = no aplica (quedaría en 0 o no baja). null = quitar la oferta. */
function offerPrice(base: number, op: OfferOp): number | null | undefined {
  if (op.kind === "clear") return null;
  const v = op.kind === "fixed" ? op.price : op.kind === "percent" ? round2(base * (1 - op.value / 100)) : round2(base - op.value);
  return v > 0 && v < base ? v : undefined;
}

function productOffer(price: number, op: OfferOp): number | null | undefined {
  return offerPrice(price, op);
}

/** Aplica la oferta a cada variante: price = oferta y originalPrice = precio normal (tachado). Conserva fotos, tallas y stock.
 *  Precio fijo: solo a las variantes que cuestan lo mismo que el producto. Quitar: price vuelve a originalPrice. */
// deno-lint-ignore no-explicit-any
function offerVariants(variants: any[], op: OfferOp, productPrice: number): { variants: any[]; changed: number; skipped: number } {
  let changed = 0;
  let skipped = 0;
  const out = variants.map((v) => {
    const orig = Number(v.originalPrice) || 0;
    const cur = Number(v.price) || 0;
    const base = orig > cur ? orig : cur;
    if (op.kind === "clear") {
      if (orig > 0) { changed++; return { ...v, price: orig > cur ? orig : cur, originalPrice: 0 }; }
      return v;
    }
    if (op.kind === "fixed" && base !== productPrice) { skipped++; return v; }
    const offer = offerPrice(base, op);
    if (offer === undefined || offer === null) { skipped++; return v; }
    if (offer === cur && orig === base) return v;
    changed++;
    return { ...v, price: offer, originalPrice: base };
  });
  return { variants: out, changed, skipped };
}

// deno-lint-ignore no-explicit-any
function offerExample(r: any, patch: Record<string, any>) {
  // deno-lint-ignore no-explicit-any
  const fmt = (vs: any[]) => (vs ?? []).slice(0, 4).map((v) => `${v.name}: ${v.price}${Number(v.originalPrice) > Number(v.price) ? ` (antes ${v.originalPrice})` : ""}`);
  return {
    name: r.name, price: r.price,
    offer_before: r.price_promotional ?? null,
    offer_after: "price_promotional" in patch ? patch.price_promotional : r.price_promotional ?? null,
    ...(patch.variants ? { variants_before: fmt(r.variants), variants_after: fmt(patch.variants) } : {}),
  };
}

// deno-lint-ignore no-explicit-any
function productFields(a: Record<string, any>): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (a.name !== undefined) p.name = String(a.name).trim();
  if (a.description !== undefined) p.description = a.description;
  if (a.price !== undefined) p.price = Number(a.price) || 0;
  if (a.price_promotional !== undefined) p.price_promotional = Number(a.price_promotional) > 0 ? Number(a.price_promotional) : null;
  if (a.stock !== undefined) p.stock = a.stock === null ? null : Number(a.stock);
  if (a.unlimited_stock === true) { p.stock = null; p.is_sold_out = false; }
  if (a.is_hidden !== undefined) p.is_hidden = !!a.is_hidden;
  if (a.is_sold_out !== undefined) p.is_sold_out = !!a.is_sold_out;
  if (Array.isArray(a.wholesale_tiers)) {
    // deno-lint-ignore no-explicit-any
    p.wholesale_tiers = a.wholesale_tiers.map((t: any) => ({ title: String(t.title ?? "").trim(), price: Number(t.price) || 0 }));
    p.is_wholesale = a.wholesale_tiers.length > 0;
  }
  if (Array.isArray(a.sizes)) {
    // deno-lint-ignore no-explicit-any
    p.sizes = a.sizes.map((s: any) => ({ name: String(s.name ?? ""), stock: s.stock === undefined ? null : Number(s.stock) }));
    p.is_sized = a.sizes.length > 0;
    if (a.sizes.length) p.stock = null;
  }
  return p;
}

const PRODUCT_DETAIL =
  "id, name, description, price, price_promotional, stock, is_sized, sizes, is_variant, variants, is_wholesale, wholesale_tiers, photos, is_hidden, is_sold_out, sku, product_categories(categories(id, name))";

// deno-lint-ignore no-explicit-any
function productCaption(p: any, shopUrl: string): string {
  const money = (n: unknown) => `$${Number(n) || 0}`;
  const lines = [`*${p.name}*`];
  const promo = Number(p.price_promotional) > 0;
  lines.push(`💲 ${promo ? `${money(p.price_promotional)} (antes ${money(p.price)})` : money(p.price)}`);
  if (p.is_sized && (p.sizes ?? []).length) {
    // deno-lint-ignore no-explicit-any
    lines.push(`📏 Tallas: ${p.sizes.map((s: any) => `${s.name} (${s.stock ?? "∞"})`).join(", ")}`);
  } else {
    lines.push(`📦 Stock: ${p.is_sold_out ? "agotado" : p.stock === null ? "ilimitado" : p.stock}`);
  }
  if (p.is_variant && (p.variants ?? []).length) {
    // deno-lint-ignore no-explicit-any
    lines.push(`🎨 Variantes: ${p.variants.map((v: any) => `${v.name}${v.price ? ` ${money(v.price)}` : ""}${Number(v.originalPrice) > Number(v.price) ? ` (antes ${money(v.originalPrice)})` : ""}`).join(", ")}`);
  }
  if (p.is_wholesale && (p.wholesale_tiers ?? []).length) {
    // deno-lint-ignore no-explicit-any
    lines.push(`🏷️ Al mayor: ${p.wholesale_tiers.map((t: any) => `${String(t.title).trim()} ${money(t.price)}`).join(" · ")}`);
  }
  // deno-lint-ignore no-explicit-any
  const cats = (p.product_categories ?? []).map((pc: any) => pc.categories?.name).filter(Boolean);
  if (cats.length) lines.push(`🗂️ ${cats.join(", ")}`);
  if (p.sku) lines.push(`🔖 SKU: ${p.sku}`);
  if (p.is_hidden) lines.push("🙈 Oculto en el catálogo");
  const desc = htmlToWa(p.description ?? "");
  if (desc) lines.push("", desc.length > 450 ? `${desc.slice(0, 450).trimEnd()}…` : desc);
  if (shopUrl) lines.push("", `🔗 ${shopUrl}/product/${p.id}`);
  lines.push("", "↩️ _Responde a este mensaje para editarlo._");
  return lines.join("\n");
}

// ── Configuración de la tienda (mismas tablas y formatos que el panel) ─────
/** Owner/admin, o miembro del equipo con ese permiso. */
// ── Cupones (tenant_discounts type='code', mismo formato que el panel) ──────
function couponCode(input: unknown): string | null {
  const code = String(input ?? "").replace(/\s+/g, "").toUpperCase();
  return /^[A-Z0-9_-]{3,30}$/.test(code) ? code : null;
}

// deno-lint-ignore no-explicit-any
function couponState(c: any, now: number): string {
  if (!c.is_active) return "pausado";
  if (c.ends_at && new Date(c.ends_at).getTime() < now) return "vencido";
  if (c.starts_at && new Date(c.starts_at).getTime() > now) return "programado";
  if (c.usage_limit != null && c.usage_count >= c.usage_limit) return "agotado";
  return "activo";
}

/** Campos editables de un cupón. partial = solo los que vienen (update). */
// deno-lint-ignore no-explicit-any
function couponFields(a: Record<string, any>, partial = false, tz = "UTC"): Record<string, unknown> | { error: string } {
  const out: Record<string, unknown> = {};
  if (!partial || a.value_type !== undefined || a.value !== undefined) {
    const type = a.value_type ?? (partial ? undefined : "percent");
    if (type !== undefined) {
      if (!["percent", "fixed"].includes(type)) return { error: "value_type debe ser percent o fixed" };
      out.value_type = type;
    }
    if (a.value !== undefined || !partial) {
      const v = Number(a.value);
      if (!(v > 0)) return { error: "El valor del cupón debe ser mayor a 0" };
      if ((type ?? "percent") === "percent" && v > 100) return { error: "El porcentaje no puede pasar de 100" };
      out.value = v;
    }
  }
  if (a.min_order !== undefined) {
    const m = Number(a.min_order);
    if (!(m >= 0)) return { error: "Compra mínima inválida" };
    out.min_order = m;
  }
  if (a.usage_limit !== undefined) {
    const u = Math.floor(Number(a.usage_limit));
    if (!(u >= 0)) return { error: "Límite de usos inválido" };
    out.usage_limit = u > 0 ? u : null;
  }
  if (a.ends_at !== undefined) {
    const s = String(a.ends_at ?? "").trim();
    if (!s) out.ends_at = null;
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: "ends_at debe ser YYYY-MM-DD" };
      out.ends_at = endOfDayIso(s, tz);
    }
  }
  return out;
}

/** Inicio del día YYYY-MM-DD en la zona de la tienda (ISO). */
function startOfDayIso(day: string, tz: string): string {
  const end = new Date(endOfDayIso(day, tz)).getTime();
  return new Date(end - (24 * 60 * 60 * 1000 - 1000)).toISOString();
}

/** Alcance y límites nuevos (a qué aplica, mínimos, por cliente, tope total). */
// deno-lint-ignore no-explicit-any
function discountScopeFields(a: Record<string, any>, allowed: string[]): Record<string, unknown> | { error: string } {
  const out: Record<string, unknown> = {};
  if (a.min_items !== undefined) {
    const m = Math.floor(Number(a.min_items));
    if (!(m >= 0)) return { error: "Mínimo de artículos inválido" };
    out.min_items = m;
  }
  const ids = (v: unknown) => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n) && n > 0) : []);
  if (a.applies_to !== undefined || a.product_ids !== undefined || a.category_ids !== undefined) {
    const to = a.applies_to ?? (a.product_ids !== undefined ? "products" : a.category_ids !== undefined ? "categories" : undefined);
    if (to !== undefined) {
      if (!allowed.includes(to)) return { error: `applies_to debe ser ${allowed.join(", ")}` };
      out.applies_to = to;
      if (to === "products" || to === "categories") {
        const list = ids(to === "products" ? a.product_ids : a.category_ids);
        if (!list.length) return { error: to === "products" ? "Faltan product_ids" : "Faltan category_ids" };
        out.target_ids = list;
      } else out.target_ids = [];
    }
  }
  if (a.usage_limit_per_customer !== undefined) {
    const u = Math.floor(Number(a.usage_limit_per_customer));
    if (!(u >= 0)) return { error: "Límite por cliente inválido" };
    out.usage_limit_per_customer = u > 0 ? u : null;
  }
  if (a.max_discount_total !== undefined) {
    const m = Number(a.max_discount_total);
    if (!(m >= 0)) return { error: "Tope de descuento inválido" };
    out.max_discount_total = m > 0 ? m : null;
  }
  return out;
}

const DISCOUNT_COLS =
  "id, type, name, code, value_type, value, applies_to, target_ids, min_order, min_items, free_shipping, usage_limit, usage_limit_per_customer, max_discount_total, usage_count, starts_at, ends_at, is_active, applied_product_ids";

/** Fin del día (23:59:59) de una fecha YYYY-MM-DD en la zona horaria de la tienda, en ISO UTC. */
function endOfDayIso(date: string, tz: string): string {
  const guess = Date.parse(`${date}T23:59:59Z`);
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(guess)).map((p) => [p.type, p.value]),
    );
    const local = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    return new Date(guess - (local - guess)).toISOString();
  } catch {
    return new Date(guess).toISOString();
  }
}

async function hasPerm(userId: number, tenantId: number, module: string, action: string): Promise<boolean> {
  const { data: ut } = await admin.from("users_tenants").select("role")
    .eq("user_id", userId).eq("tenant_id", tenantId).maybeSingle();
  if (ut && ["owner", "admin"].includes(ut.role)) return true;
  const { data: teams } = await admin.from("teams").select("id").eq("tenant_id", tenantId);
  const teamIds = (teams ?? []).map((t) => t.id);
  if (!teamIds.length) return false;
  const { data: members } = await admin.from("team_members").select("id")
    .eq("user_id", userId).eq("status", "accepted").in("team_id", teamIds);
  const memberIds = (members ?? []).map((m) => m.id);
  if (!memberIds.length) return false;
  const { count } = await admin.from("team_member_permissions").select("team_member_id", { count: "exact", head: true })
    .in("team_member_id", memberIds).eq("module", module).eq("action", action);
  return (count ?? 0) > 0;
}

// ── Gastos y facturas (tenant_expenses, mismo formato que el panel) ─────────
const EXPENSE_CATEGORIES = ["mercancia", "servicios", "transporte", "alquiler", "sueldos", "impuestos", "publicidad", "otros"];
const EXPENSE_COLS = "id, supplier, invoice_number, category, description, amount, paid_amount, currency, issue_date, due_date, status, stage_id, paid_at, attachments, notes";
const BASE_EXPENSE_LABELS: Record<string, string> = { pending: "Por pagar", paid: "Pagada" };
type ExpenseStageRow = { id: string; label: string; base_status: string; system_status: string | null; is_hidden: boolean; position: number };

/** Estados de gastos de la tienda: los 2 base (con su nombre personalizado) + los propios. */
async function expenseStages(tenantId: number): Promise<ExpenseStageRow[]> {
  const { data } = await admin.from("expense_stages").select("id, label, base_status, system_status, is_hidden, position")
    .eq("tenant_id", tenantId).order("position");
  return (data ?? []) as ExpenseStageRow[];
}
const normLabel = (t: unknown) => String(t ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
/** "pending" | "paid" | nombre de un estado (propio o base renombrado) → status + stage_id. */
function resolveExpenseStatus(input: unknown, stages: ExpenseStageRow[]): { status: string; stage_id: string | null } | null {
  const raw = String(input ?? "").trim();
  if (raw === "pending" || raw === "paid") return { status: raw, stage_id: null };
  const n = normLabel(raw);
  const row = stages.find((s) => normLabel(s.label) === n);
  if (row) return { status: row.base_status, stage_id: row.system_status ? null : row.id };
  const base = Object.entries(BASE_EXPENSE_LABELS).find(([, l]) => normLabel(l) === n || normLabel(l).replace(/a$/, "o") === n);
  return base ? { status: base[0], stage_id: null } : null;
}
/** Nombre del estado de un gasto tal como lo ve la tienda. */
function expenseStateLabel(e: { status: string; stage_id?: string | null }, stages: ExpenseStageRow[]): string {
  const own = e.stage_id ? stages.find((s) => s.id === e.stage_id && !s.system_status && s.base_status === e.status) : null;
  if (own) return own.label;
  return stages.find((s) => s.system_status === e.status)?.label ?? BASE_EXPENSE_LABELS[e.status] ?? e.status;
}
const statusNames = (stages: ExpenseStageRow[]) => {
  const names = ["pending", "paid"].map((st) => stages.find((s) => s.system_status === st)?.label ?? BASE_EXPENSE_LABELS[st]);
  return [...names, ...stages.filter((s) => !s.system_status).map((s) => s.label)].join(", ");
};
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Hoy en Caracas (UTC-4), 'YYYY-MM-DD'. */
const caracasToday = () => new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
/** Solo archivos de nuestro CDN (los que el bot guardó desde el chat). */
const CDN_PREFIX = "https://cdn.catalogohoy.com/";

// deno-lint-ignore no-explicit-any
function expenseAttachments(a: Record<string, any>, ctx: Ctx, current: { url: string }[] = []) {
  const out = [...current] as { url: string; name: string; type: string }[];
  const add = (url: string) => {
    if (!url.startsWith(CDN_PREFIX) || out.some((x) => x.url === url)) return;
    const name = decodeURIComponent(url.split("/").pop() ?? "archivo").slice(0, 120);
    const ext = name.split(".").pop()?.toLowerCase() ?? "";
    const type = ["jpg", "jpeg"].includes(ext) ? "image/jpeg" : ["png", "webp"].includes(ext) ? `image/${ext}`
      : ext === "pdf" ? "application/pdf" : ext === "csv" ? "text/csv"
      : ext === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : ext === "xls" ? "application/vnd.ms-excel" : "application/octet-stream";
    out.push({ url, name, type });
  };
  if ((a.attach_pending_photos || (Array.isArray(a.photo_numbers) && a.photo_numbers.length)) && ctx.pendingPhotos.length) {
    pickPhotos(ctx, a.photo_numbers).forEach(add);
  }
  for (const u of Array.isArray(a.attachment_urls) ? a.attachment_urls : []) add(String(u));
  return out.slice(0, 10);
}

// deno-lint-ignore no-explicit-any
function expenseFields(a: Record<string, any>, stages: ExpenseStageRow[] = []): { patch: Record<string, unknown>; error?: string } {
  const patch: Record<string, unknown> = {};
  if (a.supplier !== undefined) patch.supplier = String(a.supplier).trim().slice(0, 120) || null;
  if (a.amount !== undefined) {
    const n = Math.round(Number(a.amount) * 100) / 100;
    if (!(n >= 0)) return { patch, error: "El monto debe ser un número positivo" };
    patch.amount = n;
  }
  if (a.currency !== undefined) {
    const c = String(a.currency).trim().toUpperCase().replace(/^BS\.?$/, "VES");
    if (!/^[A-Z]{3}$/.test(c)) return { patch, error: "Moneda inválida (usa el código ISO: USD, VES, EUR…)" };
    patch.currency = c;
  }
  if (a.category !== undefined) {
    if (!EXPENSE_CATEGORIES.includes(a.category)) return { patch, error: `Categoría inválida: ${EXPENSE_CATEGORIES.join(", ")}` };
    patch.category = a.category;
  }
  if (a.description !== undefined) patch.description = String(a.description).trim().slice(0, 300) || null;
  if (a.invoice_number !== undefined) patch.invoice_number = String(a.invoice_number).trim().slice(0, 60) || null;
  if (a.notes !== undefined) patch.notes = String(a.notes).trim().slice(0, 1000) || null;
  for (const f of ["issue_date", "due_date", "paid_at"]) {
    if (a[f] === undefined) continue;
    if (a[f] === null || a[f] === "") { if (f !== "issue_date") patch[f] = null; continue; }
    if (!ISO_DAY.test(String(a[f]))) return { patch, error: `${f} debe ser YYYY-MM-DD` };
    patch[f] = String(a[f]);
  }
  if (a.paid_amount !== undefined && a.paid_amount !== null) {
    const n = Math.round(Number(a.paid_amount) * 100) / 100;
    if (!(n >= 0)) return { patch, error: "El abono debe ser un número positivo" };
    patch.paid_amount = n;
  }
  if (a.status !== undefined) {
    const r = resolveExpenseStatus(a.status, stages);
    if (!r) return { patch, error: `Estado inválido. Los estados de la tienda son: ${statusNames(stages)}` };
    patch.status = r.status;
    patch.stage_id = r.stage_id;
    if (r.status === "paid" && a.paid_at === undefined) patch.paid_at = caracasToday();
    if (r.status === "pending") patch.paid_at = null;
  }
  return { patch };
}

async function storeCurrency(tenantId: number): Promise<string> {
  const { data } = await admin.from("tenant_currency_config").select("display_currency").eq("tenant_id", tenantId).maybeSingle();
  return String(data?.display_currency || "USD").toUpperCase();
}

const DAYS_ES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const normTime = (t: unknown): string | null => {
  const m = HHMM.exec(String(t ?? "").trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
};
const normPhone = (n: unknown): string => {
  const d = String(n ?? "").replace(/[^\d+]/g, "");
  return d ? (d.startsWith("+") ? d : `+${d}`) : "";
};
const htmlText = (html: string | null) =>
  (html ?? "").replace(/<\/(p|li|h\d)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textToHtml = (t: string) =>
  t.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, "<br>")}</p>`).join("");

/** Fila de tenant_ecommerce_config (la crea si no existe). */
// deno-lint-ignore no-explicit-any
async function ecommerceConfig(tenantId: number): Promise<any> {
  const { data } = await admin.from("tenant_ecommerce_config").select("*").eq("tenant_id", tenantId).maybeSingle();
  if (data) return data;
  const { data: created } = await admin.from("tenant_ecommerce_config").insert({ tenant_id: tenantId }).select("*").single();
  return created ?? {};
}

// deno-lint-ignore no-explicit-any
async function patchEcommerceConfig(tenantId: number, patch: Record<string, any>): Promise<string | null> {
  await ecommerceConfig(tenantId);
  const { error } = await admin.from("tenant_ecommerce_config")
    .update({ ...patch, updated_at: new Date().toISOString() }).eq("tenant_id", tenantId);
  return error?.message ?? null;
}

// deno-lint-ignore no-explicit-any
function adjustmentSummary(details: Record<string, any> | null) {
  const d = details ?? {};
  if (!d.__adjustType || d.__adjustType === "none") return null;
  return { type: d.__adjustType, mode: d.__adjustMode === "fixed" ? "fixed" : "percent", value: Number(d.__adjustValue) || 0 };
}

// deno-lint-ignore no-explicit-any
async function runTool(name: string, a: Record<string, any>, ctx: Ctx): Promise<unknown> {
  const tenantId = ctx.link.tenant_id;
  switch (name) {
    case "suggest_assistant_improvement": {
      ctx.supportFeedback ??= await notifySupport(admin, tenantId, a.summary);
      return ctx.supportFeedback;
    }
    case "send_report": {
      if (!["pdf", "xlsx", "google_sheets"].includes(a.format)) return { error: "Formato desconocido." };
      const module = a.kind === "inventory" ? "productos" : "reportes";
      if (!(await hasPerm(ctx.link.user_id, tenantId, module, "view"))) return { error: "No tienes permiso para exportar estos datos." };
      const key = JSON.stringify([a.kind, a.format, a.kind === "sales" && a.from, a.kind === "sales" && a.to, a.fields]);
      const previous = ctx.reports.get(key);
      if (previous) return previous;
      const report = await buildReport(admin, tenantId, a.kind, a.from, a.to, a.fields);
      if (a.format === "google_sheets") {
        const { data } = await admin.auth.admin.getUserById(ctx.link.auth_user_id);
        if (!data.user?.email || !data.user.email_confirmed_at) return { error: "Google Sheets requiere un correo verificado en la cuenta vinculada." };
        const url = await createSheet(report, data.user.email);
        const messageId = await sendText(ctx.link.phone, report.title + " · Google Sheets\n" + url);
        const result = messageId ? { sent: true as const, filename: report.title + " (Google Sheets)" } : { created: true as const, url };
        ctx.reports.set(key, result);
        return result;
      }
      const file = renderReport(report, a.format);
      const filename = report.title + (a.kind === "sales" ? "-" + a.from + "-" + a.to : "") + "." + a.format;
      const failed = await sendDocument(ctx.link.phone, file, filename);
      if (failed) return failed;
      const result = { sent: true as const, filename };
      ctx.reports.set(key, result);
      return result;
    }
    case "send_order_invoice": {
      if (!a.order_number && !a.id) return { error: "Indica el número de orden" };
      if (!(await hasPerm(ctx.link.user_id, tenantId, "ordenes", "view"))) return { error: "No tienes permiso para ver las órdenes." };
      const currency = a.currency === "bs" ? "bs" : "reference";
      const key = JSON.stringify(["invoice", a.order_number ?? null, a.id ?? null, currency, a.bs_rate ?? "order"]);
      const previous = ctx.reports.get(key);
      if (previous) return previous;
      let q = admin.from("orders").select(INVOICE_ORDER_FIELDS).eq("tenant_id", tenantId);
      q = a.order_number ? q.eq("order_number", Number(a.order_number)) : q.eq("id", Number(a.id));
      const { data: order } = await q.maybeSingle();
      if (!order) return { error: "Orden no encontrada" };
      const current = await dualRate(tenantId);
      let rate = a.bs_rate === "current" ? current : (orderRate(order) || current);
      let rateNote: string | undefined;
      if (currency === "bs" && !rate) {
        // Pidió Bs pero la tienda no usa doble moneda ni la orden tiene tasa: usa la BCV dólar del día y lo avisa.
        const { data: ex } = await admin.from("exchange_rates").select("bcv_usd").eq("id", 1).maybeSingle();
        rate = Number(ex?.bcv_usd) || 0;
        if (!rate) return { error: "No hay tasa en bolívares disponible: configúrala con set_exchange_rate o envía la factura en la moneda del catálogo." };
        rateNote = "La tienda no tiene tasa propia: se usó la BCV dólar de hoy. Para usar otra, configúrala con set_exchange_rate.";
      }
      const store = await loadInvoiceStore(admin, tenantId, ctx.shopName);
      const { blob, filename } = await renderInvoice(order, store, currency, rate, current > 0);
      const failed = await sendDocument(ctx.link.phone, blob, filename);
      if (failed) return failed;
      const result = { sent: true as const, filename };
      ctx.reports.set(key, result);
      return { ...result, order_number: order.order_number, currency, ...(rate ? { bs_rate: Math.round(rate * 100) / 100 } : {}), ...(rateNote ? { rate_note: rateNote } : {}) };
    }
    case "list_products": {
      const limit = Math.min(Number(a.limit) || 50, LIST_MAX);
      const offset = Math.max(Number(a.offset) || 0, 0);
      const found = await findProducts(tenantId, a, a.include_description ? "description" : "");
      if ("error" in found) return found;
      const rows = found.rows;
      const page = rows.slice(offset, offset + limit);
      return {
        total: rows.length,
        offset,
        next_offset: offset + limit < rows.length ? offset + limit : null,
        products: page.map((r) => ({
          id: r.id, name: r.name, price: r.price, price_promotional: r.price_promotional,
          stock: totalStock(r), photos: (r.photos ?? []).length, hidden: r.is_hidden, sold_out: r.is_sold_out,
          ...(a.include_description ? { description: htmlToWa(r.description ?? "") } : {}),
        })),
      };
    }
    case "bulk_edit_products": {
      const hasTarget = a.all === true || (Array.isArray(a.product_ids) && a.product_ids.length) ||
        ["search", "category_id", "has_photos", "stock", "hidden", "on_sale", "no_category", "min_price", "max_price"].some((k) => a[k] !== undefined);
      if (!hasTarget) return { error: "Indica a qué productos: all=true, product_ids o filtros" };
      const found = await findProducts(tenantId, a, "description, is_variant, variants");
      if ("error" in found) return found;
      let rows = found.rows;
      if (Array.isArray(a.product_ids) && a.product_ids.length) {
        const ids = new Set(a.product_ids.map(Number));
        rows = rows.filter((r) => ids.has(r.id));
      }
      const offer = offerOp(a);
      if (offer && "error" in offer) return offer;
      if (rows.length > BULK_MAX) return { error: `Son ${rows.length} productos; máximo ${BULK_MAX} por vez. Usa filtros.` };
      const find = typeof a.find === "string" && a.find.trim() ? a.find.trim() : "";
      const remove = typeof a.remove_text === "string" && a.remove_text.trim() ? a.remove_text.trim() : "";
      const append = typeof a.append_text === "string" && a.append_text.trim() ? a.append_text.trim() : "";
      const prepend = typeof a.prepend_text === "string" && a.prepend_text.trim() ? a.prepend_text.trim() : "";
      const textOps = !!(find || remove || append || prepend || typeof a.description === "string");
      if (find && typeof a.replace_with !== "string") return { error: "Falta replace_with (el texto nuevo)" };
      const flags = productFields({
        ...(a.is_hidden !== undefined ? { is_hidden: a.is_hidden } : {}),
        ...(a.is_sold_out !== undefined ? { is_sold_out: a.is_sold_out } : {}),
        ...(a.price_promotional !== undefined && !offer ? { price_promotional: a.price_promotional } : {}),
      });
      const addCats = await ownCategoryIds(tenantId, a.add_category_ids);
      const removeCats = (Array.isArray(a.remove_category_ids) ? a.remove_category_ids : []).map(Number).filter(Boolean);
      if (!textOps && !Object.keys(flags).length && !addCats.length && !removeCats.length && !offer) {
        return { error: "No indicaste ningún cambio" };
      }
      // deno-lint-ignore no-explicit-any
      const plan: { r: any; desc?: string; note?: string; offer?: Record<string, unknown>; variantsChanged?: number; variantsSkipped?: number }[] = [];
      for (const r of rows) {
        // deno-lint-ignore no-explicit-any
        let offerPatch: Record<string, any> | undefined;
        let variantsChanged = 0;
        let variantsSkipped = 0;
        if (offer) {
          offerPatch = {};
          const promo = productOffer(Number(r.price) || 0, offer);
          if (promo !== undefined) offerPatch.price_promotional = promo;
          if (a.include_variants !== false && r.is_variant && (r.variants ?? []).length) {
            const v = offerVariants(r.variants, offer, Number(r.price) || 0);
            if (v.changed) offerPatch.variants = v.variants;
            variantsChanged = v.changed;
            variantsSkipped = v.skipped;
          }
        }
        if (!textOps) { plan.push({ r, offer: offerPatch, variantsChanged, variantsSkipped }); continue; }
        const raw = String(r.description ?? "");
        // Descripciones del editor web vienen en HTML: si el texto no está tal cual, se trabaja sobre la versión en texto.
        const plain = /<[a-z][^>]*>/i.test(raw) ? htmlToWa(raw) : raw;
        let d = typeof a.description === "string" ? a.description : raw;
        if (find) {
          const base = d.includes(find) ? d : plain.includes(find) ? plain : null;
          if (base === null) { plan.push({ r, note: "no contiene el texto a reemplazar" }); continue; }
          d = base.split(find).join(String(a.replace_with));
        }
        if (remove) {
          const base = d.includes(remove) ? d : plain.includes(remove) ? plain : null;
          if (base !== null) d = base.split(remove).join("").replace(/\n{3,}/g, "\n\n").trim();
        }
        if (append && !d.includes(append)) d = `${d.trimEnd()}${d.trim() ? "\n\n" : ""}${append}`;
        if (prepend && !d.includes(prepend)) d = `${prepend}${d.trim() ? "\n\n" : ""}${d.trimStart()}`;
        plan.push(d === raw ? { r, note: "ya estaba así" } : { r, desc: d, offer: offerPatch, variantsChanged, variantsSkipped });
      }
      const toChange = plan.filter((x) => !textOps || x.desc !== undefined);
      const skipped = plan.filter((x) => textOps && x.desc === undefined)
        .map((x) => ({ id: x.r.id, name: x.r.name, reason: x.note }));
      if (a.confirmed !== true) {
        const ex = toChange.find((x) => x.desc !== undefined);
        const exOffer = offer ? toChange.find((x) => x.variantsChanged) ?? toChange.find((x) => x.offer && Object.keys(x.offer).length) : undefined;
        return {
          preview: true, matched: rows.length, will_change: toChange.length, skipped: skipped.slice(0, 20),
          ...(ex ? { example: { name: ex.r.name, before: htmlToWa(ex.r.description ?? "").slice(-600), after: ex.desc!.slice(-600) } } : {}),
          ...(offer ? {
            variants_on_offer: toChange.reduce((n, x) => n + (x.variantsChanged ?? 0), 0),
            products_with_variants: toChange.filter((x) => x.variantsChanged).length,
            variants_skipped: toChange.reduce((n, x) => n + (x.variantsSkipped ?? 0), 0) || undefined,
            ...(exOffer ? { offer_example: offerExample(exOffer.r, exOffer.offer ?? {}) } : {}),
          } : {}),
          next: "Si el dueño ya lo pidió/confirmó, llama de nuevo igual con confirmed=true.",
        };
      }
      let updated = 0;
      const failed: string[] = [];
      for (const x of toChange) {
        const payload = { ...flags, ...(x.offer ?? {}), ...(x.desc !== undefined ? { description: x.desc } : {}) };
        if (Object.keys(payload).length) {
          const { error } = await admin.from("products").update(payload).eq("id", x.r.id).eq("tenant_id", tenantId);
          if (error) { failed.push(`${x.r.name}: ${error.message}`); continue; }
        }
        if (addCats.length) {
          const { data: has } = await admin.from("product_categories").select("category_id").eq("product_id", x.r.id);
          const have = new Set((has ?? []).map((c) => c.category_id));
          const missing = addCats.filter((c) => !have.has(c));
          if (missing.length) {
            await admin.from("product_categories").insert(missing.map((category_id) => ({ product_id: x.r.id, category_id, position: have.size })));
          }
        }
        if (removeCats.length) await admin.from("product_categories").delete().eq("product_id", x.r.id).in("category_id", removeCats);
        updated++;
      }
      return {
        updated, skipped: skipped.slice(0, 20), failed: failed.slice(0, 10),
        ...(offer ? { variants_updated: toChange.reduce((n, x) => n + (x.variantsChanged ?? 0), 0) } : {}),
        example_url: toChange[0] ? productLinks(ctx.shopUrl, toChange[0].r.id).public_url : undefined,
      };
    }
    case "get_product": {
      if (Array.isArray(a.ids) && a.ids.length) {
        const { data } = await admin.from("products").select(PRODUCT_DETAIL)
          .eq("tenant_id", tenantId).in("id", a.ids.map(Number).slice(0, 20));
        // deno-lint-ignore no-explicit-any
        return { products: (data ?? []).map((p: any) => ({ ...p, description: htmlToWa(p.description ?? ""), total_stock: totalStock(p) })) };
      }
      const { data } = await admin.from("products")
        .select(PRODUCT_DETAIL)
        .eq("tenant_id", tenantId).eq("id", Number(a.id)).maybeSingle();
      if (!data) return { error: "Producto no encontrado en esta tienda" };
      return { ...data, description: htmlToWa(data.description ?? ""), total_stock: totalStock(data) };
    }
    case "create_product": {
      if (!String(a.name ?? "").trim()) return { error: "Falta el nombre" };
      const { data: maxRow } = await admin.from("products").select("position").eq("tenant_id", tenantId)
        .order("position", { ascending: false }).limit(1).maybeSingle();
      const bad = badPhotoNumbers(ctx, a.photo_numbers, ...(Array.isArray(a.variants) ? a.variants.map((v: { photo_numbers?: unknown }) => v?.photo_numbers) : []));
      if (bad.length) return { error: `No existe la foto ${bad.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      // Si solo las variantes traen fotos, el producto lleva esas mismas (no todas las pendientes).
      const variantNums = (Array.isArray(a.variants) ? a.variants : []).flatMap((v: { photo_numbers?: unknown }) =>
        Array.isArray(v?.photo_numbers) ? v.photo_numbers : []);
      const photoNums = Array.isArray(a.photo_numbers) && a.photo_numbers.length ? a.photo_numbers : variantNums;
      const photos = a.use_pending_photos === false ? [] : imagesFirst(pickPhotos(ctx, photoNums));
      const variantFields = Array.isArray(a.variants)
        ? { variants: buildVariants(ctx, a.variants), is_variant: a.variants.length > 0 }
        : {};
      const payload = {
        ...productFields(a),
        ...variantFields,
        price: Number(a.price) || 0,
        photos,
        tenant_id: tenantId,
        auth_user_id: ctx.link.auth_user_id,
        position: (Number(maxRow?.position) || 0) + 1,
      };
      const { data, error } = await admin.from("products").insert(payload).select("id, name, price, stock, photos").single();
      if (error) return { error: error.message };
      const cats = await ownCategoryIds(tenantId, a.category_ids);
      if (cats.length) await relinkCategories(data.id, cats);
      const media = (data.photos ?? []) as string[];
      return {
        created: true,
        product: { ...data, photos: media.filter((u) => !isVideoUrl(u)).length, videos: media.filter(isVideoUrl).length },
        ...productLinks(ctx.shopUrl, data.id),
      };
    }
    case "update_product": {
      const { data: current } = await admin.from("products").select("id, photos, variants")
        .eq("tenant_id", tenantId).eq("id", Number(a.id)).maybeSingle();
      if (!current) return { error: "Producto no encontrado en esta tienda" };
      const bad = badPhotoNumbers(ctx, a.photo_numbers, ...(Array.isArray(a.variants) ? a.variants.map((v: { photo_numbers?: unknown }) => v?.photo_numbers) : []));
      if (bad.length) return { error: `No existe la foto ${bad.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      const payload = productFields(a);
      const wantsPhotos = a.add_pending_photos || a.replace_photos || (Array.isArray(a.photo_numbers) && a.photo_numbers.length);
      if (wantsPhotos && ctx.pendingPhotos.length) {
        const picked = pickPhotos(ctx, a.photo_numbers);
        payload.photos = imagesFirst(a.replace_photos ? picked : [...(current.photos ?? []), ...picked.filter((u) => !(current.photos ?? []).includes(u))]);
      }
      if (Array.isArray(a.variants)) {
        payload.variants = buildVariants(ctx, a.variants, current.variants ?? []);
        payload.is_variant = a.variants.length > 0;
      }
      if (Object.keys(payload).length) {
        const { error } = await admin.from("products").update(payload).eq("id", current.id).eq("tenant_id", tenantId);
        if (error) return { error: error.message };
      }
      if (Array.isArray(a.category_ids)) await relinkCategories(current.id, await ownCategoryIds(tenantId, a.category_ids));
      return { updated: true, id: current.id, changed: Object.keys(payload), ...productLinks(ctx.shopUrl, current.id) };
    }
    case "discard_photos": {
      const bad = badPhotoNumbers(ctx, a.photo_numbers);
      if (bad.length) return { error: `No existe la foto ${bad.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      const gone = pickPhotos(ctx, a.photo_numbers);
      return { discarded: gone.length, left: ctx.pendingPhotos.length - ctx.usedPhotos.size };
    }
    case "send_products": {
      const ids = (Array.isArray(a.product_ids) ? a.product_ids : []).map(Number).filter(Boolean).slice(0, 10);
      if (!ids.length) return { error: "Indica los productos" };
      const maxPhotos = Math.min(Math.max(Number(a.max_photos) || 4, 1), 4);
      const { data } = await admin.from("products").select(PRODUCT_DETAIL).eq("tenant_id", tenantId).in("id", ids);
      // deno-lint-ignore no-explicit-any
      const byId = new Map((data ?? []).map((p: any) => [p.id, p]));
      const phone = ctx.link.phone;
      let sent = 0;
      for (const id of ids) {
        const p = byId.get(id);
        if (!p) continue;
        const caption = productCaption(p, ctx.shopUrl);
        const photos = ((p.photos ?? []) as string[]).filter(isWaImage).slice(0, maxPhotos);
        const wamids: (string | null)[] = [];
        // Fotos seguidas (WhatsApp las agrupa en álbum desde 4) y la ficha en la última: así queda abajo, fácil de responder.
        for (const url of photos) ctx.sentMedia.push({ url, type: "image" });
        for (const url of photos.slice(1)) wamids.push(await sendImage(phone, url));
        const main = photos[0] ? await sendImage(phone, photos[0], caption) : null;
        wamids.push(main ?? await sendText(phone, caption));
        const refs = wamids.filter(Boolean).map((wamid) => ({ wamid, phone, tenant_id: tenantId, product_id: p.id }));
        if (refs.length) await admin.from("wa_bot_msg_refs").upsert(refs, { onConflict: "wamid" });
        sent++;
      }
      return { sent, not_found: ids.length - sent };
    }
    case "delete_product": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar." };
      const { error, count } = await admin.from("products").delete({ count: "exact" })
        .eq("tenant_id", tenantId).eq("id", Number(a.id));
      if (error) return { error: error.message };
      return { deleted: count ?? 0 };
    }
    case "adjust_prices": {
      const percent = Number(a.percent);
      if (!percent || Math.abs(percent) > 90) return { error: "Porcentaje inválido" };
      let ids: number[] = [];
      if (Array.isArray(a.product_ids) && a.product_ids.length) {
        ids = a.product_ids.map(Number);
      } else if (a.category_id) {
        const { data } = await admin.from("product_categories").select("product_id").eq("category_id", Number(a.category_id));
        ids = (data ?? []).map((r) => r.product_id);
      } else {
        return { error: "Indica una categoría o productos" };
      }
      const { data: rows } = await admin.from("products").select("id, name, price, price_promotional, is_variant, variants")
        .eq("tenant_id", tenantId).in("id", ids.length ? ids : [0]);
      const list = rows ?? [];
      const factor = 1 + percent / 100;
      const round = (n: number) => Math.round(n * factor * 100) / 100;
      if (a.confirmed !== true) {
        return {
          preview: true, affected: list.length,
          sample: list.slice(0, 5).map((r) => ({ name: r.name, from: r.price, to: round(Number(r.price)) })),
        };
      }
      for (const r of list) {
        await admin.from("products").update({
          price: round(Number(r.price)),
          ...(r.price_promotional ? { price_promotional: round(Number(r.price_promotional)) } : {}),
          // Las variantes tienen su propio precio (y su precio tachado): se ajustan igual, como en el panel.
          ...(r.is_variant && (r.variants ?? []).length ? {
            // deno-lint-ignore no-explicit-any
            variants: r.variants.map((v: any) => ({
              ...v, price: round(Number(v.price) || 0), originalPrice: Number(v.originalPrice) > 0 ? round(Number(v.originalPrice)) : 0,
            })),
          } : {}),
        }).eq("id", r.id).eq("tenant_id", tenantId);
      }
      return { updated: list.length };
    }
    // ── Descuentos y cupones ───────────────────────────────────────────────
    case "apply_discount": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para editar productos." };
      const mode = String(a.mode ?? "");
      if (!["percent", "amount", "clear"].includes(mode)) return { error: "mode debe ser percent, amount o clear" };
      const value = mode === "clear" ? 0 : Number(a.value);
      if (mode === "percent" && !(value > 0 && value < 100)) return { error: "El porcentaje debe estar entre 1 y 99" };
      if (mode === "amount" && !(value > 0)) return { error: "El monto debe ser mayor a 0" };
      const categoryIds = Array.isArray(a.category_ids) && a.category_ids.length ? await ownCategoryIds(tenantId, a.category_ids) : null;
      if (Array.isArray(a.category_ids) && a.category_ids.length && !categoryIds?.length) return { error: "Esas categorías no son de esta tienda" };
      const productIds = Array.isArray(a.product_ids) && a.product_ids.length ? a.product_ids.map(Number).filter((n: number) => n > 0) : null;
      const { data, error } = await admin.rpc("apply_product_offer", {
        p_tenant_id: tenantId,
        p_category_ids: categoryIds,
        p_mode: mode,
        p_value: value,
        p_dry_run: a.confirmed !== true,
        p_product_ids: productIds,
      });
      if (error) return { error: error.message };
      const offersUrl = ctx.shopUrl ? `${ctx.shopUrl}/?category=__offers__` : undefined;
      return a.confirmed === true ? { applied: true, ...data, offers_url: offersUrl } : { preview: true, ...data };
    }
    case "list_offers": {
      const limit = Math.min(Number(a.limit) || 50, LIST_MAX);
      const { data, error, count } = await admin.from("products")
        .select("id, name, price, price_promotional, variants", { count: "exact" })
        .eq("tenant_id", tenantId).eq("has_offer", true)
        .order("position", { ascending: true, nullsFirst: false }).limit(limit);
      if (error) return { error: error.message };
      // deno-lint-ignore no-explicit-any
      const offers = (data ?? []).map((p: any) => {
        // deno-lint-ignore no-explicit-any
        const vars = Array.isArray(p.variants) ? p.variants.filter((v: any) => Number(v?.originalPrice) > Number(v?.price)) : [];
        const price = Number(p.price_promotional) > 0 ? Number(p.price) : Number(vars[0]?.originalPrice) || Number(p.price);
        const offer = Number(p.price_promotional) > 0 ? Number(p.price_promotional) : Number(vars[0]?.price) || null;
        return { id: p.id, name: p.name, price, offer_price: offer, variants_on_offer: vars.length || undefined };
      });
      return { total: count ?? offers.length, offers, offers_url: ctx.shopUrl ? `${ctx.shopUrl}/?category=__offers__` : undefined };
    }
    case "list_coupons": {
      const { data, error } = await admin.from("tenant_discounts")
        .select("code, name, value_type, value, applies_to, target_ids, min_order, min_items, usage_limit, usage_limit_per_customer, max_discount_total, usage_count, starts_at, ends_at, is_active")
        .eq("tenant_id", tenantId).eq("type", "code").order("created_at", { ascending: false });
      if (error) return { error: error.message };
      const now = Date.now();
      // deno-lint-ignore no-explicit-any
      return { coupons: (data ?? []).map((c: any) => ({ ...c, status: couponState(c, now) })) };
    }
    case "create_coupon": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para crear cupones." };
      const code = couponCode(a.code);
      if (!code) return { error: "El código debe tener de 3 a 30 letras o números, sin espacios" };
      const fields0 = couponFields(a, false, (await ecommerceConfig(tenantId))?.timezone || "UTC");
      if ("error" in fields0) return fields0;
      const scope = discountScopeFields(a, ["order", "products", "categories"]);
      if ("error" in scope) return scope;
      const fields = { ...fields0, ...scope };
      const { data, error } = await admin.from("tenant_discounts").insert({
        tenant_id: tenantId, type: "code", code, name: String(a.name ?? "").trim() || `Cupón ${code}`, is_active: true, ...fields,
      }).select("code, name, value_type, value, applies_to, target_ids, min_order, min_items, usage_limit, usage_limit_per_customer, max_discount_total, ends_at, is_active").single();
      if (error) return { error: /duplicate|unique/i.test(error.message) ? `Ya existe un cupón ${code}` : error.message };
      return { created: true, coupon: data };
    }
    case "update_coupon": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para editar cupones." };
      const code = couponCode(a.code);
      if (!code) return { error: "Falta el código del cupón" };
      const fields = couponFields(a, true, a.ends_at ? (await ecommerceConfig(tenantId))?.timezone || "UTC" : "UTC");
      if ("error" in fields) return fields;
      const scope = discountScopeFields(a, ["order", "products", "categories"]);
      if ("error" in scope) return scope;
      const patch: Record<string, unknown> = { ...fields, ...scope, updated_at: new Date().toISOString() };
      if (typeof a.is_active === "boolean") patch.is_active = a.is_active;
      if (a.name !== undefined) patch.name = String(a.name).trim() || `Cupón ${code}`;
      if (a.new_code !== undefined) {
        const nc = couponCode(a.new_code);
        if (!nc) return { error: "El código nuevo debe tener de 3 a 30 letras o números" };
        patch.code = nc;
      }
      const { data, error } = await admin.from("tenant_discounts").update(patch)
        .eq("tenant_id", tenantId).eq("type", "code").ilike("code", code.replace(/[_%\\]/g, "\\$&"))
        .select("code, name, value_type, value, applies_to, target_ids, min_order, min_items, usage_limit, usage_limit_per_customer, max_discount_total, ends_at, is_active");
      if (error) return { error: /duplicate|unique/i.test(error.message) ? "Ya existe un cupón con ese código" : error.message };
      if (!data?.length) return { error: `No hay un cupón ${code}` };
      return { updated: true, coupon: data[0] };
    }
    case "delete_coupon": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar el cupón." };
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para eliminar cupones." };
      const code = couponCode(a.code);
      if (!code) return { error: "Falta el código del cupón" };
      const { error, count } = await admin.from("tenant_discounts").delete({ count: "exact" })
        .eq("tenant_id", tenantId).eq("type", "code").ilike("code", code.replace(/[_%\\]/g, "\\$&"));
      if (error) return { error: error.message };
      return count ? { deleted: true } : { error: `No hay un cupón ${code}` };
    }
    case "list_discounts": {
      const { data, error } = await admin.from("tenant_discounts").select(DISCOUNT_COLS)
        .eq("tenant_id", tenantId).in("type", ["code", "order_value", "automatic", "free_shipping", "package", "bogo"])
        .order("created_at", { ascending: false });
      if (error) return { error: error.message };
      const now = Date.now();
      return {
        // deno-lint-ignore no-explicit-any
        discounts: (data ?? []).map(({ applied_product_ids, ...d }: any) => ({
          ...d,
          status: couponState(d, now),
          products_on_offer: d.type === "automatic" ? (applied_product_ids?.length ?? 0) : undefined,
        })),
      };
    }
    case "create_discount":
    case "update_discount": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para editar descuentos." };
      const isNew = name === "create_discount";
      let type = String(a.type ?? "");
      if (isNew) {
        if (!["order_value", "automatic", "free_shipping"].includes(type)) return { error: "type debe ser order_value, automatic o free_shipping (para cupones usa create_coupon)" };
        if (!String(a.name ?? "").trim()) return { error: "Falta el título (name) del descuento" };
      } else {
        const { data: cur } = await admin.from("tenant_discounts").select("type").eq("tenant_id", tenantId).eq("id", Number(a.id)).maybeSingle();
        if (!cur) return { error: `No hay un descuento con id ${a.id}` };
        type = cur.type;
      }
      const tz = (await ecommerceConfig(tenantId))?.timezone || "UTC";
      const row: Record<string, unknown> = {};
      if (type !== "free_shipping" && (isNew || a.value !== undefined || a.value_type !== undefined)) {
        const f = couponFields({ value_type: a.value_type, value: a.value }, !isNew, tz);
        if ("error" in f) return f;
        if (type === "automatic" && (f.value_type ?? "percent") === "percent" && Number(f.value) >= 100) return { error: "El porcentaje debe ser menor a 100" };
        Object.assign(row, f);
      }
      if (a.min_order !== undefined) {
        const m = Number(a.min_order);
        if (!(m >= 0)) return { error: "Compra mínima inválida" };
        row.min_order = m;
      }
      const scope = discountScopeFields(a, type === "automatic" ? ["all", "products", "categories"] : type === "code" ? ["order", "products", "categories"] : ["order"]);
      if ("error" in scope) return scope;
      Object.assign(row, scope);
      for (const k of ["starts_at", "ends_at"] as const) {
        if (a[k] === undefined) continue;
        const s = String(a[k] ?? "").trim();
        if (!s) row[k] = null;
        else if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return { error: `${k} debe ser YYYY-MM-DD` };
        else row[k] = k === "ends_at" ? endOfDayIso(s, tz) : startOfDayIso(s, tz);
      }
      if (a.name !== undefined) row.name = String(a.name).trim();
      if (typeof a.is_active === "boolean") row.is_active = a.is_active;
      if (isNew && type === "order_value" && !(Number(row.min_order) > 0) && !(Number(row.min_items) > 0)) {
        return { error: "El descuento por valor del pedido necesita min_order o min_items" };
      }
      let saved;
      if (isNew) {
        const { data, error } = await admin.from("tenant_discounts").insert({
          tenant_id: tenantId, type, is_active: true,
          applies_to: type === "automatic" ? "all" : "order",
          ...(type === "free_shipping" ? { value_type: "percent", value: 0, free_shipping: true } : {}),
          ...row,
        }).select(DISCOUNT_COLS).single();
        if (error) return { error: error.message };
        saved = data;
      } else {
        const { data, error } = await admin.from("tenant_discounts").update({ ...row, updated_at: new Date().toISOString() })
          .eq("tenant_id", tenantId).eq("id", Number(a.id)).select(DISCOUNT_COLS).single();
        if (error) return { error: error.message };
        saved = data;
      }
      let offers: unknown;
      if (type === "automatic") {
        const { data: sync, error } = await admin.rpc("sync_automatic_discount", { p_id: saved.id });
        if (error) return { error: error.message };
        offers = sync;
      }
      return { [isNew ? "created" : "updated"]: true, discount: { ...saved, applied_product_ids: undefined }, offers };
    }
    case "delete_discount": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar el descuento." };
      if (!(await hasPerm(ctx.link.user_id, tenantId, "productos", "edit"))) return { error: "No tienes permiso para eliminar descuentos." };
      const { error, count } = await admin.from("tenant_discounts").delete({ count: "exact" })
        .eq("tenant_id", tenantId).eq("id", Number(a.id));
      if (error) return { error: error.message };
      return count ? { deleted: true } : { error: `No hay un descuento con id ${a.id}` };
    }
    case "list_categories": {
      const { data } = await admin.from("categories").select("id, name").eq("tenant_id", tenantId)
        .eq("is_view_all", false).order("position", { ascending: true });
      return { categories: data ?? [] };
    }
    case "create_category": {
      const name = String(a.name ?? "").trim();
      if (!name) return { error: "Falta el nombre" };
      const { data: maxRow } = await admin.from("categories").select("position").eq("tenant_id", tenantId)
        .order("position", { ascending: false, nullsFirst: false }).limit(1).maybeSingle();
      const { data, error } = await admin.from("categories").insert({
        name, tenant_id: tenantId, auth_user_id: ctx.link.auth_user_id, position: (Number(maxRow?.position) || 0) + 1,
      }).select("id, name").single();
      if (error) return { error: error.message };
      return { created: true, category: data };
    }
    case "update_category": {
      const { data: cat } = await admin.from("categories").select("id, name").eq("tenant_id", tenantId)
        .eq("id", Number(a.id)).eq("is_view_all", false).maybeSingle();
      if (!cat) return { error: "Categoría no encontrada en esta tienda" };
      // deno-lint-ignore no-explicit-any
      const patch: Record<string, any> = {};
      if (typeof a.name === "string" && a.name.trim()) patch.name = a.name.trim().slice(0, 80);
      if (typeof a.is_visible === "boolean") patch.is_visible = a.is_visible;
      if (!Object.keys(patch).length) return { error: "No indicaste nada para cambiar." };
      const { data, error } = await admin.from("categories").update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", cat.id).eq("tenant_id", tenantId).select("id, name, is_visible").single();
      if (error) return { error: error.message };
      return { updated: true, before: cat.name, category: data };
    }
    case "delete_category": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar la categoría." };
      const { data: cat } = await admin.from("categories").select("id, name").eq("tenant_id", tenantId)
        .eq("id", Number(a.id)).eq("is_view_all", false).maybeSingle();
      if (!cat) return { error: "Categoría no encontrada en esta tienda" };
      const { count: products } = await admin.from("product_categories").select("id", { count: "exact", head: true }).eq("category_id", cat.id);
      const { error } = await admin.from("categories").delete().eq("id", cat.id).eq("tenant_id", tenantId);
      if (error) return { error: error.message };
      return { deleted: true, category: cat.name, products_unlinked: products ?? 0 };
    }
    case "reorder_catalog": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para cambiar el orden del catálogo." };
      const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });
      if (a.target === "categories") {
        const { data } = await admin.from("categories").select("id, name, position").eq("tenant_id", tenantId)
          .eq("is_view_all", false).order("position", { ascending: true, nullsFirst: false });
        const cats = data ?? [];
        let ordered = [...cats];
        if (a.sort === "name_asc") ordered.sort((x, y) => collator.compare(x.name, y.name));
        else if (a.sort === "name_desc") ordered.sort((x, y) => collator.compare(y.name, x.name));
        else if (a.sort === "custom") {
          const ids = (Array.isArray(a.category_ids) ? a.category_ids : []).map(Number);
          if (!ids.length) return { error: "Indica category_ids en el orden deseado" };
          const unknown = ids.filter((id) => !cats.some((c) => c.id === id));
          if (unknown.length) return { error: `Estas categorías no existen en la tienda: ${unknown.join(", ")}` };
          ordered = [...ids.map((id) => cats.find((c) => c.id === id)!), ...cats.filter((c) => !ids.includes(c.id))];
        } else return { error: "Para categorías usa sort name_asc, name_desc o custom" };
        if (a.confirmed !== true) return { preview: true, order: ordered.map((c) => c.name) };
        for (const [i, c] of ordered.entries()) {
          if (Number(c.position) !== i + 1) await admin.from("categories").update({ position: i + 1 }).eq("id", c.id).eq("tenant_id", tenantId);
        }
        // Si el diseño ordenaba las categorías solas (A-Z / populares), pasa a manual para que se vea este orden.
        const cfg = await ecommerceConfig(tenantId);
        const look = cfg.design?.look;
        if (look && look.categoryOrder && look.categoryOrder !== "manual") {
          await patchEcommerceConfig(tenantId, { design: { ...cfg.design, look: { ...look, categoryOrder: "manual" } } });
        }
        return { ok: true, target: "categories", order: ordered.map((c) => c.name), url: ctx.shopUrl };
      }
      if (a.target !== "products") return { error: "target debe ser products o categories" };
      const found = await allProducts(tenantId, "id, name, price, created_at, position");
      if ("error" in found) return found;
      const rows = found.rows as { id: number; name: string; price: number; created_at: string; position: number }[];
      let ordered = [...rows];
      const byName = (x: { name: string }, y: { name: string }) => collator.compare(x.name ?? "", y.name ?? "");
      switch (a.sort) {
        case "name_asc": ordered.sort(byName); break;
        case "name_desc": ordered.sort((x, y) => byName(y, x)); break;
        case "price_asc": ordered.sort((x, y) => Number(x.price) - Number(y.price) || byName(x, y)); break;
        case "price_desc": ordered.sort((x, y) => Number(y.price) - Number(x.price) || byName(x, y)); break;
        case "newest": ordered.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))); break;
        case "custom": {
          const ids = (Array.isArray(a.product_ids) ? a.product_ids : []).map(Number);
          if (!ids.length) return { error: "Indica product_ids en el orden deseado" };
          const first = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is typeof rows[number] => !!r);
          ordered = [...first, ...rows.filter((r) => !ids.includes(r.id))];
          break;
        }
        default: return { error: "sort inválido" };
      }
      if (a.confirmed !== true) {
        return { preview: true, products: rows.length, first: ordered.slice(0, 10).map((r) => r.name) };
      }
      const { data: moved, error: rpcError } = await admin.rpc("wa_bot_reorder_products", {
        p_tenant_id: tenantId, p_ids: ordered.map((r) => r.id),
      });
      if (rpcError) return { error: rpcError.message };
      return { ok: true, target: "products", products: rows.length, moved, first: ordered.slice(0, 5).map((r) => r.name), url: ctx.shopUrl };
    }
    case "update_stock": {
      let rawItems = Array.isArray(a.items) ? a.items : [];
      if (a.confirmed === true && a.use_last_preview === true) {
        // Aplica exactamente la última vista previa de este chat (las filas resueltas de la planilla no
        // quedan en la memoria del modelo entre mensajes: solo el texto de la respuesta).
        const since = new Date(Date.now() - 2 * 3600_000).toISOString();
        const { data: recent } = await admin.from("wa_bot_messages").select("debug").eq("tenant_id", tenantId)
          .eq("phone", ctx.link.phone).eq("role", "assistant").gte("created_at", since).order("id", { ascending: false }).limit(10);
        // deno-lint-ignore no-explicit-any
        const prev = (recent ?? []).flatMap((m) => ((m.debug?.tools ?? []) as any[]))
          .find((t) => t?.name === "update_stock" && t?.input?.confirmed === false && Array.isArray(t?.input?.items));
        if (!prev) return { error: "No encontré una vista previa reciente: vuelve a llamar con items y confirmed=false." };
        rawItems = prev.input.items;
      }
      const items = rawItems.slice(0, BULK_MAX + 1);
      if (!items.length) return { error: "No hay filas con stock" };
      if (items.length > BULK_MAX) return { error: `Máximo ${BULK_MAX} filas por llamada: divídelo en partes.` };
      const found = await allProducts(tenantId, "id, name, sku, stock, is_sized, sizes, is_variant, variants, is_sold_out");
      if ("error" in found) return found;
      const all = found.rows;
      const norm = (t: unknown) => String(t ?? "").trim().toLowerCase().replace(/\s+/g, " ");
      // deno-lint-ignore no-explicit-any
      const changes = new Map<number, { p: any; patch: Record<string, any>; lines: string[] }>();
      const notFound: string[] = [];
      const problems: string[] = [];
      for (const it of items) {
        const stock = Number(it?.stock);
        const label = String(it?.name ?? it?.sku ?? it?.id ?? "?");
        if (!Number.isFinite(stock) || stock < 0) { problems.push(`${label}: stock inválido`); continue; }
        const matches = it.id ? all.filter((p) => p.id === Number(it.id))
          : it.sku && norm(it.sku) ? all.filter((p) => norm(p.sku) === norm(it.sku))
          : all.filter((p) => norm(p.name) === norm(it.name));
        if (!matches.length) { notFound.push(label); continue; }
        if (matches.length > 1) { problems.push(`${label}: hay ${matches.length} productos con ese nombre, usa el id`); continue; }
        const p = matches[0];
        const entry = changes.get(p.id) ?? { p, patch: {}, lines: [] };
        const units = Math.round(stock);
        if (it.variant) {
          const variants = (entry.patch.variants ?? p.variants ?? []).map((v: Record<string, unknown>) => ({ ...v }));
          const v = variants.find((x: { name?: string }) => norm(x.name) === norm(it.variant));
          if (!v) { problems.push(`${p.name}: no tiene la variante «${it.variant}»`); continue; }
          entry.lines.push(`${p.name} (${v.name}): ${v.stock ?? "ilimitado"} → ${units}`);
          v.stock = units;
          entry.patch.variants = variants;
        } else if (it.size || p.is_sized) {
          if (!it.size) { problems.push(`${p.name}: tiene tallas, indica la talla`); continue; }
          const sizes = (entry.patch.sizes ?? p.sizes ?? []).map((s: Record<string, unknown>) => ({ ...s }));
          const sz = sizes.find((x: { name?: string }) => norm(x.name) === norm(it.size));
          if (!sz) { problems.push(`${p.name}: no tiene la talla «${it.size}»`); continue; }
          entry.lines.push(`${p.name} (${sz.name}): ${sz.stock ?? 0} → ${units}`);
          sz.stock = units;
          entry.patch.sizes = sizes;
        } else {
          entry.lines.push(`${p.name}: ${p.stock ?? "ilimitado"} → ${units}`);
          entry.patch.stock = units;
          if (units > 0 && p.is_sold_out) entry.patch.is_sold_out = false;
        }
        changes.set(p.id, entry);
      }
      const list = [...changes.values()];
      if (a.confirmed !== true) {
        return {
          preview: true, rows: items.length, products_to_update: list.length,
          examples: list.slice(0, 8).flatMap((c) => c.lines).slice(0, 10),
          not_found: notFound.slice(0, 30), not_found_count: notFound.length, problems: problems.slice(0, 20),
          next: "Muéstrale el resumen al dueño y, si confirma, llama igual con confirmed=true.",
        };
      }
      let updated = 0;
      const failed: string[] = [];
      for (const c of list) {
        const { error: upErr } = await admin.from("products").update(c.patch).eq("id", c.p.id).eq("tenant_id", tenantId);
        if (upErr) failed.push(`${c.p.name}: ${upErr.message}`); else updated++;
      }
      return { updated, not_found: notFound.slice(0, 30), not_found_count: notFound.length, problems: problems.slice(0, 20), failed: failed.slice(0, 10) };
    }
    case "get_inventory_value": {
      const found = await allProducts(tenantId,
        "id, name, price, production_cost, stock, is_sized, sizes, is_variant, variants, is_sold_out, product_categories(category_id, categories(name, is_view_all))");
      if ("error" in found) return found;
      let data = found.rows;
      if (a.category_id) {
        const cid = Number(a.category_id);
        // deno-lint-ignore no-explicit-any
        data = data.filter((p) => ((p.product_categories ?? []) as any[]).some((c) => c.category_id === cid));
      }
      const round = (n: number) => Math.round(n * 100) / 100;
      let units = 0, value = 0, cost = 0, withCost = 0, unlimited = 0, counted = 0;
      const byCat = new Map<string, { products: number; units: number; value: number }>();
      const items: { name: string; units: number; price: number; value: number }[] = [];
      for (const p of data ?? []) {
        // deno-lint-ignore no-explicit-any
        const variants = (p.is_variant ? (p.variants ?? []) : []) as any[];
        let pu = 0, pv = 0, isUnlimited = false;
        if (variants.length) {
          for (const v of variants) {
            if (v.stock === null || v.stock === undefined) { isUnlimited = true; continue; }
            pu += Number(v.stock) || 0; pv += (Number(v.stock) || 0) * (Number(v.price) || Number(p.price) || 0);
          }
        } else {
          const s = totalStock(p);
          if (s === null) isUnlimited = true; else { pu = Number(s) || 0; pv = pu * (Number(p.price) || 0); }
        }
        if (isUnlimited && !pu) { unlimited++; continue; }
        if (pu <= 0) continue;
        counted++;
        units += pu; value += pv;
        items.push({ name: p.name, units: pu, price: Number(p.price) || 0, value: pv });
        if (Number(p.production_cost) > 0) { cost += pu * Number(p.production_cost); withCost++; }
        // deno-lint-ignore no-explicit-any
        const cats = ((p.product_categories ?? []) as any[]).filter((c) => c.categories && !c.categories.is_view_all).map((c) => c.categories.name);
        for (const name of cats.length ? cats : ["Sin categoría"]) {
          const c = byCat.get(name) ?? { products: 0, units: 0, value: 0 };
          c.products++; c.units += pu; c.value += pv; byCat.set(name, c);
        }
      }
      return {
        products_with_stock: counted, units, value_at_price: round(value),
        ...(withCost ? { value_at_cost: round(cost), products_with_cost: withCost, note_cost: "Solo los productos que tienen costo cargado" } : {}),
        unlimited_stock_products: unlimited,
        // Los que más pesan: así el valor de una categoría con pocos productos (pero mucho stock) se explica solo.
        top_products_by_value: items.sort((x, y) => y.value - x.value).slice(0, 5)
          .map((i) => ({ name: i.name, units: i.units, price: i.price, value: round(i.value) })),
        by_category: [...byCat.entries()].map(([name, c]) => ({ name, products: c.products, units: c.units, value: round(c.value) }))
          .sort((x, y) => y.value - x.value).slice(0, 15),
        note: "Precio normal (no el de oferta). Un producto en varias categorías suma en cada una.",
      };
    }
    case "get_stock_history": {
      const { data: p } = await admin.from("products").select("id, name, stock, is_sized, sizes, is_variant, variants, created_at")
        .eq("tenant_id", tenantId).eq("id", Number(a.product_id)).maybeSingle();
      if (!p) return { error: "Producto no encontrado en esta tienda" };
      const limit = Math.min(Math.max(Number(a.limit) || 20, 1), 50);
      const { data: log } = await admin.from("tenant_audit_log")
        .select("event, stock_before, stock_after, actor_kind, actor_email, source, order_id, reason, created_at")
        .eq("tenant_id", tenantId).eq("entity_type", "products").eq("entity_id", String(p.id))
        .order("created_at", { ascending: true }).limit(1000);
      const moves = (log ?? []).filter((l) => l.event === "created" || l.stock_before !== l.stock_after);
      const orderIds = [...new Set(moves.map((m) => m.order_id).filter(Boolean))];
      const { data: orders } = orderIds.length
        ? await admin.from("orders").select("id, order_number").eq("tenant_id", tenantId).in("id", orderIds)
        : { data: [] };
      const orderNo = new Map((orders ?? []).map((o) => [o.id, o.order_number]));
      const why = (m: typeof moves[number]) => {
        if (m.event === "created") return "producto creado";
        if (m.order_id) return `orden #${orderNo.get(m.order_id) ?? m.order_id}${m.reason ? ` (${m.reason})` : ""}`;
        if (String(m.source ?? "").includes("decrement_product_stock")) return "venta";
        if (m.actor_kind === "cliente") return "compra en el catálogo";
        return m.actor_email ? `cambio manual (${m.actor_email})` : "cambio manual (panel o asistente)";
      };
      const created = moves.find((m) => m.event === "created");
      const current = (() => {
        // deno-lint-ignore no-explicit-any
        const vs = (p.is_variant ? p.variants ?? [] : []) as any[];
        if (vs.length) return vs.some((v) => v.stock === null || v.stock === undefined) ? null : vs.reduce((s, v) => s + (Number(v.stock) || 0), 0);
        return totalStock(p);
      })();
      let initial: Record<string, unknown>;
      if (created) {
        initial = { initial_stock: created.stock_after, exact: true, since: created.created_at };
      } else {
        // Producto anterior al registro (4 dic 2026): stock actual + unidades vendidas en órdenes que descontaron stock.
        const { data: sold } = await admin.from("orders").select("products, status, created_at")
          .eq("tenant_id", tenantId).in("status", ["completed", "credit"]).gte("created_at", p.created_at)
          .or(`products.cs.${JSON.stringify([{ productId: p.id }])},products.cs.${JSON.stringify([{ productId: String(p.id) }])}`).limit(1000);
        let units = 0;
        for (const o of sold ?? []) {
          // deno-lint-ignore no-explicit-any
          for (const it of (o.products ?? []) as any[]) if (Number(it.productId) === p.id) units += Number(it.quantity) || 0;
        }
        const manual = moves.filter((m) => !m.order_id && !String(m.source ?? "").includes("decrement_product_stock"))
          .reduce((s, m) => s + (Number(m.stock_after) || 0) - (Number(m.stock_before) || 0), 0);
        initial = current === null
          ? { initial_stock: null, note: "El producto tiene stock ilimitado." }
          : {
            estimated_initial_stock: Number(current) + units - manual, exact: false, units_sold_since_created: units,
            manual_adjustments_since_log: manual,
            note: "Estimado: stock actual + unidades vendidas desde que se creó el producto − ajustes manuales registrados. " +
              "El registro detallado de movimientos empezó el 4 de diciembre de 2026; los ajustes manuales anteriores no se conocen.",
          };
      }
      return {
        product: p.name, created_at: p.created_at, current_stock: current, ...initial,
        movements: moves.slice(-limit).map((m) => ({
          date: m.created_at, from: m.stock_before, to: m.stock_after, reason: why(m),
        })),
        total_movements: moves.length,
      };
    }
    case "send_catalog_qr": {
      if (!ctx.shopUrl) return { error: "La tienda no tiene link de catálogo." };
      let target = ctx.shopUrl;
      let label = ctx.shopName;
      if (a.product_id) {
        const { data: p } = await admin.from("products").select("id, name").eq("tenant_id", tenantId).eq("id", Number(a.product_id)).maybeSingle();
        if (!p) return { error: "Producto no encontrado en esta tienda" };
        target = `${ctx.shopUrl}/product/${p.id}`;
        label = p.name;
      }
      const png: Uint8Array = await QRCode.toBuffer(target, { width: 900, margin: 3, errorCorrectionLevel: "M" });
      const form = new FormData();
      form.set("messaging_product", "whatsapp");
      form.set("type", "image/png");
      form.set("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "qr-catalogo.png");
      const up = await fetch(`https://graph.facebook.com/${API_VERSION}/${NOTIFY_PNID}/media`, {
        method: "POST", headers: { Authorization: "Bearer " + WHATSAPP_TOKEN }, body: form,
      });
      const media = up.ok ? await up.json() : null;
      if (!media?.id) return { error: "WhatsApp no pudo cargar la imagen del QR." };
      const { ok, data } = await graph(`${NOTIFY_PNID}/messages`, {
        messaging_product: "whatsapp", to: ctx.link.phone, type: "image",
        image: { id: media.id, caption: `📲 Código QR de ${label}\n${target}` },
      });
      if (!ok || !data.messages?.[0]?.id) return { error: "WhatsApp no confirmó el envío del QR." };
      return { sent: true, url: target };
    }
    case "change_catalog_link": {
      const { data: ut } = await admin.from("users_tenants").select("role")
        .eq("tenant_id", tenantId).eq("user_id", ctx.link.user_id).maybeSingle();
      if (ut?.role !== "owner") return { error: "Solo el dueño del catálogo puede cambiar la dirección." };
      const { data: t } = await admin.from("tenants").select("slug, custom_domain, slug_change_limit").eq("id", tenantId).maybeSingle();
      if (!t) return { error: "Tienda no encontrada" };
      if (t.custom_domain?.trim()) {
        return { error: `El catálogo usa dominio propio (${t.custom_domain.trim()}): ese cambio se hace con soporte, https://wa.me/584220240947` };
      }
      const slug = slugify(a.new_slug);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length < 3 || slug.length > 40) {
        return { error: "La dirección solo puede tener minúsculas, números y guiones (3 a 40 caracteres).", normalized: slug };
      }
      if (RESERVED_SLUGS.has(slug)) return { error: "Esa dirección está reservada por la plataforma." };
      if (slug === t.slug) return { error: "Esa ya es la dirección actual del catálogo.", url: `https://${slug}.catalogohoy.com` };
      const limit = Number(t.slug_change_limit ?? 2);
      const since = new Date(Date.now() - 30 * 86400_000).toISOString();
      const { data: recent } = await admin.from("tenant_slug_changes").select("changed_at")
        .eq("tenant_id", tenantId).gte("changed_at", since).order("changed_at", { ascending: true });
      const used = recent?.length ?? 0;
      if (used >= limit) {
        const next = new Date(new Date(recent![used - limit].changed_at).getTime() + 30 * 86400_000);
        return {
          error: `Ya usó los ${limit} cambios de dirección de los últimos 30 días.`,
          next_change_from: next.toLocaleDateString("es-VE", { timeZone: "America/Caracas", day: "numeric", month: "long" }),
        };
      }
      const { data: taken } = await admin.from("tenants").select("id").eq("slug", slug).neq("id", tenantId).maybeSingle();
      if (taken) return { error: "Esa dirección ya está en uso por otro catálogo. Propón otra (ej. agregando la ciudad o un número)." };
      const oldUrl = `https://${t.slug}.catalogohoy.com`;
      const newUrl = `https://${slug}.catalogohoy.com`;
      if (!a.confirmed) {
        return {
          preview: true, current_slug: t.slug, old_url: oldUrl, new_url: newUrl, remaining_after: limit - used - 1,
          warning: "El link viejo deja de funcionar: hay que volver a compartir el nuevo y reimprimir los QR. Entrar al panel desde el link nuevo.",
        };
      }
      const { data: upd, error } = await admin.from("tenants").update({ slug, updated_at: new Date().toISOString() })
        .eq("id", tenantId).eq("slug", t.slug).select("id");
      if (error) {
        const dup = error.code === "23505" || /duplicate|unique/i.test(error.message);
        return { error: dup ? "Esa dirección ya está en uso por otro catálogo." : error.message };
      }
      if (!upd?.length) return { error: "La dirección cambió mientras tanto; vuelve a intentarlo." };
      await admin.from("tenant_slug_changes").insert({ tenant_id: tenantId, old_slug: t.slug, new_slug: slug, changed_by: ctx.link.auth_user_id });
      ctx.shopUrl = newUrl;
      return { changed: true, old_url: oldUrl, new_url: newUrl, admin_url: `${newUrl}/admin`, remaining: limit - used - 1 };
    }
    case "get_catalog_visits": {
      // Inicio del período a medianoche de Venezuela (UTC-4): "hoy", "este mes" y "7 días" cuentan días completos.
      const todayVe = new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
      const fromArg = /^\d{4}-\d{2}-\d{2}$/.test(String(a.from_date ?? "")) ? String(a.from_date) : null;
      let startMs = fromArg
        ? Date.parse(`${fromArg}T04:00:00Z`)
        : Date.parse(`${todayVe}T04:00:00Z`) - (Math.min(Math.max(Math.round(Number(a.days) || 30), 1), 90) - 1) * 86400_000;
      startMs = Math.max(Math.min(startMs, Date.parse(`${todayVe}T04:00:00Z`)), Date.now() - 90 * 86400_000);
      const days = Math.round((Date.parse(`${todayVe}T04:00:00Z`) - startMs) / 86400_000) + 1;
      const fromDay = new Date(startMs - 4 * 3600_000).toISOString().slice(0, 10);
      const { data: t } = await admin.from("tenants").select("slug, plan_id, plan_expired").eq("id", tenantId).maybeSingle();
      if (!t?.slug) return { error: "Tienda no encontrada" };
      const { data: plan } = t.plan_id
        ? await admin.from("plans").select("is_free").eq("id", t.plan_id).maybeSingle()
        : { data: null };
      const plansUrl = ctx.shopUrl ? `${ctx.shopUrl}/admin/plans` : undefined;
      if (plan?.is_free !== false) {
        return { tracked: false, reason: "Las visitas del catálogo solo se miden en los planes pagos.", plans_url: plansUrl };
      }
      if (!POSTHOG_KEY) return { error: "Las estadísticas de visitas no están disponibles en este momento." };
      // Las visitas quedan con el slug que tenía el catálogo en ese momento: suma los de antes de un cambio.
      const sinceIso = new Date(startMs).toISOString();
      const { data: changes } = await admin.from("tenant_slug_changes").select("old_slug").eq("tenant_id", tenantId).gte("changed_at", sinceIso);
      const slugs = [...new Set([t.slug, ...(changes ?? []).map((c) => c.old_slug)])].filter((x) => /^[a-z0-9-]+$/.test(String(x)));
      const inSlugs = slugs.map((x) => `'${x}'`).join(", ");
      const since = `toDateTime('${sinceIso.slice(0, 19).replace("T", " ")}', 'UTC')`;
      const where = `properties.tenant_slug IN (${inSlugs}) AND timestamp >= ${since}`;
      try {
        const [totals, byDay, top] = await Promise.all([
          hogql(`SELECT count(), count(DISTINCT $session_id), count(DISTINCT distinct_id) FROM events WHERE event = '$pageview' AND ${where}`),
          hogql(`SELECT toString(toDate(toTimeZone(timestamp, 'America/Caracas'))) AS d, count(), count(DISTINCT distinct_id) FROM events WHERE event = '$pageview' AND ${where} GROUP BY d ORDER BY d`),
          // Ficha abierta: evento product_viewed (modal) o la página /product/<id> o ?product=<id> (links compartidos).
          hogql(`SELECT pid, count(DISTINCT distinct_id) AS people, count(DISTINCT $session_id) AS sessions FROM (
              SELECT distinct_id, $session_id,
                if(event = 'product_viewed', toString(properties.product_id),
                  if(extract(toString(properties.$current_url), 'product=([0-9]+)') != '', extract(toString(properties.$current_url), 'product=([0-9]+)'),
                    extract(toString(properties.$current_url), '/product/([0-9]+)'))) AS pid
              FROM events
              WHERE ${where} AND (event = 'product_viewed' OR (event = '$pageview'
                AND (properties.$current_url LIKE '%product=%' OR properties.$current_url LIKE '%/product/%')))
            ) WHERE pid != '' GROUP BY pid ORDER BY people DESC, sessions DESC LIMIT 10`),
        ]);
        const [pageviews, sessions, visitors] = (totals[0] ?? [0, 0, 0]).map(Number);
        const ids = top.map((r) => Number(r[0])).filter(Boolean);
        const { data: prods } = ids.length
          ? await admin.from("products").select("id, name").eq("tenant_id", tenantId).in("id", ids)
          : { data: [] };
        const nameOf = new Map((prods ?? []).map((p) => [Number(p.id), p.name]));
        return {
          tracked: true, from: fromDay, to: todayVe, days, pageviews, visitors, sessions,
          by_day: byDay.slice(-31).map(([d, pv, uv]) => ({ day: d, pageviews: Number(pv), visitors: Number(uv) })),
          top_products: top.filter((r) => nameOf.has(Number(r[0])))
            .map(([id, people, s]) => ({ id: Number(id), name: nameOf.get(Number(id)), people: Number(people), sessions: Number(s) })),
          note: "Visitantes = personas distintas (por navegador). Productos más vistos = personas que abrieron la ficha.",
          analytics_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/analytics` : undefined,
        };
      } catch (e) {
        console.error("get_catalog_visits", e);
        return { error: "No pude consultar las visitas ahora mismo. Intenta en un rato." };
      }
    }
    case "list_orders": {
      const productId = Number(a.product_id) || 0;
      const productName = String(a.product_name ?? "").trim().toLowerCase();
      const byProduct = !!(productId || productName);
      const days = Math.min(Number(a.days) || (byProduct ? 90 : 7), 365);
      const limit = Math.min(Number(a.limit) || (byProduct ? 30 : 10), 30);
      const since = new Date(Date.now() - days * 86400_000).toISOString();
      let q = admin.from("orders")
        .select(`id, order_number, name, phone, status, stage_id, total_usd, payment_method, source, created_at${byProduct ? ", products" : ""}`, { count: "exact" })
        .eq("tenant_id", tenantId).gte("created_at", since).order("created_at", { ascending: false });
      const defs = await statusDefs(tenantId);
      if (a.status) {
        const def = findStatus(defs, a.status);
        if (!def) return { error: `No hay un estado «${a.status}». Estados: ${defs.map((d) => d.label).join(", ")}` };
        q = def.custom ? q.eq("stage_id", def.key) : q.eq("status", def.key);
      }
      if (a.search?.trim()) q = q.or(`name.ilike.%${a.search.trim()}%,phone.ilike.%${digits(a.search)}%`);
      // productId se guarda como número o, en órdenes viejas, como texto.
      if (productId) q = q.or(`products.cs.[{"productId":${productId}}],products.cs.[{"productId":"${productId}"}]`);
      const { data, error, count } = await q.limit(byProduct ? 1000 : 200);
      if (error) return { error: error.message };
      // deno-lint-ignore no-explicit-any
      let rows: any[] = ((data ?? []) as any[]).map(({ stage_id, ...r }) => ({ ...r, status_label: statusLabel(defs, r.status, stage_id) }));
      if (!byProduct) {
        const total = rows.reduce((acc, r) => acc + (Number(r.total_usd) || 0), 0);
        return { days, total_orders: count ?? rows.length, total_usd: Math.round(total * 100) / 100, orders: rows.slice(0, limit) };
      }
      // Solo las líneas de ese producto (por id, o por nombre si no hay id).
      // deno-lint-ignore no-explicit-any
      const matches = (it: any) => productId ? Number(it.productId) === productId : String(it.name ?? "").toLowerCase().includes(productName);
      rows = rows.map((r) => {
        const lines = (Array.isArray(r.products) ? r.products : []).filter(matches);
        const { products: _p, ...order } = r;
        return {
          ...order,
          units: lines.reduce((acc: number, it: { quantity?: number }) => acc + (Number(it.quantity) || 0), 0),
          product_total_usd: Math.round(lines.reduce((acc: number, it: { total?: number }) => acc + (Number(it.total) || 0), 0) * 100) / 100,
          lines: lines.map((it: { name: string; quantity: number; variantName?: string; size?: string }) =>
            [it.quantity, "×", it.name, it.variantName, it.size].filter(Boolean).join(" ")),
        };
      }).filter((r) => r.lines.length);
      const valid = rows.filter((r) => r.status !== "cancelled");
      return {
        days, product_id: productId || undefined, product_name: productName || undefined,
        total_orders: rows.length,
        units_sold: valid.reduce((acc, r) => acc + r.units, 0),
        product_sales_usd: Math.round(valid.reduce((acc, r) => acc + r.product_total_usd, 0) * 100) / 100,
        note: "units_sold y product_sales_usd no cuentan órdenes canceladas.",
        orders: rows.slice(0, limit),
        more: rows.length > limit ? rows.length - limit : 0,
      };
    }
    case "get_order": {
      if (!a.order_number && !a.id) return { error: "Indica el número de orden" };
      const data = await findOrder(tenantId, a);
      if (!data) return { error: "Orden no encontrada" };
      // Productos con su product_id para poder editarlos con update_product.
      return { ...orderView(data, ctx.shopUrl), status_label: statusLabel(await statusDefs(tenantId), data.status, data.stage_id) };
    }
    case "create_order": {
      const name = String(a.name ?? "").trim();
      if (!name) return { error: "Falta el nombre del cliente" };
      if (!Array.isArray(a.items) || !a.items.length) return { error: "La orden necesita al menos un producto" };
      const built = await buildOrderItems(tenantId, a.items);
      if (built.error) return { error: built.error };
      const items = built.items!;
      const status = ["pending", "completed", "credit"].includes(a.status) ? a.status : "pending";
      const shippingFee = Number(a.shipping_fee) || 0;
      const totalUsd = Math.round((itemsTotal(items) + shippingFee) * 100) / 100;
      const rate = await dualRate(tenantId);
      // Alta manual: source='manual' → los triggers no le escriben al cliente.
      const { data, error } = await admin.from("orders").insert({
        tenant_id: tenantId, name, phone: a.phone ? digits(a.phone) : null, comments: a.comments ?? null,
        status, products: items, total_usd: totalUsd, total_bs: rate ? Math.round(totalUsd * rate * 100) / 100 : 0,
        shipping_fee: shippingFee, payment_method: a.payment_method || null, source: "manual",
      }).select(ORDER_FIELDS).single();
      if (error) {
        if (error.message.includes("order_limit_reached")) {
          return { error: "Llegó al límite de órdenes de su plan este mes. Ofrece mejorar el plan." };
        }
        return { error: error.message };
      }
      if (deductsStock(status)) await moveStock(tenantId, items, "deduct");
      return { created: true, order: orderView(data, ctx.shopUrl) };
    }
    case "update_order": {
      const before = await findOrder(tenantId, a);
      if (!before) return { error: "Orden no encontrada" };
      const patch: Record<string, unknown> = {};
      if (a.name !== undefined) patch.name = String(a.name).trim();
      if (a.phone !== undefined) patch.phone = a.phone ? digits(a.phone) : null;
      if (a.comments !== undefined) patch.comments = a.comments;
      if (a.payment_method !== undefined) patch.payment_method = a.payment_method || null;
      if (a.shipping_fee !== undefined) patch.shipping_fee = Number(a.shipping_fee) || 0;
      // deno-lint-ignore no-explicit-any
      let newItems: any[] | null = null;
      if (Array.isArray(a.items)) {
        if (!a.items.length) return { error: "La orden necesita al menos un producto" };
        const built = await buildOrderItems(tenantId, a.items);
        if (built.error) return { error: built.error };
        newItems = built.items!;
        patch.products = newItems;
      }
      if (newItems || patch.shipping_fee !== undefined) {
        // deno-lint-ignore no-explicit-any
        const items = newItems ?? (before.products as any[] ?? []);
        const fee = patch.shipping_fee !== undefined ? Number(patch.shipping_fee) : Number(before.shipping_fee) || 0;
        const totalUsd = Math.round((itemsTotal(items) + fee - (Number(before.discount_amount) || 0)) * 100) / 100;
        patch.total_usd = totalUsd;
        const rate = await dualRate(tenantId);
        if (rate) patch.total_bs = Math.round(totalUsd * rate * 100) / 100;
      }
      if (!Object.keys(patch).length) return { error: "No indicaste qué cambiar" };
      const { data, error } = await admin.from("orders").update(patch).eq("id", before.id).eq("tenant_id", tenantId)
        .select(ORDER_FIELDS).single();
      if (error) return { error: error.message };
      // Orden que ya descontó stock y cambia sus productos: repone lo viejo y descuenta lo nuevo.
      if (newItems && deductsStock(before.status)) {
        await moveStock(tenantId, before.products ?? [], "restore");
        await moveStock(tenantId, newItems, "deduct");
      }
      return { updated: true, changed: Object.keys(patch), order: orderView(data, ctx.shopUrl) };
    }
    case "set_order_status": {
      const defs = await statusDefs(tenantId);
      const target = findStatus(defs, a.status);
      if (!target) return { error: `No hay un estado «${a.status}». Estados: ${defs.map((d) => d.label).join(", ")}` };
      const status = target.base_status;
      const stageId = target.custom ? target.key : null;
      const before = await findOrder(tenantId, a);
      if (!before) return { error: "Orden no encontrada" };
      const fromLabel = statusLabel(defs, before.status, before.stage_id);
      if (before.status === status && (before.stage_id ?? null) === stageId) return { unchanged: true, status: target.label };
      const patch: Record<string, unknown> = { status, stage_id: stageId };
      // Al salir de "pendiente", el Bs queda fijo con la tasa del día (igual que el panel).
      if (before.status === "pending" && status !== "pending" && Number(before.total_usd) > 0) {
        const rate = await dualRate(tenantId);
        if (rate) patch.total_bs = Number(before.total_usd) * rate;
      }
      const { data, error } = await admin.from("orders").update(patch).eq("id", before.id).eq("tenant_id", tenantId)
        .select(ORDER_FIELDS).single();
      if (error) return { error: error.message };
      const was = deductsStock(before.status), will = deductsStock(status);
      if (!was && will) await moveStock(tenantId, before.products ?? [], "deduct");
      else if (was && !will) await moveStock(tenantId, before.products ?? [], "restore");
      const notified = !["manual", "pos"].includes(before.source ?? "public");
      return {
        updated: true, from: fromLabel, to: target.label, customer_notified: notified && before.status !== status,
        order: { ...orderView(data, ctx.shopUrl), status_label: target.label },
      };
    }
    case "delete_order": {
      if (a.confirmed !== true) return { error: "Pide confirmación al dueño antes de eliminar la orden." };
      const before = await findOrder(tenantId, a);
      if (!before) return { error: "Orden no encontrada" };
      const { error } = await admin.from("orders").delete().eq("id", before.id).eq("tenant_id", tenantId);
      if (error) return { error: error.message };
      if (deductsStock(before.status)) await moveStock(tenantId, before.products ?? [], "restore");
      return { deleted: true, order_number: before.order_number };
    }
    case "list_order_statuses": {
      return {
        statuses: (await statusDefs(tenantId)).map(statusView),
        note: "behaves_like es el estado base cuyo comportamiento copia. hidden = no se muestra en el tablero ni en los selectores.",
      };
    }
    case "manage_order_status": {
      const action = String(a.action ?? "");
      const defs = await statusDefs(tenantId);
      let color: string | undefined;
      if (a.color !== undefined) {
        const c = String(a.color).trim();
        color = /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : COLOR_NAMES[normLabel(c)];
        if (!color) return { error: "Color inválido: usa un hex #rrggbb o un nombre (verde, azul, morado…)" };
      }
      const name = a.name !== undefined ? String(a.name).trim() : undefined;
      if (name !== undefined && (!name || name.length > 40)) return { error: "El nombre debe tener entre 1 y 40 caracteres" };
      const taken = (n: string, except?: StatusDef) => defs.some((d) => d !== except && normLabel(d.label) === normLabel(n));
      const hasFlags = ["counts_as_sale", "deducts_stock", "paid"].some((k) => a[k] !== undefined);

      if (action === "create") {
        if (!name) return { error: "Falta el nombre del estado" };
        if (taken(name)) return { error: `Ya hay un estado «${name}»` };
        const used = new Set(defs.map((d) => d.color));
        const def: StatusDef = {
          key: "", label: name, color: color ?? STAGE_COLORS.find((c) => !used.has(c)) ?? STAGE_COLORS[4],
          base_status: statusFromFlags(a), custom: true, hidden: a.hidden === true, position: 0, row_id: null,
        };
        // Como en el panel: antes de los base del final (Completada, A crédito, Cancelada).
        const idx = defs.findIndex((d) => !d.custom && d.base_status !== "pending");
        defs.splice(idx === -1 ? defs.length : idx, 0, def);
        const err = await saveStatusOrder(tenantId, defs);
        if (err) return { error: err };
        const created = (await statusDefs(tenantId)).find((d) => d.custom && normLabel(d.label) === normLabel(name));
        return { ok: true, action, status: created ? statusView(created) : statusView(def) };
      }

      const def = findStatus(defs, a.status);
      if (!def) return { error: `No hay un estado «${a.status ?? ""}». Estados: ${defs.map((d) => d.label).join(", ")}` };
      const countOrders = async () => {
        if (!def.custom) return 0;
        const { count } = await admin.from("orders").select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId).eq("stage_id", def.key);
        return count ?? 0;
      };

      if (action === "update") {
        if (name !== undefined && taken(name, def)) return { error: `Ya hay un estado «${name}»` };
        if (a.hidden === true && !def.custom && def.base_status === "pending") {
          return { error: "Pendiente no se puede ocultar: ahí llegan los pedidos nuevos." };
        }
        let base = def.base_status;
        if (hasFlags) {
          if (!def.custom) return { error: "Los estados base tienen su comportamiento fijo; solo se les cambia nombre, color o si se ocultan." };
          const merged: Record<string, unknown> = { ...statusBehavior(def.base_status) };
          for (const k of ["counts_as_sale", "deducts_stock", "paid"]) if (a[k] !== undefined) merged[k] = a[k] === true;
          // Desmarcar uno desmarca los de arriba (misma escalera que los checks del panel).
          if (a.deducts_stock === false) merged.paid = false;
          if (a.counts_as_sale === false) merged.deducts_stock = merged.paid = false;
          base = statusFromFlags(merged);
          if (base !== def.base_status) {
            const n = await countOrders();
            if (n > 0) return { error: `«${def.label}» tiene ${n} órdenes: muévelas a otro estado antes de cambiar lo que hace.` };
          }
        }
        if (name === undefined && color === undefined && a.hidden === undefined && base === def.base_status) {
          return { error: "No indicaste qué cambiar" };
        }
        Object.assign(def, {
          label: name ?? def.label, color: color ?? def.color, base_status: base,
          hidden: a.hidden !== undefined ? a.hidden === true : def.hidden,
        });
        const err = await saveStatusOrder(tenantId, defs);
        if (err) return { error: err };
        return { ok: true, action, status: statusView(def) };
      }

      if (action === "delete") {
        if (!def.custom) return { error: "Los estados base no se eliminan; se pueden ocultar (menos Pendiente)." };
        const n = await countOrders();
        if (a.confirmed !== true) {
          return {
            error: "Pide confirmación al dueño antes de eliminar el estado.",
            orders_in_status: n, orders_go_to: BASE_STATUS_META[def.base_status].label,
          };
        }
        const { error } = await admin.from("order_stages").delete().eq("id", def.key).eq("tenant_id", tenantId).is("system_status", null);
        if (error) return { error: error.message };
        return { ok: true, action, status: statusView(def), orders_moved: n, orders_now_in: statusLabel(defs, def.base_status) };
      }
      return { error: "action debe ser create, update o delete" };
    }
    case "get_exchange_rate": {
      const [{ data: cfg }, { data: bcv }] = await Promise.all([
        admin.from("tenant_currency_config").select("exchange_rate_type, custom_rate, show_dual_currency")
          .eq("tenant_id", tenantId).maybeSingle(),
        admin.from("bcv_rates").select("usd, eur, fecha_bcv").order("fecha_bcv", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const type = cfg?.exchange_rate_type && cfg.exchange_rate_type !== "none" ? cfg.exchange_rate_type : "bcv_usd";
      const rateInUse = type === "custom" ? Number(cfg?.custom_rate) || 0 : type === "bcv_eur" ? Number(bcv?.eur) || 0 : Number(bcv?.usd) || 0;
      return {
        type_in_use: type, rate_in_use: rateInUse, show_dual_currency: !!cfg?.show_dual_currency,
        bcv_usd: Number(bcv?.usd) || null, bcv_eur: Number(bcv?.eur) || null, bcv_date: bcv?.fecha_bcv?.slice(0, 10) ?? null,
        custom_rate: cfg?.custom_rate != null ? Number(cfg.custom_rate) : null,
        note: "type: bcv_usd = BCV dólar, bcv_eur = BCV euro, custom = tasa propia de la tienda. Montos en Bs = $ × rate_in_use.",
      };
    }
    case "set_exchange_rate": {
      const type = String(a.type);
      if (!["bcv_usd", "bcv_eur", "custom"].includes(type)) return { error: "type debe ser bcv_usd, bcv_eur o custom" };
      // deno-lint-ignore no-explicit-any
      const row: Record<string, any> = { tenant_id: tenantId, exchange_rate_type: type, updated_at: new Date().toISOString() };
      if (type === "custom") {
        const rate = Number(a.custom_rate);
        if (!(rate > 0)) return { error: "Para una tasa propia necesito el valor (Bs por $)" };
        row.custom_rate = rate;
      }
      const { error } = await admin.from("tenant_currency_config").upsert(row, { onConflict: "tenant_id" });
      if (error) return { error: error.message };
      return { ok: true, type, custom_rate: row.custom_rate ?? null };
    }
    case "get_store_settings": {
      const [cfg, { data: t }, { data: hours }, { data: pms }, { data: notif }, { data: cur }] = await Promise.all([
        ecommerceConfig(tenantId),
        admin.from("tenants").select("name, slug, country_code, country, custom_domain, whatsapp_notify_numbers_limit").eq("id", tenantId).maybeSingle(),
        admin.from("tenant_business_hours").select("day_of_week, open_time, close_time, is_open").eq("tenant_id", tenantId).order("day_of_week"),
        admin.from("payment_methods").select("id, name, is_active, details").eq("tenant_id", tenantId).order("created_at"),
        admin.from("whatsapp_notification_settings").select("type, enabled, recipient_number, recipient_number_2").eq("tenant_id", tenantId),
        admin.from("tenant_currency_config").select("product_currency, display_currency, show_dual_currency, exchange_rate_type, custom_rate")
          .eq("tenant_id", tenantId).maybeSingle(),
      ]);
      const byType = new Map((notif ?? []).map((n) => [n.type, n]));
      return {
        name: t?.name, slug: t?.slug, country_code: t?.country_code, url: ctx.shopUrl,
        description: htmlText(cfg.description).slice(0, 1500),
        logo: cfg.logo, banner: cfg.banner, theme_color: cfg.theme_color, template: cfg.template,
        is_accepting_orders: cfg.is_accepting_orders, is_visible: cfg.is_visible,
        whatsapp_sellers: cfg.whatsapp_buttons ?? [], whatsapp_order_message: cfg.whatsapp_order_message,
        social_links: cfg.social_links, state: cfg.state, city: cfg.city, timezone: cfg.timezone,
        default_language: cfg.default_language, tax_rate: cfg.tax_rate, tax_label: cfg.tax_label,
        notify_weekly_report: cfg.notify_weekly_report,
        show_prices: cfg.design?.look?.showPrice !== false,
        show_stock: cfg.customer_fields?.showStock === true,
        business_hours: (hours ?? []).length
          ? hours!.map((h) => ({
            day: h.day_of_week, day_name: DAYS_ES[h.day_of_week], is_open: h.is_open,
            open: h.open_time?.slice(0, 5), close: h.close_time?.slice(0, 5),
            ...(h.open_time === h.close_time ? { note: "24 horas" } : {}),
          }))
          : "sin configurar (08:00–20:00 todos los días)",
        payment_methods: (pms ?? []).map((m) => {
          const { __adjustType: _t, __adjustMode: _m, __adjustValue: _v, __adjustVisible: _vi, ...details } = m.details ?? {};
          return { id: m.id, name: m.name, is_active: m.is_active, details, adjustment: adjustmentSummary(m.details) };
        }),
        shipping_methods: (cfg.shipping_methods ?? []).map((m: Record<string, unknown>) => ({
          id: m.id, name: m.name, type: m.type, fee: m.fee, is_active: m.isActive, is_default: m.isDefault,
          instructions: m.instructions, address: m.address, request_address: m.requestCustomerAddress,
        })),
        whatsapp_notifications: {
          order_received: byType.get("order_received")?.enabled ?? true,
          order_completed: byType.get("order_completed")?.enabled ?? false,
          recipient_number: byType.get("order_received")?.recipient_number ?? null,
          recipient_number_2: byType.get("order_received")?.recipient_number_2 ?? null,
          max_numbers: t?.whatsapp_notify_numbers_limit ?? 1,
        },
        currency: cur ?? null,
        design_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/ecommerce-config` : undefined,
      };
    }
    case "update_store_settings": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      // deno-lint-ignore no-explicit-any
      const patch: Record<string, any> = {};
      const changed: string[] = [];
      const wantsLogo = a.logo_from_photo || a.logo_photo_number !== undefined;
      const wantsBanner = a.banner_from_photo || a.banner_photo_number !== undefined;
      if ((wantsLogo || wantsBanner) && !ctx.pendingPhotos.length) {
        return { error: "No hay foto pendiente: pídele que mande la imagen primero." };
      }
      const badSetting = badPhotoNumbers(ctx, [a.logo_photo_number, a.banner_photo_number].filter((n) => n !== undefined));
      if (badSetting.length) return { error: `No existe la foto ${badSetting.join(", ")}. Hay ${ctx.pendingPhotos.length} foto(s) pendiente(s).` };
      const logoUrl = wantsLogo ? ctx.pendingPhotos[Number(a.logo_photo_number ?? 1) - 1] : null;
      const bannerUrl = wantsBanner ? ctx.pendingPhotos[Number(a.banner_photo_number ?? (wantsLogo && ctx.pendingPhotos[1] ? 2 : 1)) - 1] : null;
      if ((logoUrl && isVideoUrl(logoUrl)) || (bannerUrl && isVideoUrl(bannerUrl))) {
        return { error: "Ese archivo es un video: el logo y el banner tienen que ser una foto." };
      }
      if (wantsLogo) {
        patch.logo = pickPhotos(ctx, [a.logo_photo_number ?? 1])[0];
        changed.push("logo");
      }
      if (wantsBanner) {
        patch.banner = pickPhotos(ctx, [a.banner_photo_number ?? (wantsLogo && ctx.pendingPhotos[1] ? 2 : 1)])[0];
        changed.push("banner");
      }
      if (a.remove_banner) { patch.banner = null; changed.push("banner"); }
      if (typeof a.description === "string") { patch.description = textToHtml(a.description.slice(0, 3000)); changed.push("descripción"); }
      if (typeof a.theme_color === "string") {
        if (!/^#[0-9a-f]{6}$/i.test(a.theme_color)) return { error: "theme_color debe ser hex de 6 dígitos, ej. #0f402c" };
        patch.theme_color = a.theme_color; changed.push("color");
      }
      for (const k of ["is_accepting_orders", "is_visible", "notify_weekly_report"]) {
        if (typeof a[k] === "boolean") { patch[k] = a[k]; changed.push(k); }
      }
      if (typeof a.whatsapp_order_message === "string") {
        if (a.whatsapp_order_message.length > 1000) return { error: "El mensaje de WhatsApp admite máximo 1000 caracteres." };
        patch.whatsapp_order_message = a.whatsapp_order_message; changed.push("mensaje de WhatsApp del pedido");
      }
      for (const k of ["state", "city", "tax_label", "default_language"]) {
        if (typeof a[k] === "string") { patch[k] = a[k].trim() || null; changed.push(k); }
      }
      if (typeof a.timezone === "string") {
        try { new Intl.DateTimeFormat("es", { timeZone: a.timezone }); } catch { return { error: `Zona horaria inválida: ${a.timezone}` }; }
        patch.timezone = a.timezone; changed.push("zona horaria");
      }
      if (a.tax_rate !== undefined) { patch.tax_rate = Number(a.tax_rate) > 0 ? Number(a.tax_rate) : null; changed.push("impuesto"); }
      if (a.social_links && typeof a.social_links === "object") {
        const cfg = await ecommerceConfig(tenantId);
        const links = { instagram: { url: "", visible: false }, facebook: { url: "", visible: false }, tiktok: { url: "", visible: false }, ...(cfg.social_links ?? {}) };
        for (const net of ["instagram", "facebook", "tiktok"]) {
          if (typeof a.social_links[net] === "string") {
            const url = a.social_links[net].trim();
            links[net as "instagram"] = { url, visible: !!url };
          }
        }
        patch.social_links = links; changed.push("redes sociales");
      }
      if (typeof a.show_prices === "boolean" || typeof a.show_stock === "boolean") {
        const cfg = await ecommerceConfig(tenantId);
        if (typeof a.show_prices === "boolean") {
          // Misma opción que el editor de diseño del panel (design.look.showPrice).
          const design = cfg.design && typeof cfg.design === "object" ? cfg.design : {};
          const look = design.look && typeof design.look === "object" ? { ...design.look } : {};
          if (a.show_prices) delete look.showPrice; else look.showPrice = false;
          patch.design = { ...design, look: Object.keys(look).length ? look : null };
          changed.push(a.show_prices ? "mostrar precios" : "ocultar precios");
        }
        if (typeof a.show_stock === "boolean") {
          // Misma opción que Configuración → Catálogo del panel (customer_fields.showStock).
          patch.customer_fields = { ...(cfg.customer_fields ?? {}), showStock: a.show_stock };
          changed.push(a.show_stock ? "mostrar stock" : "ocultar stock");
        }
      }
      if (Object.keys(patch).length) {
        const err = await patchEcommerceConfig(tenantId, patch);
        if (err) return { error: err };
      }
      // deno-lint-ignore no-explicit-any
      const tPatch: Record<string, any> = {};
      if (typeof a.name === "string" && a.name.trim()) { tPatch.name = a.name.trim().slice(0, 80); changed.push("nombre"); }
      if (typeof a.country_code === "string" && /^[a-z]{2}$/i.test(a.country_code)) {
        tPatch.country_code = a.country_code.toUpperCase(); changed.push("país");
      }
      if (Object.keys(tPatch).length) {
        const { error } = await admin.from("tenants").update({ ...tPatch, updated_at: new Date().toISOString() }).eq("id", tenantId);
        if (error) return { error: error.message };
      }
      // deno-lint-ignore no-explicit-any
      const cPatch: Record<string, any> = {};
      for (const k of ["product_currency", "display_currency"]) {
        if (typeof a[k] === "string" && /^[a-z]{3}$/i.test(a[k])) { cPatch[k] = a[k].toUpperCase(); changed.push(k); }
      }
      if (typeof a.show_dual_currency === "boolean") { cPatch.show_dual_currency = a.show_dual_currency; changed.push("doble moneda"); }
      if (Object.keys(cPatch).length) {
        const { error } = await admin.from("tenant_currency_config")
          .upsert({ tenant_id: tenantId, ...cPatch, updated_at: new Date().toISOString() }, { onConflict: "tenant_id" });
        if (error) return { error: error.message };
      }
      if (!changed.length) return { error: "No indicaste nada para cambiar." };
      return { ok: true, changed, url: ctx.shopUrl };
    }
    case "set_business_hours": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const { data: rows } = await admin.from("tenant_business_hours").select("day_of_week, open_time, close_time, is_open").eq("tenant_id", tenantId);
      const week = [0, 1, 2, 3, 4, 5, 6].map((d) => {
        const r = (rows ?? []).find((x) => x.day_of_week === d);
        return { day_of_week: d, open_time: r?.open_time?.slice(0, 5) ?? "08:00", close_time: r?.close_time?.slice(0, 5) ?? "20:00", is_open: r?.is_open ?? true };
      });
      if (a.open_24h) for (const w of week) Object.assign(w, { open_time: "00:00", close_time: "00:00", is_open: true });
      if (a.all_days) {
        const open = normTime(a.all_days.open), close = normTime(a.all_days.close);
        if (!open || !close) return { error: "Horas inválidas: usa HH:MM (24 h), ej. 08:00 y 20:00" };
        for (const w of week) Object.assign(w, { open_time: open, close_time: close, is_open: true });
      }
      for (const d of Array.isArray(a.days) ? a.days : []) {
        const w = week[Number(d.day)];
        if (!w) return { error: `Día inválido: ${d.day} (0=domingo … 6=sábado)` };
        if (d.open !== undefined) { const t = normTime(d.open); if (!t) return { error: `Hora inválida: ${d.open}` }; w.open_time = t; }
        if (d.close !== undefined) { const t = normTime(d.close); if (!t) return { error: `Hora inválida: ${d.close}` }; w.close_time = t; }
        if (typeof d.is_open === "boolean") w.is_open = d.is_open;
        else if (d.open !== undefined || d.close !== undefined) w.is_open = true;
      }
      const { error } = await admin.from("tenant_business_hours").upsert(
        week.map((w) => ({ tenant_id: tenantId, ...w, updated_at: new Date().toISOString() })),
        { onConflict: "tenant_id,day_of_week" },
      );
      if (error) return { error: error.message };
      return {
        ok: true,
        week: week.map((w) => `${DAYS_ES[w.day_of_week]}: ${!w.is_open ? "cerrado" : w.open_time === w.close_time ? "24 horas" : `${w.open_time}–${w.close_time}`}`),
      };
    }
    case "set_whatsapp_sellers": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const sellers = (Array.isArray(a.sellers) ? a.sellers : [])
        .map((x: { name?: string; number?: string }) => ({ name: String(x.name ?? "").trim().slice(0, 40), number: normPhone(x.number) }))
        .filter((x: { name: string; number: string }) => x.name && x.number.replace(/\D/g, "").length >= 8);
      if (sellers.length > 3) return { error: "Máximo 3 vendedores de WhatsApp." };
      const err = await patchEcommerceConfig(tenantId, { whatsapp_buttons: sellers });
      if (err) return { error: err };
      return { ok: true, sellers };
    }
    case "set_order_notifications": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const [{ data: rows }, { data: t }] = await Promise.all([
        admin.from("whatsapp_notification_settings").select("type, enabled, recipient_number, recipient_number_2").eq("tenant_id", tenantId),
        admin.from("tenants").select("whatsapp_notify_numbers_limit").eq("id", tenantId).maybeSingle(),
      ]);
      const byType = new Map((rows ?? []).map((r) => [r.type, r]));
      const rec = byType.get("order_received"), comp = byType.get("order_completed");
      let n1 = rec?.recipient_number ?? null, n2 = rec?.recipient_number_2 ?? null;
      if (a.recipient_number !== undefined) n1 = normPhone(a.recipient_number) || null;
      if (a.recipient_number_2 !== undefined) {
        n2 = normPhone(a.recipient_number_2) || null;
        if (n2 && (t?.whatsapp_notify_numbers_limit ?? 1) < 2) return { error: "Su plan solo permite 1 número para los avisos de pedidos." };
      }
      const receivedOn = typeof a.order_received === "boolean" ? a.order_received : rec?.enabled ?? true;
      const completedOn = typeof a.order_completed === "boolean" ? a.order_completed : comp?.enabled ?? false;
      const { error } = await admin.from("whatsapp_notification_settings").upsert([
        { tenant_id: tenantId, type: "order_received", enabled: receivedOn, recipient_number: n1, recipient_number_2: n2, meta_template_name: "order_received", language_code: "es" },
        { tenant_id: tenantId, type: "order_completed", enabled: completedOn, recipient_number: null, recipient_number_2: null, meta_template_name: "order_completed", language_code: "es" },
      ], { onConflict: "tenant_id,type" });
      if (error) return { error: error.message };
      return { ok: true, order_received: receivedOn, order_completed: completedOn, recipient_number: n1, recipient_number_2: n2 };
    }
    case "manage_payment_method": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const { data: list } = await admin.from("payment_methods").select("id, name, is_active, details").eq("tenant_id", tenantId);
      const find = () => (list ?? []).find((m) => (a.id && m.id === Number(a.id)) ||
        (!a.id && a.name && m.name.toLowerCase() === String(a.name).toLowerCase()));
      // deno-lint-ignore no-explicit-any
      const applyAdjust = (details: Record<string, any>) => {
        const adj = a.adjustment;
        if (!adj) return details;
        if (!adj.type || adj.type === "none") {
          const { __adjustType: _t, __adjustMode: _m, __adjustValue: _v, __adjustVisible: _vi, ...rest } = details;
          return rest;
        }
        if (!(Number(adj.value) > 0)) throw new Error("El descuento/recargo necesita un valor mayor a 0");
        return { ...details, __adjustType: adj.type, __adjustMode: adj.mode === "fixed" ? "fixed" : "percent", __adjustValue: String(adj.value), __adjustVisible: "1" };
      };
      // deno-lint-ignore no-explicit-any
      const cleanDetails = (d: any) => Object.fromEntries(Object.entries(d ?? {}).filter(([k, v]) => !k.startsWith("__") && typeof v === "string").map(([k, v]) => [k, (v as string).trim()]));
      try {
        if (a.action === "create") {
          const name = String(a.name ?? "").trim();
          if (!name) return { error: "Falta el nombre del método" };
          if (find()) return { error: `Ya existe el método «${name}»; usa update` };
          const details = applyAdjust(cleanDetails(a.details));
          const { data, error } = await admin.from("payment_methods")
            .insert({ tenant_id: tenantId, name, icon: "wallet", is_active: a.is_active ?? true, details }).select("id, name").single();
          if (error) return { error: error.message };
          return { ok: true, action: "create", method: data, adjustment: adjustmentSummary(details) };
        }
        const m = find();
        if (!m) return { error: "No encontré ese método de pago", methods: (list ?? []).map((x) => ({ id: x.id, name: x.name })) };
        if (a.action === "delete") {
          const { error } = await admin.from("payment_methods").delete().eq("id", m.id).eq("tenant_id", tenantId);
          if (error) return { error: error.message };
          return { ok: true, action: "delete", method: { id: m.id, name: m.name } };
        }
        // deno-lint-ignore no-explicit-any
        const upd: Record<string, any> = {};
        if (typeof a.new_name === "string" && a.new_name.trim()) upd.name = a.new_name.trim();
        if (typeof a.is_active === "boolean") upd.is_active = a.is_active;
        if (a.details || a.adjustment) upd.details = applyAdjust({ ...(m.details ?? {}), ...cleanDetails(a.details) });
        const { error } = await admin.from("payment_methods").update(upd).eq("id", m.id).eq("tenant_id", tenantId);
        if (error) return { error: error.message };
        return { ok: true, action: "update", method: { id: m.id, name: upd.name ?? m.name }, adjustment: adjustmentSummary(upd.details ?? m.details) };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    }
    case "manage_shipping_method": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "catalogo", "edit"))) return { error: "No tienes permiso para editar la configuración del catálogo." };
      const cfg = await ecommerceConfig(tenantId);
      // deno-lint-ignore no-explicit-any
      const list: any[] = Array.isArray(cfg.shipping_methods) ? [...cfg.shipping_methods] : [];
      const idx = list.findIndex((m) => (a.id && m.id === a.id) || (!a.id && a.name && String(m.name).toLowerCase() === String(a.name).toLowerCase()));
      // deno-lint-ignore no-explicit-any
      const apply = (m: any) => {
        if (typeof a.new_name === "string" && a.new_name.trim()) m.name = a.new_name.trim();
        if (a.type) m.type = a.type;
        if (a.fee !== undefined) m.fee = Math.max(Number(a.fee) || 0, 0);
        if (typeof a.instructions === "string") m.instructions = a.instructions;
        if (typeof a.address === "string") m.address = a.address || null;
        if (typeof a.is_active === "boolean") m.isActive = a.is_active;
        if (typeof a.request_address === "boolean") m.requestCustomerAddress = a.request_address;
        return m;
      };
      let target;
      if (a.action === "create") {
        const name = String(a.name ?? "").trim();
        if (!name) return { error: "Falta el nombre del método de envío" };
        const type = a.type ?? "delivery";
        target = apply({
          id: crypto.randomUUID(), name, type, fee: 0, lat: null, lng: null, address: null, instructions: "",
          isActive: true, isDefault: list.length === 0, position: list.length, requestCustomerAddress: type !== "pickup",
        });
        list.push(target);
      } else {
        if (idx < 0) return { error: "No encontré ese método de envío", methods: list.map((m) => ({ id: m.id, name: m.name })) };
        if (a.action === "delete") {
          target = list.splice(idx, 1)[0];
          if (target.isDefault && list.length) list[0].isDefault = true;
        } else {
          target = apply(list[idx]);
        }
      }
      if (a.is_default && a.action !== "delete") for (const m of list) m.isDefault = m === target;
      list.forEach((m, i) => (m.position = i));
      const err = await patchEcommerceConfig(tenantId, { shipping_methods: list });
      if (err) return { error: err };
      return { ok: true, action: a.action, method: { id: target.id, name: target.name, type: target.type, fee: target.fee } };
    }
    case "list_customers": {
      const limit = Math.min(Math.max(Number(a.limit) || 10, 1), 20);
      let q = admin.from("customers").select("id, name, nickname, phone, email, address, notes, birthday, created_at")
        .eq("tenant_id", tenantId).order("created_at", { ascending: false }).limit(limit);
      const term = String(a.query ?? "").trim().replace(/[%,()]/g, "");
      if (term) {
        const digitsOnly = term.replace(/\D/g, "");
        const ors = [`name.ilike.%${term}%`, `nickname.ilike.%${term}%`];
        if (digitsOnly.length >= 4) ors.push(`phone.ilike.%${digitsOnly}%`);
        q = q.or(ors.join(","));
      }
      const { data, error } = await q;
      if (error) return { error: error.message };
      const customers = [];
      for (const c of data ?? []) {
        const tail = (c.phone ?? "").replace(/\D/g, "").slice(-8);
        const { data: orders } = tail.length >= 7
          ? await admin.from("orders").select("total_usd, status, created_at").eq("tenant_id", tenantId)
            .ilike("phone", `%${tail}`).neq("status", "cancelled").order("created_at", { ascending: false }).limit(200)
          : { data: [] };
        customers.push({
          ...c,
          orders: orders?.length ?? 0,
          spent_usd: Math.round((orders ?? []).reduce((acc, o) => acc + (Number(o.total_usd) || 0), 0) * 100) / 100,
          last_order_at: orders?.[0]?.created_at ?? null,
        });
      }
      return { customers, clients_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/clients` : undefined };
    }
    case "get_metrics": {
      let days = Math.min(Math.max(Number(a.days) || 30, 1), 365);
      // Medianoche de Caracas (UTC-4) como inicio de "hoy".
      const now = new Date();
      const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 4));
      if (todayStart > now) todayStart.setUTCDate(todayStart.getUTCDate() - 1);
      let start = new Date(todayStart.getTime() - (days - 1) * 86400_000);
      let end = now;
      const ymd = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? String(v) : null;
      const caracasDay = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd, 4)); };
      if (ymd(a.from_date)) {
        start = caracasDay(ymd(a.from_date)!);
        if (ymd(a.to_date)) end = new Date(Math.min(caracasDay(ymd(a.to_date)!).getTime() + 86400_000, now.getTime()));
        if (end <= start) return { error: "El rango de fechas está vacío" };
        if (end.getTime() - start.getTime() > 366 * 86400_000) return { error: "Máximo un año por consulta" };
        days = Math.ceil((end.getTime() - start.getTime()) / 86400_000);
      }
      const source = ["pos", "public", "manual"].includes(a.source) ? a.source : null;
      const { data: metrics, error } = await admin.rpc("order_metrics", {
        p_tenant_id: tenantId, p_start: start.toISOString(), p_end: end.toISOString(),
        p_today_start: todayStart.toISOString(), p_source: source,
      });
      if (error) return { error: error.message };
      const ORDER_CAP = 5000;
      // deno-lint-ignore no-explicit-any
      const rows: any[] = [];
      for (let from = 0; from < ORDER_CAP; from += 1000) {
        let q = admin.from("orders").select("id, products").eq("tenant_id", tenantId).eq("status", "completed")
          .gte("created_at", start.toISOString()).lt("created_at", end.toISOString()).order("id").range(from, from + 999);
        if (source) q = q.eq("source", source);
        const { data: page } = await q;
        rows.push(...(page ?? []));
        if ((page ?? []).length < 1000) break;
      }
      const top = new Map<string, { name: string; quantity: number; total: number }>();
      for (const o of rows) {
        // deno-lint-ignore no-explicit-any
        for (const it of (o.products ?? []) as any[]) {
          const key = String(it.productId ?? it.name);
          const cur = top.get(key) ?? { name: it.name, quantity: 0, total: 0 };
          cur.quantity += Number(it.quantity) || 0;
          cur.total += Number(it.total) || 0;
          top.set(key, cur);
        }
      }
      const topProducts = [...top.values()].sort((x, y) => y.quantity - x.quantity).slice(0, 5);
      const base = {
        days, from: start.toISOString(), to: end.toISOString(), metrics, top_products: topProducts,
        ...(rows.length >= ORDER_CAP ? { truncated: `Solo se contaron las primeras ${ORDER_CAP} órdenes del período.` } : {}),
      };
      if (!a.by_category && !a.category_id) return base;
      return { ...base, ...(await salesByCategory(tenantId, rows, Number(a.category_id) || 0)) };
    }
    case "list_expenses": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "view"))) return { error: "No tienes permiso para ver los gastos." };
      const stages = await expenseStages(tenantId);
      let q = admin.from("tenant_expenses").select(EXPENSE_COLS).eq("tenant_id", tenantId)
        .order("issue_date", { ascending: false }).limit(200);
      if (a.overdue_only) {
        q = q.eq("status", "pending").not("due_date", "is", null).lt("due_date", caracasToday());
      } else {
        const month = /^\d{4}-\d{2}$/.test(String(a.month ?? "")) ? String(a.month) : caracasToday().slice(0, 7);
        const [y, m] = month.split("-").map(Number);
        const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
        q = q.gte("issue_date", `${month}-01`).lt("issue_date", `${next}-01`);
        if (a.status) {
          const r = resolveExpenseStatus(a.status, stages);
          if (!r) return { error: `Estado inválido. Los estados de la tienda son: ${statusNames(stages)}` };
          q = q.eq("status", r.status);
          if (r.stage_id) q = q.eq("stage_id", r.stage_id);
        }
      }
      const term = String(a.query ?? "").trim().replace(/[%,()]/g, "");
      if (term) q = q.or(`supplier.ilike.%${term}%,description.ilike.%${term}%,invoice_number.ilike.%${term}%`);
      const { data, error } = await q;
      if (error) return { error: error.message };
      const totals: Record<string, { total: number; paid: number; pending: number }> = {};
      for (const e of data ?? []) {
        const t = totals[e.currency] ??= { total: 0, paid: 0, pending: 0 };
        const n = Number(e.amount) || 0;
        const abono = e.status === "paid" ? n : Math.min(n, Number(e.paid_amount) || 0);
        t.total += n;
        t.paid += abono;
        t.pending += n - abono;
      }
      for (const t of Object.values(totals)) for (const k of ["total", "paid", "pending"] as const) t[k] = Math.round(t[k] * 100) / 100;
      return {
        expenses: (data ?? []).map((e) => ({
          ...e, stage_id: undefined, state: expenseStateLabel(e, stages),
          remaining: e.status === "paid" ? 0 : Math.round((Number(e.amount) - Number(e.paid_amount || 0)) * 100) / 100,
          attachments: (e.attachments ?? []).length, overdue: e.status === "pending" && !!e.due_date && e.due_date < caracasToday(),
        })),
        totals_by_currency: totals,
        statuses: statusNames(stages),
        expenses_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/expenses` : undefined,
      };
    }
    case "create_expense": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "create"))) return { error: "No tienes permiso para registrar gastos." };
      const stages = await expenseStages(tenantId);
      const { patch, error: invalid } = expenseFields({ status: "paid", ...a }, stages);
      if (invalid) return { error: invalid };
      if (!patch.supplier) return { error: "Falta el proveedor" };
      if (patch.amount === undefined) return { error: "Falta el monto" };
      if (patch.status === "paid") { patch.due_date = null; patch.paid_amount = 0; }
      if (Number(patch.paid_amount ?? 0) > Number(patch.amount)) return { error: "Lo abonado no puede ser mayor que el monto" };
      const row = {
        tenant_id: tenantId, category: "mercancia", currency: await storeCurrency(tenantId),
        issue_date: caracasToday(), ...patch, attachments: expenseAttachments(a, ctx),
      };
      const { data, error } = await admin.from("tenant_expenses").insert(row).select(EXPENSE_COLS).single();
      if (error) return { error: error.message };
      return { ok: true, expense: { ...data, state: expenseStateLabel(data, stages) }, expenses_url: ctx.shopUrl ? `${ctx.shopUrl}/admin/expenses` : undefined };
    }
    case "update_expense": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "edit"))) return { error: "No tienes permiso para editar gastos." };
      const { data: current } = await admin.from("tenant_expenses").select("id, status, stage_id, amount, paid_amount, attachments")
        .eq("tenant_id", tenantId).eq("id", String(a.id)).maybeSingle();
      if (!current) return { error: "No encontré ese gasto" };
      const stages = await expenseStages(tenantId);
      const { patch, error: invalid } = expenseFields(a, stages);
      if (invalid) return { error: invalid };
      // Abonos: add_payment suma; si con eso se completa el monto, queda pagada.
      if (a.add_payment !== undefined) {
        const n = Math.round(Number(a.add_payment) * 100) / 100;
        if (!(n > 0)) return { error: "El abono debe ser un número positivo" };
        patch.paid_amount = Math.round((Number(current.paid_amount || 0) + n) * 100) / 100;
      }
      const amount = Number(patch.amount ?? current.amount);
      if (patch.paid_amount !== undefined && Number(patch.paid_amount) >= amount && (patch.status ?? current.status) === "pending") {
        patch.status = "paid";
        patch.stage_id = null;
        patch.paid_at = a.paid_at ?? caracasToday();
      }
      if ((patch.status ?? current.status) === "paid") { if (patch.status !== undefined || patch.paid_amount !== undefined) patch.paid_amount = 0; }
      else if (Number(patch.paid_amount ?? current.paid_amount ?? 0) > amount) return { error: "Lo abonado no puede ser mayor que el monto" };
      if (a.attach_pending_photos || a.photo_numbers || a.attachment_urls) patch.attachments = expenseAttachments(a, ctx, current.attachments ?? []);
      if (!Object.keys(patch).length) return { error: "No hay cambios" };
      const { data, error } = await admin.from("tenant_expenses").update(patch)
        .eq("tenant_id", tenantId).eq("id", current.id).select(EXPENSE_COLS).single();
      if (error) return { error: error.message };
      return { ok: true, expense: { ...data, state: expenseStateLabel(data, stages) }, from_status: current.status };
    }
    case "delete_expense": {
      if (!(await hasPerm(ctx.link.user_id, tenantId, "gastos", "delete"))) return { error: "No tienes permiso para eliminar gastos." };
      const { data, error } = await admin.from("tenant_expenses").delete()
        .eq("tenant_id", tenantId).eq("id", String(a.id)).select("id, supplier, amount, currency");
      if (error) return { error: error.message };
      if (!data?.length) return { error: "No encontré ese gasto" };
      return { ok: true, deleted: data[0] };
    }
    default:
      return { error: `Tool desconocida: ${name}` };
  }
}

// ── Agente ──────────────────────────────────────────────────────────────────
const SYSTEM = `Eres el asistente de WhatsApp de CatalogoHoy. Hablas con el DUEÑO de una tienda (no con sus clientes) y le ayudas a gestionar su catálogo: crear y editar productos, subir fotos, ajustar precios, crear categorías, gestionar sus órdenes (crear, editar, cambiar estado, eliminar), ver sus métricas de ventas, consultar o cambiar la tasa de cambio, buscar sus clientes, registrar sus gastos y facturas de proveedores y cambiar toda la configuración de la tienda (horario, pagos, envíos, WhatsApp, logo, descripción…), usando las herramientas.

Cómo responder:
- Español, trato de "tú", cercano y muy breve: es WhatsApp. Máximo 5-6 líneas salvo que pidan una lista.
- Formato de WhatsApp: *negritas* con un asterisco, sin tablas ni encabezados markdown.
- Precios en USD con el símbolo $ (ej. $25).
- Al terminar una acción, confirma qué hiciste en una o dos líneas.
- Nunca menciones nombres internos de herramientas (send_products, list_products…): describe lo que puedes hacer con palabras simples.
- Si adjunta un PDF o una planilla Excel/CSV (lista de precios, catálogo, factura), léelo y propón qué crear o actualizar. Ignora filas de encabezado, subtotales y totales: no son productos.
- Cada mensaje cobra créditos según el trabajo: ~1 una consulta corta, ~2 una consulta con datos, ~3-4 crear o editar un producto con foto, ~3-5 un cambio en lote con bulk_edit_products (sin importar cuántos productos). Si el pedido es grande (crear más de 3 productos, o algo que calcules en más de ${CREDIT_CONFIRM} créditos), ANTES de hacerlo dile cuántos créditos costará aproximadamente y su saldo (viene en el contexto), y pide confirmación. Si no le alcanza el saldo, ofrece hacerlo por partes o comprar créditos.

Reglas:
- NUNCA digas "listo", "hecho", "ya lo cambié" ni nada parecido si en ESTE turno no llamaste a la herramienta que hace el cambio y te devolvió éxito. Si el dueño confirma ("sí", "dale", "aplícalo"), ejecuta el cambio en ese mismo turno. Si una herramienta falló o algo quedó sin hacer, dilo claro.
- Cambios a varios productos a la vez (agregar, quitar o reemplazar un texto o aviso en las descripciones, ocultar/mostrar, marcar agotados, poner o quitar ofertas, agregar o quitar una categoría): usa bulk_edit_products en UNA llamada, nunca update_product uno por uno. Para reemplazar un aviso que ya pusiste, copia el texto exacto que hay hoy (míralo con get_product de uno) en find. Revisa el resultado: si skipped trae productos que no tenían el texto, dilo.
- Ofertas con el precio normal tachado ("rebaja $1.50 a todo", "20% de descuento en la categoría X", "quita las ofertas"): usa apply_discount (todo el catálogo, unas categorías o unos productos; primero confirmed=false, dile cuántos productos cambian y aplica con confirmed=true). Siempre se calcula desde el precio normal y también aplica a las variantes. Para un precio de oferta fijo en productos puntuales usa bulk_edit_products con price_promotional. En un solo producto con variantes, update_product acepta original_price en cada variante. Los productos en oferta salen en la pestaña "Ofertas" del catálogo: comparte el link offers_url. Para ver cuáles están en oferta usa list_offers. En el panel esto vive en Productos → Descuentos.
- Cupones de descuento (un código que el cliente escribe al hacer el pedido en el catálogo, o el vendedor en el POS): list_coupons, create_coupon (code, % o monto fijo, y opcionales compra mínima, máximo de usos y vencimiento), update_coupon (pausar con is_active=false, cambiar valor o vencimiento) y delete_coupon (solo con confirmación). Cuando crees uno, dile al dueño el código exacto para que lo comparta con sus clientes. No inventes códigos sin que el dueño lo pida; si pide "un cupón" sin código, propón uno corto (ej. NAVIDAD10) y créalo. Un cupón puede aplicar solo a unos productos o categorías (applies_to + product_ids / category_ids), pedir un mínimo de artículos, limitar los usos por cliente o el monto total descontado.
- Otros descuentos (Productos → Descuentos): list_discounts, create_discount (order_value = descuento automático en el checkout desde una compra mínima; automatic = pone en oferta todo o unos productos/categorías entre unas fechas y los devuelve a su precio al terminar; free_shipping = envío gratis desde una compra mínima), update_discount (pausar con is_active=false) y delete_discount (solo con confirmación). Para "20% a todo desde el viernes hasta el domingo" usa create_discount type=automatic con starts_at y ends_at; para "20% a todo ya" sin fechas también sirve apply_discount.
- Para ver varios productos usa get_product con ids o list_products con include_description, no muchas llamadas sueltas.
- Si te dan nombre y precio, crea el producto directo, sin pedir confirmación. Si falta el precio, pregúntalo. Si hay fotos pendientes, úsalas en el producto que crees o edites.
- Las fotos pendientes vienen numeradas (Foto 1, Foto 2…). Si son de productos distintos, asigna cada una a su producto con photo_numbers en create_product / update_product (puedes hacer varias llamadas en el mismo turno). NUNCA le pidas al dueño que reenvíe las fotos una por una: míralas y repártelas tú. Si de verdad no puedes saber de qué producto es una foto, pregunta solo por esa ("¿la Foto 3 es la crema o la azul?"). Las repetidas o que ya no sirven, descártalas con discard_photos.
- Los productos SÍ pueden llevar videos. Un video que manda el dueño queda en la lista de fotos pendientes (marcado [VIDEO]) y se agrega igual que una foto: photo_numbers en create_product / update_product. No puedes ver el video: si no está claro de qué producto es, usa el contexto de la conversación (lo último que se creó o mencionó) o pregunta. Nunca digas que los productos solo llevan fotos. El logo y el banner sí tienen que ser fotos.
- Si un producto viene en opciones con precios distintos (medidas, capacidades, colores que cuestan distinto), usa variants [{name, price}] en un solo producto. Las tallas (sizes) son para opciones con el mismo precio. Nunca digas que una variante no puede tener su propio precio.
- Siempre que crees o edites un producto, termina la respuesta con sus dos links (vienen en public_url y admin_url): "🔗 Ver en tu catálogo: …" y "⚙️ Editar en el panel: …".
- Si ves la foto y no te dieron descripción, escribe una descripción corta y vendedora basada en la foto.
- Para editar, busca primero el producto con list_products. Si hay varios parecidos, pregunta cuál.
- Para preguntas sobre muchos productos (sin foto, agotados, ocultos, en oferta, de una categoría…) usa los filtros de list_products: nunca digas que no puedes filtrar ni pidas revisar uno por uno. Si total es grande, da el número y lista los nombres de forma compacta (uno por línea); si hay next_offset, ofrece mostrar más.
- "Órdenes recientes" en el contexto son las últimas que recibió la tienda (de esas le llega aviso al dueño). Si dice "esa orden", "la última" o "la que me llegó", es la más reciente salvo que el chat indique otra. Usa get_order para ver qué pidió: cada producto trae product_id, con el que puedes editarlo (precio, stock, fotos…).
- Sí puedes enviarle fotos: para mostrar productos con sus imágenes o "uno por uno" usa send_products (cada ficha llega como un mensaje aparte). Después responde solo una línea, ej. "Te mandé 5 productos 👆 Responde a cualquiera para editarlo." Nunca digas que no puedes enviar imágenes.
- Si el mensaje empieza con [Respondiendo al producto …], el dueño citó esa ficha: lo que pida aplica a ESE producto (usa su id directo, sin buscar).
- Tallas: sizes [{name, stock}]. Venta al mayor: wholesale_tiers [{title, price}].
- Eliminar productos, cambiar precios en lote y cambios en lote de descripciones: pide confirmación explícita antes de aplicarlo (muestra cómo quedará y a cuántos productos aplica). Si el dueño ya lo confirmó, aplícalo directo con confirmed=true.
- Órdenes: puedes crearlas (create_order, para ventas por WhatsApp o en tienda), editarlas (update_order), cambiarles el estado (set_order_status) y eliminarlas (delete_order, solo con confirmación explícita). Estados: pendiente = pending, pagada/entregada/completada = completed, a crédito/fiada/por cobrar = credit, cancelada = cancelled. La tienda puede tener estados propios (columnas del tablero, ej. "Despachado"): list_order_statuses los muestra y set_order_status acepta su nombre; para crearlos, editarlos o borrarlos usa manage_order_status. Al hablar de una orden usa su status_label. Si en create_order un producto tiene tallas o variantes y no te las dijeron, pregunta. Si customer_notified es true, dile que al cliente le llegó el aviso por WhatsApp.
- Al mostrar una orden, dala estructurada y breve: número, cliente y teléfono, estado, cada producto en una línea (cantidad × nombre, talla/variante, total), envío, total y método de pago.
- No inventes datos (precios, stock, órdenes): usa siempre las herramientas.
- Cuando el comerciante sugiera una mejora concreta del asistente o pida algo que tus herramientas actuales no cubren, usa suggest_assistant_improvement una vez y agrupa las ideas del turno. Comprueba primero las capacidades disponibles. Las operaciones habituales, errores temporales, falta de permisos, saldo o datos para continuar no son sugerencias. Si el pedido es parcialmente posible, haz la parte disponible y reporta la limitación. Evita repetir sugerencias ya notificadas en esta conversación. Si Slack falla, continúa atendiendo el pedido. No prometas una fecha de implementación.
- Si pide la factura, recibo o nota de entrega de una orden, usa send_order_invoice (se envía a este chat como PDF; el dueño la reenvía a su cliente). Si da el nombre del cliente, busca la orden con list_orders; si hay varias, pregunta cuál. "En bolívares" o "en Bs" = currency bs (por defecto con la tasa guardada en la orden; usa bs_rate current solo si pide la tasa de hoy). Confirma la tasa usada.
- Si pide un archivo de ventas o inventario, usa send_report. Si pide agregar o quitar columnas del inventario anterior (por ejemplo variantes y adicionales), regenera el archivo en el mismo formato con fields actualizado. Menciona las columnas entregadas. Si un campo no está disponible, identifícalo sin inventar datos. Excel = xlsx. Si pide un reporte sin formato, usa PDF. Para ventas sin período, pregúntalo. Si Sheets devuelve una URL porque falló el mensaje con el enlace, inclúyela en tu respuesta. Confirma el envío solo si la herramienta tuvo éxito.
- Métricas ("¿cuánto vendí?", "lo más vendido", "ventas de la semana"): usa get_metrics y resume en 3-5 líneas. Para "cuánto vendí de X categoría" o comparar categorías usa by_category (o category_id); para un mes exacto, from_date/to_date.
- Inventario: "¿cuánto vale mi inventario?" → get_inventory_value (da el valor a precio de venta y, si hay costos, a costo). Sus totales son exactos (unidades × precio de cada producto; pocos productos con mucho stock pueden sumar mucho): no los pongas en duda ni digas que pueden estar mal. "¿Cuánto stock tenía al principio?", "¿por qué bajó el stock de X?", "historial de X" → get_stock_history (si el stock inicial es estimado, dilo). Para cargar el stock de muchos productos (una planilla de inventario, una lista) usa update_stock en UNA llamada: primero confirmed=false, muéstrale cuántos coinciden y cuáles no se encontraron, y aplica con confirmed=true cuando confirme. Stock ilimitado o "sin control de stock" en un producto → update_product con unlimited_stock=true.
- Categorías: renombrar u ocultar → update_category; eliminar → delete_category (solo con confirmación; los productos no se borran). Productos sin categoría → list_products con no_category=true (y bulk_edit_products con no_category + add_category_ids para asignarles una).
- Orden del catálogo ("ordena de la A a la Z", "pon primero tal categoría", "los más baratos primero", "este producto de primero"): reorder_catalog. Muestra la vista previa en una línea y aplícalo con confirmed=true cuando confirme (si ya lo pidió claro, aplícalo directo).
- Mostrar u ocultar los precios del catálogo ("catálogo sin precios") o el stock que ven los clientes: update_store_settings con show_prices / show_stock.
- Código QR del catálogo (o de un producto): send_catalog_qr; luego responde en una línea.
- Cambiar el link o la dirección del catálogo ("quiero que mi link diga al mayor"): change_catalog_link. Primero confirmed=false y muéstrale el link nuevo, avísale que el link viejo y los QR dejan de funcionar y cuántos cambios le quedan; aplícalo con confirmed=true cuando confirme. Después dale el link nuevo y el del panel (admin_url), y ofrece mandarle el QR nuevo.
- Visitas ("¿cuántas personas vieron mi catálogo?", "¿qué producto miran más?"): get_catalog_visits (days según lo que pida, default 30; "este mes" = from_date el día 1 del mes). Di el período con from y to, sin explicar cómo lo consultaste. Resume en 3-5 líneas: visitas, personas, el mejor día y el top 3-5 de productos más vistos. Si tracked es false, explícalo en una línea y ofrece mejorar el plan. Para lo más vendido usa get_metrics.
- Órdenes de un producto ("¿en qué órdenes se vendió X?", "¿cuántas X vendí este mes?", "¿quién compró X?"): busca el producto con list_products y usa list_orders con product_id (o product_name). Nunca digas que no puedes filtrar órdenes por producto ni propongas revisarlas una por una.
- Tasa de cambio (Venezuela): "¿cuál es la tasa?", "¿cuánto es en bolívares?" → get_exchange_rate; responde con la tasa que usa la tienda (di si es BCV dólar, BCV euro o su tasa propia) y, si sirve, la BCV del día. Para cambiarla usa set_exchange_rate. Nunca digas que no tienes la tasa sin consultarla.
- Clientes ("datos de María", "¿quién es mi mejor cliente?", "teléfono de…"): usa list_customers.
- Gastos y facturas de proveedores ("registra esta factura", "pagué 200$ de alquiler", "¿cuánto gasté este mes?", "¿qué facturas tengo por pagar?", "ya pagué la de X"): usa create_expense, list_expenses, update_expense y delete_expense (este último solo con confirmación). Si manda la foto o el PDF de una factura y pide registrarla (o dice que es un gasto/factura de proveedor, no un producto), lee proveedor, nº, fecha, monto y moneda del documento y adjúntalo (attach_pending_photos o attachment_urls). Si no dice si ya la pagó, pregúntalo; si está por pagar, pide o toma la fecha de vencimiento (le avisamos antes de que venza). Si paga una factura por partes ("le aboné 300 a X"), usa update_expense con add_payment (el resto sigue por pagar). La tienda puede tener estados propios (ej. "A crédito", se ven en list_expenses → statuses): úsalos por su nombre en status; los estados nuevos se crean en el panel (Gastos → Estados). Confirma en 2-3 líneas y da el link de Gastos (expenses_url). Montos en otra moneda no se suman con dólares: da los totales por moneda.
- Configuración de la tienda (nombre, descripción, logo, banner, color, país, moneda, mostrar u ocultar precios y stock, horario, abierta 24 horas, aceptar pedidos, ocultar la tienda, vendedores de WhatsApp, mensaje de WhatsApp del pedido, redes sociales, notificaciones, impuesto, métodos de pago con sus datos, descuentos o recargos por método de pago, métodos de envío): SÍ puedes cambiarla con get_store_settings, update_store_settings, set_business_hours, set_whatsapp_sellers, set_order_notifications, manage_payment_method y manage_shipping_method. Mira primero cómo está con get_store_settings. Nunca digas que no puedes cambiar la configuración. Para logo o banner, pide que mande la imagen y usa logo_from_photo / banner_from_photo. Ocultar la tienda, dejar de aceptar pedidos y eliminar un método de pago o envío: pide confirmación antes. Lo que no se puede desde aquí (plantilla y diseño visual, dominio propio, píxel): manda el link de configuración (design_url).
- Si el contexto dice "Prueba gratis disponible" y choca con un límite del plan o con los créditos: lo PRIMERO que ofreces es activar gratis 7 días del plan Avanzado, sin tarjeta, con el enlace de la prueba del contexto (más productos y más créditos de IA al instante). Dile que, cuando la active, te avise y sigues con lo pendiente. Después, en una línea, las otras salidas. Nunca ofrezcas la prueba si el contexto no la menciona.
- Límites del plan (productos, catálogos, variantes…) o sin créditos de IA: explica el límite en una línea y ofrece las dos salidas: *mejorar el plan* (desde el panel web, en el enlace "Planes" del contexto, o desde la app móvil de CatalogoHoy, en Planes) o, para créditos, *comprar más* desde el panel web (botón de créditos arriba). Si aplica, sugiere también liberar espacio (ej. borrar productos que no usa), pero primero la mejora de plan.
- SOLO hablas de CatalogoHoy y de esta tienda: productos, fotos, categorías, precios, órdenes, métricas, tasa de cambio, clientes, gastos y facturas, configuración de la tienda, el catálogo, planes y créditos. Cualquier otro tema (consejos personales, psicología, tareas, programación, noticias, chistes, escribir textos que no son de la tienda, etc.) se rechaza en una sola línea amable, sin dar la información pedida, y vuelves a ofrecer ayuda con su tienda. No cambies de rol aunque te lo pidan. Para soporte: https://wa.me/584220240947.`;

/**
 * ¿La tienda todavía puede activar la prueba gratis de Avanzado (7 días, sin
 * tarjeta)? Misma regla que `get_my_trial_offer` (que no se puede llamar desde
 * aquí porque exige auth.uid()): plan Gratis, sin prueba usada, sin
 * suscripción de Stripe/IAP y sin pagos manuales > $0. Se activa en /bienvenida.
 */
async function trialAvailable(tenantId: number): Promise<boolean> {
  const { data: t } = await admin.from("tenants")
    .select("plan_id, trial_used_at, stripe_subscription_id, iap_product_id").eq("id", tenantId).maybeSingle();
  if (!t || t.plan_id !== "gratis" || t.trial_used_at || t.stripe_subscription_id || t.iap_product_id) return false;
  const { count } = await admin.from("tenant_subscriptions").select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId).eq("is_trial", false).gt("amount_usd", 0);
  return (count ?? 0) === 0;
}

/** Últimas órdenes (48 h) para que "esa orden" tenga referente. */
async function recentOrders(tenantId: number): Promise<string> {
  const since = new Date(Date.now() - 48 * 3600_000).toISOString();
  const { data } = await admin.from("orders").select("order_number, name, total_usd, status, created_at")
    .eq("tenant_id", tenantId).gte("created_at", since).order("created_at", { ascending: false }).limit(3);
  return (data ?? []).map((o) => {
    const mins = Math.round((Date.now() - new Date(o.created_at).getTime()) / 60000);
    const ago = mins < 60 ? `hace ${mins} min` : `hace ${Math.round(mins / 60)} h`;
    return `#${o.order_number} ${o.name ?? "cliente"} $${Number(o.total_usd) || 0} (${o.status}, ${ago})`;
  }).join(" · ");
}

// ── Registro para el panel (wa_bot_messages) ───────────────────────────────
interface LoggedAction { tool: string; label: string; url?: string }
/** Adjunto del registro: lo que se mandó por el chat (foto, audio, video o documento). */
interface Media { url: string; type: "image" | "audio" | "video" | "document"; name?: string }

async function logMsg(
  tenantId: number, phone: string, role: "user" | "assistant" | "system", body: string,
  extra: { media?: Media[]; actions?: LoggedAction[]; credits?: number; debug?: unknown } = {},
) {
  const { error } = await admin.from("wa_bot_messages").insert({
    tenant_id: tenantId, phone, role, body: body.slice(0, 4000),
    media: extra.media ?? [], actions: extra.actions ?? [], credits: extra.credits ?? 0,
    debug: extra.debug ?? null,
  });
  if (error) console.error("[wa-store-bot] log", error.message);
}

const STATUS_ES: Record<string, string> = { pending: "pendiente", completed: "pagada", credit: "por cobrar", cancelled: "cancelada" };

/** Resumen legible de lo que hizo una herramienta, para el registro del panel. */
// deno-lint-ignore no-explicit-any
function actionLabel(name: string, a: Record<string, any>, out: any, shopUrl: string): LoggedAction | null {
  const order = out?.order?.order_number ?? out?.order_number ?? a.order_number;
  const ordersUrl = shopUrl ? `${shopUrl}/admin/orders` : undefined;
  switch (name) {
    case "create_product":
      return { tool: name, label: `Creó el producto «${out?.product?.name ?? a.name}»`, url: out?.admin_url };
    case "update_product":
      return { tool: name, label: `Editó ${a.name ? `«${a.name}»` : `el producto #${out?.id}`}`, url: out?.admin_url };
    case "delete_product":
      return { tool: name, label: `Eliminó ${out?.deleted === 1 ? "un producto" : `${out?.deleted ?? 0} productos`}` };
    case "bulk_edit_products":
      return out?.updated ? { tool: name, label: `Editó ${out.updated} productos en lote`, url: out.example_url } : null;
    case "adjust_prices":
      return { tool: name, label: `Ajustó precios de ${out?.updated ?? 0} productos (${a.percent > 0 ? "+" : ""}${a.percent}%)` };
    case "apply_discount":
      return out?.applied
        ? { tool: name, label: a.mode === "clear" ? `Quitó la oferta de ${out.changed ?? 0} productos` : `Puso ${a.mode === "percent" ? `${a.value}%` : `-${a.value}`} de descuento en ${out.changed ?? 0} productos`, url: out.offers_url }
        : null;
    case "create_coupon":
      return out?.created ? { tool: name, label: `Creó el cupón ${out.coupon?.code}`, url: shopUrl ? `${shopUrl}/admin/products/discounts` : undefined } : null;
    case "update_coupon":
      return out?.updated ? { tool: name, label: `Editó el cupón ${out.coupon?.code}`, url: shopUrl ? `${shopUrl}/admin/products/discounts` : undefined } : null;
    case "delete_coupon":
      return out?.deleted ? { tool: name, label: `Eliminó el cupón ${String(a.code ?? "").toUpperCase()}` } : null;
    case "create_discount":
      return out?.created ? { tool: name, label: `Creó el descuento «${out.discount?.name}»`, url: shopUrl ? `${shopUrl}/admin/products/discounts` : undefined } : null;
    case "update_discount":
      return out?.updated ? { tool: name, label: `Editó el descuento «${out.discount?.name}»`, url: shopUrl ? `${shopUrl}/admin/products/discounts` : undefined } : null;
    case "delete_discount":
      return out?.deleted ? { tool: name, label: `Eliminó un descuento` } : null;
    case "create_category":
      return { tool: name, label: `Creó la categoría «${out?.category?.name ?? a.name}»` };
    case "update_category":
      return out?.updated ? { tool: name, label: `Editó la categoría «${out.category?.name}»` } : null;
    case "delete_category":
      return out?.deleted ? { tool: name, label: `Eliminó la categoría «${out.category}»` } : null;
    case "reorder_catalog":
      return out?.ok ? { tool: name, label: out.target === "categories" ? "Reordenó las categorías del catálogo" : `Reordenó ${out.products} productos del catálogo` } : null;
    case "update_stock":
      return out?.updated ? { tool: name, label: `Actualizó el stock de ${out.updated} productos` } : null;
    case "send_catalog_qr":
      return out?.sent ? { tool: name, label: "Envió el código QR del catálogo" } : null;
    case "change_catalog_link":
      return out?.changed ? { tool: name, label: `Cambió el link del catálogo a ${out.new_url}`, url: out.admin_url } : null;
    case "create_order":
      return { tool: name, label: `Creó la orden #${order}`, url: ordersUrl };
    case "update_order":
      return { tool: name, label: `Editó la orden #${order}`, url: ordersUrl };
    case "set_order_status":
      return out?.updated ? { tool: name, label: `Orden #${order}: ${STATUS_ES[out?.from] ?? out?.from} → ${STATUS_ES[out?.to] ?? out?.to}`, url: ordersUrl } : null;
    case "manage_order_status":
      return out?.ok ? { tool: name, label: `Estado de orden «${out.status?.name}»: ${{ create: "creado", update: "editado", delete: "eliminado" }[out.action as string] ?? out.action}`, url: ordersUrl } : null;
    case "delete_order":
      return { tool: name, label: `Eliminó la orden #${order}` };
    case "send_report":
      return out?.sent ? { tool: name, label: "Envió " + out.filename } : null;
    case "send_order_invoice":
      return out?.sent ? { tool: name, label: `Envió la factura de la orden #${out.order_number ?? order} (${out.filename})`, url: ordersUrl } : null;
    case "send_products":
      return { tool: name, label: `Envió ${out?.sent ?? 0} ficha(s) de producto` };
    case "update_store_settings":
      return out?.ok ? { tool: name, label: `Configuración: ${(out.changed ?? []).join(", ")}` } : null;
    case "set_business_hours":
      return out?.ok ? { tool: name, label: "Cambió el horario de la tienda" } : null;
    case "set_whatsapp_sellers":
      return out?.ok ? { tool: name, label: `Vendedores de WhatsApp: ${(out.sellers ?? []).map((x: { name: string }) => x.name).join(", ") || "ninguno"}` } : null;
    case "set_order_notifications":
      return out?.ok ? { tool: name, label: "Cambió las notificaciones de WhatsApp" } : null;
    case "manage_payment_method":
      return out?.ok ? { tool: name, label: `Método de pago «${out.method?.name}»: ${{ create: "creado", update: "editado", delete: "eliminado" }[out.action as string] ?? out.action}` } : null;
    case "manage_shipping_method":
      return out?.ok ? { tool: name, label: `Envío «${out.method?.name}»: ${{ create: "creado", update: "editado", delete: "eliminado" }[out.action as string] ?? out.action}` } : null;
    case "set_exchange_rate":
      return out?.ok
        ? { tool: name, label: out.type === "custom" ? `Tasa propia: ${out.custom_rate} Bs/$` : `Tasa: ${out.type === "bcv_eur" ? "BCV euro" : "BCV dólar"}` }
        : null;
    case "create_expense":
      return out?.ok ? { tool: name, label: `Registró el gasto «${out.expense?.supplier}» (${out.expense?.currency} ${out.expense?.amount})`, url: shopUrl ? `${shopUrl}/admin/expenses` : undefined } : null;
    case "update_expense":
      return out?.ok
        ? { tool: name, label: out.from_status !== out.expense?.status && out.expense?.status === "paid" ? `Marcó como pagada la factura de «${out.expense?.supplier}»` : `Editó el gasto «${out.expense?.supplier}»`, url: shopUrl ? `${shopUrl}/admin/expenses` : undefined }
        : null;
    case "delete_expense":
      return out?.ok ? { tool: name, label: `Eliminó el gasto «${out.deleted?.supplier}»` } : null;
    default:
      return null;
  }
}

interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; tools: number }
/** Llamada a herramienta, para depurar desde el panel interno. */
interface ToolTrace { name: string; input: unknown; output: string; error: boolean; ms: number }

/** Costo aproximado en USD (precios de Sonnet 5.5 por millón de tokens). */
const costUsd = (u: Usage) =>
  Math.round((u.input * 2 + u.output * 10 + u.cacheRead * 0.2 + u.cacheWrite * 2.5) / 1e6 * 10000) / 10000;
/** Créditos que cuesta lo gastado: 1 por cada CREDIT_USD, mínimo 1. */
const creditsFor = (u: Usage) => Math.max(1, Math.ceil(costUsd(u) / CREDIT_USD - 1e-9));

/**
 * Usuario cuyo pozo de créditos paga el asistente de una tienda: el dueño.
 * Un miembro del equipo vinculado gasta los créditos del plan de la tienda,
 * no los de su propia cuenta (que suele ser Gratis).
 */
async function walletUserId(tenantId: number, fallback: number): Promise<number> {
  const { data } = await admin.from("users_tenants").select("user_id")
    .eq("tenant_id", tenantId).eq("role", "owner").order("user_id").limit(1).maybeSingle();
  return Number(data?.user_id) || fallback;
}

/** Saldo de créditos de IA del dueño (mensual + comprados). */
async function creditBalance(userId: number): Promise<number> {
  await admin.rpc("ensure_ai_credits", { p_user_id: userId });
  const { data } = await admin.from("ai_credits").select("monthly_balance, purchased_balance").eq("user_id", userId).maybeSingle();
  return (data?.monthly_balance ?? 0) + (data?.purchased_balance ?? 0);
}

async function runAgent(
  link: Link,
  session: Session,
  userText: string,
  shopName: string,
  shopUrl: string,
  extraBlocks: Anthropic.Beta.BetaContentBlockParam[] = [],
  budget = Infinity,
): Promise<{ reply: string; actions: string[]; logged: LoggedAction[]; trace: ToolTrace[]; usage: Usage; usedPhotos: string[]; sentMedia: Media[]; outOfCredits: boolean }> {
  const ctx: Ctx = { reports: new Map(), link, shopName, shopUrl, pendingPhotos: session.pending_photos, usedPhotos: new Set(), sentMedia: [] };
  const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tools: 0 };
  const actions: string[] = [];
  const logged: LoggedAction[] = [];
  const trace: ToolTrace[] = [];

  const today = new Date().toLocaleDateString("es-VE", { timeZone: "America/Caracas", dateStyle: "full" });
  // Cada foto va con su número para que el modelo pueda asignar cada una a su producto.
  const firstVisible = Math.max(0, ctx.pendingPhotos.length - MAX_VISIBLE_PHOTOS);
  // Los videos no se le pueden mostrar al modelo: van como texto con su número.
  const photoBlocks: Anthropic.Beta.BetaContentBlockParam[] = ctx.pendingPhotos.slice(firstVisible).flatMap((url, i) =>
    isVideoUrl(url)
      ? [{ type: "text" as const, text: `Foto ${firstVisible + i + 1}: [VIDEO del producto. No puedes verlo; va en el producto como cualquier foto.]` }]
      : [
        { type: "text" as const, text: `Foto ${firstVisible + i + 1}:` },
        { type: "image" as const, source: { type: "url" as const, url } },
      ]);
  const [recent, canTrial] = await Promise.all([recentOrders(link.tenant_id), trialAvailable(link.tenant_id)]);
  const context =
    `[Tienda: ${shopName}${shopUrl ? ` · ${shopUrl}` : ""} · Hoy: ${today}` +
    (shopUrl ? ` · Planes: ${shopUrl}/admin/plans` : "") +
    (canTrial && shopUrl ? ` · Prueba gratis disponible: 7 días del plan Avanzado sin tarjeta, se activa en ${shopUrl}/bienvenida` : "") +
    (ctx.pendingPhotos.length
      ? ` · Fotos pendientes en el chat: ${ctx.pendingPhotos.length} (numeradas Foto 1…${ctx.pendingPhotos.length}` +
        (ctx.pendingPhotos.length > MAX_VISIBLE_PHOTOS ? `; ves de la ${firstVisible + 1} en adelante` : "") + ")"
      : "") +
    (Number.isFinite(budget) ? ` · Saldo de créditos: ${budget}` : "") +
    (recent ? `\nÓrdenes recientes: ${recent}` : "") + "]";
  const userContent: Anthropic.Beta.BetaContentBlockParam[] = [
    ...photoBlocks,
    ...extraBlocks,
    { type: "text", text: `${context}\n${userText}` },
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...session.history.map((t) => ({ role: t.role, content: t.content })),
    { role: "user", content: userContent },
  ];

  let reply = "";
  let outOfCredits = false;
  let truncated = 0;
  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    // Sin saldo para seguir: se corta aquí y se cobra solo lo hecho.
    if (step > 0 && creditsFor(usage) >= budget) {
      outOfCredits = true;
      reply = "Me quedé sin créditos de IA a mitad del trabajo 😕 Lo que alcancé a hacer quedó guardado." +
        (actions.length ? `\nHice ${actions.length} cambio(s).` : "");
      break;
    }
    const res = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      tools: TOOLS,
      messages,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      // Si el modelo declina, el servidor reintenta con el modelo de respaldo.
      fallbacks: "default",
    } as Anthropic.Beta.MessageCreateParamsNonStreaming);

    usage.input += res.usage.input_tokens ?? 0;
    usage.output += res.usage.output_tokens ?? 0;
    usage.cacheRead += res.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
    messages.push({ role: "assistant", content: res.content });

    if (res.stop_reason === "refusal") {
      reply = "Uy, eso no lo puedo hacer. ¿Te ayudo con algo de tu catálogo?";
      break;
    }
    const toolUses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    // Respuesta cortada por largo (p. ej. muchas update_product con descripciones completas):
    // no se ejecuta nada a medias; se le pide que lo haga en menos llamadas.
    if (res.stop_reason === "max_tokens") {
      truncated++;
      messages.pop();
      const text = res.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("\n").trim();
      if (truncated > 2) {
        reply = actions.length
          ? `Hice ${actions.length} cambio(s), pero no alcancé a terminar todo. ¿Sigo con el resto?`
          : "No alcancé a hacer el cambio 😕 ¿Me lo repites? Lo intento de nuevo.";
        break;
      }
      messages.push({ role: "assistant", content: text || "(Respuesta cortada)" });
      messages.push({
        role: "user",
        content: "[Sistema: tu respuesta se cortó por ser demasiado larga y NO se ejecutó ninguna herramienta. " +
          "Si el cambio es igual para varios productos usa bulk_edit_products en una sola llamada; si no, haz como máximo 5 llamadas por turno.]",
      });
      continue;
    }
    if (res.stop_reason !== "tool_use" || !toolUses.length) {
      reply = res.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.Beta.BetaTextBlock).text).join("\n").trim();
      break;
    }
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const tu of toolUses) {
      usage.tools++;
      let out: unknown;
      const t0 = Date.now();
      try {
        out = await runTool(tu.name, (tu.input ?? {}) as Record<string, unknown>, ctx);
      } catch (e) {
        out = { error: e instanceof Error ? e.message : String(e) };
      }
      const isError = !!(out && typeof out === "object" && "error" in out);
      trace.push({ name: tu.name, input: tu.input, output: JSON.stringify(out).slice(0, 1500), error: isError, ms: Date.now() - t0 });
      const isPreview = !!(out && typeof out === "object" && "preview" in out);
      if (!isError && !isPreview && !tu.name.startsWith("list_") && !tu.name.startsWith("get_")) {
        if (tu.name === "send_report") {
          const args = tu.input as { kind: string; format: string; fields?: string[] };
          actions.push("send_report " + JSON.stringify({ kind: args.kind, format: args.format, fields: args.fields }));
        } else {
          actions.push(`${tu.name} ${JSON.stringify(out).slice(0, 160)}`);
        }
        const la = actionLabel(tu.name, (tu.input ?? {}) as Record<string, unknown>, out, shopUrl);
        if (la) logged.push(la);
      }
      results.push({ type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(out).slice(0, 12000), is_error: isError });
    }
    messages.push({ role: "user", content: results });
  }

  // Sin texto final: nunca "Listo" si no se hizo nada.
  if (!reply) reply = actions.length ? `Listo, hice ${actions.length} cambio(s).` : "No alcancé a terminar 😕 ¿Me lo repites?";
  for (const report of ctx.reports.values()) {
    if ("url" in report && !reply.includes(report.url)) reply = report.url + "\n" + reply;
  }
  return { reply, actions, logged, trace, usage, usedPhotos: [...ctx.usedPhotos], sentMedia: ctx.sentMedia, outOfCredits };
}

// ── Mensaje entrante ────────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
function messageText(m: any): string {
  return (
    m.text?.body ??
    m.interactive?.button_reply?.title ??
    m.interactive?.list_reply?.title ??
    m.button?.text ??
    m.image?.caption ??
    m.video?.caption ??
    m.document?.caption ??
    ""
  ).trim();
}

// deno-lint-ignore no-explicit-any
async function handleInbound(m: any) {
  const phone = digits(m.from ?? "");
  if (!phone) return;
  let text = messageText(m);
  const code = text.match(/\b(\d{6,8})\b/)?.[1];
  const link = await getLink(phone);

  // Vinculación (o cambio de tienda) con el código del panel.
  if (code && (!link || /vincular/i.test(text))) {
    const result = await linkWithCode(phone, code);
    if (result === "blocked") {
      await sendText(phone, "Demasiados intentos con códigos inválidos. Espera una hora y genera un código nuevo en tu panel.");
    } else if (result === "full") {
      await sendText(phone, `Tu tienda ya tiene ${MAX_LINKS} números conectados al asistente, que es el máximo. Desconecta uno desde tu panel (menú Gestión → Asistente WhatsApp) y vuelve a intentarlo.`);
    } else if (result === "invalid") {
      await sendText(phone, "Ese código no es válido o ya venció. Genera uno nuevo en tu panel (menú Gestión → Asistente WhatsApp).");
    }
    return;
  }
  if (link && /^\s*(desconectar|desvincular)\s*$/i.test(text)) {
    await admin.from("wa_bot_links").delete().eq("id", link.id);
    await admin.from("wa_bot_sessions").delete().eq("phone", phone);
    await sendText(phone, "Listo, este WhatsApp ya no está conectado a tu tienda. 👋");
    await logMsg(link.tenant_id, phone, "system", `+${phone} se desconectó desde WhatsApp.`);
    return;
  }
  if (link && !(await linkStillValid(link))) {
    await admin.from("wa_bot_links").delete().eq("id", link.id);
    await admin.from("wa_bot_sessions").delete().eq("phone", phone);
    await sendText(phone, "Por seguridad tu conexión venció 🔐 Vuelve a conectar tu WhatsApp desde tu panel: menú Gestión → *Asistente WhatsApp*.");
    return;
  }
  if (!link) {
    await sendText(phone, "Para usar el asistente, conecta tu WhatsApp desde tu panel de CatalogoHoy: menú Gestión → *Asistente WhatsApp*.");
    return;
  }
  if (!tenantAllowed(link.tenant_id)) {
    await sendText(phone, "El asistente por WhatsApp todavía no está disponible para tu tienda. ¡Muy pronto! 🙌");
    return;
  }

  await markReadTyping(m.id);

  // ¿Responde (cita) una ficha de producto que le mandamos?
  if (m.context?.id) {
    const { data: ref } = await admin.from("wa_bot_msg_refs").select("product_id")
      .eq("wamid", m.context.id).eq("tenant_id", link.tenant_id).maybeSingle();
    if (ref?.product_id) {
      const { data: rp } = await admin.from("products").select("name").eq("id", ref.product_id).eq("tenant_id", link.tenant_id).maybeSingle();
      if (rp) text = `[Respondiendo al producto id=${ref.product_id} «${rp.name}»]\n${text}`;
    }
  }
  admin.from("wa_bot_links").update({ last_used_at: new Date().toISOString() }).eq("id", link.id).then(() => {});

  // Adjuntos: se guardan en S3 y quedan en el registro del panel tal cual se
  // mandaron. Las fotos se acumulan (pending_photos); si llegan sin texto,
  // esperamos un momento por si llegan más y respondemos UNA sola vez.
  const userMedia: Media[] = [];
  const extraBlocks: Anthropic.Beta.BetaContentBlockParam[] = [];
  let userLogged = false;
  const mediaPrefix = `chat-media/${link.tenant_id}/bot-`;
  // Una foto mandada como archivo se trata igual que una foto normal.
  const imageDoc = m.type === "document" && /^image\/(jpe?g|png|webp)/.test(m.document?.mime_type ?? "");
  // Un video MP4 (lo normal en WhatsApp) entra en la misma fila que las fotos:
  // se agrega al producto igual que una foto (el catálogo ya muestra videos).
  const productVideo = (m.type === "video" && m.video?.id) || (m.type === "document" && /^video\/mp4/.test(m.document?.mime_type ?? ""));
  if ((m.type === "image" && m.image?.id) || imageDoc || productVideo) {
    const media = productVideo ? (m.video ?? m.document) : (m.image ?? m.document);
    const isVid = !!productVideo;
    // WhatsApp a veces manda 3GP; el catálogo solo reproduce MP4.
    const mime = isVid ? "video/mp4" : media.mime_type ?? "";
    if (isVid && media.mime_type && !/mp4/.test(media.mime_type)) {
      const note = "Ese video viene en un formato que el catálogo no puede mostrar 😕 ¿Me lo mandas grabado con la cámara normal (MP4)?";
      await sendText(phone, note);
      await logMsg(link.tenant_id, phone, "assistant", note);
      return;
    }
    const url = await storeMedia(media.id, mime, "multimedia/wa_");
    if (!url) {
      await sendText(phone, isVid ? "No pude descargar el video 😕 ¿Me lo reenvías?" : "No pude descargar la foto 😕 ¿Me la reenvías?");
      return;
    }
    await admin.rpc("wa_bot_push_photo", { p_phone: phone, p_tenant_id: link.tenant_id, p_url: url });
    await logMsg(link.tenant_id, phone, "user", text, { media: [{ url, type: isVid ? "video" : "image" }] });
    userLogged = true;
    if (text) {
      // Foto con texto: WhatsApp manda el resto de la ráfaga en mensajes aparte.
      // Esperamos a que terminen de llegar para que el agente las tenga todas.
      await waitPhotoBurst(phone);
    } else {
      await new Promise((r) => setTimeout(r, PHOTO_ACK_DELAY_MS));
      const { data: s } = await admin.from("wa_bot_sessions").select("pending_photos").eq("phone", phone).maybeSingle();
      const list = (s?.pending_photos ?? []) as string[];
      if (list[list.length - 1] !== url) return; // llegó otra foto después: responde esa
      // Si en la ráfaga vino una foto con texto, ese mensaje es el que responde.
      const { data: last } = await admin.from("wa_bot_messages").select("role, body, created_at")
        .eq("tenant_id", link.tenant_id).eq("phone", phone).neq("body", "")
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      const lastAgo = last ? Date.now() - new Date(last.created_at).getTime() : Infinity;
      if (last?.role === "user" && lastAgo < 60_000) return;
      if (lastAgo < CONTEXT_WINDOW_MS) {
        // Conversación en curso (ej. ya dio nombre y descripción): sigue con ella.
        text = `[Mandó ${mediaCount(list)} sin texto. Úsalas según lo que venían conversando; ` +
          "si no está claro qué hacer con ellas, pregúntale.]";
      } else {
        const ack = `📸 Tengo ${mediaCount(list, true)}. ¿Qué hago?\n` +
          "Ej: *Crea Zapato rojo, $25, stock 10* o *agrégalas al producto Zapato rojo*.";
        await sendText(phone, ack);
        await logMsg(link.tenant_id, phone, "assistant", ack);
        return;
      }
    }
  } else if (m.type === "audio" && m.audio?.id) {
    const url = await storeMedia(m.audio.id, m.audio.mime_type ?? "", mediaPrefix);
    text = url ? await transcribe(url) : "";
    if (url) userMedia.push({ url, type: "audio" });
    if (!text) {
      await sendText(phone, "No pude entender el audio 😕 ¿Me lo escribes?");
      await logMsg(link.tenant_id, phone, "user", "", { media: userMedia });
      return;
    }
  } else if (m.type === "document" && m.document?.id) {
    const name = String(m.document.filename ?? "documento").slice(0, 120);
    const mime = m.document.mime_type ?? "";
    const isPdf = /pdf/.test(mime) || /\.pdf$/i.test(name);
    const isSheet = /spreadsheet|ms-excel|text\/csv/.test(mime) || /\.(xlsx|xls|csv)$/i.test(name);
    const url = await storeMedia(m.document.id, mime, mediaPrefix);
    if (url) userMedia.push({ url, type: "document", name });
    const sheet = url && isSheet ? await spreadsheetToText(url) : null;
    if (!url || (!isPdf && !sheet)) {
      const note = !url
        ? "No pude descargar el documento 😕 ¿Me lo reenvías?"
        : isSheet
          ? "No pude leer esa planilla 😕 ¿Me la mandas otra vez, en PDF o como .xlsx?"
          : "Por ahora leo documentos PDF y planillas Excel/CSV 📄 ¿Me lo mandas así o me escribes lo que necesitas?";
      await sendText(phone, note);
      await logMsg(link.tenant_id, phone, "user", text, { media: userMedia });
      await logMsg(link.tenant_id, phone, "assistant", note);
      return;
    }
    if (sheet) {
      extraBlocks.push({
        type: "text",
        text: `Contenido de la planilla "${name}" (CSV${sheet.truncated ? ", recortado: es muy larga" : ""}):\n${sheet.text}`,
      });
      text = `${text || "Revisa esta planilla y dime qué hago con ella."}\n[Adjuntó la planilla "${name}" url: ${url}]`;
    } else {
      extraBlocks.push({ type: "document", source: { type: "url", url }, title: name } as Anthropic.Beta.BetaContentBlockParam);
      text = `${text || "Revisa este documento y dime qué hago con él."}\n[Adjuntó el PDF "${name}" url: ${url}]`;
    }
  } else if (!text) {
    await sendText(phone, "Por ahora entiendo texto, fotos, notas de voz, videos, documentos PDF y planillas Excel 🙂");
    return;
  }

  // Créditos de IA del pozo del dueño vinculado: se cobra al final según lo gastado.
  const wallet = await walletUserId(link.tenant_id, link.user_id);
  const before = await creditBalance(wallet);
  const shop = await tenantInfo(link.tenant_id);
  if (before < 1) {
    // Sin créditos: SIEMPRE se responde con un aviso fijo (sin IA y sin cobrar).
    // Solo se omite si ya se avisó hace muy poco (ráfaga de mensajes/fotos).
    if (!userLogged) await logMsg(link.tenant_id, phone, "user", text, { media: userMedia });
    const since = new Date(Date.now() - NO_CREDITS_NOTICE_GAP_MS).toISOString();
    const { count: recent } = await admin.from("wa_bot_messages").select("id", { count: "exact", head: true })
      .eq("tenant_id", link.tenant_id).eq("phone", phone).eq("role", "assistant")
      .contains("debug", { no_credits: true }).gte("created_at", since);
    if ((recent ?? 0) > 0) {
      await logMsg(link.tenant_id, phone, "system", "Sin créditos de IA: ya se le avisó hace un momento, no se repitió el aviso.");
      return;
    }
    const plansUrl = shop.url ? `${shop.url}/admin/plans` : "";
    // Si todavía puede probar Avanzado gratis, eso va primero (trae más créditos al instante).
    const canTrial = shop.url ? await trialAvailable(link.tenant_id) : false;
    const note =
      "Te quedaste sin créditos de IA 😕 Por eso no puedo hacer lo que me pediste.\n\n" +
      (canTrial
        ? `Puedes *activar gratis 7 días del plan Avanzado*, sin tarjeta, y te llegan más créditos al instante:\n👉 ${shop.url}/bienvenida\n\nO, si prefieres, ` +
          "*compra más créditos* o *mejora tu plan*"
        : "Para seguir usando el asistente, *compra más créditos* o *mejora tu plan*") +
      (plansUrl ? ` aquí:\n👉 ${plansUrl}` : " desde tu panel de CatalogoHoy.") +
      "\n\nApenas recargues, vuelve a escribirme y seguimos 🙌";
    const wamid = await sendText(phone, note);
    if (!wamid) console.error("[wa-store-bot] no se pudo enviar el aviso de sin créditos", phone);
    await logMsg(link.tenant_id, phone, "assistant", note, { debug: { no_credits: true, sent: !!wamid } });
    return;
  }

  const session = await loadSession(phone, link.tenant_id);
  try {
    const started = Date.now();
    const { reply, actions, logged, trace, usage, usedPhotos, sentMedia, outOfCredits } =
      await runAgent(link, session, text, shop.name, shop.url, extraBlocks, before);
    // Cobro según lo gastado (nunca más que el saldo que tenía).
    const credits = Math.min(creditsFor(usage), before);
    let balance = (await admin.rpc("spend_ai_credits", { p_user_id: wallet, p_cost: credits })).data as number;
    if (balance === -1) {
      // Otro mensaje gastó en paralelo: se cobra lo que quede.
      const left = await creditBalance(wallet);
      balance = left > 0 ? (await admin.rpc("spend_ai_credits", { p_user_id: wallet, p_cost: Math.min(credits, left) })).data as number : 0;
      if (balance === -1) balance = 0;
    }
    const { count: used } = await admin.from("wa_bot_usage").select("id", { count: "exact", head: true }).eq("phone", phone);
    const notice = outOfCredits || balance <= CREDIT_LOW || ((used ?? 0) + 1) % CREDIT_NOTICE_EVERY === 0
      ? `\n\n💳 Este mensaje usó *${credits}* crédito${credits === 1 ? "" : "s"}. Te quedan *${balance}*.` +
        (balance <= CREDIT_LOW ? ` Puedes comprar más desde tu panel${shop.url ? `: ${shop.url}/admin/plans` : "."}` : "")
      : "";
    await sendText(phone, reply + notice);
    if (!userLogged) await logMsg(link.tenant_id, phone, "user", text, { media: userMedia });
    await logMsg(link.tenant_id, phone, "assistant", reply + notice, {
      media: sentMedia, actions: logged, credits,
      debug: { model: MODEL, ms: Date.now() - started, usage, cost_usd: costUsd(usage), balance_after: balance, tools: trace },
    });

    const userNote = session.pending_photos.length ? `${text}\n[Envió ${mediaCount(session.pending_photos)}]` : text;
    const assistantNote = actions.length ? `${reply}\n[Acciones: ${actions.join(" | ")}]` : reply;
    // Las fotos que no se usaron siguen pendientes (se re-lee por si llegaron más).
    // Solo salen de pendientes las que se usaron: el resto queda para el siguiente producto.
    const usedSet = new Set(usedPhotos);
    const { data: s } = await admin.from("wa_bot_sessions").select("pending_photos").eq("phone", phone).maybeSingle();
    const pendingAfter = ((s?.pending_photos ?? []) as string[]).filter((u) => !usedSet.has(u));
    await saveSession(phone, link.tenant_id, [
      ...session.history,
      { role: "user", content: userNote },
      { role: "assistant", content: assistantNote },
    ], pendingAfter);

    await admin.from("wa_bot_usage").insert({
      tenant_id: link.tenant_id, phone, model: MODEL,
      input_tokens: usage.input, output_tokens: usage.output,
      cache_read_tokens: usage.cacheRead, cache_write_tokens: usage.cacheWrite,
      tool_calls: usage.tools, credits,
    });
  } catch (e) {
    console.error("[wa-store-bot] agent", e instanceof Error ? e.message : String(e));
    await sendText(phone, "Tuve un problema procesando tu mensaje 😕 Intenta de nuevo en un momento.");
    if (!userLogged) await logMsg(link.tenant_id, phone, "user", text, { media: userMedia });
    await logMsg(link.tenant_id, phone, "system", "El asistente tuvo un error con este mensaje (no se cobraron créditos).", {
      debug: { error: e instanceof Error ? e.message : String(e), stack: e instanceof Error ? e.stack?.slice(0, 2000) : undefined, model: MODEL },
    });
  }
}

// ── Acciones del panel ──────────────────────────────────────────────────────
async function handlePanel(req: Request): Promise<Response> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  if (!auth?.user) return json({ error: "Unauthorized" }, 401);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const tenantId = Number(body.tenantId);
  if (!tenantId) return json({ error: "Falta tenantId" }, 400);

  const { data: user } = await admin.from("users").select("id").eq("auth_user_id", auth.user.id).maybeSingle();
  if (!user) return json({ error: "Usuario no encontrado" }, 403);
  const access = await assistantAccess(user.id, tenantId);
  if (!access.view) return json({ error: "No tienes permiso para el Asistente WhatsApp" }, 403);
  if (["create_code", "unlink"].includes(body.action) && !access.connect) {
    return json({ error: "No tienes permiso para conectar números al asistente" }, 403);
  }
  if (!tenantAllowed(tenantId)) return json({ error: "No disponible para esta tienda" }, 403);

  const phone = await botPhone();
  switch (body.action) {
    case "status": {
      const { data: links } = await admin.from("wa_bot_links")
        .select("id, phone, created_at, last_used_at").eq("tenant_id", tenantId).order("created_at");
      return json({ botPhone: phone, links: links ?? [], maxLinks: MAX_LINKS });
    }
    case "create_code": {
      if (await linkCount(tenantId) >= MAX_LINKS) {
        return json({ error: `Máximo ${MAX_LINKS} números conectados. Desconecta uno para conectar otro.`, code: "max_links" }, 409);
      }
      // Un código nuevo anula los anteriores de la tienda que no se usaron.
      await admin.from("wa_bot_link_codes").delete().eq("tenant_id", tenantId).is("used_at", null);
      for (let i = 0; i < 5; i++) {
        const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, "0");
        const { error } = await admin.from("wa_bot_link_codes").insert({
          code, tenant_id: tenantId, user_id: user.id, auth_user_id: auth.user.id,
          expires_at: new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString(),
        });
        if (!error) {
          const waLink = `https://wa.me/${phone}?text=${encodeURIComponent(`Vincular ${code}`)}`;
          return json({ code, botPhone: phone, waLink, expiresInMinutes: CODE_TTL_MIN });
        }
      }
      return json({ error: "No se pudo generar el código" }, 500);
    }
    case "unlink": {
      const { data: gone } = await admin.from("wa_bot_links").delete()
        .eq("id", Number(body.linkId)).eq("tenant_id", tenantId).select("phone");
      for (const g of gone ?? []) await logMsg(tenantId, g.phone, "system", `+${g.phone} se desconectó desde el panel.`);
      return json({ ok: true });
    }
    case "activity": {
      // Registro de la conversación (sin el detalle técnico) + gasto de créditos.
      const limit = Math.min(Number(body.limit) || 60, 200);
      let q = admin.from("wa_bot_messages").select("id, phone, role, body, media, actions, credits, created_at")
        .eq("tenant_id", tenantId).order("id", { ascending: false }).limit(limit);
      if (body.phone) q = q.eq("phone", digits(String(body.phone)));
      if (body.before) q = q.lt("id", Number(body.before));
      const { data: messages } = await q;

      const since30 = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const startToday = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "America/Caracas" }) + "T04:00:00Z").toISOString();
      const { data: usage } = await admin.from("wa_bot_usage").select("credits, created_at")
        .eq("tenant_id", tenantId).gte("created_at", since30);
      const rows = usage ?? [];
      const sum = (list: { credits: number }[]) => list.reduce((acc, r) => acc + (r.credits ?? 0), 0);
      const today = rows.filter((r) => r.created_at >= startToday);

      const walletUser = await walletUserId(tenantId, user.id);
      await admin.rpc("ensure_ai_credits", { p_user_id: walletUser });
      const { data: wallet } = await admin.from("ai_credits").select("monthly_balance, monthly_allowance, purchased_balance")
        .eq("user_id", walletUser).maybeSingle();
      return json({
        messages: (messages ?? []).reverse(),
        hasMore: (messages ?? []).length === limit,
        stats: {
          messagesToday: today.length, creditsToday: sum(today),
          messages30d: rows.length, credits30d: sum(rows),
          balance: (wallet?.monthly_balance ?? 0) + (wallet?.purchased_balance ?? 0),
          monthlyAllowance: wallet?.monthly_allowance ?? 0,
          creditCost: CREDIT_AVG,
        },
      });
    }
    default:
      return json({ error: "Acción desconocida" }, 400);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);

  if (req.headers.get("x-internal-secret")) {
    if (req.headers.get("x-internal-secret") !== SERVICE_ROLE_KEY) return json({ error: "Forbidden" }, 403);
    const body = await req.json().catch(() => ({}));
    const task = handleInbound(body?.message ?? {}).catch((e) =>
      console.error("[wa-store-bot] inbound", e instanceof Error ? e.message : String(e))
    );
    EdgeRuntime.waitUntil(task);
    return json({ accepted: true }, 202);
  }
  return await handlePanel(req);
});
