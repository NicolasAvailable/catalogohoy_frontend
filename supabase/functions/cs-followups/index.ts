import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// =============================================================================
// cs-followups (CAT-214) — seguimiento de Customer Success por WhatsApp desde
// el número personal de Nicolás Soto (+58 414-4893123, tenant 6, coexistencia; WABA "Nicolas" 1150185004543277 en el portafolio CatalogoHoy Support, reconectado 2026-12-09).
//
// Pasos (uno por lead, idempotente en customer_success_sends
// `cs_wa_<step>:<tenantId>`):
//   welcome_advisor     10 min después de terminar el onboarding (≤48 h)
//   onboarding_pending  1 h después del registro sin terminar el onboarding (≤72 h)
//   first_product       24 h después del onboarding sin productos (≤7 días)
//
// Reglas: solo de 8 a.m. a 8 p.m. hora de Venezuela; si el lead ya escribió
// al número no le mandamos más automáticos; máx. 1 aviso por teléfono cada
// 20 h (la bienvenida responde a una acción del lead y no cuenta). El mensaje
// queda en la bandeja de soporte (tenant 6) con el Agente IA apagado en ese
// chat, para que conteste una persona.
//
// Auth: x-webhook-secret = Vault `customer_success_webhook_secret`.
// Body:
//   { action: "template_setup" | "template_status" }
//   { action: "test", step, phone, name?, catalog? }  → solo a CS_TEST_PHONES
//   { dryRun: true, onlyTenantId?, limit? }            → lista sin enviar
//   { live: true, limit? }                             → envío real (cron)
//   { backlog: true, since?, dryRun|live, limit? }     → envío único a registros
//                                                        incompletos desde `since`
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

// --- Plantillas ----------------------------------------------------------------
type Tpl = {
  name: string;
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
  welcome_advisor: {
    name: "cs_asesor_bienvenida_v4",
    category: "UTILITY",
    body:
      "Hola, {{1}}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n" +
      "Vi que ya terminaste de configurar *{{2}}*, felicidades!\n\n" +
      "Cualquier duda que tengas, escríbeme por aquí que yo te ayudo.\n\n" +
      "Y si quieres, agendamos una llamadita y te muestro todo lo que puedes hacer con tu catálogo.",
    example: ["María", "Tienda María"],
    buttons: ["Agendar una llamada", "Tengo una duda"],
  },
  // Meta clasificó como MARKETING todas las versiones de este aviso, incluso
  // la redactada como estado de cuenta: se pide MARKETING directamente.
  onboarding_pending: {
    name: "cs_registro_incompleto_v4",
    category: "MARKETING",
    body:
      "Hola, {{1}}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n" +
      "Vi que empezaste a crear tu catálogo pero no lo terminaste de configurar.\n\n" +
      "Todo bien? Si te trabaste en algo o la app te dio algún problema, cuéntame por aquí y lo resolvemos juntos.",
    example: ["María"],
    urlButton: { text: "Terminar mi catálogo", url: "https://auth.catalogohoy.com" },
    buttons: ["Tuve un problema"],
  },
  first_product: {
    name: "cs_primer_producto_v4",
    category: "MARKETING",
    body:
      "Hola, {{1}}! Por aquí Nicolás de CatalogoHoy otra vez.\n\n" +
      "Vi que *{{2}}* todavía no tiene productos.\n\n" +
      "Te ayudo a cargarlos? Mándame tu lista en Excel o PDF, o unas fotos, y te explico cómo subirlos en un momento.",
    example: ["María", "Tienda María"],
    buttons: ["Sí, ayúdame", "Lo hago yo"],
  },
};

function render(step: Step, vars: string[]): string {
  return TEMPLATES[step].body.replace(/\{\{(\d+)\}\}/g, (_, n) => vars[Number(n) - 1] ?? "");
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
};

