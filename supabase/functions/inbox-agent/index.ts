import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk@0.132.1";

// =============================================================================
// inbox-agent — Agente IA de la bandeja de chats (CAT-221 v2).
//
// Cada tienda (planes Avanzado / Enterprise) configura en Chat → "Configurar
// agente IA" un agente que responde a SUS clientes por WhatsApp / Instagram:
// personalidad, biblioteca (catálogo, pagos, envíos + información propia en
// `inbox_agent_knowledge`), escenarios de transferencia a humano
// (`inbox_agent_handoffs`) y canales (`inbox_agents`).
//
// Entradas:
//   · Panel (JWT de un miembro de la tienda):
//       { action: "simulate", tenantId, messages: [{ role, text }] }
//       → { reply, sent, handoff, tools, logId }. Paso "Probar" del
//       onboarding: el agente real con los datos reales, sin enviar nada.
//       Las pruebas no gastan créditos (tope TEST_DAILY_MAX por día).
//   · ig-webhook / tiktok-webhook con `x-internal-secret` (service role):
//       { action: "inbound", chatId } tras guardar un DM del cliente → 202 y en
//       segundo plano: espera DEBOUNCE_MS (junta mensajes seguidos), respeta
//       `chats.agent_enabled` y `chats.agent_hold_until` (alguien del equipo
//       escribiendo), pide la respuesta y la envía directo por la API de IG/TikTok.
//       Hoy solo la tienda de soporte (tenant 6): el cerebro es Otto
//       (wa-support-agent {reply_only}), que también hace el handoff (nota
//       interna + Slack + agent_enabled=false). Cada mensaje enviado se registra
//       en inbox_agent_log con su wa_message_id (Otto reconoce así sus propias
//       respuestas en el historial). INBOX_AGENT_CHAT_ALLOWLIST (ids separados
//       por coma, "*" = todos; default: chats de prueba de Nicolas) limita a
//       qué chats responde mientras se prueba.
//       WhatsApp del soporte NO pasa por acá: lo enruta wa-webhook directo a Otto.
//   · Trigger de BD `cs_wa_inbound_agent` (x-webhook-secret = Vault
//       `customer_success_webhook_secret`): { action: "inbound", chatId } por cada
//       mensaje de un cliente al WhatsApp de Customer Success (Nicolás Soto,
//       CS_WA_PNID, tenant 6). Mismo flujo con Otto y se responde por ese número
//       (pedido de Nicolas 2026-12-11). No responde si una persona ya escribió en
//       el chat en las últimas 24 h (aparte de las plantillas automáticas de
//       cs-followups). Marca el mensaje como leído y muestra "escribiendo…" antes
//       de cada burbuja. Apagar: secret INBOX_AGENT_CS_WA=off.
//       Lo escrito antes de volver a prender el agente no cuenta (human_seen_at).
//   · Trigger de BD `chats_agent_resume_reply` (mismo secreto): { action:
//       "resume", chatId } cuando el equipo vuelve a prender el agente en un
//       chat de WhatsApp del tenant 6 (botón "Reanudar" o el interruptor). Si el
//       cliente quedó esperando (último mensaje suyo, < 24 h), el agente lee la
//       conversación y responde: CS por este mismo flujo, soporte reenviando a
//       wa-support-agent como si fuera el mensaje entrante.
//
// Deploy con verify_jwt=false (auth propia).
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MODEL = Deno.env.get("INBOX_AGENT_MODEL") ?? "claude-sonnet-5-5";
const MAX_AGENT_STEPS = 6;
const TEST_DAILY_MAX = Number(Deno.env.get("INBOX_AGENT_TEST_DAILY_MAX") ?? 150);
const AGENT_PLANS = ["avanzado", "enterprise"];
const CREDIT_USD = 0.01; // igual que wa-store-bot: 1 crédito por cada US$0,01 de IA
// La tienda de soporte de CatalogoHoy (tenant 6, número +58 422-0240947) usa a
// Otto (wa-support-agent) como cerebro: tiene planes, cotización en Bs, botones
// de pago y centro de ayuda. El paso "Probar" se le reenvía.
const SUPPORT_TENANT_ID = Number(Deno.env.get("SUPPORT_TENANT_ID") ?? 6);

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors } });

const htmlText = (s: unknown) =>
  String(s ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();

type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number };
const costUsd = (u: Usage) =>
  Math.round((u.input * 2 + u.output * 10 + u.cacheRead * 0.2 + u.cacheWrite * 2.5) / 1e6 * 10000) / 10000;
const creditsFor = (u: Usage) => Math.max(1, Math.ceil(costUsd(u) / CREDIT_USD - 1e-9));

// ── Datos de la tienda ────────────────────────────────────────────────────
type Agent = {
  tenant_id: number; name: string; traits: string[]; personality: string; use_emojis: boolean;
  response_length: "corto" | "medio" | "largo"; image_reading: boolean; order_status: boolean;
  channels: string[]; enabled: boolean;
};
type Handoff = { id: number; builtin: string | null; name: string; description: string; ask_before: boolean; question: string; assign_to_user_id: number | null; enabled: boolean };

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

