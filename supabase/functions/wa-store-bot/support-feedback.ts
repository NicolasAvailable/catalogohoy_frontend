import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

/**
 * Mejora pedida por un comerciante (tool suggest_assistant_improvement).
 * 1. Se GUARDA en `wa_assistant_requests` (status pending): de ahí la toma la
 *    tarea programada que las implementa. Antes solo iba a Slack y se perdía.
 * 2. Se avisa a #soporte por el webhook de Slack (best effort).
 * El destino lo fija el servidor; el modelo solo proporciona una síntesis.
 */
export async function notifySupport(admin: SupabaseClient, tenantId: number, summary: unknown) {
  if (typeof summary !== "string") return { error: "Falta la mejora solicitada." };
  const detail = summary.replace(/https?:\/\/\S+/gi, "[enlace]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[correo]")
    .replace(/\+?\d[\d ()-]{6,}\d/g, "[número]")
    .replace(/\s+/g, " ").trim().slice(0, 450);
  if (!detail) return { error: "Falta la mejora solicitada." };

  const { data: saved, error: saveError } = await admin.from("wa_assistant_requests")
    .insert({ tenant_id: tenantId, summary: detail }).select("id").single();
  if (saveError) console.warn("[wa-store-bot] no se guardó la mejora", saveError.message);

  const slackSent = await postToSlack(tenantId, detail);
  if (saved && slackSent) await admin.from("wa_assistant_requests").update({ slack_sent: true }).eq("id", saved.id);
  if (saved || slackSent) return { sent: true };
  return { error: "No se confirmó el aviso a soporte." };
}

async function postToSlack(tenantId: number, detail: string): Promise<boolean> {
  const webhook = Deno.env.get("SLACK_SUPPORT_WEBHOOK")?.trim();
  if (!webhook) return false;
  const heading = "Mejora solicitada desde WhatsApp · Tienda #" + tenantId;
  try {
    const response = await fetch(webhook, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(4000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: heading, unfurl_links: false, unfurl_media: false,
        blocks: [
          { type: "header", text: { type: "plain_text", text: heading } },
          { type: "section", text: { type: "plain_text", text: detail } },
        ],
      }),
    });
    if (response.ok && (await response.text()).trim() === "ok") return true;
    console.warn("[wa-store-bot] Slack soporte", response.status);
  } catch {
    console.warn("[wa-store-bot] Slack soporte no disponible");
  }
  return false;
}
