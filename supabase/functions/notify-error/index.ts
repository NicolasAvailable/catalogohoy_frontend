import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// Telemetría GENÉRICA de errores → canal de Slack de errores (el mismo de
// los eventos de import). La llama el front (fire-and-forget) desde dos
// ganchos centrales: el ErrorHandler global (errores no manejados, que
// también van a Sentry) y el parche de toast.error (todo error mostrado al
// usuario). También sirve para reportes server-side (source libre).
//
// A diferencia de notify-import-event acá se aceptan reportes SIN sesión
// (el catálogo público/checkout también rompe y eso importa): se etiquetan
// como "visitante". El front deduplica por mensaje y tope por sesión.
//
// Webhook: env SLACK_IMPORT_EVENTS_WEBHOOK (override) o el secret
// `slack_import_events_webhook` en Supabase Vault (RPC internal_get_secret).

const WEBHOOK_ENV = Deno.env.get("SLACK_IMPORT_EVENTS_WEBHOOK");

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

// Errores ESPERADOS mostrados al usuario (login inválido, límites del plan,
// créditos, validaciones): no son fallas de la app y no van al canal. El front
// ya los filtra (EXPECTED_USER_ERRORS en error-reporter.ts, mantener en sync);
// esto cubre bundles viejos en caché y la app móvil.
const BROWSER_NOISE =
  /IABInnerFrame|window\._META|observe is not a function/i;

const EXPECTED_USER_ERRORS = new RegExp(
  [
    "contraseña son inv", "email or password is invalid", "e-mail ou a senha",
    "mot de passe est invalide", "invalid login credentials",
    "email not confirmed", "usuario ya existe", "user already exists",
    "usuário já existe", "utilisateur existe déjà", "contraseña debe",
    "password must", "password should", "senha deve", "mot de passe doit",
    "límite emails", "enlace de verificación expiró",
    "l[ií]mite", "limit of", "limit reached", "plan's limit", "plan limit",
    "mejor[aá] (tu|el) plan", "mejora tu plan", "actualiza tu plan",
    "upgrade your plan", "upgrade do plano", "melhore seu plano",
    "améliorez votre plan", "planes pagos", "paid plans", "PLAN_LIMIT",
    "disponible en el plan", "available on the", "tu plan ha expirado",
    "no te alcanzan", "cr[eé]ditos? insuficientes", "not enough credits",
    "insufficient credits", "sin cr[eé]ditos", "compra más créditos",
    "buy more credits", "compre mais créditos", "achetez plus de crédits",
    "obligatori", "obrigatóri", "requerid", "is required", "no es válid",
    "is not valid", "não é válid", "n'est pas valide", "JPG, PNG",
    "No pudimos leer esta imagen", "No tienes permiso", "don't have permission",
    "não tem permissão", "n'avez pas la permission", "completa los campos",
    "Verifica tu conexi", "check your connection",
    "Ya existe otro producto con ese SKU", "valor duplicado",
  ].join("|"),
  "i",
);

const SOURCE_LABELS: Record<string, string> = {
  uncaught: "🧨 Error no manejado (front)",
  toast: "🟥 Error mostrado al usuario",
  email: "📧 Error de email",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  // Usuario si hay sesión; los visitantes anónimos también pueden reportar
  // (errores del catálogo público) — se etiquetan como visitante.
  let userLabel = "visitante (sin sesión)";
  const authHeader = req.headers.get("authorization");
  if (authHeader) {
    try {
      const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } },
      );
      const { data: { user } } = await supabase.auth.getUser();
      if (user) userLabel = user.email ?? user.id;
    } catch {
      /* queda como visitante */
    }
  }

  let body: {
    source?: string;
    message?: string;
    detail?: string;
    slug?: string;
    url?: string;
    version?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON" }, 400);
  }

  const source = String(body.source ?? "error").slice(0, 40);
  const message = String(body.message ?? "").slice(0, 500);
  const detail = String(body.detail ?? "").slice(0, 1000);
  const slug = String(body.slug ?? "").slice(0, 80);
  const url = String(body.url ?? "").slice(0, 300);
  const version = String(body.version ?? "").slice(0, 60);
  if (!message) {
    return jsonResponse({ success: false, error: "message requerido" }, 400);
  }

  if (source === "toast" && EXPECTED_USER_ERRORS.test(message)) {
    return jsonResponse({ success: true, skipped: "expected" });
  }

  // Ruido del navegador del visitante, no de la app (cubre bundles viejos en
  // caché; el front ya lo filtra en NOISE_PATTERNS de error-reporter.ts).
  if (source === "uncaught" && BROWSER_NOISE.test(message)) {
    return jsonResponse({ success: true, skipped: "noise" });
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  let webhook = WEBHOOK_ENV ?? null;
  if (!webhook) {
    const { data } = await admin.rpc("internal_get_secret", {
      p_name: "slack_import_events_webhook",
    });
    webhook = (data as string | null) ?? null;
  }
  if (!webhook) {
    console.log("webhook de Slack no configurado; reporte ignorado");
    return jsonResponse({ success: true, skipped: true });
  }

  const title = SOURCE_LABELS[source] ?? `⚪ ${source}`;
  const fields = [
    { type: "mrkdwn", text: `*Tienda:*\n${slug ? `<https://${slug}.catalogohoy.com|${slug}>` : "—"}` },
    { type: "mrkdwn", text: `*Usuario:*\n${userLabel}` },
  ];
  if (url) {
    fields.push({ type: "mrkdwn", text: `*URL:*\n${url}` });
  }

  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        blocks: [
          {
            type: "header",
            text: { type: "plain_text", text: title, emoji: true },
          },
          { type: "section", fields },
          {
            type: "section",
            text: { type: "mrkdwn", text: `*Error:*\n${message}` },
          },
          ...(detail
            ? [{
              type: "section",
              text: { type: "mrkdwn", text: `\`\`\`${detail}\`\`\`` },
            }]
            : []),
          {
            type: "context",
            elements: [{
              type: "mrkdwn",
              text: `notify-error · ${version || "sin versión"} · ${new Date().toISOString()}`,
            }],
          },
        ],
      }),
    });
    if (!res.ok) {
      console.error("slack webhook error:", res.status, await res.text());
    }
  } catch (e) {
    console.error("slack webhook fetch failed:", e);
  }

  // Siempre 200: la telemetría jamás debe hacer fallar al caller.
  return jsonResponse({ success: true });
});
