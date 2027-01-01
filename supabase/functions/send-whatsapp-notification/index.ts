import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// W2 — Envío de notificaciones vía Meta WhatsApp Cloud API.
// Brief: https://linear.app/catalogo-hoy/document/brief-notificaciones-whatsapp-74d716883654
// Issue: CAT-14. La invocan server-to-server (trigger de orders CAT-16, cron CAT-18),
// por eso autentica con x-webhook-secret en vez del JWT de usuario.

const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN");
const WHATSAPP_PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
const WHATSAPP_API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const WHATSAPP_WEBHOOK_SECRET = Deno.env.get("WHATSAPP_WEBHOOK_SECRET");

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-webhook-secret",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

// Meta espera el destino en E.164 sólo dígitos (sin '+', espacios ni guiones).
// La orden guarda phone como "+58 4141234567" → lo normalizamos.
function toE164Digits(raw: string): string {
  return raw.replace(/\D/g, "");
}

type Payload = {
  tenantId: number;
  to: string;
  templateType:
    | "order_received"
    | "order_completed"
    | "plan_expiring"
    | "payment_failed"
    // Customer success (CatalogoHoy → comerciante). No se configuran por tenant:
    // el nombre del template es fijo en la WABA de la plataforma (ver CS_TEMPLATES).
    | "order_pending_reminder"
    | "activation_no_product"
    | "setup_missing_whatsapp"
    // Win-back: plan vencido → invitación a renovar (blast puntual, interno).
    | "plan_expired_winback"
    // Lanzamiento app móvil: aviso de disponibilidad en App Store / Play Store.
    | "app_launch_announcement"
    // Facturas de proveedores por vencer / vencidas (send-expense-reminders).
    | "expense_due_reminder";
  // Parámetros posicionales del body del template aprobado ({{1}}, {{2}}, ...).
  variables?: string[];
  // Valor del botón URL dinámico (índice 0), p.ej. el order id para `/o/{{1}}`.
  urlButtonParam?: string | null;
};

// Templates de customer success propios de CatalogoHoy: su nombre en Meta es el
// mismo para todos los tenants, así que se resuelven acá y NO por
// whatsapp_notification_settings (que es para los avisos del comerciante a SUS
// clientes). Siempre habilitados; el gate lo hace el cron que los dispara.
const CS_TEMPLATES: Record<string, { name: string; lang: string }> = {
  order_pending_reminder: { name: "order_pending_reminder", lang: "es" },
  activation_no_product: { name: "activation_no_product", lang: "es" },
  setup_missing_whatsapp: { name: "setup_missing_whatsapp", lang: "es" },
  plan_expired_winback: { name: "plan_expired_winback", lang: "es" },
  app_launch_announcement: { name: "app_launch_announcement", lang: "es" },
  // UTILITY: aviso de facturas de proveedores (Gastos y facturas).
  expense_due_reminder: { name: "expense_due_reminder", lang: "es" },
};

