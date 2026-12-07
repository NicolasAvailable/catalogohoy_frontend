import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

// =============================================================================
// wa-support-resume — Otto retoma chats que una persona tomó y dejó sin responder.
//
// Cuando alguien del equipo responde en un chat de WhatsApp del soporte, Otto
// (wa-support-agent) apaga el interruptor del chat con pause_reason "humano".
// Si después el cliente escribe y nadie le contesta en RESUME_AFTER_MIN
// minutos, esta función prende el interruptor, deja una nota interna y le pide
// a wa-support-agent que responda como a un mensaje nuevo.
//
// Solo pausas "humano" (un handoff_to_human de Otto no se retoma solo), solo
// WhatsApp del tenant de soporte, y solo mensajes de hasta RESUME_MAX_AGE_MIN
// minutos (no revive conversaciones viejas).
//
// Lo llama pg_cron cada minuto con `x-webhook-secret` = secreto del Vault
// `wa_support_resume_secret` (la función lo lee con internal_get_secret).
// Body: {} | { dry_run: true } (solo lista) | { chat_id } (limita a un chat).
// Deploy con verify_jwt=false (auth propia).
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPPORT_TENANT_ID = Number(Deno.env.get("WA_SUPPORT_TENANT_ID") ?? 6);
const RESUME_AFTER_MIN = Number(Deno.env.get("WA_SUPPORT_AI_RESUME_MIN") ?? 15);
const RESUME_MAX_AGE_MIN = Number(Deno.env.get("WA_SUPPORT_AI_RESUME_MAX_AGE_MIN") ?? 60);

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const phoneDigits = (v?: string | null) =>
  v && /^[+\d() .-]+$/.test(v) ? v.replace(/\D/g, "") || null : null;
const scopedId = (v?: string | null) => (v && /^[A-Z]{2}\.[a-zA-Z0-9]{1,128}$/.test(v) ? v : null);
const ts = (v?: string | null) => (v ? new Date(v).getTime() : 0);

type Row = { chatId: number; minutes: number; action: string };

async function run(b: { dry_run?: boolean; chat_id?: number }) {
  let q = admin.from("wa_support_ai_chats").select("chat_id, human_seen_at, last_reply_at").eq("pause_reason", "humano");
  if (b.chat_id) q = q.eq("chat_id", Number(b.chat_id));
  const { data: paused, error } = await q;
  if (error) throw new Error(error.message);
  const out: Row[] = [];
  for (const p of paused ?? []) {
    const chatId = Number(p.chat_id);
    // Otto ya respondió después de que la persona tomó el chat: la pausa es
    // vieja (alguien lo volvió a prender). Si ahora está apagado, fue a mano.
    if (ts(p.last_reply_at) > ts(p.human_seen_at)) {
      out.push({ chatId, minutes: 0, action: "pausa vieja: se limpia" });
      if (!b.dry_run) await admin.from("wa_support_ai_chats").update({ pause_reason: null }).eq("chat_id", chatId).eq("pause_reason", "humano");
      continue;
    }
    const { data: chat } = await admin.from("chats")
      .select("tenant_id, channel, customer_phone, external_user_id, customer_name").eq("id", chatId).maybeSingle();
    if (!chat || Number(chat.tenant_id) !== SUPPORT_TENANT_ID || (chat.channel ?? "whatsapp") !== "whatsapp") continue;
    const { data: last } = await admin.from("chat_messages").select("is_mine, wa_message_id, created_at")
      .eq("chat_id", chatId).not("is_internal", "is", true).order("created_at", { ascending: false }).limit(1);
    const m = last?.[0];
    if (!m || m.is_mine) continue; // el equipo ya contestó
    if (ts(m.created_at) <= ts(p.human_seen_at)) continue;
    const minutes = Math.floor((Date.now() - ts(m.created_at)) / 60_000);
    if (minutes < RESUME_AFTER_MIN || minutes > RESUME_MAX_AGE_MIN) continue;
    const from = phoneDigits(chat.customer_phone) ?? scopedId(chat.external_user_id) ?? scopedId(chat.customer_phone);
    if (!from || !m.wa_message_id) continue;
    if (b.dry_run) { out.push({ chatId, minutes, action: "retomaría" }); continue; }

    // Lo que ya escribió el equipo cuenta como visto (que Otto no vuelva a
    // apagarse por esos mismos mensajes). Solo sigue quien cambia la pausa.
    const { data: mine } = await admin.from("chat_messages").select("created_at").eq("chat_id", chatId)
      .eq("is_mine", true).not("is_internal", "is", true).order("created_at", { ascending: false }).limit(1);
    const { data: claimed } = await admin.from("wa_support_ai_chats").update({
      pause_reason: null,
      human_seen_at: mine?.[0]?.created_at ?? p.human_seen_at,
      updated_at: new Date().toISOString(),
    }).eq("chat_id", chatId).eq("pause_reason", "humano").select("chat_id");
    if (!(claimed ?? []).length) continue;
    await admin.from("chats").update({ agent_enabled: true }).eq("id", chatId);
    await admin.from("chat_messages").insert({
      chat_id: chatId, is_mine: true, is_internal: true, message_type: "text",
      content: `🤖 IA: el cliente llevaba ${minutes} min sin respuesta del equipo. Otto retomó la conversación.`,
    });
    const r = await fetch(`${SUPABASE_URL}/functions/v1/wa-support-agent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": SERVICE_ROLE_KEY },
      body: JSON.stringify({ chatId, from, wamid: m.wa_message_id, profileName: chat.customer_name ?? undefined }),
    });
    console.log("[wa-support-resume] retomó", chatId, `${minutes} min`, r.status);
    out.push({ chatId, minutes, action: `retomado (${r.status})` });
  }
  return { resume_after_min: RESUME_AFTER_MIN, max_age_min: RESUME_MAX_AGE_MIN, chats: out };
}

let secretCache: string | null = null;
async function cronSecret(): Promise<string> {
  if (secretCache) return secretCache;
  const { data } = await admin.rpc("internal_get_secret", { p_name: "wa_support_resume_secret" });
  secretCache = typeof data === "string" ? data : "";
  return secretCache;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  const secret = req.headers.get("x-webhook-secret") ?? "";
  const expected = await cronSecret();
  const ok = (expected.length >= 24 && secret === expected) || req.headers.get("x-internal-secret") === SERVICE_ROLE_KEY;
  if (!ok) return json({ error: "Forbidden" }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    return json(await run(body ?? {}));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