async function loadShop(tenantId: number) {
  const [{ data: t }, { data: cfg }, { data: pms }, { data: hours }, { data: cur }, { data: cats }, { data: knowledge }, { data: handoffs }] =
    await Promise.all([
      admin.from("tenants").select("name, slug, custom_domain, country, country_code, plan_id").eq("id", tenantId).maybeSingle(),
      admin.from("tenant_ecommerce_config").select("*").eq("tenant_id", tenantId).maybeSingle(),
      admin.from("payment_methods").select("name, is_active, details").eq("tenant_id", tenantId).eq("is_active", true),
      admin.from("tenant_business_hours").select("day_of_week, open_time, close_time, is_open").eq("tenant_id", tenantId).order("day_of_week"),
      admin.from("tenant_currency_config").select("product_currency, display_currency, show_dual_currency").eq("tenant_id", tenantId).maybeSingle(),
      admin.from("categories").select("id, name").eq("tenant_id", tenantId).neq("is_visible", false).order("position").limit(60),
      admin.from("inbox_agent_knowledge").select("kind, title, content").eq("tenant_id", tenantId).order("created_at"),
      admin.from("inbox_agent_handoffs").select("*").eq("tenant_id", tenantId).eq("enabled", true).order("position"),
    ]);
  const domain = t?.custom_domain?.trim() || (t?.slug ? `${t.slug}.catalogohoy.com` : "");
  return {
    name: t?.name ?? "la tienda",
    planId: t?.plan_id ?? "gratis",
    url: domain ? `https://${domain}` : "",
    country: t?.country ?? t?.country_code ?? null,
    description: htmlText(cfg?.description).slice(0, 1500),
    city: cfg?.city ?? null,
    state: cfg?.state ?? null,
    socials: cfg?.social_links ?? null,
    acceptingOrders: cfg?.is_accepting_orders !== false,
    payments: (pms ?? []).map((m) => {
      const d = { ...(m.details ?? {}) } as Record<string, unknown>;
      for (const k of Object.keys(d)) if (k.startsWith("__")) delete d[k];
      return { nombre: m.name, datos: d };
    }),
    shipping: ((cfg?.shipping_methods ?? []) as Record<string, unknown>[])
      .filter((m) => m.isActive !== false)
      .map((m) => ({ nombre: m.name, tipo: m.type, costo: m.fee, instrucciones: m.instructions, direccion: m.address })),
    hours: (hours ?? []).map((h) => h.is_open ? `${DAYS[h.day_of_week]} ${h.open_time?.slice(0, 5)}–${h.close_time?.slice(0, 5)}` : `${DAYS[h.day_of_week]} cerrado`),
    currency: cur ?? null,
    categories: (cats ?? []).map((c) => c.name),
    knowledge: knowledge ?? [],
    handoffs: (handoffs ?? []) as Handoff[],
  };
}
type Shop = Awaited<ReturnType<typeof loadShop>>;

const LENGTH_RULE: Record<string, string> = {
  corto: "Respuestas MUY cortas: 1 o 2 frases (máx. ~250 caracteres).",
  medio: "Respuestas cortas de WhatsApp: 2 a 4 frases (máx. ~500 caracteres).",
  largo: "Respuestas completas cuando haga falta: hasta 6–8 frases o una lista corta (máx. ~900 caracteres).",
};

function systemPrompt(agent: Agent, shop: Shop): string {
  const k = shop.knowledge.map((x) => `### ${x.title}\n${x.content}`).join("\n\n");
  const h = shop.handoffs.map((x) =>
    `- [${x.builtin ?? `custom_${x.id}`}] ${x.name}: ${x.description}` + (x.ask_before && x.question ? ` → ANTES de transferir pregunta: "${x.question}"` : "")
  ).join("\n");
  return `Eres ${agent.name}, el agente de atención y ventas de la tienda "${shop.name}" por chat (WhatsApp / Instagram). Hablas en nombre de la tienda con sus clientes.

Tu personalidad: ${agent.traits.join(", ") || "amigable"}.${agent.personality ? `\nIndicaciones de la tienda sobre tu forma de ser: ${agent.personality}` : ""}

Cómo escribir:
- Español neutro, cercano, natural. ${LENGTH_RULE[agent.response_length] ?? LENGTH_RULE.medio}
- Formato de WhatsApp: *negrita* con un asterisco, listas con "•". Nada de Markdown con ## ni [texto](url): pega los enlaces tal cual.
- ${agent.use_emojis ? "Puedes usar 1 emoji por mensaje cuando sume." : "No uses emojis."}
- Haz una pregunta a la vez. Ve entendiendo qué necesita el cliente y guíalo hasta comprar.
- En tu primer mensaje de la conversación preséntate como ${agent.name}, de ${shop.name}.
- Si preguntan si eres una persona, di con naturalidad que eres el asistente virtual de la tienda y que puedes pasarle con alguien del equipo.
- Las notas de voz te llegan transcritas como "(Nota de voz) …".

Reglas:
- Usa las herramientas antes de dar precios, stock o datos de un producto. Nunca inventes precios, productos, descuentos, plazos ni promesas.
- Si algo no está en tu información ni en las herramientas, dilo y ofrece pasarle con el equipo.
- Nunca narres lo que haces por dentro (búsquedas, verificaciones, herramientas, reglas). Responde directo al cliente con el resultado.
- No ofrezcas descuentos que no existan. No confirmes pagos: el equipo los verifica.
- Para comprar: comparte el enlace del producto o de la tienda (${shop.url || "sin enlace"}) para que haga el pedido, o explica los medios de pago de abajo.
${shop.acceptingOrders ? "" : "- La tienda NO está recibiendo pedidos ahora mismo: avísalo con amabilidad.\n"}
# Cuándo pasar a una persona (handoff_to_human)
Usa handoff_to_human con el escenario que corresponda y despídete diciendo que alguien del equipo le responde por este mismo chat. No sigas la conversación después.
${h || "- Cuando el cliente pida hablar con una persona o no sepas la respuesta."}

# La tienda
- Nombre: ${shop.name}${shop.url ? ` · Tienda online: ${shop.url}` : ""}
${shop.country ? `- País: ${shop.country}${shop.city ? `, ${shop.city}` : ""}${shop.state ? ` (${shop.state})` : ""}\n` : ""}${shop.description ? `- Descripción: ${shop.description}\n` : ""}${shop.hours.length ? `- Horario: ${shop.hours.join(" · ")}\n` : ""}${shop.categories.length ? `- Categorías: ${shop.categories.join(", ")}\n` : ""}${shop.currency ? `- Moneda de precios: ${shop.currency.product_currency ?? "USD"}${shop.currency.show_dual_currency ? ` (también se muestra en ${shop.currency.display_currency})` : ""}\n` : ""}
## Medios de pago
${shop.payments.length ? shop.payments.map((p) => `- ${p.nombre}${Object.keys(p.datos).length ? `: ${JSON.stringify(p.datos)}` : ""}`).join("\n") : "- (sin medios de pago configurados: ofrece pasar con el equipo)"}

## Medios de envío / entrega
${shop.shipping.length ? shop.shipping.map((s) => `- ${s.nombre} (${s.tipo})${s.costo != null ? ` · costo ${s.costo}` : ""}${s.instrucciones ? ` · ${s.instrucciones}` : ""}${s.direccion ? ` · ${s.direccion}` : ""}`).join("\n") : "- (sin medios de envío configurados)"}
${k ? `\n# Información de la tienda (biblioteca)\n${k}\n` : ""}`;
}

