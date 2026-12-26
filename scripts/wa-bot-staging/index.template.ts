import "./patch.ts";
import "https://cdn.jsdelivr.net/gh/NicolasAvailable/catalogohoy_frontend@__COMMIT_SHA__/supabase/functions/wa-store-bot/index.ts";
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const SECRET = "__STAGING_SECRET__"; // generar uno nuevo en cada prueba (openssl rand -hex 24); nunca commitearlo
g.__stagingSecret = SECRET;
const PHONE = "999000001997";
const realFetch: typeof fetch = g.__realFetch;
// deno-lint-ignore no-explicit-any
const captured: any[] = g.__captured;
const inbound: Map<string, { bytes: Uint8Array; mime: string }> = g.__inbound;
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });


const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
async function lastAssistant(afterId: number) {
  const r = await realFetch(`${SUPABASE_URL}/rest/v1/wa_bot_messages?select=id,role,body,actions,credits,debug,created_at&phone=eq.${PHONE}&id=gt.${afterId}&role=in.(assistant,system)&order=id.desc&limit=1`,
    { headers: { apikey: KEY, Authorization: "Bearer " + KEY } });
  const rows = await r.json();
  return Array.isArray(rows) ? rows[0] : null;
}

g.__realServe(async (req: Request) => {
  if (req.headers.get("x-staging-secret") !== SECRET) return new Response("Forbidden", { status: 403 });
  const body = await req.json().catch(() => ({}));
  // Tanda de miniaturas que el propio bot pide (send_catalog_pdf): directo al handler real.
  if (body.action === "thumbs") {
    return await g.__handler(new Request(req.url, {
      method: "POST", headers: { "x-internal-secret": KEY, "Content-Type": "application/json" }, body: JSON.stringify(body),
    }));
  }
  captured.length = 0;
  const top = await (await realFetch(`${SUPABASE_URL}/rest/v1/wa_bot_messages?select=id&order=id.desc&limit=1`, { headers: { apikey: KEY, Authorization: "Bearer " + KEY } })).json();
  const started = Number(top?.[0]?.id) || 0;
  const mid = "wamid.in." + Date.now();
  // deno-lint-ignore no-explicit-any
  const message: any = { from: PHONE, id: mid, timestamp: String(Math.floor(Date.now() / 1000)) };
  if (body.document) {
    const id = "in" + Date.now();
    inbound.set(id, { bytes: Uint8Array.from(atob(body.document.base64), (c) => c.charCodeAt(0)), mime: body.document.mime });
    Object.assign(message, { type: "document", document: { id, filename: body.document.filename, mime_type: body.document.mime, caption: body.text ?? undefined } });
  } else {
    Object.assign(message, { type: "text", text: { body: String(body.text ?? "") } });
  }
  const res = await g.__handler(new Request(req.url, {
    method: "POST", headers: { "x-internal-secret": KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ message, profileName: "Demo" }),
  }));
  if (res.status !== 202) return new Response(await res.text(), { status: 500 });
  for (let i = 0; i < 110; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const row = await lastAssistant(started);
    if (row) return ok({ reply: row.body, role: row.role, actions: row.actions, credits: row.credits, tools: row.debug?.tools ?? [], captured });
  }
  return ok({ timeout: true, captured });
});
