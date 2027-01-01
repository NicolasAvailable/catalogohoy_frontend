// E2E: miniaturas en la lista de productos del catálogo público.
//
// Abre el catálogo demo (slug catalogohoy, solo lectura, sin login) tres veces:
//   1. "antes":      se bloquean las miniaturas → carga la foto original.
//   2. "respaldo":   la miniatura responde 403 → ninguna foto queda rota.
//   3. "miniaturas": se sirven desde THUMBS_DIR (salida de la edge
//      product-thumbs, con la ruta thumbs/<key>.webp). Sin THUMBS_DIR usa las
//      del CDN real.
// Después abre un producto y comprueba que ahí sí se descarga la original.
//
// Uso: [THUMBS_DIR=/ruta] node scripts/e2e-product-thumbs.mjs [baseUrl] [shotsDir]
import { chromium, devices } from 'playwright';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4200';
const SHOTS = process.argv[3] ?? '/tmp/e2e-product-thumbs';
const { THUMBS_DIR } = process.env;
const CDN = 'https://cdn.catalogohoy.com/';
mkdirSync(SHOTS, { recursive: true });
const fail = (m) => {
  throw new Error(`❌ ${m}`);
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

async function run(mode, device, { video = false } = {}) {
  const ctx = await browser.newContext({
    ...device,
    ...(video ? { recordVideo: { dir: SHOTS, size: device.viewport } } : {}),
  });
  const page = await ctx.newPage();
  if (mode !== 'miniaturas' || THUMBS_DIR) {
    await page.route(`${CDN}thumbs/**`, (route) => {
      const file = join(THUMBS_DIR ?? '', decodeURIComponent(new URL(route.request().url()).pathname));
      return mode === 'miniaturas' && existsSync(file)
        ? route.fulfill({ body: readFileSync(file), contentType: 'image/webp' })
        : route.fulfill({ status: 403, body: '' });
    });
  }
  await page.goto(`${BASE}/?slug=catalogohoy`, { waitUntil: 'load', timeout: 60_000 });
  await page.locator('.product-card img').first().waitFor({ timeout: 60_000 });
  for (let i = 0; i < 8; i++) {
    await page.evaluate(() => window.scrollBy(0, 600));
    await page.waitForTimeout(350);
  }
  await page.waitForTimeout(1500);
  const cards = await page.$$eval('.product-card__image img', (els) =>
    els.map((e) => ({ src: e.currentSrc || e.src, ok: e.complete && e.naturalWidth > 0, w: e.naturalWidth }))
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
  return { page, ctx, cards };
}

// Peso real de lo que muestra la lista (HEAD al CDN, o el archivo local).
const weight = async (cards) => {
  let total = 0;
  for (const src of new Set(cards.map((c) => c.src))) {
    const local = THUMBS_DIR && join(THUMBS_DIR, decodeURIComponent(new URL(src).pathname));
    total += local && existsSync(local)
      ? readFileSync(local).length
      : Number((await fetch(src, { method: 'HEAD' })).headers.get('content-length') ?? 0);
  }
  return total;
};

const phone = devices['iPhone 13'];
const isThumb = (c) => c.src.startsWith(`${CDN}thumbs/`);

const fb = await run('respaldo', phone);
if (!fb.cards.length) fail('no hay tarjetas');
if (fb.cards.some((c) => !c.ok)) fail('con la miniatura caída quedó una foto rota');
if (fb.cards.some(isThumb)) fail('no volvió a la foto original');
const before = await weight(fb.cards);
await fb.page.screenshot({ path: join(SHOTS, '01-antes-foto-original.png') });
await fb.ctx.close();
console.log(`✓ sin miniatura: ${fb.cards.length} tarjetas con la original, ninguna rota`);

const th = await run('miniaturas', phone, { video: true });
if (th.cards.some((c) => !c.ok)) fail('hay una foto rota con miniaturas');
if (!th.cards.every(isThumb)) fail('alguna tarjeta no usa la miniatura');
if (th.cards.some((c) => c.w > 600)) fail('alguna miniatura pasa de 600 px');
const after = await weight(th.cards);
await th.page.screenshot({ path: join(SHOTS, '02-con-miniaturas.png') });
console.log(`✓ con miniaturas: ${th.cards.length} tarjetas`);

await th.page.locator('.product-card__image-link').first().click();
const big = th.page.locator('product-detail-modal img, .p-dialog img').first();
await big.waitFor({ timeout: 15_000 });
await th.page.waitForTimeout(1500);
if ((await big.getAttribute('src'))?.includes('/thumbs/')) fail('el detalle muestra la miniatura');
await th.page.screenshot({ path: join(SHOTS, '03-detalle-foto-completa.png') });
await th.ctx.close();
console.log('✓ al abrir el producto se ve la foto completa');

const pc = await run('miniaturas', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
if (pc.cards.some((c) => !c.ok)) fail('hay una foto rota en escritorio');
await pc.page.screenshot({ path: join(SHOTS, '04-escritorio-miniaturas.png') });
await pc.ctx.close();
await browser.close();

const kb = (n) => `${Math.round(n / 1024)} KB`;
console.log(`Fotos de la lista: ${kb(before)} → ${kb(after)} (-${Math.round((1 - after / before) * 100)} %)`);
