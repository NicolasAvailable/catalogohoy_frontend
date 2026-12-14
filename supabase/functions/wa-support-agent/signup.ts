// =============================================================================
// Crear la cuenta de un lead desde el chat (herramienta `create_account` de Otto).
//
// Pedido de Nicolas (2026-12-14): los anuncios de Meta mandan leads directo al
// WhatsApp (Nicolás Ventas / Customer Success y Soporte). Otto los asesora y, si
// quieren, les crea la cuenta ahí mismo con su correo y el nombre de la tienda.
//
// La contraseña NUNCA pasa por el chat:
//   1. auth.admin.createUser (sin contraseña) + `handle_new_user` (el hook del
//      registro web, que con la API admin no corre solo): crea el usuario, el
//      catálogo y deja su WhatsApp como número de avisos de órdenes.
//   2. auth.admin.generateLink({ type: "recovery" }) → token_hash. Otto manda
//      auth.catalogohoy.com/reset-password?th=<token_hash>&nueva=1: el lead crea
//      su contraseña y entra al wizard de onboarding (ahí se ofrece la prueba
//      gratis). El token se canjea recién al confirmar en esa página, así que la
//      vista previa del link o un antivirus no lo gastan. Es de un solo uso.
//   3. Si el correo ya tiene cuenta, no se crea nada ni se manda acceso por el
//      chat (salvo que esa cuenta la haya creado Otto desde este mismo chat o
//      número y todavía no entró: ahí se reenvía el link).
//
// Origen (para medir campañas): tenants.signup_source / signup_campaign y la
// tabla whatsapp_signups (ver migración 20261214190000_whatsapp_signups.sql).
// =============================================================================
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/** Campañas que mandan leads al chat con un mensaje prellenado (link wa.me). */
export const CAMPAIGNS: { key: string; match: RegExp }[] = [
  // "WhatsApp Venezuela · Siempre activa" (2026-12-14): wa.me al +58 414 489 3123.
  { key: "meta_wa_ve_siempre_activa", match: /quiero saber c[oó]mo funciona catalogo\s?hoy/i },
];

const PNID_SOURCE: Record<string, string> = {
  [Deno.env.get("WA_SUPPORT_BOT_PNID") ?? "1011157635415699"]: "whatsapp_soporte",
  [Deno.env.get("CS_WA_PNID") ?? "1543800455484147"]: "whatsapp_ventas",
};
const AUTH_URL = Deno.env.get("WA_SIGNUP_AUTH_URL") ?? "https://auth.catalogohoy.com";
const MAX_ACCOUNTS_PER_PHONE = 3; // en 30 días
const MAX_LINKS = 5; // reenvíos del link por cuenta

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Código de país (ISO2) y nombre, por el prefijo del teléfono. */
const PHONE_COUNTRY: [string, string, string][] = [
  ["58", "VE", "Venezuela"], ["593", "EC", "Ecuador"], ["57", "CO", "Colombia"], ["52", "MX", "México"],
  ["51", "PE", "Perú"], ["56", "CL", "Chile"], ["54", "AR", "Argentina"], ["34", "ES", "España"],
  ["507", "PA", "Panamá"], ["506", "CR", "Costa Rica"], ["502", "GT", "Guatemala"], ["503", "SV", "El Salvador"],
  ["504", "HN", "Honduras"], ["505", "NI", "Nicaragua"], ["591", "BO", "Bolivia"], ["595", "PY", "Paraguay"],
  ["598", "UY", "Uruguay"], ["55", "BR", "Brasil"], ["1809", "DO", "República Dominicana"],
  ["1829", "DO", "República Dominicana"], ["1849", "DO", "República Dominicana"], ["1", "US", "Estados Unidos"],
];
const ISO_NAME: Record<string, string> = Object.fromEntries(PHONE_COUNTRY.map(([, iso, name]) => [iso, name]));
export function countryForPhone(phone: string): { code: string; name: string } | null {
  const hit = [...PHONE_COUNTRY].sort((a, b) => b[0].length - a[0].length).find(([p]) => phone.startsWith(p));
  return hit ? { code: hit[1], name: hit[2] } : null;
}

