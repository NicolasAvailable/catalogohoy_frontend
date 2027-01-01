// Plantilla: reemplazar __COMMIT_SHA__ y __STAGING_SECRET__ (openssl rand -hex 24; no commitearlo).
// Body: { simulate: true, ... } → simulación normal de Otto.
//       { phone, name, messages: [{ text, wait_ms }] } → crea un chat en la tienda demo 1997 y
//       entrega cada mensaje como wa-webhook (inserta la fila y llama al handler), esperando
//       wait_ms antes de cada uno. Devuelve la conversación final y borra el chat.
import "./patch.ts";
import "https://cdn.jsdelivr.net/gh/NicolasAvailable/catalogohoy_frontend@__COMMIT_SHA__/supabase/functions/wa-support-agent/index.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const SECRET = "__STAGING_SECRET__";
const DEMO_TENANT = 1997;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(Deno.env.get("SUPABASE_URL")!, KEY);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const call = (body: unknown): Promise<Response> =>
  g.__handler(new Request("https://staging.invalid/", {
    method: "POST", headers: { "x-internal-secret": KEY, "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));

g.__realServe(async (req: Request) => {
  if (req.headers.get("x-staging-secret") !== SECRET) return new Response("Forbidden", { status: 403 });
  const b = await req.json();
  if (b.simulate) return call(b);
  g.__captured.length = 0;
  const { data: chat, error } = await admin.from("chats").insert({
    tenant_id: DEMO_TENANT, customer_name: b.name, customer_phone: b.phone, channel: "whatsapp",
  }).select("id").single();
  if (error) return Response.json({ error: error.message }, { status: 500 });
  try {
    for (const m of b.messages) {
      await sleep(m.wait_ms ?? 0);
      const wamid = `wamid.staging.${crypto.randomUUID()}`;
      await admin.from("chat_messages").insert({ chat_id: chat.id, content: m.text, is_mine: false, message_type: "text", wa_message_id: wamid });
      await call({ chatId: chat.id, from: b.phone, wamid, profileName: b.name });
    }
    await sleep(b.settle_ms ?? 45_000);
    const { data: rows } = await admin.from("chat_messages").select("content, is_mine, is_internal, created_at").eq("chat_id", chat.id).order("created_at");
    return Response.json({ messages: rows, captured: g.__captured });
  } finally {
    await admin.from("wa_support_ai_log").delete().eq("chat_id", chat.id);
    await admin.from("wa_support_ai_chats").delete().eq("chat_id", chat.id);
    await admin.from("chat_messages").delete().eq("chat_id", chat.id);
    await admin.from("chats").delete().eq("id", chat.id);
  }
});
