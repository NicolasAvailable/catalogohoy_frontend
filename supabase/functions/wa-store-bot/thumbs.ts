// Fotos en miniatura para el catálogo en PDF: las prepara la función wa-catalog-thumbs.
// Supabase corta las llamadas entre funciones de un mismo pedido a unas 25-30 por minuto:
// con CATALOG_PDF_MAX productos son 13 tandas y sobra margen para los reintentos.
const BATCH = 8;
const PARALLEL = 3;
const ATTEMPTS = 3;

export interface Thumb { jpeg: string; width: number; height: number }

/**
 * Pide las miniaturas en tandas chicas: si una instancia agota su CPU solo se pierde esa
 * tanda, que se vuelve a pedir. Lo que falle en todos los intentos queda sin foto.
 */
export async function requestThumbs(urls: string[], endpoint: string, secret: string): Promise<Map<string, Thumb>> {
  const thumbs = new Map<string, Thumb>();
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const missing = [...new Set(urls)].filter((u) => !thumbs.has(u));
    const batches: string[][] = [];
    for (let i = 0; i < missing.length; i += BATCH) batches.push(missing.slice(i, i + BATCH));
    const worker = async () => {
      for (let batch = batches.shift(); batch; batch = batches.shift()) {
        try {
          const res = await fetch(endpoint, {
            method: "POST", signal: AbortSignal.timeout(45_000),
            headers: { "x-internal-secret": secret, "Content-Type": "application/json" },
            body: JSON.stringify({ urls: batch }),
          });
          if (!res.ok) { console.error("[wa-store-bot] thumbs", res.status); continue; }
          const { thumbs: made } = await res.json() as { thumbs: (Thumb | null)[] };
          batch.forEach((u, i) => { if (made[i]) thumbs.set(u, made[i]); });
        } catch (e) {
          console.error("[wa-store-bot] thumbs", e instanceof Error ? e.message : String(e));
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (thumbs.size === new Set(urls).size) break;
  }
  return thumbs;
}