export type SignupInput = {
  email: string;
  store_name: string;
  owner_name?: string;
  /** ISO2, solo si no escribe por WhatsApp (IG / TikTok) y ya dijo su país. */
  pais?: string;
};
export type SignupCtx = {
  phone: string;
  chatId: number | null;
  channel: string;
  simulate: boolean;
  /** Solo simulación con secreto de prueba: crea la cuenta de verdad (e2e). */
  allowCreate?: boolean;
  /** Solo simulación: base del link (ej. http://localhost:5200 para probar la página). */
  authUrl?: string;
  profileName?: string | null;
  /** Solo simulación: origen del chat (phone_number_id y primeros mensajes del cliente). */
  simOrigin?: { accountId: string | null; texts: string[] };
};
export type SignupResult =
  | { ok: true; created: boolean; resent?: boolean; email: string; store: string; link: string; slug?: string; tenant_id?: number; source: string; campaign: string | null; message: string }
  | { ok: false; reason: string; nota: string };

const linkFor = (ctx: SignupCtx, hashed: string) =>
  `${ctx.simulate && ctx.authUrl ? ctx.authUrl : AUTH_URL}/reset-password?th=${encodeURIComponent(hashed)}&nueva=1`;

export function linkMessage(store: string, email: string, link: string, resent = false): string {
  // Sin tú ni usted: Otto le habla a cada cliente como lo configuró el equipo.
  return (resent
    ? `Link nuevo para crear la contraseña de *${store}*:`
    : `Listo, el catálogo *${store}* ya está creado.\n\nLink para crear la contraseña y entrar:`) +
    `\n${link}\n\nCorreo para entrar: ${email}\nEl link es personal y sirve una sola vez, no lo compartas.` +
    (resent ? "" : " También se puede entrar con Google usando ese mismo correo.");
}

/** Origen del chat: número / canal + campaña por el primer mensaje del lead. */
async function chatOrigin(admin: SupabaseClient, ctx: SignupCtx) {
  if (ctx.simulate && ctx.simOrigin) {
    const { accountId, texts } = ctx.simOrigin;
    return {
      source: ctx.channel === "whatsapp" ? PNID_SOURCE[accountId ?? ""] ?? "whatsapp" : ctx.channel,
      campaign: CAMPAIGNS.find((c) => texts.some((t) => c.match.test(t)))?.key ?? null,
      firstMessage: texts[0]?.slice(0, 300) ?? null, accountId, name: null as string | null,
    };
  }
  if (!ctx.chatId) return { source: ctx.channel === "whatsapp" ? "whatsapp" : ctx.channel, campaign: null as string | null, firstMessage: null as string | null, accountId: null as string | null, name: null as string | null };
  const [{ data: chat }, { data: first }] = await Promise.all([
    admin.from("chats").select("channel, channel_account_id, customer_name").eq("id", ctx.chatId).maybeSingle(),
    admin.from("chat_messages").select("content").eq("chat_id", ctx.chatId).eq("is_mine", false)
      .not("is_internal", "is", true).order("created_at", { ascending: true }).limit(3),
  ]);
  const channel = chat?.channel ?? ctx.channel;
  const accountId = chat?.channel_account_id ?? null;
  const source = channel === "whatsapp" ? PNID_SOURCE[accountId ?? ""] ?? "whatsapp" : channel;
  const texts = (first ?? []).map((m) => String(m.content ?? ""));
  const campaign = CAMPAIGNS.find((c) => texts.some((t) => c.match.test(t)))?.key ?? null;
  return { source, campaign, firstMessage: texts[0]?.slice(0, 300) ?? null, accountId, name: (chat?.customer_name as string | null) ?? null };
}

