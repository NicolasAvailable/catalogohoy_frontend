/** El destino lo fija el webhook de #soporte. El modelo solo proporciona una síntesis. */
export async function notifySupport(tenantId: number, summary: unknown) {
  if (typeof summary !== "string") return { error: "Falta la mejora solicitada." };
  const detail = summary.replace(/https?:\/\/\S+/gi, "[enlace]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, "[correo]")
    .replace(/\+?\d[\d ()-]{6,}\d/g, "[número]")
    .replace(/\s+/g, " ").trim().slice(0, 450);
  if (!detail) return { error: "Falta la mejora solicitada." };
  const webhook = Deno.env.get("SLACK_SUPPORT_WEBHOOK")?.trim();
  if (!webhook) return { error: "Canal de soporte sin configurar." };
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
    if (response.ok && (await response.text()).trim() === "ok") return { sent: true };
    console.warn("[wa-store-bot] Slack soporte", response.status);
  } catch {
    console.warn("[wa-store-bot] Slack soporte no disponible");
  }
  return { error: "No se confirmó el aviso a soporte." };
}
