import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// =============================================================================
// avisos-outbound-sync — texto de las plantillas del número de AVISOS.
//
// La bandeja de soporte muestra lo que el número de Avisos le mandó a cada
// cliente (ver migración 20261210130000_avisos_outbound_in_inbox.sql). Los
// envíos se loguean en whatsapp_notification_logs solo con el nombre de la
// plantilla y sus variables; el texto de cada plantilla vive en Meta. Esta
// función lo copia a wa_template_bodies para poder armar el mensaje en SQL.
//
//   {}                       → sincroniza las plantillas de la WABA (cron diario)
//   { backfill: true, days } → además trae el historial a TODOS los chats de
//                              Avisos existentes (avisos_sync_chat)
//
// Auth: header x-webhook-secret = Vault `whatsapp_webhook_secret`.
// Deploy con verify_jwt=false.
// =============================================================================

const WABA_ID = Deno.env.get("WHATSAPP_WABA_ID") ?? "1038950559044032";
const API_VERSION = Deno.env.get("WHATSAPP_API_VERSION") ?? "v21.0";
const SUPPORT_TENANT_ID = 6;

// deno-lint-ignore no-explicit-any
type Json = any;

function json(body: Json, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function fetchTemplates(): Promise<Json[]> {
  const out: Json[] = [];
  let url: string | null =
    `https://graph.facebook.com/${API_VERSION}/${WABA_ID}/message_templates?fields=name,status,category,language,components&limit=100`;
  for (let page = 0; url && page < 20; page++) {
    const res: Response = await fetch(url, { headers: { Authorization: `Bearer ${Deno.env.get("WHATSAPP_TOKEN")}` } });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Meta ${res.status}: ${JSON.stringify(body?.error ?? body).slice(0, 300)}`);
    out.push(...(body?.data ?? []));
    url = body?.paging?.next ?? null;
  }
  return out;
}

function toRow(t: Json) {
  const comps: Json[] = Array.isArray(t.components) ? t.components : [];
  const header = comps.find((c) => c.type === "HEADER");
  const body = comps.find((c) => c.type === "BODY");
  const footer = comps.find((c) => c.type === "FOOTER");
  const buttons = comps.find((c) => c.type === "BUTTONS");
  return {
    name: t.name,
    language: t.language ?? "es",
    category: t.category ?? null,
    status: t.status ?? null,
    header: header?.format === "TEXT" ? header.text ?? null : null,
    header_format: header?.format ?? null,
    // Las de autenticación no traen texto en el body: Meta lo fija.
    body: body?.text ?? (t.category === "AUTHENTICATION" ? "*{{1}}* es tu código de verificación." : null),
    footer: footer?.text ?? null,
    buttons: (buttons?.buttons ?? []).map((b: Json) => ({ type: b.type, text: b.text })),
    synced_at: new Date().toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: secret } = await admin.rpc("internal_get_secret", { p_name: "whatsapp_webhook_secret" });
  if (!secret || req.headers.get("x-webhook-secret") !== secret) return json({ error: "unauthorized" }, 401);

  const input = await req.json().catch(() => ({}));
  try {
    const rows = (await fetchTemplates()).map(toRow).filter((r) => r.name);
    if (rows.length) {
      const { error } = await admin.from("wa_template_bodies").upsert(rows, { onConflict: "name,language" });
      if (error) throw new Error(error.message);
    }

    let backfilled: number | null = null;
    if (input?.backfill) {
      const days = Math.min(Math.max(Number(input.days) || 30, 1), 90);
      const { data: key } = await admin.rpc("avisos_account_key");
      const { data: chats } = await admin.from("chats").select("id")
        .eq("tenant_id", SUPPORT_TENANT_ID).eq("channel", "whatsapp").eq("channel_account_id", key);
      backfilled = 0;
      for (const c of chats ?? []) {
        const { data: n } = await admin.rpc("avisos_sync_chat", { p_chat_id: c.id, p_days: days });
        backfilled += Number(n) || 0;
      }
    }
    return json({ ok: true, templates: rows.length, backfilled });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