// ── Herramientas ──────────────────────────────────────────────────────────
function tools(agent: Agent, shop: Shop): Anthropic.Tool[] {
  const list: Anthropic.Tool[] = [
    {
      name: "search_products",
      description: "Busca productos del catálogo por texto (nombre, descripción, SKU). Devuelve precio, precio de oferta, stock y enlace.",
      input_schema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Texto a buscar. Vacío = productos destacados." },
          category: { type: "string", description: "Nombre de categoría (opcional)." },
        },
      },
    },
    {
      name: "get_product",
      description: "Detalle de un producto: descripción, variantes/tallas con stock y precio, venta al mayor.",
      input_schema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
    },
    {
      name: "handoff_to_human",
      description: "Pasa la conversación a una persona del equipo según un escenario de transferencia. Apaga el agente en este chat.",
      input_schema: {
        type: "object",
        properties: {
          scenario: { type: "string", description: `Clave del escenario: ${shop.handoffs.map((h) => h.builtin ?? `custom_${h.id}`).join(", ") || "asks_human"}` },
          summary: { type: "string", description: "Resumen para el equipo: quién es, qué necesita, qué ya se le dijo." },
        },
        required: ["scenario", "summary"],
      },
    },
  ];
  if (agent.order_status) {
    list.push({
      name: "get_order_status",
      description: "Estado de un pedido del cliente por su número de pedido.",
      input_schema: { type: "object", properties: { order_number: { type: "integer" } }, required: ["order_number"] },
    });
  }
  return list;
}

type Ctx = {
  tenantId: number;
  shop: Shop;
  phone: string | null;
  simulate: boolean;
  handoff: { scenario: string; name: string; summary: string } | null;
};

const STATUS_ES: Record<string, string> = {
  pending: "Pendiente", confirmed: "Confirmada", processing: "En preparación", shipped: "Enviada",
  completed: "Completada", cancelled: "Cancelada", credit: "A crédito",
};