// Marketing deshabilitado (2026-09-01, pedido del dueño): el número solo envía
// notificaciones UTILITY/transaccionales. Estos template_types son categoría
// MARKETING en Meta (order_pending_reminder, plan_expiry_warning) o nudges de
// re-engagement. Se saltan con status "skipped". Los EMAILS de esos mismos
// crones (plan-expiry / customer-success) NO se ven afectados. Reversible:
// vaciar este set para reactivar.
// plan_expired_winback (MARKETING) queda FUERA del set a propósito: es la
// excepción aprobada para el blast de reactivación a clientes vencidos
// (2026-10-05); lo dispara solo la utilidad interna, ningún cron.
// app_launch_announcement (MARKETING) también queda FUERA: blast puntual del
// lanzamiento de la app móvil (2026-10-18), disparado solo por wa-launch-admin.
const MARKETING_DISABLED = new Set<string>([
  "order_pending_reminder",
  "plan_expiring",
  "activation_no_product",
  "setup_missing_whatsapp",
]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // 1) Auth server-to-server.
  if (
    !WHATSAPP_WEBHOOK_SECRET ||
    req.headers.get("x-webhook-secret") !== WHATSAPP_WEBHOOK_SECRET
  ) {
    return jsonResponse({ success: false, error: "Unauthorized" }, 401);
  }

  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) {
    console.error("WhatsApp Cloud API env vars not configured");
    return jsonResponse(
      { success: false, error: "WhatsApp not configured" },
      500,
    );
  }

  let body: Payload;
  try {
    body = (await req.json()) as Payload;
  } catch {
    return jsonResponse({ success: false, error: "Invalid JSON" }, 400);
  }

  const { tenantId, to, templateType, variables = [], urlButtonParam } = body;
  if (!tenantId || !to || !templateType) {
    return jsonResponse(
      { success: false, error: "Missing tenantId, to or templateType" },
      400,
    );
  }

  // 2) Resolver la config del tenant (template + enabled) con service role.
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Log best-effort de cada intento → tabla whatsapp_notification_logs.
  // Alimenta el panel interno (tipo Resend). Nunca rompe el envío: si el
  // insert falla, sólo se loguea a consola.
  async function logAttempt(fields: {
    status: "sent" | "failed" | "skipped";
    recipient: string;
    messageId?: string | null;
    error?: string | null;
  }): Promise<void> {
    try {
      await admin.from("whatsapp_notification_logs").insert({
        tenant_id: tenantId,
        template_type: templateType,
        recipient: fields.recipient,
        status: fields.status,
        message_id: fields.messageId ?? null,
        error: fields.error ?? null,
        variables: variables,
        url_button_param: urlButtonParam ?? null,
      });
    } catch (err) {
      console.error("whatsapp log insert failed:", err);
    }
  }

  const phone = toE164Digits(to);
  if (phone.length < 8) {
    await logAttempt({ status: "failed", recipient: to, error: "Invalid phone" });
    return jsonResponse({ success: false, error: "Invalid phone" }, 400);
  }

  // Gate de marketing: solo utility/transaccionales salen por WhatsApp.
  if (MARKETING_DISABLED.has(templateType)) {
    await logAttempt({ status: "skipped", recipient: phone, error: "marketing deshabilitado" });
    return jsonResponse({ success: true, skipped: true, reason: "marketing_disabled" });
  }

  // Customer success: template fijo de la plataforma (no per-tenant). El resto
  // (avisos del comerciante) se resuelve por whatsapp_notification_settings.
  const cs = CS_TEMPLATES[templateType];
  let templateName: string;
  let languageCode: string;

  if (cs) {
    templateName = cs.name;
    languageCode = cs.lang;
  } else {
    const { data: setting, error: settingError } = await admin
      .from("whatsapp_notification_settings")
      .select("enabled, meta_template_name, language_code")
      .eq("tenant_id", tenantId)
      .eq("type", templateType)
      .maybeSingle();

    if (settingError) {
      console.error("settings lookup error:", settingError.message);
      await logAttempt({
        status: "failed",
        recipient: phone,
        error: "settings lookup failed",
      });
      return jsonResponse({ success: false, error: "settings lookup failed" }, 500);
    }

    // Sin config o deshabilitado → skip silencioso (no es un error).
    if (!setting || !setting.enabled) {
      await logAttempt({
        status: "skipped",
        recipient: phone,
        error: setting ? "notificación deshabilitada" : "sin configuración",
      });
      return jsonResponse({ success: true, skipped: true });
    }

    // Plan Gratis: sin avisos de órdenes por WhatsApp (el panel ya lo muestra
    // bloqueado; acá se hace cumplir también para la config que quedó guardada
    // del signup, de la prueba o de un plan anterior). La prueba tiene plan_id
    // pago, así que sí los recibe. Los avisos de cobro no se tocan. Si falla la
    // consulta se envía igual: no perder un pedido de una tienda que paga.
    if (templateType === "order_received" || templateType === "order_completed") {
      const { data: tenant, error: planError } = await admin
        .from("tenants")
        .select("plan_id")
        .eq("id", tenantId)
        .maybeSingle();
      if (planError) console.error("plan lookup error:", planError.message);
      if (tenant && (tenant.plan_id ?? "gratis") === "gratis") {
        await logAttempt({ status: "skipped", recipient: phone, error: "plan gratis" });
        return jsonResponse({ success: true, skipped: true, reason: "free_plan" });
      }
    }
    templateName = setting.meta_template_name;
    languageCode = setting.language_code ?? "es";
  }

  // 3) Enviar el template vía Meta Cloud API.
  const metaUrl =
    `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const components: Record<string, unknown>[] = [];
  if (variables.length) {
    components.push({
      type: "body",
      parameters: variables.map((text) => ({ type: "text", text })),
    });
  }
  // Botón URL dinámico (índice 0): el valor se appendea a la base fija del template.
  if (urlButtonParam) {
    components.push({
      type: "button",
      sub_type: "url",
      index: "0",
      parameters: [{ type: "text", text: urlButtonParam }],
    });
  }

  const metaPayload = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: {
      name: templateName,
      language: { code: languageCode },
      components,
    },
  };

  try {
    const res = await fetch(metaUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${WHATSAPP_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(metaPayload),
    });

    const result = await res.json();

    if (!res.ok) {
      console.error("Meta API error:", res.status, JSON.stringify(result));
      await logAttempt({
        status: "failed",
        recipient: phone,
        error: JSON.stringify(result?.error ?? result).slice(0, 1000),
      });
      return jsonResponse(
        { success: false, status: res.status, error: result?.error ?? result },
        502,
      );
    }

    const messageId = result?.messages?.[0]?.id ?? null;
    await logAttempt({ status: "sent", recipient: phone, messageId });
    return jsonResponse({ success: true, messageId });
  } catch (err) {
    console.error("send-whatsapp-notification error:", err);
    await logAttempt({ status: "failed", recipient: phone, error: String(err) });
    return jsonResponse({ success: false, error: String(err) }, 500);
  }
});