async function newLink(admin: SupabaseClient, email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  if (error) {
    console.error("[wa-support-agent] generateLink", error.message);
    return null;
  }
  return data?.properties?.hashed_token ?? null;
}

export async function createAccountFromChat(admin: SupabaseClient, a: SignupInput, ctx: SignupCtx): Promise<SignupResult> {
  const email = String(a.email ?? "").trim().toLowerCase();
  const store = String(a.store_name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!EMAIL_RE.test(email)) return { ok: false, reason: "correo_invalido", nota: "El correo no parece válido. Pídeselo de nuevo, con cuidado de que esté bien escrito." };
  if (/@privaterelay\.appleid\.com$/.test(email)) return { ok: false, reason: "correo_invalido", nota: "Ese correo de Apple no recibe nuestros correos. Pídele otro correo." };
  if (store.length < 2) return { ok: false, reason: "falta_tienda", nota: "Falta el nombre de la tienda. Pregúntaselo." };
  const origin = await chatOrigin(admin, ctx);
  const owner = String(a.owner_name || ctx.profileName || origin.name || "").trim().slice(0, 80) || email.split("@")[0];
  const country = ctx.phone ? countryForPhone(ctx.phone)
    : a.pais && ISO_NAME[String(a.pais).toUpperCase()] ? { code: String(a.pais).toUpperCase(), name: ISO_NAME[String(a.pais).toUpperCase()] } : null;

  // ¿El correo ya tiene cuenta?
  const { data: existing } = await admin.from("users").select("id, auth_user_id").ilike("email", email.replace(/[%_\\]/g, "\\$&")).limit(1);
  if (existing?.length) {
    // Solo se reenvía acceso si la cuenta la creó Otto desde este chat/número y nunca entró.
    const { data: mine } = await admin.from("whatsapp_signups").select("id, store_name, links_sent, activated_at, chat_id, phone")
      .ilike("email", email.replace(/[%_\\]/g, "\\$&")).maybeSingle();
    const sameChat = !!mine && ((ctx.chatId && mine.chat_id === ctx.chatId) || (!!ctx.phone && mine.phone === ctx.phone));
    if (!mine || !sameChat || mine.activated_at) {
      return {
        ok: false, reason: "ya_existe",
        nota: "Ese correo ya tiene una cuenta en CatalogoHoy. No crees otra ni mandes links de acceso: dile que entre en https://auth.catalogohoy.com/login con ese correo (o con Google), y si no recuerda la contraseña, que toque «¿Olvidaste tu contraseña?» y le llega un correo para cambiarla.",
      };
    }
    if (mine.links_sent >= MAX_LINKS) return { ok: false, reason: "limite_links", nota: "Ya se le mandaron varios links. Pásalo a una persona (handoff_to_human, motivo problema_tecnico)." };
    const hashed = ctx.simulate && !ctx.allowCreate ? "SIMULADO" : await newLink(admin, email);
    if (!hashed) return { ok: false, reason: "error", nota: "No se pudo generar el link. Pásalo a una persona (problema_tecnico)." };
    if (!ctx.simulate || ctx.allowCreate) {
      await admin.from("whatsapp_signups").update({ links_sent: mine.links_sent + 1, last_link_at: new Date().toISOString() }).eq("id", mine.id);
    }
    const link = linkFor(ctx, hashed);
    return { ok: true, created: false, resent: true, email, store: mine.store_name, link, source: origin.source, campaign: origin.campaign, message: linkMessage(mine.store_name, email, link, true) };
  }

  // Límite por número / chat (evita abuso).
  if (ctx.phone || ctx.chatId) {
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    let q = admin.from("whatsapp_signups").select("id", { count: "exact", head: true }).gte("created_at", since);
    q = ctx.phone ? q.eq("phone", ctx.phone) : q.eq("chat_id", ctx.chatId!);
    const { count } = await q;
    if ((count ?? 0) >= MAX_ACCOUNTS_PER_PHONE) {
      return { ok: false, reason: "limite", nota: "Desde este número ya se crearon varias cuentas. No crees otra: pásalo a una persona (handoff_to_human, motivo otro)." };
    }
  }

  if (ctx.simulate && !ctx.allowCreate) {
    const link = linkFor(ctx, "SIMULADO");
    return { ok: true, created: true, email, store, link, source: origin.source, campaign: origin.campaign, message: linkMessage(store, email, link) };
  }

  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: {
      name: owner,
      display_name: owner,
      phone: "",
      store_name: store,
      store_country_code: country?.code ?? null,
      store_country: country?.name ?? null,
      store_whatsapp: ctx.phone ? `+${ctx.phone}` : null,
      signup_source: origin.source,
      ...(origin.campaign ? { signup_campaign: origin.campaign } : {}),
    },
    app_metadata: { signup_source: origin.source, ...(origin.campaign ? { signup_campaign: origin.campaign } : {}) },
  });
  if (error || !created?.user) {
    const msg = error?.message ?? "";
    if (/already|registered|exists/i.test(msg)) {
      return { ok: false, reason: "ya_existe", nota: "Ese correo ya tiene una cuenta. Dile que entre en https://auth.catalogohoy.com/login con ese correo o con Google, o que use «¿Olvidaste tu contraseña?». No mandes links de acceso." };
    }
    console.error("[wa-support-agent] createUser", msg);
    return { ok: false, reason: "error", nota: "No se pudo crear la cuenta ahora. Dile que lo intentas de nuevo en un momento o que puede registrarse en https://auth.catalogohoy.com/signup; si insiste, pásalo a una persona (problema_tecnico)." };
  }
  const authId = created.user.id;

  // El hook handle_new_user (before-user-created) solo corre en los registros
  // públicos, no en auth.admin.createUser: se llama a mano con el mismo evento,
  // así usuario + catálogo + WhatsApp de avisos quedan igual que en la web.
  let { data: u } = await admin.from("users").select("id").eq("auth_user_id", authId).maybeSingle();
  if (!u) {
    const { error: hookErr } = await admin.rpc("handle_new_user", {
      event: { user: { id: authId, email, user_metadata: created.user.user_metadata } },
    });
    if (hookErr) console.error("[wa-support-agent] handle_new_user", hookErr.message);
    ({ data: u } = await admin.from("users").select("id").eq("auth_user_id", authId).maybeSingle());
  }
  const { data: link } = u
    ? await admin.from("users_tenants").select("tenant_id, tenants(id, slug)").eq("user_id", u.id).eq("role", "owner").limit(1).maybeSingle()
    : { data: null };
  const tenant = (link as { tenants?: { id: number; slug: string } } | null)?.tenants ?? null;
  if (!tenant) {
    console.error("[wa-support-agent] create_account sin catálogo", authId);
    await admin.auth.admin.deleteUser(authId).catch(() => {});
    return { ok: false, reason: "error", nota: "No se pudo crear el catálogo. Pásalo a una persona (problema_tecnico)." };
  }
  await admin.from("tenants").update({ signup_source: origin.source, signup_campaign: origin.campaign }).eq("id", tenant.id);

  const hashed = await newLink(admin, email);
  await admin.from("whatsapp_signups").insert({
    chat_id: ctx.chatId, phone: ctx.phone || null, channel: ctx.channel, channel_account_id: origin.accountId,
    source: origin.source, campaign: origin.campaign, first_message: origin.firstMessage,
    email, store_name: store, auth_user_id: authId, tenant_id: tenant.id, links_sent: hashed ? 1 : 0,
  });
  if (!hashed) return { ok: false, reason: "error", nota: "La cuenta se creó pero no se pudo generar el link. Pásalo a una persona (problema_tecnico) para que le manden el acceso." };
  const url = linkFor(ctx, hashed);
  return {
    ok: true, created: true, email, store, link: url, slug: tenant.slug, tenant_id: tenant.id,
    source: origin.source, campaign: origin.campaign, message: linkMessage(store, email, url),
  };
}
