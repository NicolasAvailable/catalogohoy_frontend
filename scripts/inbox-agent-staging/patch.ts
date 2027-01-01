// Staging de inbox-agent (WhatsApp de Customer Success). NO lo llama ningún webhook.
// Usa un pnid falso: el trigger `cs_wa_inbound_agent` no se dispara y todo lo que
// iría a WhatsApp se captura y no se envía. Otto (wa-support-agent) es el real.
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
export const FAKE_PNID = "000000000000001";
const realFetch = globalThis.fetch;
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
g.__captured = [];
g.__realServe = Deno.serve.bind(Deno);
const realGet = Deno.env.get.bind(Deno.env);
Deno.env.get = (k: string) => (k === "CS_WA_PNID" ? FAKE_PNID : realGet(k));
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.hostname === "graph.facebook.com") {
    const body = JSON.parse(String(init?.body ?? "{}"));
    g.__captured.push({ at: Date.now(), kind: body.status === "read" ? "typing" : "text", text: body.text?.body, key: `${body.to ?? ""}${body.message_id ?? ""}` });
    return Promise.resolve(ok({ messages: [{ id: `wamid.staging.${crypto.randomUUID()}` }] }));
  }
  if (url.pathname.endsWith("/rest/v1/whatsapp_accounts")) return Promise.resolve(ok([{ access_token: "staging" }]));
  return realFetch(input, init);
}) as typeof fetch;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { g.__handler = h; return {}; };
