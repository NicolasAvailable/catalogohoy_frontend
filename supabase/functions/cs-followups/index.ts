import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// =============================================================================
// cs-followups (CAT-214) — seguimiento de Customer Success por WhatsApp desde
// el número personal de Nicolás Soto (+58 414-4893123, tenant 6, coexistencia; WABA "Nicolas" 1150185004543277 en el portafolio CatalogoHoy Support, reconectado 2026-12-09).
//
// Pasos (uno por lead, idempotente en customer_success_sends
// `cs_wa_<step>:<tenantId>`):
//   welcome_advisor     10 min después de terminar el onboarding (≤48 h)
//   onboarding_pending  30 min después del registro sin terminar el onboarding (≤24 h)
//   first_product       24 h después del onboarding sin productos (≤7 días)
//
// Pasos activos: env CS_ENABLED_STEPS (coma). Por defecto SOLO welcome_advisor
// (pedido de Nicolas 2026-12-10: Meta pasó todas a MARKETING; por ahora solo
// se envía la bienvenida del asesor).
//
// Plantilla: cada paso tiene nombres en orden de preferencia (v4 sin emojis,
// luego v3) y se usa la primera APROBADA en Meta (pedido de Nicolas
// 2026-12-10: arrancar con la aprobada más parecida y pasar a la nueva apenas
// la aprueben).
//
// Reglas: solo de 6 a.m. a 9 p.m. hora de Venezuela; si el lead ya escribió
// al número no le mandamos más automáticos; máx. 1 aviso por teléfono cada
// 20 h (la bienvenida responde a una acción del lead y no cuenta). El mensaje
// queda en la bandeja de soporte (tenant 6). Si el lead responde, contesta Otto
// por este mismo número (inbox-agent), salvo que una persona ya esté atendiendo.
//
// Auth: x-webhook-secret = Vault `customer_success_webhook_secret`.
// Body:
//   { action: "template_setup" | "template_status" }
//   { action: "test", step, phone, name?, catalog? }  → solo a CS_TEST_PHONES
//   { dryRun: true, onlyTenantId?, limit? }            → lista sin enviar
//   { live: true, limit? }                             → envío real (cron)
//   { backlog: true, since?, dryRun|live, limit? }     → envío único a registros
//                                                        incompletos desde `since`
//   { winback: true, dryRun|live, limit?, onlyTenantIds? } → plantilla cs_winback_invitar_v1 a
//                                                        catálogos con el plan pagado vencido (RPC
//                                                        cs_winback_candidates, tab "Vencidos"); una vez
//                                                        por tienda/teléfono. Pedido de Nicolas 2026-12-15.
//   { action: "test", step: "winback", phone }          → prueba de la de vencidos
//   { welcomeBacklog: true, from?, to?, dryRun|live, limit? } → envío único de la bienvenida a
//                                                        (con from/to: registros de ese rango, RPC
//                                                        cs_welcome_range_candidates; si no,
//                                                        los últimos `limit` registros que
//                                                        terminaron el onboarding, ≤8 días)
// =============================================================================