async function runTool(name: string, a: Record<string, any>, ctx: Ctx): Promise<unknown> {
  switch (name) {
    case "search_products": {
      // Cada palabra (sin plural ni palabras cortas) tiene que aparecer:
      // "pastillas de freno" encuentra "Pastilla freno delantera". Si nada
      // coincide con todas, basta con alguna.
      const words = String(a.query ?? "").toLowerCase().replace(/[%_,.;:()"']/g, " ").split(/\s+/)
        .filter((w) => w.length >= 3 && !["para", "con", "los", "las", "del", "una", "unos"].includes(w))
        .map((w) => (w.length > 4 && w.endsWith("es") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w))
        .slice(0, 5);
      let ids: number[] | null = null;
      if (a.category) {
        const { data: cat } = await admin.from("categories").select("id").eq("tenant_id", ctx.tenantId).ilike("name", String(a.category)).limit(1).maybeSingle();
        if (cat?.id) {
          const { data: links } = await admin.from("product_categories").select("product_id").eq("category_id", cat.id).limit(300);
          ids = (links ?? []).map((l) => l.product_id);
        }
      }
      const base = () => {
        let q = admin.from("products")
          .select("id, name, price, price_promotional, stock, is_sold_out, is_variant, is_sized")
          .eq("tenant_id", ctx.tenantId).neq("is_hidden", true).order("position").limit(10);
        if (ids?.length) q = q.in("id", ids);
        return q;
      };
      let q = base();
      for (const w of words) q = q.ilike("search_blob", `%${w}%`);
      let { data, error } = await q;
      if (!error && !(data ?? []).length && words.length > 1) {
        ({ data, error } = await base().or(words.map((w) => `search_blob.ilike.%${w}%`).join(",")));
      }
      if (error) return { error: error.message };
      return {
        productos: (data ?? []).map((p) => ({
          id: p.id, nombre: p.name, precio: p.price,
          ...(p.price_promotional ? { precio_oferta: p.price_promotional } : {}),
          disponible: !p.is_sold_out && (p.stock == null || Number(p.stock) > 0),
          tiene_variantes: !!(p.is_variant || p.is_sized),
          enlace: ctx.shop.url ? `${ctx.shop.url}/product/${p.id}` : null,
        })),
      };
    }
    case "get_product": {
      const { data: p } = await admin.from("products")
        .select("id, name, description, price, price_promotional, stock, is_sold_out, is_variant, variants, is_sized, sizes, is_wholesale, wholesale_tiers")
        .eq("tenant_id", ctx.tenantId).eq("id", Number(a.id)).neq("is_hidden", true).maybeSingle();
      if (!p) return { error: "Producto no encontrado" };
      return {
        id: p.id, nombre: p.name, descripcion: htmlText(p.description).slice(0, 1200), precio: p.price,
        precio_oferta: p.price_promotional ?? null, stock: p.stock, agotado: !!p.is_sold_out,
        variantes: p.is_variant ? p.variants : undefined, tallas: p.is_sized ? p.sizes : undefined,
        al_mayor: p.is_wholesale ? p.wholesale_tiers : undefined,
        enlace: ctx.shop.url ? `${ctx.shop.url}/product/${p.id}` : null,
      };
    }
    case "get_order_status": {
      let q = admin.from("orders").select("order_number, status, total_usd, created_at, phone, shipping_method, stage_id")
        .eq("tenant_id", ctx.tenantId).eq("order_number", Number(a.order_number)).limit(1);
      const { data } = await q.maybeSingle();
      // Fuera de pruebas, solo pedidos del mismo teléfono que escribe.
      const last8 = (s: unknown) => String(s ?? "").replace(/\D/g, "").slice(-8);
      if (!data || (!ctx.simulate && ctx.phone && last8(data.phone) !== last8(ctx.phone))) {
        return { error: "No encontré un pedido con ese número para este cliente." };
      }
      let estado = STATUS_ES[data.status] ?? data.status;
      if (data.stage_id) {
        const { data: st } = await admin.from("order_stages").select("label").eq("id", data.stage_id).maybeSingle();
        if (st?.label) estado = st.label;
      }
      return { pedido: data.order_number, estado, total_usd: data.total_usd, fecha: String(data.created_at).slice(0, 10), envio: data.shipping_method?.name ?? null };
    }
    case "handoff_to_human": {
      const key = String(a.scenario ?? "");
      const h = ctx.shop.handoffs.find((x) => (x.builtin ?? `custom_${x.id}`) === key);
      ctx.handoff = { scenario: key, name: h?.name ?? key, summary: String(a.summary ?? "").slice(0, 800) };
      return { ok: true, nota: "Despídete diciendo que alguien del equipo le responde por este chat. No sigas." };
    }
    default:
      return { error: `Herramienta desconocida: ${name}` };
  }
}

async function runAgent(agent: Agent, shop: Shop, turns: { role: "user" | "assistant"; text: string }[], ctx: Ctx) {
  const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const trace: { name: string; input: unknown; output: string }[] = [];
  const messages: Anthropic.MessageParam[] = [];
  for (const t of turns) {
    const prev = messages[messages.length - 1];
    if (prev && prev.role === t.role) prev.content = `${prev.content}\n${t.text}`;
    else messages.push({ role: t.role, content: t.text });
  }
  while (messages.length && messages[0].role === "assistant") messages.shift();
  const today = new Date().toLocaleDateString("es", { timeZone: "America/Caracas", dateStyle: "full" });
  const system = systemPrompt(agent, shop) + `\n(Hoy es ${today}.)`;
  const toolDefs = tools(agent, shop);
  let reply = "";
  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    const res = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1200,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      tools: toolDefs,
      messages,
    });
    usage.input += res.usage.input_tokens ?? 0;
    usage.output += res.usage.output_tokens ?? 0;
    usage.cacheRead += res.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += res.usage.cache_creation_input_tokens ?? 0;
    messages.push({ role: "assistant", content: res.content });
    const text = res.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("\n").trim();
    const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (res.stop_reason !== "tool_use" || !uses.length) {
      reply = text;
      break;
    }
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const tu of uses) {
      let out: unknown;
      try {
        out = await runTool(tu.name, (tu.input ?? {}) as Record<string, any>, ctx);
      } catch (e) {
        out = { error: e instanceof Error ? e.message : String(e) };
      }
      trace.push({ name: tu.name, input: tu.input, output: JSON.stringify(out).slice(0, 600) });
      results.push({ type: "tool_result", tool_use_id: tu.id, content: JSON.stringify(out).slice(0, 8000), is_error: !!(out as any)?.error });
    }
    messages.push({ role: "user", content: results });
  }
  if (!reply && ctx.handoff) reply = "Te paso con alguien del equipo. Te responde por este mismo chat en cuanto pueda.";
  return { reply, trace, usage };
}

// ── Auth del panel ───────────────────────────────────────────────────────
async function memberOf(req: Request, tenantId: number): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || !tenantId) return false;
  const { data: { user } } = await admin.auth.getUser(token);
  if (!user) return false;
  const { data: u } = await admin.from("users").select("id").eq("auth_user_id", user.id).maybeSingle();
  if (!u) return false;
  const { data: link } = await admin.from("users_tenants").select("id").eq("user_id", u.id).eq("tenant_id", tenantId).maybeSingle();
  return !!link;
}

async function simulate(tenantId: number, body: any) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { count } = await admin.from("inbox_agent_log").select("id", { count: "exact", head: true })
    .eq("tenant_id", tenantId).eq("simulate", true).gte("created_at", since);
  if ((count ?? 0) >= TEST_DAILY_MAX) return { error: "Llegaste al máximo de pruebas por hoy. Vuelve a intentar mañana." };

  if (tenantId === SUPPORT_TENANT_ID) return simulateSupport(tenantId, body);

  const { data: agentRow } = await admin.from("inbox_agents").select("*").eq("tenant_id", tenantId).maybeSingle();
  const agent: Agent = agentRow ?? {
    tenant_id: tenantId, name: "Asistente", traits: ["Amigable"], personality: "", use_emojis: true,
    response_length: "medio", image_reading: true, order_status: true, channels: [], enabled: false,
  };
  const shop = await loadShop(tenantId);
  const turns = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-30)
    .map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", text: String(m.text ?? "").slice(0, 2000) }))
    .filter((m: any) => m.text.trim());
  if (!turns.length || turns[turns.length - 1].role !== "user") return { error: "El último mensaje debe ser del cliente." };

  const ctx: Ctx = { tenantId, shop, phone: null, simulate: true, handoff: null };
  const { reply, trace, usage } = await runAgent(agent, shop, turns, ctx);
  const { data: log } = await admin.from("inbox_agent_log").insert({
    tenant_id: tenantId, simulate: true, reply, tools: trace, handoff: ctx.handoff?.scenario ?? null,
    credits: 0, input_tokens: usage.input + usage.cacheRead + usage.cacheWrite, output_tokens: usage.output, cost_usd: costUsd(usage),
  }).select("id").single();
  return { reply, sent: [], handoff: ctx.handoff, tools: trace, logId: log?.id ?? null, credits_if_real: creditsFor(usage) };
}

