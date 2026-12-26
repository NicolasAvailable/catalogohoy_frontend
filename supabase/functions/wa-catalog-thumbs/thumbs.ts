// Miniaturas JPEG para el catálogo en PDF del asistente de WhatsApp (wa-store-bot/catalog-pdf.ts).
//
// jsPDF solo incrusta JPG/PNG y el panel sube casi todo en WEBP de ~1200 px, así que
// cada foto se decodifica, se reduce y se vuelve a guardar como JPEG con fondo blanco.
// Los decodificadores son WASM (@jsquash): Deno no tiene canvas.
import decodeJpeg, { init as initJpegDec } from "npm:@jsquash/jpeg@1.6.0/decode.js";
import encodeJpeg, { init as initJpegEnc } from "npm:@jsquash/jpeg@1.6.0/encode.js";
import decodeWebp, { init as initWebpDec } from "npm:@jsquash/webp@1.5.0/decode.js";
import decodePng, { init as initPngDec } from "npm:@jsquash/png@3.1.1/decode.js";

// El edge runtime no trae ImageData y los códecs lo usan para devolver los píxeles.
// deno-lint-ignore no-explicit-any
(globalThis as any).ImageData ??= class {
  constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
};

/** Lado máximo en px: ~58 mm impresos a 180 dpi. */
export const THUMB_PX = 420;
const MAX_SOURCE_BYTES = 6_000_000;
/** Solo fotos de nuestro CDN: es donde quedan todas las que se suben a la plataforma. */
const CDN = "https://cdn.catalogohoy.com/";
const MAX_BATCH = 10;
/** El tope de CPU es de 2 s por instancia: antes de llegar deja de aceptar fotos y las devuelve
 *  en null (el bot las vuelve a pedir y caen en otra instancia) en vez de perder la tanda entera. */
const CPU_BUDGET_MS = 1400;
let cpuMs = 0;

export interface Thumb { jpeg: string; width: number; height: number }

interface Raw { data: Uint8ClampedArray; width: number; height: number }

// En la edge function no se puede leer el .wasm del paquete npm: se baja una vez por
// instancia, con la versión fija.
const CODECS = "https://cdn.jsdelivr.net/npm/@jsquash";
async function wasm(path: string): Promise<WebAssembly.Module> {
  const res = await fetch(`${CODECS}/${path}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw Error(`No se pudo cargar ${path} (${res.status})`);
  return await WebAssembly.compile(await res.arrayBuffer());
}
/** Carga un códec una sola vez; si falla, el próximo intento vuelve a probar. */
function lazy(load: () => Promise<unknown>): () => Promise<unknown> {
  let ready: Promise<unknown> | null = null;
  return () => ready ??= load().catch((e) => { ready = null; throw e; });
}
const jpegDec = lazy(async () => initJpegDec(await wasm("jpeg@1.6.0/codec/dec/mozjpeg_dec.wasm")));
const jpegEnc = lazy(async () => initJpegEnc(await wasm("jpeg@1.6.0/codec/enc/mozjpeg_enc.wasm")));
const webpDec = lazy(async () => initWebpDec(await wasm("webp@1.5.0/codec/dec/webp_dec.wasm")));
const pngDec = lazy(async () => initPngDec(await wasm("png@3.1.1/codec/pkg/squoosh_png_bg.wasm")));

export function imageKind(b: Uint8Array): "jpeg" | "png" | "webp" | null {
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "webp";
  return null;
}

/** Reduce promediando los píxeles de cada bloque y pone fondo blanco donde hay transparencia. */
export function shrink(src: Raw, max: number): Raw {
  const k = Math.min(1, max / Math.max(src.width, src.height));
  const width = Math.max(1, Math.round(src.width * k)), height = Math.max(1, Math.round(src.height * k));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * src.height / height), y1 = Math.max(y0 + 1, Math.floor((y + 1) * src.height / height));
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * src.width / width), x1 = Math.max(x0 + 1, Math.floor((x + 1) * src.width / width));
      let r = 0, g = 0, b = 0;
      for (let j = y0; j < y1; j++) {
        for (let p = (j * src.width + x0) * 4, end = (j * src.width + x1) * 4; p < end; p += 4) {
          const alpha = src.data[p + 3], white = (255 - alpha) * 255;
          r += src.data[p] * alpha + white;
          g += src.data[p + 1] * alpha + white;
          b += src.data[p + 2] * alpha + white;
        }
      }
      const n = (y1 - y0) * (x1 - x0) * 255, q = (y * width + x) * 4;
      data[q] = r / n; data[q + 1] = g / n; data[q + 2] = b / n; data[q + 3] = 255;
    }
  }
  return { data, width, height };
}

const toBase64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

async function makeThumb(url: string): Promise<Thumb | null> {
  if (cpuMs > CPU_BUDGET_MS) return null;
  if (!url.startsWith(CDN) && !url.startsWith("data:image/")) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const buffer = await res.arrayBuffer();
    const kind = imageKind(new Uint8Array(buffer));
    if (!kind || buffer.byteLength > MAX_SOURCE_BYTES) return null;
    await Promise.all([jpegEnc(), { jpeg: jpegDec, png: pngDec, webp: webpDec }[kind]()]);
    // Desde aquí no hay esperas de red: el tiempo que pasa es CPU.
    const start = performance.now();
    const raw = kind === "jpeg" ? await decodeJpeg(buffer, { preserveOrientation: true })
      : kind === "png" ? await decodePng(buffer) : await decodeWebp(buffer);
    const small = shrink(raw as Raw, THUMB_PX);
    const jpeg = await encodeJpeg(small as unknown as ImageData, { quality: 78, progressive: false });
    const thumb = { jpeg: toBase64(new Uint8Array(jpeg)), width: small.width, height: small.height };
    cpuMs += performance.now() - start;
    return thumb;
  } catch (e) {
    console.error("[wa-catalog-thumbs]", url.slice(0, 120), e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Una tanda de miniaturas, en el mismo orden (null = no se pudo). */
export async function makeThumbs(urls: unknown): Promise<(Thumb | null)[]> {
  const list = (Array.isArray(urls) ? urls : []).slice(0, MAX_BATCH).map(String);
  const out: (Thumb | null)[] = [];
  for (const url of list) out.push(await makeThumb(url)); // de a una: cuida la memoria
  return out;
}
