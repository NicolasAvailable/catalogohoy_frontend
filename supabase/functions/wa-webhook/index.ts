import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { waIdentity, waDestination } from "../_shared/whatsapp-identity.ts";
import { uploadToS3 } from "../_shared/s3.ts";
// =============================================================================
// wa-webhook — WhatsApp Cloud API inbound webhook
//
// Meta sends:
//   • GET  with hub.mode/hub.verify_token/hub.challenge → must echo challenge.
//   • POST with message payloads → we map them into chats/chat_messages.
//
// Campos soportados (suscribir TODOS en la app de Meta → WhatsApp → Webhooks):
//   • messages            → mensajes del CLIENTE (is_mine=false) + statuses
//                           (acuses sent/delivered/read de lo enviado)
//   • smb_message_echoes  → COEXISTENCIA: lo que el comerciante manda desde su
//                           app de WhatsApp en el teléfono (is_mine=true)
//   • history             → COEXISTENCIA: historial sincronizado al conectar
//                           (dedupe por wamid, respeta timestamps originales)
//   • smb_app_state_sync  → COEXISTENCIA: contactos del teléfono (solo se usan
//                           para nombrar chats sin nombre)
//
// Deploy with verify_jwt=false (Meta can't send a Supabase JWT).
// =============================================================================
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const VERIFY_TOKEN = Deno.env.get("WA_WEBHOOK_VERIFY_TOKEN") ?? "catalogohoy-wa";
const APP_SECRET = Deno.env.get("WA_APP_SECRET");
const API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const MEDIA_TYPES = [
  "image",
  "video",
  "audio",
  "document",
  "sticker"
];
const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
function digits(s) {
  return (s ?? "").replace(/\D/g, "");
}
/** Verify Meta's X-Hub-Signature-256 (HMAC SHA256 del raw body con el app secret).
 *  Si no hay APP_SECRET configurado todavía, se omite (dev). */ async function isValidSignature(raw, header) {
  if (!APP_SECRET) return true; // aún sin secret (dev) → no bloquear
  if (!header?.startsWith("sha256=")) return false;
  const expected = header.slice("sha256=".length);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), {
    name: "HMAC",
    hash: "SHA-256"
  }, false, [
    "sign"
  ]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const hex = [
    ...new Uint8Array(sig)
  ].map((b)=>b.toString(16).padStart(2, "0")).join("");
  return hex === expected;
}
/** Busca el primer texto útil dentro de un objeto desconocido (p.ej. tipos
 *  nuevos de Meta que no conocemos). Evita perder un código de verificación. */ function firstText(obj, depth = 0) {
  if (obj == null || depth > 4) return "";
  if (typeof obj === "string") return obj.trim();
  if (typeof obj !== "object") return "";
  for (const k of ["body", "text", "caption", "title", "description", "payload"]) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  for (const v of Object.values(obj)) {
    const t = firstText(v, depth + 1);
    if (t) return t;
  }
  return "";
}
/** Texto a mostrar en el inbox para mensajes que no son de texto plano.
 *  Nunca devuelve "" para un mensaje real: si el tipo es desconocido o Meta lo
 *  marca como no soportado, deja un aviso en vez de botarlo en silencio. */ function describeMessage(m) {
  if (m.text?.body) return m.text.body;
  switch(m.type){
    case "image":
      return "📷 Imagen";
    case "video":
      return "🎥 Video";
    case "audio":
      return "🎤 Audio";
    case "document":
      return "📎 Documento";
    case "sticker":
      return "Sticker";
    case "location":
      return "📍 Ubicación";
    case "contacts":
      return "👤 Contacto";
    case "reaction":
      // Las reacciones no son mensajes nuevos: no ensucian la bandeja.
      return "";
    default:
      break;
  }
  const btn = m.button?.text || m.button?.payload;
  if (btn) return btn;
  const interactive = m.interactive;
  const pick = interactive?.button_reply?.title ?? interactive?.list_reply?.title ?? interactive?.nfm_reply?.body;
  if (pick) return pick;
  if (interactive?.nfm_reply?.response_json) return `📝 Formulario: ${interactive.nfm_reply.response_json}`;
  if (m.type === "order") return "🛒 Pedido desde el catálogo de WhatsApp";
  if (m.type === "system") return `ℹ️ ${m.system?.body ?? "Aviso del sistema de WhatsApp"}`;
  if (m.type === "unsupported" || (m.errors ?? []).length > 0) {
    // Meta NO manda el contenido (error 131051, unsupported.type "unknown"):
    // pasa con los códigos de verificación (plantillas de autenticación) que
    // otras empresas mandan a un número conectado por API. No hay forma de
    // recuperarlo; dejamos un aviso claro en vez de "unknown".
    return "⚠️ WhatsApp no entregó el contenido de este mensaje (Meta no lo permite en números conectados por API). " + "Suele pasar con códigos de verificación de otras empresas (TikTok, Google…): pide el código por SMS o a otro número.";
  }
  // Tipo nuevo/desconocido: intentamos sacar cualquier texto que traiga.
  const found = firstText(m[m.type]);
  if (found) return found;
  return m.type ? `⚠️ Mensaje de tipo «${m.type}» que la bandeja aún no muestra.` : "";
}
// ── Workflow del número de AVISOS de la plataforma ──────────────────────────
// Cuando un cliente RESPONDE al número que manda las notificaciones (no está
// en whatsapp_accounts), antes se botaba el mensaje. Ahora: entra a la bandeja
// de soporte de CatalogoHoy (tenant 6) por el pipeline normal + se le manda
// UNA auto-respuesta (máx 1 cada 24h por teléfono, dedupe en
// wa_notify_autoreplies) indicando que respondemos desde el número de soporte.
const SUPPORT_TENANT_ID = 6;
const NOTIFY_AUTO_REPLY = "¡Hola! 👋🏻 Este número es solo para *avisos automáticos* de CatalogoHoy.\n\n" + "Para hablar con soporte, escríbenos por aquí:\n" + "https://wa.me/message/XDLRVIGXVUCSB1\n\n" + "Guarda ese contacto y te atendemos enseguida ✅";
async function handleNotifyNumberInbound(value, notifyToken, notifyPnid) {
    // 1) El mensaje entra al CRM de soporte por el pipeline normal (el token
    //    del número de avisos sirve para descargar media entrante).
    await processCustomerMessages({
      tenantId: SUPPORT_TENANT_ID,
      token: notifyToken,
      pnid: notifyPnid
    }, value);
  try {
    const first = (value.messages ?? [])[0];
    const peer = waIdentity(first ?? {}, value.contacts);
    const from = peer.phone ?? peer.id;
    if (!from) return;
    // Lo que el número de Avisos le mandó (plantillas: pedidos, códigos,
    // vencimientos…) se trae al chat para que el equipo vea a qué responde.
    let chatId = null;
    try {
      chatId = (await findOrCreateChat(SUPPORT_TENANT_ID, peer, notifyPnid))?.id ?? null;
      if (chatId) {
        const { error } = await admin.rpc("avisos_sync_chat", { p_chat_id: chatId });
        if (error) console.error("[wa-webhook] avisos_sync_chat", error.message);
      }
    } catch (e) {
      console.error("[wa-webhook] avisos sync fallo", e instanceof Error ? e.message : String(e));
    }
    // Remitentes automáticos (códigos de verificación de otras empresas,
    // avisos del sistema): no tiene sentido auto-responderles.
    const automated = (value.messages ?? []).every((m)=>m.type === "unsupported" || m.type === "system" || m.type === "reaction");
    if (automated || !notifyToken) return;
    // 2) Auto-respuesta con dedupe de 24h por teléfono. El reclamo es ATÓMICO
    //    (RPC): si Meta manda dos webhooks a la vez, solo uno responde y deja
    //    la nota (antes salían dos auto-respuestas y dos notas iguales).
    const { data: claim, error: claimErr } = await admin.rpc("wa_notify_claim_autoreply", { p_phone: from });
    if (claimErr) {
      console.error("[wa-webhook] claim autoreply", claimErr.message);
      return;
    }
    if (!claim?.[0]?.claimed) return;
    const prevReplied = claim[0].prev_replied_at ?? null;
    let autoReplyWamid = null;
    {
      const res = await fetch(`https://graph.facebook.com/v23.0/${notifyPnid}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${notifyToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          ...waDestination(from),
          type: "text",
          text: {
            body: NOTIFY_AUTO_REPLY
          }
        })
      });
      if (!res.ok) {
        console.error("[wa-webhook] auto-reply avisos fallo", res.status, (await res.text()).slice(0, 300));
      }
      const sent = res.ok ? await res.json().catch(()=>null) : null;
      autoReplyWamid = sent?.messages?.[0]?.id ?? null;
      // Si Meta falla (throttle/timeout) devolvemos el dedupe a como estaba →
      // el próximo mensaje reintenta (un fallo no bloquea la respuesta 24h).
      if (!res.ok) {
        await admin.rpc("wa_notify_release_autoreply", { p_phone: from, p_prev: prevReplied });
        return;
      }
    }
    // 3) La auto-respuesta queda en el chat como mensaje enviado (antes era
    //    una nota interna que solo decía que se había mandado).
    if (chatId) {
      await admin.from("chat_messages").insert({
        chat_id: chatId,
        content: NOTIFY_AUTO_REPLY,
        is_mine: true,
        message_type: "text",
        wa_message_id: autoReplyWamid,
        delivery_status: "sent"
      });
      await admin.from("chats").update({
        last_message: NOTIFY_AUTO_REPLY,
        last_message_at: new Date().toISOString(),
        last_message_is_mine: true
      }).eq("id", chatId);
    }
  } catch (e) {
    console.error("[wa-webhook] notify-inbound fallo", e instanceof Error ? e.message : String(e));
  }
}
// ── Cobranza automática (complemento wa_credit_reminders) ───────────────────
// send-customer-credit-reminders le escribe al CLIENTE FINAL de una tienda
// desde el número de avisos. Si ese cliente responde:
//   · botón "No recibir más recordatorios" (payload STOP_CR:<tenantId>) o un
//     "no"/"stop"/"baja" suelto → se guarda la baja (customer_reminder_optouts)
//     y se le confirma;
//   · cualquier otra cosa → NO es un cliente de CatalogoHoy: se le responde
//     con el WhatsApp de la tienda (en vez del aviso de soporte de la
//     plataforma) y no entra a la bandeja de soporte.
// Devuelve true si tomó el mensaje.
const STOP_CR_PREFIX = "STOP_CR:";
const STOP_WORDS = /^\s*(no|stop|baja|parar|cancelar|no m[aá]s|no gracias|no recibir m[aá]s recordatorios)\s*[.!]*\s*$/i;
function prettyPhone(d) {
  return d.startsWith("58") && d.length === 12 ? `+58 ${d.slice(2, 5)}-${d.slice(5)}` : `+${d}`;
}
function normalizeVePhone(raw) {
  let d = digits(raw);
  if (d.startsWith("580") && d.length === 13) d = "58" + d.slice(3);
  if (d.startsWith("0") && d.length === 11) d = "58" + d.slice(1);
  return d;
}
async function sendNotifyText(token, pnid, to, body) {
  try {
    const res = await fetch(`https://graph.facebook.com/v23.0/${pnid}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body } })
    });
    if (!res.ok) console.error("[wa-webhook] credit-reminder reply fallo", res.status, (await res.text()).slice(0, 300));
  } catch (e) {
    console.error("[wa-webhook] credit-reminder reply error", e instanceof Error ? e.message : String(e));
  }
}
async function handleCreditReminderReply(value, token, pnid) {
  try {
    const first = (value.messages ?? [])[0];
    const from = waIdentity(first ?? {}, value.contacts).phone;
    if (!from || !token) return false;
    const payload = String(first?.button?.payload ?? "");
    let tenantId = payload.startsWith(STOP_CR_PREFIX) ? Number(payload.slice(STOP_CR_PREFIX.length)) : null;
    if (!tenantId) {
      // ¿Le llegó un recordatorio automático en los últimos 7 días?
      const { data: recent } = await admin.from("whatsapp_notification_logs").select("tenant_id").eq("template_type", "credit_reminder_auto").eq("recipient", from).eq("status", "sent").gt("created_at", new Date(Date.now() - 7 * 86400000).toISOString()).order("created_at", { ascending: false }).limit(1);
      tenantId = recent?.[0]?.tenant_id ?? null;
      if (!tenantId) return false;
    }
    const [{ data: tenant }, { data: ecommerce }] = await Promise.all([
      admin.from("tenants").select("name").eq("id", tenantId).maybeSingle(),
      admin.from("tenant_ecommerce_config").select("whatsapp_buttons").eq("tenant_id", tenantId).maybeSingle()
    ]);
    const store = String(tenant?.name ?? "").trim() || "la tienda";
    const buttons = Array.isArray(ecommerce?.whatsapp_buttons) ? ecommerce.whatsapp_buttons : [];
    const storePhone = buttons.map((b)=>normalizeVePhone(b?.number)).find((p)=>p.length >= 8);
    const contact = storePhone ? `${prettyPhone(storePhone)} (https://wa.me/${storePhone})` : "su WhatsApp de siempre";
    const text = String(first?.text?.body ?? "");
    if (payload.startsWith(STOP_CR_PREFIX) || STOP_WORDS.test(text)) {
      await admin.from("customer_reminder_optouts").upsert({ tenant_id: tenantId, phone: from }, { onConflict: "tenant_id,phone" });
      await sendNotifyText(token, pnid, from, `Listo ✅ No te enviaremos más recordatorios de pago de ${store}.\n\nSi tienes alguna duda, escríbele a ${store} al ${contact}.`);
      return true;
    }
    // Otra respuesta: máx 1 cada 24h por teléfono (mismo dedupe que el aviso genérico).
    const { data: dedupe } = await admin.from("wa_notify_autoreplies").select("last_replied_at").eq("customer_phone", from).maybeSingle();
    const last = dedupe?.last_replied_at ? new Date(dedupe.last_replied_at).getTime() : 0;
    if (Date.now() - last < 24 * 3600 * 1000) return true;
    await sendNotifyText(token, pnid, from, `¡Hola! 👋🏻 Este número solo envía avisos automáticos y no lee respuestas.\n\nPara pagar o consultar tu saldo, escríbele a ${store} al ${contact}.`);
    await admin.from("wa_notify_autoreplies").upsert({ customer_phone: from, last_replied_at: new Date().toISOString() }, { onConflict: "customer_phone" });
    return true;
  } catch (e) {
    console.error("[wa-webhook] credit-reminder reply fallo", e instanceof Error ? e.message : String(e));
    return false;
  }
}
// ── Bot de gestión de tienda (CAT-78) en el número de AVISOS ────────────────
// Si quien escribe al número de avisos es un dueño que vinculó su WhatsApp
// (wa_bot_links) o manda el código de vinculación ("Vincular 123456"), el
// mensaje NO va a la bandeja de soporte: se reenvía a la edge `wa-store-bot`,
// que responde en background. Devuelve true si lo tomó el bot.
async function routeToStoreBot(value) {
  try {
    const messages = value.messages ?? [];
    const first = messages[0];
    const phone = waIdentity(first ?? {}, value.contacts).phone;
    if (!phone) return false;
    const text = String(first?.text?.body ?? "");
    const isLinkCode = /vincular\s*\d{6}/i.test(text);
    if (!isLinkCode) {
      const { data: link } = await admin.from("wa_bot_links").select("id").eq("phone", phone).maybeSingle();
      if (!link) return false;
    }
    for (const m of messages) {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/wa-store-bot`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": SERVICE_ROLE_KEY
        },
        body: JSON.stringify({
          message: m
        })
      });
      if (!res.ok) console.error("[wa-webhook] wa-store-bot", res.status, (await res.text()).slice(0, 200));
    }
    return true;
  } catch (e) {
    console.error("[wa-webhook] store-bot route fallo", e instanceof Error ? e.message : String(e));
    return false;
  }
}
// ── Bot de triaje del número de SOPORTE ─────────────────────────────────────
// Cuando un cliente escribe al número de soporte (tenant 6, CRM), se le manda
// el menú de opciones (botones interactivos) para clasificar la consulta:
// soporte / pagar-renovar / otra consulta. Al elegir, responde el mensaje
// canónico de la opción + deja nota interna para el agente. El menú solo se
// manda si el negocio no envió nada en las últimas 24h en ese chat: no
// interrumpe conversaciones en curso y actúa de dedupe natural (el propio
// menú es is_mine y bloquea el siguiente por 24h). Apagar: WA_SUPPORT_BOT=off.
const SUPPORT_BOT_ENABLED = (Deno.env.get("WA_SUPPORT_BOT") ?? "on") !== "off";
// phone_number_id del número de soporte +58 422-0240947 (whatsapp_accounts id 4).
const SUPPORT_BOT_PNID = Deno.env.get("WA_SUPPORT_BOT_PNID") ?? "1011157635415699";
const SUPPORT_MENU_BODY = "¡Hola! 👋🏻 Gracias por escribir al soporte de CatalogoHoy.\n\n" + "Para ayudarte más rápido, elige una opción:";
const SUPPORT_MENU_FOOTER = "O escríbenos tu consulta directamente.";
// ⚠️ Mantener sincronizado con CLOSE_PREFIX en wa-support-close: es el
// marcador con el que reconocemos una conversación cerrada por inactividad.
const SUPPORT_CLOSE_PREFIX = "Esta conversación se cerró por inactividad";
/** Auto-respuestas de WhatsApp Business del OTRO lado (bienvenida/ausencia).
 *  Pasa cuando NOSOTROS escribimos primero (ej. winback desde el teléfono,
 *  cuyo echo puede no llegar si fue por lista de difusión): el bot del cliente
 *  contesta solo y no hay que responderle con el menú — sería bot vs bot
 *  (caso Garras Bonitas 2026-08-27). Falso positivo = inofensivo: el mensaje
 *  igual queda en la bandeja para el agente; solo se omite el menú. */ function looksLikeAutoReply(text) {
  const t = String(text ?? "").toLowerCase();
  if (!t) return false;
  return [
    /gracias por (tu|su) mensaje/,
    /bienvenid[oa@]/,
    /estar(e|é|emos|á)\w* respondiendo/,
    /(responderemos|te respondemos|le respondemos) (pronto|en breve|a la brevedad)/,
    /horario de atenci(o|ó)n/,
    /fuera de (horario|oficina|servicio)/,
    /(mensaje|respuesta) autom(a|á)tic[oa]/,
    /en (un momento|breve) (te|le|los) atendemos/,
    /no (podemos|puedo) atender/,
    /thanks? for your message/,
    /we.ll get back to you/
  ].some((rx)=>rx.test(t));
}
// Títulos de botones: máx 20 caracteres (límite de la Cloud API).
const SUPPORT_MENU_OPTIONS = [
  {
    id: "bot_soporte",
    title: "Tengo un problema",
    reply: "Cuéntanos tu problema con el mayor detalle posible (si puedes, envía capturas 📸) e incluye el nombre de tu catálogo.\n\n" + "Un agente del equipo te responde a la brevedad 🙌🏻"
  },
  {
    id: "bot_pagos",
    title: "Pagar o renovar",
    // El texto para clientes NO venezolanos (los +58 reciben los botones de
    // pago móvil / transferencia, ver handleSupportBot).
    reply: "Para pagar o renovar tu plan entra a tu panel de CatalogoHoy → sección *Planes* y elige tu plan con tarjeta.\n\n" + "Si prefieres otro método, escríbenos el nombre de tu catálogo y te ayudamos 💳"
  },
  {
    id: "bot_otro",
    title: "Otra consulta",
    reply: "¡Con gusto! Cuéntanos tu consulta y en breve te responde alguien del equipo 🙌🏻"
  }
];
// Botones de método de pago (flujo VE): pago móvil / transferencia.
const VE_PAY_BUTTONS = [
  { type: "reply", reply: { id: "bot_pm", title: "Pago móvil" } },
  { type: "reply", reply: { id: "bot_transf", title: "Transferencia" } }
];
// ── Flujo VE: "quiero adquirir el plan X" ───────────────────────────────────
// Los CTA de la landing ("Hola, me interesa adquirir el plan *X* ($9.99/mes
// USD)…") y del checkout de la app ("Hola! Quiero adquirir el *Plan X* …
// - *Total:* $X USD …") llegan al número de soporte. Si el cliente es de
// Venezuela (+58), en vez del menú de triaje se le ofrecen los métodos de
// pago locales (pago móvil / transferencia) y al elegir se le mandan los
// datos + el monto en Bs a la tasa BCV del día (tabla bcv_rates, cron 4h).
// ⚠️ Datos validados de los chats reales de soporte (2026-08-26).
const VE_PAGO_MOVIL = {
  telefono: "0412-4807708",
  cedula: "30.524.891",
  banco: "0102 – Banco de Venezuela"
};
const VE_TRANSFERENCIA = {
  banco: "Banco de Venezuela (0102)",
  cuenta: "0102 0117 9600 0118 3900",
  titular: "Nicolas Soto",
  cedula: "V-30.524.891"
};
// Precios mensuales por plan (fallback si el CTA no trae monto explícito).
// Switch 2026-10-08: Básico 11.99 / Pro 19.99 / Avanzado 34.99.
const PLAN_PRICES_USD = {
  "Básico": 11.99,
  "Pro": 19.99,
  "Avanzado": 34.99
};
/** Detecta la intención "adquirir plan" en un texto y extrae plan + total USD.
 *  Devuelve null si el texto no es un CTA de adquisición. */ function detectPlanIntent(text) {
  const t = String(text ?? "");
  if (!/\badquirir\b/i.test(t) || !/\bplan\b/i.test(t)) return null;
  const plan = /b[aá]sico/i.test(t) ? "Básico" : /avanzado/i.test(t) ? "Avanzado" : /\bpro\b/i.test(t) ? "Pro" : /enterprise/i.test(t) ? "Enterprise" : null;
  // Checkout de la app: "- *Total:* $19.99 USD (= Bs. …)" (incluye período,
  // catálogos extra y descuentos — es el número correcto si está).
  const total = t.match(/Total:\*?\s*\$\s*(\d+(?:[.,]\d{1,2})?)/i);
  // Landing: "el plan *Básico* ($9.99/mes USD)".
  const price = t.match(/\$\s*(\d+(?:[.,]\d{1,2})?)/);
  const usd = total ? Number(total[1].replace(",", ".")) : price ? Number(price[1].replace(",", ".")) : plan ? PLAN_PRICES_USD[plan] ?? null : null;
  return {
    plan,
    usd
  };
}
/** Última tasa BCV USD→Bs (o null si no hay). */ async function bcvUsdRate() {
  const { data } = await admin.from("bcv_rates").select("usd").order("fetched_at", {
    ascending: false
  }).limit(1);
  const rate = Number((data ?? [])[0]?.usd);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
/** 7867.12 → "7.867,12" (formato es-VE, sin depender de ICU). */ function formatBs(n) {
  const [ent, dec] = n.toFixed(2).split(".");
  const miles = ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return dec === "00" ? miles : `${miles},${dec}`;
}
/** Busca el CTA de adquisición más reciente del cliente en el chat (para
 *  recuperar plan/monto cuando toca un botón de método de pago). */ async function findPlanIntentInChat(chatId) {
  const { data } = await admin.from("chat_messages").select("content, is_mine").eq("chat_id", chatId).not("is_internal", "is", true).order("created_at", {
    ascending: false
  }).limit(30);
  for (const m of data ?? []){
    if (m.is_mine) continue;
    const intent = detectPlanIntent(m.content);
    if (intent) return intent;
  }
  return null;
}
/** Arma el mensaje con los datos del método elegido + monto en Bs. */ function vePaymentDetails(kind, intent, rate) {
  const monto = intent?.usd && rate ? `Monto: *${formatBs(intent.usd * rate)} Bs* (${intent.plan ? `plan ${intent.plan}, ` : ""}$${intent.usd} a tasa BCV del día)` : "El monto exacto en bolívares te lo confirmamos enseguida a tasa BCV del día.";
  const datos = kind === "bot_pm" ? "Datos de *Pago móvil* 📲\n\n" + `Teléfono: ${VE_PAGO_MOVIL.telefono}\n` + `Cédula: ${VE_PAGO_MOVIL.cedula}\n` + `Banco: ${VE_PAGO_MOVIL.banco}` : "Datos de *Transferencia bancaria* 🏦\n\n" + `Banco: ${VE_TRANSFERENCIA.banco}\n` + `Cuenta: ${VE_TRANSFERENCIA.cuenta}\n` + `Titular: ${VE_TRANSFERENCIA.titular}\n` + `Cédula: ${VE_TRANSFERENCIA.cedula}`;
  return `${datos}\n\n${monto}\n\n` + "Cuando hagas el pago, envíanos el comprobante por aquí y activamos tu plan enseguida ✅";
}
/** Envía un mensaje del bot por la Cloud API con el token del número de
 *  soporte. Devuelve el wamid o null (nunca lanza). */ async function sendSupportBotPayload(token, pnid, payload) {
  try {
    const res = await fetch(`https://graph.facebook.com/${API_VERSION}/${pnid}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    const body = await res.json().catch(()=>null);
    if (!res.ok) {
      console.error("[wa-webhook] support-bot send fallo", res.status, JSON.stringify(body)?.slice(0, 300));
      return null;
    }
    return body?.messages?.[0]?.id ?? null;
  } catch (e) {
    console.error("[wa-webhook] support-bot send error", e instanceof Error ? e.message : String(e));
    return null;
  }
}
/** Registra un mensaje del bot en el chat (para que el CRM muestre lo que se
 *  envió) y actualiza el resumen del chat. */ async function recordSupportBotMessage(chatId, content, wamid) {
  await admin.from("chat_messages").insert({
    chat_id: chatId,
    content,
    is_mine: true,
    message_type: "text",
    wa_message_id: wamid
  });
  await admin.from("chats").update({
    last_message: content,
    last_message_at: new Date().toISOString(),
    last_message_is_mine: true
  }).eq("id", chatId);
}
/** Envía los botones de método de pago (pago móvil / transferencia) al cliente
 *  VE y registra el mensaje en el CRM. Reusado por el flujo "adquirir plan" y
 *  por el botón "Pagar o renovar". Devuelve el wamid o null. */ async function sendPaymentMethodButtons(token, pnid, from, chatId, bodyText) {
  const wamid = await sendSupportBotPayload(token, pnid, {
    messaging_product: "whatsapp",
    ...waDestination(from),
    type: "interactive",
    interactive: {
      type: "button",
      body: {
        text: bodyText
      },
      footer: {
        text: "También puedes pagar con tarjeta desde tu panel."
      },
      action: {
        buttons: VE_PAY_BUTTONS
      }
    }
  });
  if (wamid) {
    await recordSupportBotMessage(chatId, `${bodyText}\n\n▫️ Pago móvil\n▫️ Transferencia`, wamid);
  }
  return wamid;
}
/** ¿El asistente de IA del soporte (CAT-221) atiende a este número?
 *  Config en wa_support_ai_settings (mode off / allowlist / on). Ante error,
 *  false: sigue el triaje de siempre. */ async function supportAiEnabled(phone) {
  try {
    const { data } = await admin.from("wa_support_ai_settings").select("mode, allowlist").eq("id", 1).maybeSingle();
    if (!data || data.mode === "off") return false;
    if (data.mode === "allowlist") return (data.allowlist ?? []).map((p)=>digits(p)).includes(digits(phone));
    // mode on: todo va al asistente y ya no sale el menú. Si en la bandeja
    // pausan el agente (inbox_agents.enabled=false), el asistente no responde
    // y el chat queda para el equipo.
    return true;
  } catch  {
    return false;
  }
}
/** Corre DESPUÉS de que processCustomerMessages ingirió el mensaje. Nunca
 *  lanza: un fallo del bot no puede afectar la ingesta del CRM. */ async function handleSupportBot(account, pnid, value) {
  try {
    if (!account.token) return;
    const first = (value.messages ?? [])[0];
    const peer = waIdentity(first ?? {}, value.contacts);
    const from = peer.phone ?? peer.id;
    if (!from) return;
    const chat = await findOrCreateChat(account.tenantId, peer, pnid);
    if (!chat) return;
    // 1a) ¿Eligió un método de pago (flujo VE "adquirir plan")? → datos + monto.
    const btnId = first.interactive?.button_reply?.id ?? "";
    const aiOn = await supportAiEnabled(from);
    if ((btnId === "bot_pm" || btnId === "bot_transf") && !aiOn) {
      const intent = await findPlanIntentInChat(chat.id);
      const rate = await bcvUsdRate();
      const details = vePaymentDetails(btnId, intent, rate);
      const wamid = await sendSupportBotPayload(account.token, pnid, {
        messaging_product: "whatsapp",
        ...waDestination(from),
        type: "text",
        text: {
          body: details
        }
      });
      if (wamid) await recordSupportBotMessage(chat.id, details, wamid);
      const metodo = btnId === "bot_pm" ? "Pago móvil" : "Transferencia";
      await admin.from("chat_messages").insert({
        chat_id: chat.id,
        content: `🤖 Triaje: quiere adquirir ${intent?.plan ? `el plan ${intent.plan}` : "un plan"}` + `${intent?.usd ? ` ($${intent.usd})` : ""} y eligió ${metodo}. Verificar comprobante y activar.`,
        is_mine: true,
        is_internal: true,
        message_type: "text"
      });
      return;
    }
    // 1a') Asistente de IA (CAT-221): si está encendido para este número, él
    //     atiende el resto (cotiza, datos de pago, paso a humano) en vez del
    //     menú de triaje. Responde en background (202 inmediato).
    //     Los botones Pago móvil / Transferencia también van al asistente: él
    //     sabe qué plan ofreció (compra pendiente) y manda los datos.
    if (aiOn) {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/wa-support-agent`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": SERVICE_ROLE_KEY
        },
        body: JSON.stringify({
          chatId: chat.id,
          from,
          wamid: first?.id ?? null,
          profileName: peer.name ?? null,
          button: btnId || null
        })
      }).catch((e)=>{
        console.error("[wa-webhook] wa-support-agent error", e instanceof Error ? e.message : String(e));
        return null;
      });
      if (res && res.ok) return;
      // Si el asistente no está disponible, sigue el triaje de siempre.
      if (res) console.error("[wa-webhook] wa-support-agent", res.status, (await res.text()).slice(0, 200));
    }
    // 1b) Botón "Pagar o renovar": para clientes VE (+58) mostramos los métodos
    //    de pago locales (pago móvil / transferencia), igual que el flujo
    //    "adquirir plan"; al elegir se envían los datos + monto en Bs. Para el
    //    resto, el texto con el pago por tarjeta desde el panel.
    if (btnId === "bot_pagos") {
      if (from.startsWith("58")) {
        await sendPaymentMethodButtons(account.token, pnid, from, chat.id, "Para renovar o adquirir tu plan, ¿cómo prefieres pagar?");
      } else {
        const pagos = SUPPORT_MENU_OPTIONS.find((o)=>o.id === "bot_pagos");
        const wamid = await sendSupportBotPayload(account.token, pnid, {
          messaging_product: "whatsapp",
          ...waDestination(from),
          type: "text",
          text: {
            body: pagos.reply
          }
        });
        if (wamid) await recordSupportBotMessage(chat.id, pagos.reply, wamid);
      }
      await admin.from("chat_messages").insert({
        chat_id: chat.id,
        content: "🤖 Triaje: el cliente eligió «Pagar o renovar».",
        is_mine: true,
        is_internal: true,
        message_type: "text"
      });
      return;
    }
    // 1c) Otros botones del menú → contestar el texto canónico de la opción.
    const option = SUPPORT_MENU_OPTIONS.find((o)=>o.id === btnId);
    if (option) {
      const wamid = await sendSupportBotPayload(account.token, pnid, {
        messaging_product: "whatsapp",
        ...waDestination(from),
        type: "text",
        text: {
          body: option.reply
        }
      });
      if (wamid) await recordSupportBotMessage(chat.id, option.reply, wamid);
      await admin.from("chat_messages").insert({
        chat_id: chat.id,
        content: `🤖 Triaje: el cliente eligió «${option.title}».`,
        is_mine: true,
        is_internal: true,
        message_type: "text"
      });
      return;
    }
    // 2) CTA "quiero adquirir el plan X" de un número venezolano (+58) →
    //    ofrecer métodos de pago locales EN VEZ del menú de triaje. Responde
    //    siempre (sin guard de 24h): es una intención de compra explícita.
    const inboundText = describeMessage(first);
    const intent = from.startsWith("58") ? detectPlanIntent(inboundText) : null;
    if (intent) {
      const body = `¡Excelente elección${intent.plan ? `, el plan *${intent.plan}*` : ""}! 🙌🏻\n\n` + "¿Cómo prefieres pagar?";
      await sendPaymentMethodButtons(account.token, pnid, from, chat.id, body);
      await admin.from("chat_messages").insert({
        chat_id: chat.id,
        content: `🤖 Triaje: cliente VE quiere adquirir ${intent.plan ? `el plan ${intent.plan}` : "un plan"}` + `${intent.usd ? ` ($${intent.usd})` : ""}; se le ofrecieron pago móvil / transferencia.`,
        is_mine: true,
        is_internal: true,
        message_type: "text"
      });
      return;
    }
    // 3) Mensaje común → mandar el menú solo si la conversación NO está
    //    activa: o el negocio no envió nada en las últimas 24h, o lo último
    //    que envió fue el cierre por inactividad (wa-support-close). Tras un
    //    cierre, el menú solo vuelve si el mensaje parece un ARRANQUE (saludo
    //    corto, como pide el propio aviso de cierre: «escribí hola»); una
    //    respuesta contextual ("está bien, avisas") sigue de largo al agente
    //    sin bombardear con el menú de nuevo.
    if (looksLikeAutoReply(inboundText)) {
      console.log("[wa-webhook] support-bot: auto-reply detectada, menú omitido", chat.id);
      return;
    }
    const { data: lastMineRows } = await admin.from("chat_messages").select("content, created_at").eq("chat_id", chat.id).eq("is_mine", true).not("is_internal", "is", true).order("created_at", {
      ascending: false
    }).limit(1);
    const lastMine = (lastMineRows ?? [])[0];
    const sessionClosed = String(lastMine?.content ?? "").startsWith(SUPPORT_CLOSE_PREFIX);
    const recentlyActive = lastMine && new Date(lastMine.created_at).getTime() >= Date.now() - 24 * 3600 * 1000;
    if (recentlyActive && !sessionClosed) return;
    if (recentlyActive && sessionClosed) {
      const t = inboundText.trim().toLowerCase();
      const looksLikeGreeting = t.length <= 25 && /^(hola|holis|buenas|buenos|buen d[ií]a|hey|hi|hello|saludos|epale)\b/.test(t);
      if (!looksLikeGreeting) return;
    }
    // Dedupe atómico: el menú sale a lo sumo 1 vez por chat por día, aun con
    // webhooks simultáneos (los 2 mensajes automáticos del cliente llegan con
    // ms de diferencia y ambos pasaban el guard de 24h antes del INSERT).
    const { error: dedupeErr } = await admin.from("wa_support_menu_sends").insert({
      chat_id: chat.id,
      sent_on: new Date().toISOString().slice(0, 10)
    });
    if (dedupeErr) {
      if (dedupeErr.code !== "23505") console.error("[wa-webhook] menu-dedupe error", dedupeErr.message);
      return;
    }
    const wamid = await sendSupportBotPayload(account.token, pnid, {
      messaging_product: "whatsapp",
      ...waDestination(from),
      type: "interactive",
      interactive: {
        type: "button",
        body: {
          text: SUPPORT_MENU_BODY
        },
        footer: {
          text: SUPPORT_MENU_FOOTER
        },
        action: {
          buttons: SUPPORT_MENU_OPTIONS.map((o)=>({
              type: "reply",
              reply: {
                id: o.id,
                title: o.title
              }
            }))
        }
      }
    });
    if (wamid) {
      const preview = `${SUPPORT_MENU_BODY}\n\n` + SUPPORT_MENU_OPTIONS.map((o)=>`▫️ ${o.title}`).join("\n");
      await recordSupportBotMessage(chat.id, preview, wamid);
    } else {
      // El envío a Meta falló (throttle/timeout): deshacemos el dedupe para que
      // el próximo mensaje del cliente reintente el menú (si no, esa fila
      // bloquearía la respuesta el resto del día → "a veces no llega").
      await admin.from("wa_support_menu_sends").delete().eq("chat_id", chat.id).eq("sent_on", new Date().toISOString().slice(0, 10));
    }
  } catch (e) {
    console.error("[wa-webhook] support-bot fallo", e instanceof Error ? e.message : String(e));
  }
}
/** Resolve the tenant + access token for the WhatsApp phone_number_id hit. The
 *  token is needed to download inbound media from Meta. */ async function accountForPhoneNumberId(phoneNumberId) {
  const { data, error } = await admin.from("whatsapp_accounts").select("tenant_id, access_token").eq("phone_number_id", phoneNumberId).eq("status", "active").maybeSingle();
  if (error) throw new Error("wa account lookup: " + error.code);
  if (!data) return null;
  return {
    tenantId: data.tenant_id,
    token: data.access_token ?? null,
    pnid: phoneNumberId
  };
}
/** Download an inbound media file from Meta (needs the tenant token) and re-host
 *  it in the public `catalogohoy` bucket. Returns the public URL or null. */ async function downloadAndStore(mediaId, token, tenantId, mime) {
  try {
    const metaRes = await fetch(`https://graph.facebook.com/${API_VERSION}/${mediaId}`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!metaRes.ok) return null;
    const meta = await metaRes.json();
    if (!meta?.url) return null;
    const fileRes = await fetch(meta.url, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!fileRes.ok) return null;
    const bytes = new Uint8Array(await fileRes.arrayBuffer());
    const ext = ((mime || meta.mime_type || "application/octet-stream").split("/")[1] ?? "bin").split(";")[0];
    const path = `chat-media/${tenantId}/in-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    return await uploadToS3(path, bytes, mime || meta.mime_type || "application/octet-stream");
  } catch (err) {
    console.error("[wa-webhook] downloadAndStore error", err);
    return null;
  }
}
function identityParams(tenantId, peer, accountKey = null) {
  const params = { p_tenant: tenantId, p_phone: peer.phone, p_uid: peer.id, p_name: peer.name, p_username: peer.username };
  // Varias cuentas por tienda: un chat por número (phone_number_id).
  return accountKey ? { ...params, p_account: accountKey } : params;
}

async function findOrCreateChat(tenantId, peer, accountKey) {
  const { data, error } = await admin.rpc("wa_resolve_chat", identityParams(tenantId, peer, accountKey));
  if (error) throw new Error("wa_resolve_chat: " + error.code);
  return { id: data };
}
/** ¿Ya ingresamos este wamid? Dedupe para echoes/history (Meta reintenta y el
 *  historial puede solapar con mensajes ya recibidos en vivo). */ async function messageExists(waMessageId) {
  const { data } = await admin.from("chat_messages").select("id").eq("wa_message_id", waMessageId).limit(1);
  return (data ?? []).length > 0;
}
/** Refresca last_message/last_message_at del chat con su mensaje más reciente
 *  (tras ingerir historial, que llega desordenado y con timestamps viejos). */ async function refreshChatLastMessage(chatId) {
  const { data } = await admin.from("chat_messages").select("content, created_at, is_mine").eq("chat_id", chatId).not("is_internal", "is", true).order("created_at", {
    ascending: false
  }).limit(1);
  const last = (data ?? [])[0];
  if (!last) return;
  await admin.from("chats").update({
    last_message: last.content,
    last_message_at: last.created_at,
    last_message_is_mine: last.is_mine ?? null
  }).eq("id", chatId);
}
/** COEXISTENCIA — smb_message_echoes: mensajes que el comerciante envió desde
 *  su app de WhatsApp en el teléfono. Se insertan como is_mine=true para que
 *  el CRM muestre la conversación completa. */ async function processEchoes(account, value) {
  const echoes = value.message_echoes ?? [];
  for (const m of echoes){
    const peer = waIdentity(m, value.contacts, true);
    if (!peer.phone && !peer.id) continue;
    const waMessageId = m.id ?? null;
    if (waMessageId && await messageExists(waMessageId)) continue;
    let text = describeMessage(m);
    let messageType = "text";
    let mediaUrl = null;
    const mtype = m.type;
    if (MEDIA_TYPES.includes(mtype) && account.token) {
      const media = m[mtype];
      if (media?.id) {
        const url = await downloadAndStore(media.id, account.token, account.tenantId, media.mime_type ?? "");
        if (url) {
          mediaUrl = url;
          messageType = mtype === "sticker" ? "image" : mtype;
          text = (media.caption ?? "").trim() || describeMessage(m);
        }
      }
    }
    if (!text && !mediaUrl) continue;
    const chat = await findOrCreateChat(account.tenantId, peer, account.pnid);
    if (!chat) continue;
    await admin.from("chat_messages").insert({
      chat_id: chat.id,
      content: text,
      is_mine: true,
      message_type: messageType,
      media_url: mediaUrl,
      wa_message_id: waMessageId
    });
    await admin.from("chats").update({
      last_message: text,
      last_message_at: new Date().toISOString(),
      last_message_is_mine: true
    }).eq("id", chat.id);
  }
}
/** COEXISTENCIA — history: historial de conversaciones sincronizado al conectar
 *  (si el comerciante lo autorizó). Llega en chunks con threads por cliente.
 *  Dirección: el mensaje es del cliente si `from` coincide con el wa_id del
 *  thread; si no, lo envió el negocio. Media histórica: solo placeholder (los
 *  media ids del historial suelen estar vencidos). */ async function processHistory(account, value) {
  const batches = value.history ?? [];
  for (const batch of batches){
    const threads = batch.threads ?? [];
    for (const t of threads){
      const peer = waIdentity({ from: t.context?.wa_id ?? t.id, from_user_id: t.context?.user_id }, [{ ...t.context, profile: { username: t.context?.username } }]);
      if (!peer.phone && !peer.id) continue;
      const chat = await findOrCreateChat(account.tenantId, peer, account.pnid);
      if (!chat) continue;
      let inserted = false;
      const msgs = t.messages ?? [];
      for (const m of msgs){
        const waMessageId = m.id ?? null;
        if (waMessageId && await messageExists(waMessageId)) continue;
        const text = describeMessage(m);
        if (!text) continue;
        const sender = waIdentity(m);
        const isMine = !(peer.id && sender.id === peer.id || peer.phone && sender.phone === peer.phone);
        const ts = m.timestamp ? new Date(Number(m.timestamp) * 1000).toISOString() : null;
        await admin.from("chat_messages").insert({
          chat_id: chat.id,
          content: text,
          is_mine: isMine,
          message_type: "text",
          wa_message_id: waMessageId,
          ...ts ? {
            created_at: ts
          } : {}
        });
        inserted = true;
      }
      if (inserted) await refreshChatLastMessage(chat.id);
    }
  }
}
/** COEXISTENCIA — smb_app_state_sync: contactos de la agenda del comerciante.
 *  Solo se usan para ponerle nombre a chats existentes que no lo tienen (no
 *  creamos chats por contacto: sería ruido). */ async function processStateSync(account, value) {
  const syncs = value.state_sync ?? [];
  for (const s of syncs){
    if (s.type !== "contact") continue;
    const action = s.action ?? "add";
    if (action !== "add") continue;
    const contact = s.contact;
    const phone = contact?.phone_number ?? "";
    const name = (contact?.full_name ?? contact?.first_name ?? "").trim();
    if (!phone || !name) continue;
    const { data: existing } = await admin.from("chats").select("id, customer_phone, customer_name").eq("tenant_id", account.tenantId).eq("channel","whatsapp");
    const match = (existing ?? []).find((c)=>digits(c.customer_phone ?? "") === digits(phone));
    if (match && !String(match.customer_name ?? "").trim()) {
      await admin.from("chats").update({
        customer_name: name
      }).eq("id", match.id);
    }
  }
}
/** Mensajes del CLIENTE (campo `messages`) — flujo original. */ async function processCustomerMessages(account, value) {
  const tenantId = account.tenantId;
  const messages = value.messages ?? [];
  const contacts = value.contacts ?? [];

  for (const m of messages){
    const peer = waIdentity(m, contacts);
    if (!peer.phone && !peer.id) {
      console.warn("[wa-webhook] mensaje sin identificador de remitente");
      continue;
    }
    let text = describeMessage(m);
    let messageType = "text";
    let mediaUrl = null;
    // Media entrante: la descargamos de Meta (con el token del comerciante) y
    // la re-hosteamos en el bucket para poder mostrarla en la burbuja.
    const mtype = m.type;
    if (MEDIA_TYPES.includes(mtype) && account.token) {
      const media = m[mtype];
      if (media?.id) {
        const url = await downloadAndStore(media.id, account.token, tenantId, media.mime_type ?? "");
        if (url) {
          mediaUrl = url;
          messageType = mtype === "sticker" ? "image" : mtype;
          text = (media.caption ?? "").trim() || describeMessage(m);
        }
      }
    }
    if (!text && !mediaUrl) continue;
    const { error } = await admin.rpc("wa_store_inbound", {
      ...identityParams(tenantId, peer, account.pnid), p_wamid: m.id ?? null, p_quote: m.context?.id ?? null,
      p_content: text, p_type: messageType, p_media: mediaUrl
    });
    if (error) throw new Error("wa_store_inbound: " + error.code);
  }
}
/** Acuses de entrega de mensajes ENVIADOS (value.statuses, llega junto al
 *  field `messages`): sent → delivered → read. Solo se sube de nivel (los
 *  eventos pueden llegar desordenados y un `read` nunca vuelve a `delivered`).
 *  `failed` (rank 4) SIEMPRE gana: Meta lo manda de forma asíncrona cuando el
 *  envío se aceptó (200) pero no se pudo entregar (p.ej. ventana de 24h). */ const STATUS_RANK = {
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4
};
/** Traduce el código de error de Meta a un motivo accionable para el
 *  comerciante; si no lo conocemos, usa el texto que manda Meta. */ function friendlyDeliveryError(err) {
  const code = Number(err?.code ?? 0);
  const known = {
    131047: "Pasaron más de 24 horas desde el último mensaje del cliente. Usa una plantilla aprobada para reabrir la conversación.",
    470: "Pasaron más de 24 horas desde el último mensaje del cliente. Usa una plantilla aprobada para reabrir la conversación.",
    131026: "El mensaje no se pudo entregar. El número puede no tener WhatsApp o no poder recibir mensajes en este momento.",
    131031: "La cuenta de WhatsApp Business fue bloqueada o restringida por Meta. Revisa el estado de tu cuenta en WhatsApp Manager (business.facebook.com); hasta resolverlo no se pueden enviar mensajes.",
    131051: "Este tipo de mensaje no está soportado.",
    131049: "WhatsApp limitó este mensaje para cuidar la experiencia del cliente. Intenta más tarde.",
    131048: "WhatsApp limitó el envío por posible spam. Espera un poco antes de volver a intentar.",
    131056: "Se enviaron demasiados mensajes al mismo número en poco tiempo. Espera unos minutos y vuelve a intentar.",
    131045: "El número de WhatsApp no está registrado correctamente. Reconecta tu número en la configuración del canal.",
    130472: "El cliente forma parte de un experimento de Meta y no puede recibir este mensaje ahora."
  };
  if (known[code]) return known[code];
  const details = err?.error_data?.details;
  const title = err?.title || err?.message || "";
  const extra = details || title;
  // Código no catalogado: mensaje claro en español + el detalle técnico de Meta
  // entre paréntesis (código/título) para que soporte lo pueda diagnosticar.
  return code
    ? `No se pudo entregar el mensaje. (Meta ${code}${extra ? `: ${extra}` : ""})`
    : (extra || "No se pudo entregar el mensaje.");
}
async function processStatuses(value) {
  const statuses = value.statuses ?? [];
  for (const s of statuses){
    const wamid = s.id ?? "";
    const status = s.status ?? "";
    if (!wamid || !STATUS_RANK[status]) continue;
    const { data: row } = await admin.from("chat_messages").select("id, delivery_status").eq("wa_message_id", wamid).maybeSingle();
    if (!row) continue;
    if ((STATUS_RANK[row.delivery_status] ?? 0) >= STATUS_RANK[status]) {
      continue;
    }
    const update = {
      delivery_status: status
    };
    if (status === "failed") {
      const errors = s.errors ?? [];
      update.delivery_error = friendlyDeliveryError(errors[0]);
    }
    await admin.from("chat_messages").update(update).eq("id", row.id);
  }
}
/** Acuses de las notificaciones de la plataforma (send-whatsapp-notification):
 *  se guardan en whatsapp_notification_logs por message_id para que el panel
 *  interno muestre si de verdad llegaron (entregada / leída / no entregada).
 *  Misma regla de rango que el CRM; `played` (audio/video) cuenta como leído. */ async function processNotificationStatuses(statuses) {
  for (const s of statuses){
    const wamid = s.id ?? "";
    const status = s.status === "played" ? "read" : s.status ?? "";
    if (!wamid || !STATUS_RANK[status]) continue;
    const { data: row } = await admin.from("whatsapp_notification_logs").select("id, delivery_status").eq("message_id", wamid).maybeSingle();
    if (!row) continue;
    if ((STATUS_RANK[row.delivery_status] ?? 0) >= STATUS_RANK[status]) continue;
    const update = {
      delivery_status: status,
      delivery_updated_at: new Date().toISOString()
    };
    if (status === "failed") update.delivery_error = friendlyDeliveryError((s.errors ?? [])[0]);
    const { error } = await admin.from("whatsapp_notification_logs").update(update).eq("id", row.id);
    if (error) console.error("[wa-webhook] notif status update", error.message);
  }
}
async function logNotifyInboundRaw(pnid, value) {
  try {
    const rows = (value.messages ?? []).map((m)=>({
      phone_number_id: pnid,
      wamid: m.id ?? null,
      sender: m.from ?? m.from_user_id ?? null,
      message_type: m.type ?? null,
      payload: { message: m, contacts: value.contacts ?? [] }
    }));
    for (const r of rows) console.log("[wa-webhook] avisos inbound", JSON.stringify(r));
    if (rows.length) {
      const { error } = await admin.from("wa_notify_inbound_raw").upsert(rows, { onConflict: "wamid", ignoreDuplicates: true });
      if (error) console.error("[wa-webhook] avisos raw log", error.message);
    }
  } catch (e) {
    console.error("[wa-webhook] avisos raw log", e instanceof Error ? e.message : String(e));
  }
}
async function handleIncoming(body) {
  // Meta payload: entry[].changes[].{ field, value }. El field decide el flujo:
  // messages (cliente) · smb_message_echoes / history / smb_app_state_sync
  // (coexistencia). Todos rutean por metadata.phone_number_id → tenant.
  const entries = body?.entry ?? [];
  for (const entry of entries){
    const changes = entry?.changes ?? [];
    for (const change of changes){
      const field = change?.field ?? "messages";
      const value = change?.value;
      if (!value) continue;
      const phoneNumberId = value.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      const account = await accountForPhoneNumberId(phoneNumberId);
      if (!account) {
        // Números sin fila en whatsapp_accounts (p.ej. el emisor de
        // notificaciones de la plataforma): loguear los statuses para poder
        // diagnosticar entregas fallidas (el failed llega solo por acá).
        const orphanStatuses = value.statuses ?? [];
        for (const s of orphanStatuses){
          console.log("[wa-webhook] status no-CRM", JSON.stringify({
            phone_number_id: phoneNumberId,
            wamid: s.id,
            status: s.status,
            recipient: s.recipient_id,
            errors: s.errors ?? null
          }));
        }
        await processNotificationStatuses(orphanStatuses);
        // Mensajes ENTRANTES al número de avisos de la plataforma → bandeja
        // de soporte + auto-respuesta (antes se botaban en silencio).
        const notifyPnid = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")?.trim();
        const inbound = value.messages ?? [];
        if (notifyPnid && phoneNumberId === notifyPnid && inbound.length > 0) {
          // Copia cruda de TODO lo que entra al número de avisos (códigos de
          // verificación, plantillas, botones…): si la bandeja no lo sabe
          // mostrar, el contenido igual queda guardado y en los logs.
          await logNotifyInboundRaw(phoneNumberId, value);
          const notifyToken = Deno.env.get("WHATSAPP_TOKEN")?.trim() ?? null;
          // Botón de baja de la cobranza automática: antes que nada.
          const isStopButton = String(inbound[0]?.button?.payload ?? "").startsWith(STOP_CR_PREFIX);
          if (isStopButton && await handleCreditReminderReply(value, notifyToken, phoneNumberId)) continue;
          if (await routeToStoreBot(value)) continue;
          // Cliente final de una tienda que recibió un recordatorio automático.
          if (await handleCreditReminderReply(value, notifyToken, phoneNumberId)) continue;
          await handleNotifyNumberInbound(value, Deno.env.get("WHATSAPP_TOKEN")?.trim() ?? null, phoneNumberId);
        }
        continue;
      }
      switch(field){
        case "messages":
          await processCustomerMessages(account, value);
          // Bot de triaje: solo el número de soporte de la plataforma.
          if (SUPPORT_BOT_ENABLED && phoneNumberId === SUPPORT_BOT_PNID && (value.messages ?? []).length > 0) {
            await handleSupportBot(account, phoneNumberId, value);
          }
          await processStatuses(value);
          break;
        case "smb_message_echoes":
          await processEchoes(account, value);
          break;
        case "history":
          await processHistory(account, value);
          break;
        case "smb_app_state_sync":
          await processStateSync(account, value);
          break;
        default:
          break;
      }
    }
  }
}
Deno.serve(async (req)=>{
  const url = new URL(req.url);
  // 1) Verification handshake (GET).
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token === VERIFY_TOKEN && challenge) {
      return new Response(challenge, {
        status: 200
      });
    }
    return new Response("Forbidden", {
      status: 403
    });
  }
  // 2) Incoming messages (POST). Acknowledge only after successful ingestion.
  if (req.method === "POST") {
    const raw = await req.text();
    const valid = await isValidSignature(raw, req.headers.get("x-hub-signature-256"));
    if (!valid) {
      console.error("[wa-webhook] invalid signature");
      return new Response("Forbidden", {
        status: 403
      });
    }
    try {
      await handleIncoming(JSON.parse(raw));
    } catch (err) {
      console.error("[wa-webhook] error", err);
      return new Response("Temporary ingestion failure", { status: 503 });
    }
    return new Response("EVENT_RECEIVED", {
      status: 200
    });
  }
  return new Response("Method Not Allowed", {
    status: 405
  });
});
