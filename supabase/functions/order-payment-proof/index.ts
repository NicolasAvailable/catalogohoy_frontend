import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { AwsClient } from "npm:aws4fetch@1.0.20";

// =============================================================================
// order-payment-proof — CAT-192: el comprador sube su comprobante de pago
// después de "Realizar pedido" en el checkout público.
//
// El comprador es ANÓNIMO, así que no sirve `storage-sign-upload` (pide
// usuario). En su lugar, al crear la orden el checkout genera un token
// aleatorio y guarda solo su sha256 en `orders.payment_proof_token_hash`.
// Quien tiene el token (el navegador que hizo el pedido) puede adjuntar el
// comprobante a ESA orden, durante 48 h.
//
//   POST { action: 'sign', orderId, token, contentType, fileName }
//     -> { uploadUrl, key, headers }          (PUT directo a S3, 5 min)
//   POST { action: 'attach', orderId, token, key, fileName }
//     -> { proof }                             (guarda customer_payment_proof)
//
// Se deploya con verify_jwt = false (el checkout usa la publishable key, que
// no es un JWT); la autorización es el token de la orden.
// Secrets: los mismos S3_* que storage-sign-upload.
// =============================================================================

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const S3_REGION = Deno.env.get("S3_REGION") ?? "";
const S3_BUCKET = Deno.env.get("S3_BUCKET") ?? "";
const S3_ACCESS_KEY_ID = Deno.env.get("S3_ACCESS_KEY_ID") ?? "";
const S3_SECRET_ACCESS_KEY = Deno.env.get("S3_SECRET_ACCESS_KEY") ?? "";
const S3_CDN_BASE_URL = (Deno.env.get("S3_CDN_BASE_URL") ?? "").replace(/\/+$/, "");

const MAX_BYTES = 10 * 1024 * 1024;
const WINDOW_MS = 48 * 60 * 60 * 1000;
const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders },
  });
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparación en tiempo constante de dos hex del mismo largo. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function safeFileName(name: unknown): string {
  return String(name ?? "comprobante")
    .normalize("NFKD")
    .replace(/[^\w. -]/g, "")
    .trim()
    .slice(0, 80) || "comprobante";
}

type OrderRow = {
  id: number;
  tenant_id: number;
  created_at: string;
  payment_proof_token_hash: string | null;
};

/** Carga la orden y valida el token + la ventana de 48 h. */
async function authorize(orderId: unknown, token: unknown): Promise<OrderRow | Response> {
  const id = Number(orderId);
  const tok = String(token ?? "");
  if (!Number.isInteger(id) || id <= 0 || tok.length < 32 || tok.length > 128) {
    return json({ error: "invalid_request" }, 400);
  }
  const { data, error } = await admin
    .from("orders")
    .select("id, tenant_id, created_at, payment_proof_token_hash")
    .eq("id", id)
    .maybeSingle();
  if (error) return json({ error: "server_error" }, 500);
  const order = data as OrderRow | null;
  if (!order?.payment_proof_token_hash) return json({ error: "forbidden" }, 403);
  if (!sameHex(await sha256Hex(tok), order.payment_proof_token_hash)) {
    return json({ error: "forbidden" }, 403);
  }
  if (Date.now() - new Date(order.created_at).getTime() > WINDOW_MS) {
    return json({ error: "expired" }, 403);
  }
  return order;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method Not Allowed" }, 405);
  if (!S3_BUCKET || !S3_REGION || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
    return json({ error: "storage_not_configured" }, 503);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }

  const auth = await authorize(body.orderId, body.token);
  if (auth instanceof Response) return auth;
  const order = auth;

  const aws = new AwsClient({
    accessKeyId: S3_ACCESS_KEY_ID,
    secretAccessKey: S3_SECRET_ACCESS_KEY,
    region: S3_REGION,
    service: "s3",
  });
  const objectUrl = (key: string) => `https://${S3_BUCKET}.s3.${S3_REGION}.amazonaws.com/${key}`;
  const prefix = `payment-proofs/${order.tenant_id}/${order.id}-`;

  if (body.action === "sign") {
    const contentType = String(body.contentType ?? "").toLowerCase();
    const ext = EXT_BY_MIME[contentType];
    if (!ext) return json({ error: "unsupported_type" }, 400);
    const key = `${prefix}${crypto.randomUUID()}.${ext}`;
    const signed = await aws.sign(`${objectUrl(key)}?X-Amz-Expires=300`, {
      method: "PUT",
      headers: { "content-type": contentType },
      aws: { signQuery: true },
    });
    return json({ uploadUrl: signed.url, key, headers: { "content-type": contentType } });
  }

  if (body.action === "attach") {
    const key = String(body.key ?? "");
    const ext = /\.([a-z]+)$/.exec(key)?.[1] ?? "";
    if (!key.startsWith(prefix) || key.includes("..") || !Object.values(EXT_BY_MIME).includes(ext)) {
      return json({ error: "invalid_key" }, 400);
    }
    // El archivo tiene que existir y no pasar de 10 MB.
    const head = await aws.fetch(objectUrl(key), { method: "HEAD" });
    if (!head.ok) return json({ error: "file_not_found" }, 400);
    const size = Number(head.headers.get("content-length") ?? 0);
    if (size > MAX_BYTES) {
      await aws.fetch(objectUrl(key), { method: "DELETE" }).catch(() => undefined);
      return json({ error: "file_too_large" }, 400);
    }
    const publicBase = S3_CDN_BASE_URL || `https://${S3_BUCKET}.s3.${S3_REGION}.amazonaws.com`;
    const contentType = Object.entries(EXT_BY_MIME).find(([, e]) => e === ext)?.[0] ?? "";
    const proof = {
      url: `${publicBase}/${key}`,
      key,
      contentType,
      fileName: safeFileName(body.fileName),
      size,
      uploadedAt: new Date().toISOString(),
    };
    const { error } = await admin
      .from("orders")
      .update({ customer_payment_proof: proof })
      .eq("id", order.id);
    if (error) return json({ error: "server_error" }, 500);
    return json({ proof });
  }

  return json({ error: "invalid_action" }, 400);
});