const CS_TENANT_ID = 6;
const CS_PNID = Deno.env.get("CS_WA_PNID") ?? "1543800455484147";
const WA_API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const GRAPH = `https://graph.facebook.com/${WA_API_VERSION}`;
// Números propios para pruebas (dígitos). Nunca clientes reales.
const TEST_PHONES = new Set(
  (Deno.env.get("CS_TEST_PHONES") ?? "584124807708,584220240947")
    .split(",").map((s) => s.replace(/\D/g, "")).filter(Boolean),
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

type Step = "welcome_advisor" | "onboarding_pending" | "first_product";

const ENABLED_STEPS = new Set(
  (Deno.env.get("CS_ENABLED_STEPS") ?? "welcome_advisor").split(",").map((s) => s.trim()).filter(Boolean),
);
// Catálogo incompleto a los 30 min: activo siempre (pedido de Nicolas 2026-12-30),
// ahora que Otto puede terminar el catálogo por WhatsApp. Se apaga con CS_ONBOARDING_OFF=1.
if (Deno.env.get("CS_ONBOARDING_OFF") !== "1") ENABLED_STEPS.add("onboarding_pending");

// --- Plantillas ----------------------------------------------------------------
type Tpl = {
  name: string;
  /** Versiones ya aprobadas a usar mientras `name` está en revisión. */
  fallbacks?: string[];
  category: "UTILITY" | "MARKETING";
  body: string;
  example: string[];
  buttons: string[]; // quick replies
  footer?: string;
  urlButton?: { text: string; url: string }; // URL fija (sin variables)
};
// Tono de Nicolás: cercano e informal (sin ¡ ¿ de apertura), "uno más, no un
// robot", con un salto de línea entre cada idea y sin emojis (pedido de Nicolas
// 2026-12-10: "se ve poco profesional"). v1–v3 quedaron sin usar.
const TEMPLATES: Record<Step, Tpl> = {
  // v5 (pedido de Nicolas 2026-12-30): sin ofrecer la llamada ni el botón
  // "Agendar una llamada"; Otto igual puede agendar si el cliente lo pide.
  welcome_advisor: {
    name: "cs_asesor_bienvenida_v5",
    fallbacks: ["cs_asesor_bienvenida_v4", "cs_asesor_bienvenida_v3"],
    category: "MARKETING",
    body:
      "Hola, {{1}}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n" +
      "Vi que ya terminaste de configurar *{{2}}*, felicidades!\n\n" +
      "Cualquier duda que tengas, o si quieres que te ayude a cargar tus productos, escríbeme por aquí que yo te ayudo.",
    example: ["María", "Tienda María"],
    buttons: ["Cargar mis productos", "Tengo una duda"],
  },
  // Meta clasificó como MARKETING todas las versiones de este aviso, incluso
  // la redactada como estado de cuenta: se pide MARKETING directamente.
  // v1 "catálogo incompleto" (pedido de Nicolas 2026-12-30): a la media hora,
  // ofrece terminar el catálogo por WhatsApp; Otto tiene herramientas para
  // cargar productos y cerrar el onboarding (wa-support-agent, catalog_*).
  onboarding_pending: {
    name: "cs_catalogo_incompleto_v1",
    fallbacks: ["cs_registro_incompleto_v4", "cs_registro_incompleto_v3"],
    category: "MARKETING",
    body:
      "Hola, {{1}}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n" +
      "Vi que todavía no terminaste tu catálogo. Si quieres, te ayudo a terminarlo por aquí mismo.\n\n" +
      "Mándame tus productos con sus precios, unas fotos o tu catálogo en PDF, y te lo dejamos listo.",
    example: ["María"],
    urlButton: { text: "Terminarlo yo", url: "https://auth.catalogohoy.com" },
    buttons: ["Sí, ayúdame"],
  },
  first_product: {
    name: "cs_primer_producto_v4",
    fallbacks: ["cs_primer_producto_v3"],
    category: "MARKETING",
    body:
      "Hola, {{1}}! Por aquí Nicolás de CatalogoHoy otra vez.\n\n" +
      "Vi que *{{2}}* todavía no tiene productos.\n\n" +
      "Te ayudo a cargarlos? Mándame tu lista en Excel o PDF, o unas fotos, y te explico cómo subirlos en un momento.",
    example: ["María", "Tienda María"],
    buttons: ["Sí, ayúdame", "Lo hago yo"],
  },
};

// Cuerpos de las versiones anteriores (para dejar en la bandeja el texto real).
const REGISTRO_INCOMPLETO_V4 =
  "Hola, {{1}}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n" +
  "Vi que empezaste a crear tu catálogo pero no lo terminaste de configurar.\n\n" +
  "Todo bien? Si te trabaste en algo o la app te dio algún problema, cuéntame por aquí y lo resolvemos juntos.";
const BIENVENIDA_V4 =
  "Hola, {{1}}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n" +
  "Vi que ya terminaste de configurar *{{2}}*, felicidades!\n\n" +
  "Cualquier duda que tengas, escríbeme por aquí que yo te ayudo.\n\n" +
  "Y si quieres, agendamos una llamadita y te muestro todo lo que puedes hacer con tu catálogo.";
const FALLBACK_BODIES: Record<string, string> = {
  cs_asesor_bienvenida_v4: BIENVENIDA_V4,
  cs_asesor_bienvenida_v3: BIENVENIDA_V4.replace("tu asesor.\n", "tu asesor 🙌\n"),
  cs_registro_incompleto_v4: REGISTRO_INCOMPLETO_V4,
  cs_registro_incompleto_v3: REGISTRO_INCOMPLETO_V4.replace("tu asesor.\n", "tu asesor 🙌\n"),
  cs_primer_producto_v3: TEMPLATES.first_product.body.replace("otra vez.\n", "otra vez 👋\n"),
};

// Clientes con el plan pagado vencido (tab "Vencidos" de Catálogos activos).
// Mismo texto que "Invitar a volver" del botón Escribir, firmado como Customer Success.
const WINBACK: Tpl = {
  name: "cs_winback_invitar_v1",
  category: "MARKETING",
  body:
    "Hola, {{1}}! Soy Nicolás, de Customer Success de CatalogoHoy.\n\n" +
    "Vi que el plan de *{{2}}* terminó y quería escribirte para invitarte a seguir usando la plataforma.\n\n" +
    "Si te quedó alguna duda o hay algo en lo que te pueda ayudar para reactivarlo, cuéntame por aquí.",
  example: ["María", "Tienda María"],
  buttons: ["Quiero reactivarlo", "Tengo una duda"],
};
// Bienvenida para números de Venezuela (+58): igual, y cierra recordando el pago
// en bolívares (pedido de Nicolas 2026-12-30). Si no está aprobada, va la normal.
const WELCOME_VE: Tpl = {
  ...TEMPLATES.welcome_advisor,
  name: "cs_asesor_bienvenida_ve_v2", // v1 ofrecía la llamada
  fallbacks: undefined,
  body: TEMPLATES.welcome_advisor.body +
    "\n\nY recuerda que puedes pagar tu plan en bolívares, con pago móvil o transferencia, a la tasa BCV del día.",
};
FALLBACK_BODIES[WELCOME_VE.name] = WELCOME_VE.body;
const ALL_TEMPLATES: Tpl[] = [...Object.values(TEMPLATES), WELCOME_VE, WINBACK];

/** Plantilla para este teléfono: la de Venezuela si aplica y está aprobada. */
function templateFor(step: Step, phone: string, picked: Picked, approved: Set<string>): string | null {
  if (step === "welcome_advisor" && phone.startsWith("58") && approved.has(WELCOME_VE.name)) return WELCOME_VE.name;
  return picked[step];
}
/** Plantillas nuevas cuyo texto no reconoce CS_TEMPLATE_RE de inbox-agent: se
 *  registran como enviadas por el agente para que Otto conteste. */
const LOG_AS_AGENT = new Set([WELCOME_VE.name, TEMPLATES.onboarding_pending.name]);
const renderWinback = (vars: string[]) => WINBACK.body.replace(/\{\{(\d+)\}\}/g, (_, n) => vars[Number(n) - 1] ?? "");

/** Nombre de plantilla a usar por paso: la preferida si está aprobada, si no la
 *  primera versión anterior aprobada; null si ninguna lo está. */
type Picked = Record<Step, string | null>;
function pickTemplates(approved: Set<string>): Picked {
  const out = {} as Picked;
  for (const [step, t] of Object.entries(TEMPLATES) as [Step, Tpl][]) {
    out[step] = [t.name, ...(t.fallbacks ?? [])].find((n) => approved.has(n)) ?? null;
  }
  return out;
}

function render(step: Step, vars: string[], name?: string | null): string {
  const body = (name && FALLBACK_BODIES[name]) || TEMPLATES[step].body;
  return body.replace(/\{\{(\d+)\}\}/g, (_, n) => vars[Number(n) - 1] ?? "");
}

// --- Candidatos ------------------------------------------------------------------
type Cand = {
  tenant_id: number;
  slug: string;
  catalog_name: string | null;
  owner_name: string | null;
  phone: string;
  created_at: string;
  onboarding_step: number | null;
  onboarding_completed_at: string | null;
  has_product: boolean;
  lead_replied: boolean;
  we_contacted?: boolean;
};

const H = 3600_000;
function resolveStep(c: Cand, now: number): Step | null {
  const created = Date.parse(c.created_at);
  if (c.onboarding_step != null) {
    const age = now - created;
    return ENABLED_STEPS.has("onboarding_pending") && age >= 30 * 60_000 && age <= 24 * H ? "onboarding_pending" : null;
  }
  if (!c.onboarding_completed_at) return null; // tiendas anteriores a este cambio
  const since = now - Date.parse(c.onboarding_completed_at);
  if (ENABLED_STEPS.has("first_product") && !c.has_product && since >= 24 * H && since <= 7 * 24 * H) return "first_product";
  if (ENABLED_STEPS.has("welcome_advisor") && since >= 10 * 60_000 && since <= 48 * H) return "welcome_advisor";
  return null;
}

function firstName(name: string | null): string {
  const n = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : "";
}
function varsFor(step: Step, c: { owner_name: string | null; catalog_name: string | null }): string[] {
  const name = firstName(c.owner_name) || "qué tal";
  if (step === "onboarding_pending") return [name];
  return [name, (c.catalog_name ?? "").trim() || "tu tienda"];
}

// Hora de Venezuela (UTC-4, sin horario de verano).
function inSendingHours(now: number): boolean {
  const h = new Date(now - 4 * H).getUTCHours();
  return h >= 6 && h < 21; // 6 a.m. a 9 p.m. (pedido de Nicolas 2026-12-10)
}

// --- Meta ------------------------------------------------------------------------
async function graph(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`${GRAPH}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

async function sendTemplate(token: string, phone: string, name: string, vars: string[]) {
  return await graph(token, `${CS_PNID}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name,
        language: { code: "es" },
        components: [{ type: "body", parameters: vars.map((v) => ({ type: "text", text: v })) }],
      },
    }),
  });
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Deja el mensaje en la bandeja (tenant 6, cuenta de Customer Success). Con
 *  `asAgent`, además lo registra en inbox_agent_log: así inbox-agent no lo toma
 *  como "una persona escribió" y Otto contesta (usado por la de vencidos, cuyo
 *  texto no está en CS_TEMPLATE_RE de inbox-agent). */
