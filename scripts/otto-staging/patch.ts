// Staging de Otto (wa-support-agent). NO lo llama ningún webhook.
// Todo lo que iría a WhatsApp o Slack se captura y no se envía.
// deno-lint-ignore no-explicit-any
const g = globalThis as any;
const realFetch = globalThis.fetch;
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
g.__captured = [];
g.__realServe = Deno.serve.bind(Deno);
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const host = new URL(String(input instanceof Request ? input.url : input)).hostname;
  if (host === "graph.facebook.com") {
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (body.status !== "read") g.__captured.push({ at: new Date().toISOString(), body });
    return Promise.resolve(ok({ messages: [{ id: `wamid.staging.${crypto.randomUUID()}` }] }));
  }
  if (host === "hooks.slack.com") return Promise.resolve(ok({}));
  return realFetch(input, init);
}) as typeof fetch;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { g.__handler = h; return {}; };