async function simulateSupport(tenantId: number, body: any) {
  const messages = (Array.isArray(body.messages) ? body.messages : []).slice(-30)
    .map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", text: String(m.text ?? "").slice(0, 2000) }))
    .filter((m: any) => m.text.trim());
  const res = await fetch(`${SUPABASE_URL}/functions/v1/wa-support-agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    // Número de prueba ficticio (el panel elige el país; por defecto Venezuela):
    // Otto cotiza en la moneda del país del número.
    body: JSON.stringify({ simulate: true, phone: /^\d{8,15}$/.test(String(body.phone ?? "")) ? String(body.phone) : "584120000000", messages }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) return { error: out.error ?? "Otto no pudo responder. Intenta de nuevo." };
  const handoff = out.handoff ? { scenario: out.handoff.reason, name: out.handoff.name ?? out.handoff.reason, summary: out.handoff.summary } : null;
  const { data: log } = await admin.from("inbox_agent_log").insert({
    tenant_id: tenantId, simulate: true, reply: out.reply ?? "", tools: out.tools ?? [], handoff: handoff?.scenario ?? null,
    credits: 0, cost_usd: out.cost_usd ?? 0,
  }).select("id").single();
  return { reply: out.reply ?? "", sent: out.sent ?? [], handoff, tools: out.tools ?? [], logId: log?.id ?? null, engine: "wa-support-agent" };
}


// ── Entrada real (DMs de Instagram / TikTok) ─────────────────────────────────
const INBOUND_CHANNELS = ["instagram", "tiktok"];
// WhatsApp de Customer Success (Nicolás Soto, +58 414-4893123, tenant 6).
const CS_WA_PNID = Deno.env.get("CS_WA_PNID") ?? "1543800455484147";
const SUPPORT_WA_PNID = Deno.env.get("SUPPORT_WA_PNID") ?? "1011157635415699";
const CS_WA_ON = (Deno.env.get("INBOX_AGENT_CS_WA") ?? "on") !== "off";
const WA_GRAPH = `https://graph.facebook.com/${Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0"}`;
// Plantillas automáticas de cs-followups: no cuentan como "una persona escribió".
// Solo el comienzo EXACTO de esas plantillas (⚠️ mantener igual a TEMPLATES en
// cs-followups). Antes bastaba "Hola, X! Soy Nicolás de CatalogoHoy", y los
// mensajes que Nicolás manda a mano (ej. "Invitar a volver" de la app interna,
// que también empiezan así) se tomaban como automáticos: Otto le contestaba al
// cliente encima de Nicolás (chat de Stendencia, 2026-12-14).
const CS_TEMPLATE_RE = /^Hola, [^\n]{0,60}! (Soy Nicolás de CatalogoHoy y voy a ser tu asesor|Por aquí Nicolás de CatalogoHoy otra vez)/;
const DEBOUNCE_MS = Number(Deno.env.get("INBOX_AGENT_DEBOUNCE_MS") ?? 7000);
// WhatsApp de Customer Success: espera corta, igual que el número de soporte
// (pedido de Nicolas 2027-01-01: tardaba ~18 s y ~12 eran pausas). Si el cliente
// sigue escribiendo mientras Otto piensa, el re-chequeo antes de enviar descarta
// esa respuesta y contesta la invocación del último mensaje.
const CS_WA_DEBOUNCE_MS = Number(Deno.env.get("INBOX_AGENT_CS_WA_DEBOUNCE_MS") ?? 2500);
/** Cuánto tardaría una persona en escribir el texto (tope 6 s). */
const typingMs = (text: string) => Math.min(1500 + text.length * 25, 6000);
const HOLD_MAX_WAIT_MS = 90_000;
const MAX_LEN: Record<string, number> = { instagram: 1000, tiktok: 1000, whatsapp: 1500 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Fase de prueba: solo los chats de Nicolas en el soporte (IG nicolas.soto___,
// TikTok sotic0). Para abrirlo a todos: secret INBOX_AGENT_CHAT_ALLOWLIST="*"
// (o cambiar este default y redeployar).
const DEFAULT_TEST_CHATS = "6911,8118";
const allowlist = (): number[] | null => {
  const raw = (Deno.env.get("INBOX_AGENT_CHAT_ALLOWLIST") ?? DEFAULT_TEST_CHATS).trim();
  if (raw === "*") return null;
  return raw.split(",").map((x) => Number(x.trim())).filter(Boolean);
};

async function lastCustomerMessageId(chatId: number): Promise<number | null> {
  const { data } = await admin.from("chat_messages").select("id")
    .eq("chat_id", chatId).eq("is_mine", false).not("is_internal", "is", true)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1);
  return data?.[0]?.id ?? null;
}

async function chatState(chatId: number) {
  const { data } = await admin.from("chats")
    .select("id, tenant_id, channel, channel_account_id, agent_enabled, agent_hold_until, last_message_is_mine")
    .eq("id", chatId).maybeSingle();
  return data;
}

/** Corta un texto largo en trozos ≤ max respetando párrafos / frases. */
function splitText(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(". ", max) + 1;
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const GRAPH_IG = "https://graph.instagram.com/v23.0";
const TT_API = "https://business-api.tiktok.com/open_api/v1.3";

/** Envía un texto por IG/TikTok con el token del tenant y lo guarda en la bandeja.
 *  Directo (no vía ig-send/tiktok-send): esas funciones autorizan con el JWT de
 *  un miembro del equipo (RLS) y rechazan la llamada del servidor. */
async function sendOnChannel(channel: string, chatId: number, text: string): Promise<{ ok: boolean; messageId: string | null; error?: string }> {
  if (channel === "whatsapp") return await sendCsWhatsApp(chatId, text);
  const { data: chat } = await admin.from("chats").select("tenant_id, channel, external_user_id").eq("id", chatId).maybeSingle();
  if (!chat?.external_user_id || chat.channel !== channel) return { ok: false, messageId: null, error: "chat sin destinatario" };
  const { data: account } = await admin.from("social_accounts").select("access_token, external_account_id")
    .eq("tenant_id", chat.tenant_id).eq("channel", channel).eq("status", "active").maybeSingle();
  const token = account?.access_token;
  if (!token) return { ok: false, messageId: null, error: `${channel} no conectado` };

  let messageId: string | null = null;
  try {
    if (channel === "instagram") {
      const res = await fetch(`${GRAPH_IG}/me/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: { id: chat.external_user_id }, message: { text } }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, messageId: null, error: `IG: ${out?.error?.message ?? res.status}` };
      messageId = out?.message_id ?? null;
    } else {
      const res = await fetch(`${TT_API}/business/message/send/`, {
        method: "POST",
        headers: { "Access-Token": token, "Content-Type": "application/json" },
        body: JSON.stringify({
          business_id: String(account?.external_account_id ?? ""), recipient_type: "CONVERSATION",
          recipient: chat.external_user_id, message_type: "TEXT", text: { body: text },
        }),
      });
      const out = await res.json().catch(() => null);
      if (!res.ok || out?.code !== 0) return { ok: false, messageId: null, error: `TikTok: ${out?.message ?? res.status}` };
      messageId = out?.data?.message?.message_id ?? null;
    }
  } catch (e) {
    return { ok: false, messageId: null, error: String(e) };
  }

  return await persistSent(chatId, text, messageId);
}

/** WhatsApp de Customer Success: envía por la Cloud API con el token de esa cuenta. */
async function sendCsWhatsApp(chatId: number, text: string): Promise<{ ok: boolean; messageId: string | null; error?: string }> {
  const { data: chat } = await admin.from("chats").select("customer_phone, channel_account_id").eq("id", chatId).maybeSingle();
  const to = String(chat?.customer_phone ?? "").replace(/\D/g, "");
  if (!to || chat?.channel_account_id !== CS_WA_PNID) return { ok: false, messageId: null, error: "chat sin destinatario" };
  const { data: acct } = await admin.from("whatsapp_accounts").select("access_token").eq("phone_number_id", CS_WA_PNID).maybeSingle();
  if (!acct?.access_token) return { ok: false, messageId: null, error: "WhatsApp de Customer Success no conectado" };
  let messageId: string | null = null;
  try {
    const res = await fetch(`${WA_GRAPH}/${CS_WA_PNID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${acct.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: text, preview_url: true } }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, messageId: null, error: `WhatsApp: ${out?.error?.message ?? res.status}` };
    messageId = out?.messages?.[0]?.id ?? null;
  } catch (e) {
    return { ok: false, messageId: null, error: String(e) };
  }
  return await persistSent(chatId, text, messageId);
}

/** WhatsApp de Customer Success: marca el mensaje del cliente como leído (✓✓
 *  azul) y muestra "escribiendo…" (dura hasta 25 s o hasta que llega la respuesta). */
async function csReadTyping(chatId: number, msgId: number | null) {
  try {
    if (!msgId) return;
    const { data: m } = await admin.from("chat_messages").select("wa_message_id").eq("id", msgId).eq("chat_id", chatId).maybeSingle();
    if (!m?.wa_message_id || String(m.wa_message_id).startsWith("wamid.") === false) return;
    const { data: acct } = await admin.from("whatsapp_accounts").select("access_token").eq("phone_number_id", CS_WA_PNID).maybeSingle();
    if (!acct?.access_token) return;
    await fetch(`${WA_GRAPH}/${CS_WA_PNID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${acct.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: m.wa_message_id, typing_indicator: { type: "text" } }),
    });
  } catch { /* no bloquea la respuesta */ }
}

/** ¿Una persona del equipo escribió en este chat en las últimas 24 h? (no Otto
 *  ni las plantillas automáticas). Entonces el chat es suyo y el agente calla. */
async function humanActive(chatId: number): Promise<boolean> {
  // Lo escrito antes de prender (o reanudar) el agente ya no cuenta: el trigger
  // chats_agent_reenabled_ack_human deja la hora en wa_support_ai_chats.human_seen_at.
  const { data: st } = await admin.from("wa_support_ai_chats").select("human_seen_at").eq("chat_id", chatId).maybeSingle();
  const dayAgo = Date.now() - 24 * 3600_000;
  const seen = st?.human_seen_at ? Date.parse(st.human_seen_at) : 0;
  const since = new Date(Math.max(dayAgo, seen)).toISOString();
  const { data: mine } = await admin.from("chat_messages").select("content, wa_message_id")
    .eq("chat_id", chatId).eq("is_mine", true).not("is_internal", "is", true).gte("created_at", since)
    .order("created_at", { ascending: false }).limit(30);
  const rows = (mine ?? []).filter((m) => !CS_TEMPLATE_RE.test(String(m.content ?? "")));
  if (!rows.length) return false;
  const ids = rows.map((m) => m.wa_message_id).filter(Boolean) as string[];
  if (ids.length < rows.length) return true; // sin wamid: lo escribió alguien desde la bandeja
  const [{ data: a }, { data: b }] = await Promise.all([
    admin.from("inbox_agent_log").select("wa_message_id").in("wa_message_id", ids),
    admin.from("wa_support_ai_log").select("wa_message_id").in("wa_message_id", ids),
  ]);
  const ai = new Set([...(a ?? []), ...(b ?? [])].map((x) => x.wa_message_id));
  return ids.some((id) => !ai.has(id));
}

async function persistSent(chatId: number, text: string, messageId: string | null): Promise<{ ok: boolean; messageId: string | null }> {
  // Persistir (si el eco del webhook ya guardó el mensaje, no duplicar).
  const now = new Date().toISOString();
  const echoed = messageId
    ? (await admin.from("chat_messages").select("id").eq("chat_id", chatId).eq("wa_message_id", messageId).limit(1)).data ?? []
    : [];
  if (!echoed.length) {
    const { data: ins } = await admin.from("chat_messages").insert({
      chat_id: chatId, content: text, is_mine: true, message_type: "text",
      wa_message_id: messageId, delivery_status: "sent",
    }).select("id").single();
    // Carrera con el eco (ambos insertaron a la vez): dejar solo nuestra fila.
    if (messageId && ins) {
      await admin.from("chat_messages").delete().eq("chat_id", chatId).eq("wa_message_id", messageId).neq("id", ins.id);
    }
  }
  await admin.from("chats").update({ last_message: text, last_message_at: now, last_message_is_mine: true }).eq("id", chatId);
  return { ok: true, messageId };
}

/** Toma el mensaje del cliente de forma atómica: si el webhook llegó repetido
 *  (TikTok a veces entrega dos veces), solo una invocación responde. */
async function claimTrigger(chatId: number, triggerMsgId: number | null): Promise<boolean> {
  if (!triggerMsgId) return false;
  const { data } = await admin.from("chats").update({ agent_replied_to: triggerMsgId })
    .eq("id", chatId).or(`agent_replied_to.is.null,agent_replied_to.lt.${triggerMsgId}`).select("id");
  return (data ?? []).length > 0;
}

/** ¿Puede responder ahora? Espera mientras alguien del equipo escribe. */
async function readyToReply(chatId: number, triggerMsgId: number | null): Promise<{ ok: boolean; reason?: string }> {
  const started = Date.now();
  while (true) {
    const chat = await chatState(chatId);
    if (!chat) return { ok: false, reason: "chat no existe" };
    if (chat.agent_enabled === false) return { ok: false, reason: "agente apagado en el chat" };
    const last = await lastCustomerMessageId(chatId);
    if (last !== triggerMsgId) return { ok: false, reason: "llegó otro mensaje (lo atiende esa invocación)" };
    if (chat.last_message_is_mine) return { ok: false, reason: "el equipo ya respondió" };
    const hold = chat.agent_hold_until ? Date.parse(chat.agent_hold_until) : 0;
    if (hold <= Date.now()) return { ok: true };
    if (Date.now() - started > HOLD_MAX_WAIT_MS) return { ok: false, reason: "el equipo sigue escribiendo" };
    await sleep(Math.min(hold - Date.now() + 500, 5000));
  }
}

async function handleInbound(chatId: number) {
  const chat = await chatState(chatId);
  const csWa = chat?.channel === "whatsapp" && chat?.channel_account_id === CS_WA_PNID;
  if (!chat || !(INBOUND_CHANNELS.includes(chat.channel) || csWa)) return { skipped: "canal no soportado" };
  if (chat.tenant_id !== SUPPORT_TENANT_ID) return { skipped: "tienda sin agente en canales" };
  if (csWa && !CS_WA_ON) return { skipped: "agente apagado en el WhatsApp de Customer Success" };
  const allow = csWa ? null : allowlist();
  if (allow && !allow.includes(chatId)) return { skipped: "chat fuera de la lista de prueba" };
  if (chat.agent_enabled === false) return { skipped: "agente apagado en el chat" };
  if (csWa && await humanActive(chatId)) {
    // Antes Otto callaba con el interruptor visible en "encendido" y el cliente
    // quedaba sin respuesta sin que nadie lo notara. Ahora lo apagamos de verdad:
    // la bandeja muestra "El agente IA está en pausa" + Reanudar IA.
    await admin.from("wa_support_ai_chats").upsert(
      { chat_id: chatId, pause_reason: "humano", updated_at: new Date().toISOString() },
      { onConflict: "chat_id" },
    );
    await admin.from("chats").update({ agent_enabled: false }).eq("id", chatId);
    return { skipped: "una persona del equipo está atendiendo este chat: interruptor apagado" };
  }

  // Debounce: si el cliente manda varios mensajes seguidos, responde solo al último.
  const trigger = await lastCustomerMessageId(chatId);
  await sleep(csWa ? CS_WA_DEBOUNCE_MS : DEBOUNCE_MS);
  const ready = await readyToReply(chatId, trigger);
  if (!ready.ok) return { skipped: ready.reason };
  if (!(await claimTrigger(chatId, trigger))) return { skipped: "otra invocación ya tomó este mensaje" };
  // "escribiendo…" desde que empieza a pensar: ese tiempo cuenta como tecleo.
  const typingSince = Date.now();
  if (csWa) EdgeRuntime.waitUntil(csReadTyping(chatId, trigger));

  const res = await fetch(`${SUPABASE_URL}/functions/v1/wa-support-agent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-internal-secret": SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
    body: JSON.stringify({ reply_only: true, chatId }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) {
    console.error("[inbox-agent] Otto falló", chatId, res.status, out.error);
    return { error: out.error ?? `Otto HTTP ${res.status}` };
  }
  if (out.skipped) return { skipped: `Otto: ${out.skipped}` };

  const texts: string[] = [
    ...((out.sent ?? []) as { text?: string }[]).map((s) => String(s.text ?? "").trim()),
    String(out.reply ?? "").trim(),
  ].filter(Boolean);
  // TikTok permite pocos mensajes por ventana: se junta todo en uno si cabe.
  const bubbles = chat.channel === "tiktok" && texts.join("\n\n").length <= MAX_LEN.tiktok
    ? [texts.join("\n\n")]
    : texts.flatMap((t) => splitText(t, MAX_LEN[chat.channel]));

  // Solo lo que falte para que no parezca instantáneo (casi siempre 0).
  if (csWa && bubbles.length) await sleep(Math.max(0, typingMs(bubbles[0]) - (Date.now() - typingSince)));

  // Re-chequeo justo antes de enviar (el equipo pudo tomar el chat mientras Otto pensaba).
  const again = await readyToReply(chatId, trigger);
  // Si Otto transfirió, él mismo apagó el agente: igual se manda su despedida.
  if (!again.ok && !(out.handoff && again.reason === "agente apagado en el chat")) return { skipped: again.reason };

  const sentIds: string[] = [];
  for (const [i, text] of bubbles.entries()) {
    if (csWa && i > 0) {
      // "escribiendo…" un momento antes de las burbujas siguientes, como una persona.
      await csReadTyping(chatId, trigger);
      await sleep(typingMs(text));
    }
    const r = await sendOnChannel(chat.channel, chatId, text);
    if (!r.ok) {
      console.error("[inbox-agent] envío falló", chatId, r.error);
      await admin.from("inbox_agent_log").insert({
        tenant_id: chat.tenant_id, chat_id: chatId, simulate: false, reply: `⚠️ No enviado: ${text}`,
        tools: [{ name: "send_error", output: r.error }], handoff: out.handoff?.reason ?? null, credits: 0,
        cost_usd: i === 0 ? out.cost_usd ?? 0 : 0,
      }).then(() => {}, () => {});
      return { error: r.error, sent: sentIds.length };
    }
    if (r.messageId) sentIds.push(r.messageId);
    await admin.from("inbox_agent_log").insert({
      tenant_id: chat.tenant_id, chat_id: chatId, simulate: false, wa_message_id: r.messageId, reply: text,
      tools: i === 0 ? out.tools ?? [] : [], handoff: i === 0 ? out.handoff?.reason ?? null : null,
      credits: 0, cost_usd: i === 0 ? out.cost_usd ?? 0 : 0,
    });
  }
  return { ok: true, sent: sentIds.length, handoff: out.handoff?.reason ?? null };
}

/** Reanudar: el equipo volvió a prender el agente en un chat de WhatsApp del
 *  tenant de soporte (trigger chats_agent_resume_reply). Si el cliente quedó
 *  esperando respuesta (su mensaje es el último y está dentro de las 24 h de
 *  WhatsApp), el agente lee la conversación y contesta. Si el último mensaje
 *  es nuestro, no dice nada: solo queda atento al próximo mensaje. */
async function resumeChat(chatId: number) {
  const chat = await chatState(chatId);
  if (!chat || chat.tenant_id !== SUPPORT_TENANT_ID || chat.channel !== "whatsapp") return { skipped: "no es un chat de WhatsApp de soporte" };
  if (chat.agent_enabled === false) return { skipped: "agente apagado en el chat" };
  const { data: last } = await admin.from("chat_messages").select("id, is_mine, content, wa_message_id, created_at")
    .eq("chat_id", chatId).not("is_internal", "is", true)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1);
  const m = last?.[0];
  if (!m || m.is_mine) return { skipped: "el cliente no está esperando respuesta" };
  if (Date.parse(m.created_at) < Date.now() - 23.5 * 3600_000) return { skipped: "pasaron más de 24 h (WhatsApp no deja escribir sin plantilla)" };
  const { data: auto } = await admin.rpc("cs_wa_looks_auto_reply", { p: String(m.content ?? "") });
  if (auto === true) return { skipped: "el último mensaje parece una respuesta automática" };

  if (chat.channel_account_id === CS_WA_PNID) return handleInbound(chatId);
  if (chat.channel_account_id === SUPPORT_WA_PNID) {
    const { data: c } = await admin.from("chats").select("customer_phone, customer_name").eq("id", chatId).maybeSingle();
    if (!c?.customer_phone) return { skipped: "chat sin teléfono" };
    const res = await fetch(`${SUPABASE_URL}/functions/v1/wa-support-agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": SERVICE_ROLE_KEY, Authorization: `Bearer ${SERVICE_ROLE_KEY}` },
      body: JSON.stringify({ chatId, from: c.customer_phone, wamid: m.wa_message_id, profileName: c.customer_name ?? undefined }),
    });
    return { forwarded: "wa-support-agent", status: res.status };
  }
  return { skipped: "número sin agente" };
}

/** Secreto del trigger de BD (Vault `customer_success_webhook_secret`). */
async function validCsSecret(secret: string | null): Promise<boolean> {
  if (!secret || secret.length < 16) return false;
  const { data } = await admin.rpc("internal_get_secret", { p_name: "customer_success_webhook_secret" });
  return !!data && data === secret;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  const body = await req.json().catch(() => ({}));
  try {
    if (body?.action === "inbound") {
      if (req.headers.get("x-internal-secret") !== SERVICE_ROLE_KEY && !(await validCsSecret(req.headers.get("x-webhook-secret")))) {
        return json({ error: "Forbidden" }, 403);
      }
      const chatId = Number(body.chatId);
      if (!chatId) return json({ error: "Falta chatId" }, 400);
      // 202 inmediato: el webhook no espera el debounce ni a Otto.
      EdgeRuntime.waitUntil(
        handleInbound(chatId)
          .then((r) => console.log("[inbox-agent] inbound", chatId, JSON.stringify(r)))
          .catch((e) => console.error("[inbox-agent] inbound error", chatId, e instanceof Error ? e.message : String(e))),
      );
      return json({ accepted: true }, 202);
    }
    if (body?.action === "resume") {
      if (req.headers.get("x-internal-secret") !== SERVICE_ROLE_KEY && !(await validCsSecret(req.headers.get("x-webhook-secret")))) {
        return json({ error: "Forbidden" }, 403);
      }
      const chatId = Number(body.chatId);
      if (!chatId) return json({ error: "Falta chatId" }, 400);
      EdgeRuntime.waitUntil(
        resumeChat(chatId)
          .then((r) => console.log("[inbox-agent] resume", chatId, JSON.stringify(r)))
          .catch((e) => console.error("[inbox-agent] resume error", chatId, e instanceof Error ? e.message : String(e))),
      );
      return json({ accepted: true }, 202);
    }
    if (body?.action === "simulate") {
      const tenantId = Number(body.tenantId);
      if (!(await memberOf(req, tenantId))) return json({ error: "No tienes acceso a esta tienda" }, 403);
      return json(await simulate(tenantId, body));
    }
    return json({ error: "Acción no soportada" }, 400);
  } catch (e) {
    console.error("[inbox-agent]", e instanceof Error ? e.message : String(e));
    return json({ error: "El agente no pudo responder. Intenta de nuevo." }, 500);
  }
});