async function persist(admin: Admin, phone: string, name: string | null, text: string, wamid: string | null, asAgent?: string) {
  const { data: chatId, error } = await admin.rpc("wa_resolve_chat", {
    p_tenant: CS_TENANT_ID, p_phone: phone, p_uid: null, p_name: name ?? null, p_username: null, p_account: CS_PNID,
  });
  if (error || !chatId) return { chatId: null, error: error?.message ?? "sin chat" };
  // Si el lead responde, contesta Otto (inbox-agent, trigger cs_wa_inbound_agent)
  // salvo que una persona ya esté escribiendo en el chat (pedido de Nicolas 2026-12-11).
  await admin.from("chat_messages").insert({
    chat_id: chatId, content: text, is_mine: true, message_type: "text", wa_message_id: wamid, delivery_status: "sent",
  });
  await admin.from("chats").update({
    last_message: text, last_message_at: new Date().toISOString(), last_message_is_mine: true,
  }).eq("id", chatId);
  if (asAgent && wamid) {
    await admin.from("inbox_agent_log").insert({
      tenant_id: CS_TENANT_ID, chat_id: chatId, simulate: false, wa_message_id: wamid, reply: text,
      tools: [{ name: "cs_template", input: { template: asAgent }, output: "enviada por cs-followups" }], credits: 0, cost_usd: 0,
    });
  }
  return { chatId, error: null };
}

