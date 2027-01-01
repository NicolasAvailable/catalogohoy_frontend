// Plantilla: reemplazar __COMMIT_SHA__ y __STAGING_SECRET__ (openssl rand -hex 24; no commitearlo).
// Body: { messages: [{ text, wait_ms }], settle_ms } → crea un chat de prueba en el tenant 6
// con un pnid falso, entrega cada mensaje como el trigger de BD y devuelve los tiempos
// (ms desde el primer mensaje). Borra el chat al terminar. Admite pruebas en paralelo: cada
// una usa su propio teléfono falso y solo lee lo capturado para él.
import { FAKE_PNID } from "./patch.ts";
import "https://cdn.jsdelivr.net/gh/NicolasAvailable/catalogohoy_frontend@__COMMIT_SHA__/supabase/functions/inbox-agent/index.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const SECRET = "__STAGING_SECRET__";
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, KEY);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

g.__realServe(async (req: Request) => {
  if (req.headers.get("x-staging-secret") !== SECRET) return new Response("Forbidden", { status: 403 });
  const b = await req.json();
  const run = `999${String(crypto.getRandomValues(new Uint32Array(1))[0]).padStart(10, "0")}`;
  // deno-lint-ignore no-explicit-any
  const mine = () => g.__captured.filter((c: any) => c.key.includes(run));
  const { data: chat, error } = await admin.from("chats").insert({
    tenant_id: 6, customer_name: "PRUEBA velocidad (no responder)", customer_phone: run,
    channel: "whatsapp", channel_account_id: FAKE_PNID,
  }).select("id").single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const t0 = Date.now();
  const events: unknown[] = [];
  try {
    for (const m of b.messages) {
      await sleep(m.wait_ms ?? 0);
      events.push({ at: Date.now() - t0, kind: "client", text: m.text });
      await admin.from("chat_messages").insert({ chat_id: chat.id, content: m.text, is_mine: false, message_type: "text", wa_message_id: `wamid.staging.${run}.${crypto.randomUUID()}` });
      await admin.from("chats").update({ last_message: m.text, last_message_is_mine: false }).eq("id", chat.id);
      await g.__handler(new Request("https://staging.invalid/", {
        method: "POST", headers: { "x-internal-secret": KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "inbound", chatId: chat.id }),
      }));
    }
    // Hasta 12 s sin nada nuevo después de una respuesta (detecta respuestas dobles), o el tope.
    const end = Date.now() + (b.settle_ms ?? 35_000);
    while (Date.now() < end) {
      await sleep(500);
      // deno-lint-ignore no-explicit-any
      const last = mine().filter((c: any) => c.kind === "text").at(-1);
      if (last && Date.now() - last.at > 12_000) break;
    }
    // deno-lint-ignore no-explicit-any
    for (const c of mine()) events.push({ ...c, at: c.at - t0 } as any);
    return Response.json({ events });
  } finally {
    await admin.from("inbox_agent_log").delete().eq("chat_id", chat.id);
    await admin.from("wa_support_ai_log").delete().eq("chat_id", chat.id);
    await admin.from("wa_support_ai_chats").delete().eq("chat_id", chat.id);
    await admin.from("chat_messages").delete().eq("chat_id", chat.id);
    await admin.from("chats").delete().eq("id", chat.id);
  }
});
