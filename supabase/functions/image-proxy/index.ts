import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// -----------------------------------------------------------------------------
// image-proxy — re-sirve una imagen de NUESTRO CDN con CORS garantizado.
//
//   GET /functions/v1/image-proxy?url=https://cdn.catalogohoy.com/multimedia/x.webp
//     -> los bytes de la imagen + Access-Control-Allow-Origin: *
//
// Por qué existe (caso Universe Hair Color, 2026-12-09): cdn.catalogohoy.com es
// CloudFront delante de S3 y la cache de CloudFront NO incluye el header
// `Origin` en la clave. S3 solo agrega `Access-Control-Allow-Origin` cuando la
// petición trae `Origin`, así que si la primera visita a un POP fue un <img>
// común (sin Origin), CloudFront cachea la respuesta SIN el header CORS y desde
// ahí todo `fetch()` desde el navegador (PDF de órdenes, canvas, etc.) falla
// con error de CORS hasta que expire la cache. El PDF de órdenes cae acá como
// plan B cuando el fetch directo falla. Arreglo de fondo: agregar la response
// headers policy "Managed-SimpleCORS" a la distribución del CDN.
//
// Solo acepta hosts propios (no es un proxy abierto). Sin JWT: lo usa también
// la factura del catálogo público y las imágenes ya son públicas.
// -----------------------------------------------------------------------------

const ALLOWED_HOSTS = new Set([
  "cdn.catalogohoy.com",
  "yvkurjivijnhliofmfmj.supabase.co",
]);
const MAX_BYTES = 15 * 1024 * 1024;
const TIMEOUT_MS = 15_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function fail(status: number, error: string) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "GET") return fail(405, "method_not_allowed");

  const raw = new URL(req.url).searchParams.get("url");
  if (!raw) return fail(400, "missing_url");

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return fail(400, "invalid_url");
  }
  if (target.protocol !== "https:" || !ALLOWED_HOSTS.has(target.hostname)) {
    return fail(403, "host_not_allowed");
  }
  // En el host de Supabase solo el storage público.
  if (
    target.hostname.endsWith(".supabase.co") &&
    !target.pathname.startsWith("/storage/v1/object/public/")
  ) {
    return fail(403, "path_not_allowed");
  }

  let upstream: Response;
  try {
    upstream = await fetch(target.toString(), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "follow",
    });
  } catch {
    return fail(504, "upstream_timeout");
  }
  if (!upstream.ok) return fail(502, `upstream_${upstream.status}`);

  const type = upstream.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) return fail(415, "not_an_image");
  const len = Number(upstream.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) return fail(413, "too_large");

  const body = await upstream.arrayBuffer();
  if (body.byteLength > MAX_BYTES) return fail(413, "too_large");

  return new Response(body, {
    status: 200,
    headers: {
      ...corsHeaders,
      "Content-Type": type,
      "Cache-Control": "public, max-age=86400",
    },
  });
});