const H = 3600_000;
function resolveStep(c: Cand, now: number): Step | null {
  const created = Date.parse(c.created_at);
  if (c.onboarding_step != null) {
    const age = now - created;
    return age >= 1 * H && age <= 72 * H ? "onboarding_pending" : null;
  }
  if (!c.onboarding_completed_at) return null; // tiendas anteriores a este cambio
  const since = now - Date.parse(c.onboarding_completed_at);
  if (!c.has_product && since >= 24 * H && since <= 7 * 24 * H) return "first_product";
  if (since >= 10 * 60_000 && since <= 48 * H) return "welcome_advisor";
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
  return h >= 8 && h < 20;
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

async function sendTemplate(token: string, phone: string, step: Step, vars: string[]) {
  const t = TEMPLATES[step];
  return await graph(token, `${CS_PNID}/messages`, {
    method: "POST",
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: t.name,
        language: { code: "es" },
        components: [{ type: "body", parameters: vars.map((v) => ({ type: "text", text: v })) }],
      },
    }),
  });
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Deja el mensaje en la bandeja (tenant 6, cuenta de Customer Success). */
async function persist(admin: Admin, phone: string, name: string | null, text: string, wamid: string | null) {
  const { data: chatId, error } = await admin.rpc("wa_resolve_chat", {
    p_tenant: CS_TENANT_ID, p_phone: phone, p_uid: null, p_name: name ?? null, p_username: null, p_account: CS_PNID,
  });
  if (error || !chatId) return { chatId: null, error: error?.message ?? "sin chat" };
  const { count } = await admin.from("chat_messages").select("id", { count: "exact", head: true }).eq("chat_id", chatId);
  // Chat nuevo: lo atiende una persona, no el Agente IA.
  if (!count) await admin.from("chats").update({ agent_enabled: false }).eq("id", chatId);
  await admin.from("chat_messages").insert({
    chat_id: chatId, content: text, is_mine: true, message_type: "text", wa_message_id: wamid, delivery_status: "sent",
  });
  await admin.from("chats").update({
    last_message: text, last_message_at: new Date().toISOString(), last_message_is_mine: true,
  }).eq("id", chatId);
  return { chatId, error: null };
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
    for (const t of Object.values(TEMPLATES)) {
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
    const names = [...Object.values(TEMPLATES).map((t) => t.name), "cs_asesor_bienvenida_v3", "cs_registro_incompleto_v3", "cs_primer_producto_v3"];
    const r = await graph(token, `${acct.waba_id}/message_templates?fields=name,status,category,language,rejected_reason&limit=100`);
    // deno-lint-ignore no-explicit-any
    const rows = (r.body?.data ?? []).filter((x: any) => names.includes(x.name));
    return json({ templates: rows });
  }

  // --- Prueba a un número propio ---------------------------------------------------
  if (opts.action === "test") {
    const step = opts.step as Step;
    const phone = String(opts.phone ?? "").replace(/\D/g, "");
    if (!TEMPLATES[step]) return json({ error: "step inválido" }, 400);
    if (!TEST_PHONES.has(phone)) return json({ error: "Solo se puede probar con números propios (CS_TEST_PHONES)" }, 403);
    const vars = varsFor(step, { owner_name: opts.name ?? "Nicolas", catalog_name: opts.catalog ?? "Tienda de prueba" });
    const r = await sendTemplate(token, phone, step, vars);
    const wamid = r.body?.messages?.[0]?.id ?? null;
    const p = r.ok ? await persist(admin, phone, opts.name ?? null, render(step, vars), wamid) : null;
    return json({ ok: r.ok, status: r.status, wamid, meta: r.ok ? undefined : r.body, chatId: p?.chatId });
  }

  // --- Corrida (dryRun o live) -------------------------------------------------------
  const dryRun = opts.dryRun === true;
  if (!dryRun && opts.live !== true) return json({ error: "Pasa dryRun:true o live:true" }, 400);
  const now = Date.now();
  if (!dryRun && !inSendingHours(now) && !opts.ignoreHours) return json({ skipped: "fuera de horario (8 a.m.–8 p.m. VE)" });

  // backlog: tiendas registradas desde `since` que nunca terminaron el
  // onboarding (envío único de `onboarding_pending`, mismo ledger que el cron).
  const backlog = opts.backlog === true;
  const { data: rows, error } = backlog
    ? await admin.rpc("cs_onboarding_backlog", { p_since: opts.since ?? "2026-10-10", p_cs_account: CS_PNID })
    : await admin.rpc("cs_followup_candidates", { p_cs_account: CS_PNID });
  if (error) return json({ error: error.message }, 500);
  let cands = ((rows ?? []) as Cand[])
    .filter((c) => !c.lead_replied)
    .map((c) => ({ ...c, step: backlog ? "onboarding_pending" as Step : resolveStep(c, now) }))
    .filter((c) => c.step) as (Cand & { step: Step })[];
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
      dryRun: true, inSendingHours: inSendingHours(now), count: cands.length, byStep,
      sample: cands.slice(0, 20).map((c) => ({ tenant_id: c.tenant_id, slug: c.slug, step: c.step, phone: mask(c.phone), text: render(c.step, varsFor(c.step, c)) })),
    });
  }

  const summary = [];
  for (const c of cands) {
    const vars = varsFor(c.step, c);
    const r = await sendTemplate(token, c.phone, c.step, vars);
    const wamid = r.body?.messages?.[0]?.id ?? null;
    if (r.ok) {
      await admin.from("customer_success_sends").insert({
        tenant_id: c.tenant_id, event_key: `cs_wa_${c.step}:${c.tenant_id}`, channel: "whatsapp", recipient: c.phone,
      });
      await persist(admin, c.phone, c.owner_name, render(c.step, vars), wamid);
    }
    summary.push({ tenant_id: c.tenant_id, step: c.step, ok: r.ok, error: r.ok ? undefined : r.body?.error?.message });
  }
  return json({ sent: summary.filter((s) => s.ok).length, failed: summary.filter((s) => !s.ok).length, summary });
});
