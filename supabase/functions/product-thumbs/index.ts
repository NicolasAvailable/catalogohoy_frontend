import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { readFromS3, uploadToS3 } from "../_shared/s3.ts";
import { makeThumb } from "./thumb.ts";

// =============================================================================
// product-thumbs — miniaturas de portada para la lista de productos.
//
// Reclama un lote de `public.product_thumbs` (migración 20270101), lee la foto
// original de S3, la reduce a 600 px WebP y la sube a `thumbs/<key>.webp`.
// La original no se toca: se sigue usando al abrir el producto.
//
// La dispara pg_cron (`product_thumbs_tick`) con `x-webhook-secret`.
//   POST { limit?: 1..5 } -> { claimed, done, errors }
//
// Lote chico a propósito: ~0,3 s de CPU por foto y el límite de la edge es ~2 s.
// =============================================================================

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  const { data: secret } = await admin.rpc("internal_get_secret", { p_name: "product_thumbs_secret" });
  if (!secret || req.headers.get("x-webhook-secret") !== secret) {
    return json({ error: "Unauthorized" }, 401);
  }

  const body = await req.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body?.limit) || 3, 1), 5);
  const { data: rows, error } = await admin.rpc("product_thumbs_claim", { p_limit: limit });
  if (error) return json({ error: error.message }, 500);

  const stats = { claimed: rows?.length ?? 0, done: 0, errors: 0 };
  for (const { key } of (rows ?? []) as { key: string }[]) {
    try {
      // La key sale de la URL pública, así que viene percent-encoded.
      const rawKey = decodeURIComponent(key);
      const source = await readFromS3(rawKey);
      const thumb = await makeThumb(source.body);
      // Si la original ya era más liviana, se publica tal cual.
      const keep = source.body.length <= thumb.length;
      await uploadToS3(
        `thumbs/${rawKey}.webp`,
        keep ? source.body : thumb,
        keep ? source.contentType : "image/webp",
      );
      await admin.from("product_thumbs")
        .update({ status: "done", done_at: new Date().toISOString(), error: null })
        .eq("key", key);
      stats.done++;
    } catch (e) {
      stats.errors++;
      await admin.from("product_thumbs")
        .update({ status: "error", error: String((e as Error)?.message ?? e).slice(0, 500) })
        .eq("key", key);
    }
  }
  return json(stats);
});
