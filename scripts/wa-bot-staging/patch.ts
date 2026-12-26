// Staging del asistente de WhatsApp (pruebas e2e, NO lo usa ningún webhook).
// Corre el código real de la rama (pinned por commit) contra la tienda demo 1997,
// con el número falso 999000001997. Todo lo que iría a WhatsApp se captura y no se envía.
// deno-lint-ignore no-explicit-any
const captured: any[] = [];
const inbound = new Map<string, { bytes: Uint8Array; mime: string }>();
const realFetch = globalThis.fetch;
const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "Content-Type": "application/json" } });
const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://staging.invalid/")) {
    const f = inbound.get(url.split("/").pop()!);
    return f ? new Response(f.bytes, { headers: { "Content-Type": f.mime } }) : new Response("nf", { status: 404 });
  }
  if (url.startsWith("https://graph.facebook.com/")) {
    const path = new URL(url).pathname;
    const id = path.split("/").pop()!;
    if (path.endsWith("/media")) {
      const file = (init?.body as FormData)?.get?.("file") as File | null;
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
      captured.push({ kind: "media", id: "m" + captured.length, type: file?.type, name: file?.name, size: bytes.length, base64: bytes.length < 12_000_000 ? b64(bytes) : null });
      return ok({ id: "m" + (captured.length - 1) });
    }
    if (path.endsWith("/messages")) {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.status !== "read") captured.push({ kind: "message", body });
      return ok({ messages: [{ id: "wamid.staging." + Date.now() + "." + captured.length }] });
    }
    if (inbound.has(id)) return ok({ url: "https://staging.invalid/" + id, mime_type: inbound.get(id)!.mime });
    return ok({});
  }
  // Llamadas del bot a sí mismo (tandas de miniaturas): se quedan en el staging, no van a producción.
  if (url.endsWith("/functions/v1/wa-store-bot")) {
    const headers = new Headers(init?.headers);
    // deno-lint-ignore no-explicit-any
    headers.set("x-staging-secret", (globalThis as any).__stagingSecret);
    return realFetch(url + "-staging", { ...init, headers });
  }
  return realFetch(input, init);
}) as typeof fetch;


// deno-lint-ignore no-explicit-any
const g = globalThis as any;
g.__realServe = Deno.serve.bind(Deno);
g.__realFetch = realFetch;
g.__captured = captured;
g.__inbound = inbound;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { g.__handler = h; return {}; };
