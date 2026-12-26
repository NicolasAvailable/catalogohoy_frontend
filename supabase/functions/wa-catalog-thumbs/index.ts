import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { makeThumbs } from "./thumbs.ts";

// =============================================================================
// wa-catalog-thumbs — Fotos en miniatura para el catálogo en PDF del asistente.
//
// Solo la llama wa-store-bot (send_catalog_pdf), en tandas chicas. Va aparte porque el
// tope de 2 s de CPU es por instancia, no por pedido: reducir fotos dentro del bot apaga la
// instancia con las conversaciones que esté atendiendo. Aquí, si una se apaga, el bot
// reintenta esa tanda en otra.
//
// Body { urls: string[] } → { thumbs: ({ jpeg (base64), width, height } | null)[] }.
// Auth: header `x-internal-secret` = service-role key. Deploy con verify_jwt=false.
// =============================================================================

const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (req.headers.get("x-internal-secret") !== SERVICE_ROLE_KEY) return json({ error: "Forbidden" }, 403);
  const body = await req.json().catch(() => ({}));
  return json({ thumbs: await makeThumbs(body?.urls) });
});
