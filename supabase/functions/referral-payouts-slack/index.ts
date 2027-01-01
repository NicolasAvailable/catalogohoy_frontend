import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Avisos del programa de referidos → Slack (#referidos).
//  - { event: 'requested', payout_id }: lo dispara el trigger
//    trg_referral_payout_notify al crear una solicitud de retiro en efectivo.
//  - { event: 'weekly' }: lo dispara el cron referral-payouts-weekly los
//    viernes 8:00 (Caracas) con el resumen de lo que toca pagar hoy.
// No publica cédula, banco ni cuentas: esos datos se ven en el panel interno.
// Webhook: SLACK_REFERRALS_WEBHOOK (canal #referidos); si no existe aún, cae
// en SLACK_PAYMENTS_WEBHOOK_URL.

const PANEL_URL = "https://catalogohoy-internal.vercel.app/referidos";

const METHOD_LABELS: Record<string, string> = {
  pago_movil: "📲 Pago Móvil",
  binance: "🟡 Binance Pay",
  zelle: "💵 Zelle",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const usd = (n: number) => `$${Number(n ?? 0).toFixed(2)}`;

/** "viernes 19 de diciembre" a partir de una fecha YYYY-MM-DD. */
function longDate(isoDate: string | null): string {
  if (!isoDate) return "sin fecha";
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("es-VE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Fecha de hoy en Caracas como YYYY-MM-DD. */
function todayCaracas(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Caracas" })
    .format(new Date());
}

async function postToSlack(text: string, blocks: unknown[]): Promise<boolean> {
  const url = Deno.env.get("SLACK_REFERRALS_WEBHOOK") ??
    Deno.env.get("SLACK_PAYMENTS_WEBHOOK_URL");
  if (!url) return false;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, blocks }),
  });
  return res.ok;
}

const panelButton = {
  type: "actions",
  elements: [{
    type: "button",
    text: { type: "plain_text", text: "Abrir Referidos y retiros", emoji: true },
    url: PANEL_URL,
    style: "primary",
  }],
};

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  try {
    const payload = await req.json().catch(() => ({}));
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    if (payload.event === "requested") {
      const id = Number(payload.payout_id);
      if (!id) return json({ ok: false, skipped: "missing payout_id" });

      const { data: p } = await admin
        .from("referral_payouts")
        .select("id, tenant_id, amount_usd, method, status, requested_at, scheduled_for")
        .eq("id", id)
        .maybeSingle();
      // Solo solicitudes recién creadas: evita reenvíos si alguien llama a mano.
      const fresh = p && Date.now() - new Date(p.requested_at).getTime() < 15 * 60_000;
      if (!p || p.status !== "requested" || p.method === "credit" || !fresh) {
        return json({ ok: true, skipped: "not a fresh cash request" });
      }

      const { data: t } = await admin
        .from("tenants").select("name, slug").eq("id", p.tenant_id).maybeSingle();

      const when = longDate(p.scheduled_for);
      const text = `💸 Nueva solicitud de retiro: ${usd(p.amount_usd)} de ${t?.name ?? "tienda"} (se paga el ${when})`;
      const ok = await postToSlack(text, [
        { type: "header", text: { type: "plain_text", text: "💸 Nueva solicitud de retiro", emoji: true } },
        {
          type: "section",
          fields: [
            { type: "mrkdwn", text: `*🏪 Tienda:*\n${t?.name ?? "N/A"} (${t?.slug ?? p.tenant_id})` },
            { type: "mrkdwn", text: `*💰 Monto:*\n${usd(p.amount_usd)}` },
            { type: "mrkdwn", text: `*🏦 Método:*\n${METHOD_LABELS[p.method] ?? p.method}` },
            { type: "mrkdwn", text: `*📅 Se paga el:*\n${when}` },
          ],
        },
        {
          type: "context",
          elements: [{ type: "mrkdwn", text: `Retiro #${p.id}. Los datos de pago están en el panel interno.` }],
        },
        panelButton,
      ]);
      return json({ ok });
    }

    if (payload.event === "weekly") {
      const today = todayCaracas();
      const { data: rows } = await admin
        .from("referral_payouts")
        .select("id, tenant_id, amount_usd, method, scheduled_for")
        .eq("status", "requested")
        .neq("method", "credit")
        .lte("scheduled_for", today)
        .order("scheduled_for");

      const list = rows ?? [];
      if (list.length === 0) {
        const ok = await postToSlack("Hoy no hay retiros de referidos por pagar.", [
          { type: "section", text: { type: "mrkdwn", text: "✅ *Viernes de pagos:* hoy no hay retiros de referidos por pagar." } },
        ]);
        return json({ ok, count: 0 });
      }

      const ids = [...new Set(list.map((r) => r.tenant_id))];
      const { data: tenants } = await admin.from("tenants").select("id, name").in("id", ids);
      const names = new Map((tenants ?? []).map((t) => [t.id, t.name]));
      const total = list.reduce((s, r) => s + Number(r.amount_usd), 0);
      const lines = list.slice(0, 30).map((r) => {
        const late = r.scheduled_for < today ? " ⚠️ atrasado" : "";
        return `• ${names.get(r.tenant_id) ?? r.tenant_id}: *${usd(r.amount_usd)}* por ${METHOD_LABELS[r.method] ?? r.method}${late}`;
      });
      if (list.length > 30) lines.push(`… y ${list.length - 30} más`);

      const text = `🗓️ Viernes de pagos: ${list.length} retiros por ${usd(total)}`;
      const ok = await postToSlack(text, [
        { type: "header", text: { type: "plain_text", text: "🗓️ Viernes de pagos de referidos", emoji: true } },
        { type: "section", text: { type: "mrkdwn", text: `Hoy toca pagar *${list.length}* retiro(s) por *${usd(total)}*:\n${lines.join("\n")}` } },
        panelButton,
      ]);
      return json({ ok, count: list.length, total });
    }

    return json({ ok: false, skipped: "unknown event" }, 400);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