async function approvedNames(token: string, wabaId: string): Promise<Set<string>> {
  const r = await graph(token, `${wabaId}/message_templates?fields=name,status&limit=200`);
  // deno-lint-ignore no-explicit-any
  return new Set((r.body?.data ?? []).filter((x: any) => x.status === "APPROVED").map((x: any) => x.name as string));
}

type WinCand = {
  tenant_id: number; slug: string; catalog_name: string | null; owner_name: string | null; phone: string;
  country_code: string | null; tier: string | null; expires_at: string | null; lead_recent: boolean;
};
// deno-lint-ignore no-explicit-any
async function runWinback(admin: Admin, token: string, approved: Set<string>, opts: any, now: number, dryRun: boolean) {
  if (!approved.has(WINBACK.name) && !dryRun) return { error: `${WINBACK.name} no está aprobada todavía` };
  const { data: rows, error } = await admin.rpc("cs_winback_candidates", { p_cs_account: CS_PNID });
  if (error) return { error: error.message };
  const { data: sent } = await admin.from("customer_success_sends")
    .select("tenant_id, event_key, recipient, created_at").like("event_key", "cs_wa_%");
  const winbackTenants = new Set((sent ?? []).filter((s: { event_key: string }) => s.event_key.startsWith("cs_wa_winback:")).map((s: { tenant_id: number }) => s.tenant_id));
  const winbackPhones = new Set((sent ?? []).filter((s: { event_key: string }) => s.event_key.startsWith("cs_wa_winback:")).map((s: { recipient: string }) => s.recipient));
  const recentPhones = new Set((sent ?? []).filter((s: { created_at: string }) => now - Date.parse(s.created_at) < 20 * H).map((s: { recipient: string }) => s.recipient));
  const only: number[] | null = Array.isArray(opts.onlyTenantIds) ? opts.onlyTenantIds.map(Number) : null;
  const all = (rows ?? []) as WinCand[];
  const seen = new Set<string>();
  const skipped = { yaEnviado: 0, conversacionReciente: 0, mismoTelefono: 0 };
  let cands = all
    .filter((c) => !only || only.includes(c.tenant_id))
    .sort((a, b) => Date.parse(b.expires_at ?? "1970-01-01") - Date.parse(a.expires_at ?? "1970-01-01"))
    .filter((c) => {
      if (winbackTenants.has(c.tenant_id) || winbackPhones.has(c.phone)) { skipped.yaEnviado++; return false; }
      if (c.lead_recent || recentPhones.has(c.phone)) { skipped.conversacionReciente++; return false; }
      if (seen.has(c.phone)) { skipped.mismoTelefono++; return false; }
      seen.add(c.phone);
      return true;
    });
  const total = cands.length;
  cands = cands.slice(0, Math.min(Number(opts.limit ?? 40), 300));
  const varsOf = (c: WinCand) => [firstName(c.owner_name) || "qué tal", (c.catalog_name ?? "").trim() || "tu catálogo"];
  if (dryRun) {
    const byCountry: Record<string, number> = {};
    for (const c of all) byCountry[c.country_code ?? "?"] = (byCountry[c.country_code ?? "?"] ?? 0) + 1;
    return {
      dryRun: true, approved: approved.has(WINBACK.name), expiredWithPhone: all.length, eligible: total, count: cands.length, skipped, byCountry,
      sample: cands.slice(0, 20).map((c) => ({ tenant_id: c.tenant_id, slug: c.slug, tier: c.tier, expires_at: c.expires_at, phone: c.phone.slice(0, 4) + "…" + c.phone.slice(-2), text: renderWinback(varsOf(c)) })),
    };
  }
  const summary = [];
  for (const c of cands) {
    const vars = varsOf(c);
    const r = await sendTemplate(token, c.phone, WINBACK.name, vars);
    const wamid = r.body?.messages?.[0]?.id ?? null;
    if (r.ok) {
      await admin.from("customer_success_sends").insert({
        tenant_id: c.tenant_id, event_key: `cs_wa_winback:${c.tenant_id}`, channel: "whatsapp", recipient: c.phone,
      });
      await persist(admin, c.phone, c.owner_name, renderWinback(vars), wamid, WINBACK.name);
    }
    summary.push({ tenant_id: c.tenant_id, ok: r.ok, error: r.ok ? undefined : r.body?.error?.message });
  }
  return { sent: summary.filter((s) => s.ok).length, failed: summary.filter((s) => !s.ok).length, remaining: total - summary.filter((s) => s.ok).length, summary };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  let secret = Deno.env.get("CUSTOMER_SUCCESS_WEBHOOK_SECRET") ?? null;
  if (!secret) {
    const { data } = await admin.rpc("internal_get_secret", { p_name: "customer_success_webhook_secret" });
    secret = data ?? null;
  }
  if (!secret || req.headers.get("x-webhook-secret") !== secret) return json({ error: "Unauthorized" }, 401);

  // deno-lint-ignore no-explicit-any
  let opts: any = {};
  try { opts = req.method === "POST" ? await req.json() : {}; } catch { opts = {}; }

  const { data: acct } = await admin.from("whatsapp_accounts")
    .select("access_token, waba_id, phone_number").eq("phone_number_id", CS_PNID).maybeSingle();
  if (!acct?.access_token) return json({ error: "Cuenta de Customer Success no conectada" }, 500);
  const token: string = acct.access_token;

  // --- Plantillas ---------------------------------------------------------------
  if (opts.action === "template_setup") {
    const out = [];
    const only: string[] | null = Array.isArray(opts.only) ? opts.only : null;
    for (const t of ALL_TEMPLATES) {
      if (only && !only.includes(t.name)) continue;
      const buttons = [
        ...(t.urlButton ? [{ type: "URL", text: t.urlButton.text, url: t.urlButton.url }] : []),
        ...t.buttons.map((text) => ({ type: "QUICK_REPLY", text })),
      ];
      const r = await graph(token, `${acct.waba_id}/message_templates`, {
        method: "POST",
        body: JSON.stringify({
          name: t.name, language: "es", category: t.category,
          components: [
            { type: "BODY", text: t.body, example: { body_text: [t.example] } },
            ...(t.footer ? [{ type: "FOOTER", text: t.footer }] : []),
            { type: "BUTTONS", buttons },
          ],
        }),
      });
      out.push({ name: t.name, status: r.status, body: r.body });
    }
    return json({ results: out });
  }
  if (opts.action === "template_status") {
    const names = ALL_TEMPLATES.flatMap((t) => [t.name, ...(t.fallbacks ?? [])]);
    const r = await graph(token, `${acct.waba_id}/message_templates?fields=name,status,category,language,rejected_reason&limit=100`);
    // deno-lint-ignore no-explicit-any
    const rows = (r.body?.data ?? []).filter((x: any) => names.includes(x.name));
    return json({ templates: rows, enabledSteps: [...ENABLED_STEPS], using: pickTemplates(await approvedNames(token, acct.waba_id)) });
  }

  // --- Prueba a un número propio ---------------------------------------------------
  if (opts.action === "test" && opts.step === "winback") {
    const phone = String(opts.phone ?? "").replace(/\D/g, "");
    if (!TEST_PHONES.has(phone)) return json({ error: "Solo se puede probar con números propios (CS_TEST_PHONES)" }, 403);
    if (!(await approvedNames(token, acct.waba_id)).has(WINBACK.name)) return json({ error: `${WINBACK.name} no está aprobada todavía` }, 409);
    const vars = [firstName(opts.name ?? "Nicolas") || "qué tal", opts.catalog ?? "Tienda de prueba"];
    const r = await sendTemplate(token, phone, WINBACK.name, vars);
    const wamid = r.body?.messages?.[0]?.id ?? null;
    const p = r.ok ? await persist(admin, phone, opts.name ?? null, renderWinback(vars), wamid, WINBACK.name) : null;
    return json({ ok: r.ok, status: r.status, template: WINBACK.name, wamid, meta: r.ok ? undefined : r.body, chatId: p?.chatId });
  }
  if (opts.action === "test") {
    const step = opts.step as Step;
    const phone = String(opts.phone ?? "").replace(/\D/g, "");
    if (!TEMPLATES[step]) return json({ error: "step inválido" }, 400);
    if (!TEST_PHONES.has(phone)) return json({ error: "Solo se puede probar con números propios (CS_TEST_PHONES)" }, 403);
    const vars = varsFor(step, { owner_name: opts.name ?? "Nicolas", catalog_name: opts.catalog ?? "Tienda de prueba" });
    const approvedNow = await approvedNames(token, acct.waba_id);
    const tplName = opts.template ?? templateFor(step, phone, pickTemplates(approvedNow), approvedNow);
    if (!tplName) return json({ error: "Ninguna versión de la plantilla está aprobada todavía" }, 409);
    const r = await sendTemplate(token, phone, tplName, vars);
    const wamid = r.body?.messages?.[0]?.id ?? null;
    const p = r.ok ? await persist(admin, phone, opts.name ?? null, render(step, vars, tplName), wamid, LOG_AS_AGENT.has(tplName) ? tplName : undefined) : null;
    return json({ ok: r.ok, status: r.status, template: tplName, wamid, meta: r.ok ? undefined : r.body, chatId: p?.chatId });
  }

  // --- Corrida (dryRun o live) -------------------------------------------------------
  const dryRun = opts.dryRun === true;
  if (!dryRun && opts.live !== true) return json({ error: "Pasa dryRun:true o live:true" }, 400);
  const now = Date.now();
  if (!dryRun && !inSendingHours(now) && !opts.ignoreHours) return json({ skipped: "fuera de horario (6 a.m.–9 p.m. VE)" });
  const approved = await approvedNames(token, acct.waba_id);
  const picked = pickTemplates(approved);

  if (opts.winback === true) return json(await runWinback(admin, token, approved, opts, now, dryRun));

  // backlog: tiendas registradas desde `since` que nunca terminaron el
  // onboarding (envío único de `onboarding_pending`, mismo ledger que el cron).
  const backlog = opts.backlog === true;
  const welcomeBacklog = opts.welcomeBacklog === true;
  if (backlog && !ENABLED_STEPS.has("onboarding_pending")) return json({ skipped: "onboarding_pending desactivado (CS_ENABLED_STEPS)" });
  // welcomeBacklog con from/to: registros de un rango de fechas (p. ej. semanas
  // anteriores a los 8 días del cron). Pedido de Nicolas 2026-12-11.
  const ranged = welcomeBacklog && opts.from && opts.to;
  const { data: rows, error } = backlog
    ? await admin.rpc("cs_onboarding_backlog", { p_since: opts.since ?? "2026-10-10", p_cs_account: CS_PNID })
    : ranged
    ? await admin.rpc("cs_welcome_range_candidates", { p_cs_account: CS_PNID, p_from: opts.from, p_to: opts.to })
    : await admin.rpc("cs_followup_candidates", { p_cs_account: CS_PNID });
  if (error) return json({ error: error.message }, 500);
  let cands = ((rows ?? []) as Cand[])
    .filter((c) => !c.lead_replied && !c.we_contacted)
    // welcomeBacklog: bienvenida a los últimos registros que terminaron el onboarding
    .filter((c) => !welcomeBacklog || c.onboarding_step == null)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map((c) => ({
      ...c,
      step: backlog ? "onboarding_pending" as Step : welcomeBacklog ? "welcome_advisor" as Step : resolveStep(c, now),
    }))
    .filter((c) => c.step && picked[c.step as Step]) as (Cand & { step: Step })[];
  if (opts.onlyTenantId) cands = cands.filter((c) => c.tenant_id === Number(opts.onlyTenantId));

  // Ledger: ya enviado ese paso a esa tienda, o a ese teléfono hace < 20 h.
  const { data: sent } = await admin.from("customer_success_sends")
    .select("tenant_id, event_key, recipient, created_at")
    .like("event_key", "cs_wa_%")
    .gte("created_at", new Date(now - 10 * 24 * H).toISOString());
  const doneKeys = new Set((sent ?? []).map((s: { event_key: string }) => s.event_key));
  const recentPhones = new Set(
    (sent ?? []).filter((s: { created_at: string }) => now - Date.parse(s.created_at) < 20 * H)
      .map((s: { recipient: string }) => s.recipient),
  );
  const seenPhones = new Set<string>();
  cands = cands.filter((c) => {
    if (doneKeys.has(`cs_wa_${c.step}:${c.tenant_id}`)) return false;
    // un mismo paso por teléfono (dueños con varias tiendas)
    if ((sent ?? []).some((s: { event_key: string; recipient: string }) => s.recipient === c.phone && s.event_key.startsWith(`cs_wa_${c.step}:`))) return false;
    if (c.step !== "welcome_advisor" && recentPhones.has(c.phone)) return false;
    if (seenPhones.has(c.phone)) return false;
    seenPhones.add(c.phone);
    return true;
  });
  const limit = Math.min(Number(opts.limit ?? 40), 300);
  cands = cands.slice(0, limit);

  const mask = (p: string) => p.slice(0, 4) + "…" + p.slice(-2);
  if (dryRun) {
    const byStep: Record<string, number> = {};
    for (const c of cands) byStep[c.step] = (byStep[c.step] ?? 0) + 1;
    return json({
      dryRun: true, inSendingHours: inSendingHours(now), enabledSteps: [...ENABLED_STEPS], using: picked, count: cands.length, byStep,
      sample: cands.slice(0, 20).map((c) => ({ tenant_id: c.tenant_id, slug: c.slug, step: c.step, phone: mask(c.phone), template: templateFor(c.step, c.phone, picked, approved), text: render(c.step, varsFor(c.step, c), templateFor(c.step, c.phone, picked, approved)) })),
    });
  }

  const summary = [];
  for (const c of cands) {
    const vars = varsFor(c.step, c);
    const tplName = templateFor(c.step, c.phone, picked, approved)!;
    const r = await sendTemplate(token, c.phone, tplName, vars);
    const wamid = r.body?.messages?.[0]?.id ?? null;
    if (r.ok) {
      await admin.from("customer_success_sends").insert({
        tenant_id: c.tenant_id, event_key: `cs_wa_${c.step}:${c.tenant_id}`, channel: "whatsapp", recipient: c.phone,
      });
      await persist(admin, c.phone, c.owner_name, render(c.step, vars, tplName), wamid, LOG_AS_AGENT.has(tplName) ? tplName : undefined);
    }
    summary.push({ tenant_id: c.tenant_id, step: c.step, template: tplName, ok: r.ok, error: r.ok ? undefined : r.body?.error?.message });
  }
  return json({ sent: summary.filter((s) => s.ok).length, failed: summary.filter((s) => !s.ok).length, summary });
});
