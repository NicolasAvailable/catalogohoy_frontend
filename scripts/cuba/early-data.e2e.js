// Apertura del catálogo público (caso Evania): datos pedidos desde index.html y lecturas que se
// reintentan solas. Contra el build de producción servido en PORT, con tiendas reales y SOLO
// lectura (toda escritura se aborta). STORES=slug,slug  PORT=8082
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-shots');
const PORT = process.env.PORT || '8082';
const STORES = (process.env.STORES || 'evania').split(',');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`);
// `limit=5000` es otra consulta de siempre (categorías sin stock), no la lista.
const nameOf = (u) => u.includes('limit=5000') ? '' : (/exists_by_slug|get_public_catalog|business_hours|\/products/.exec(u) || [''])[0];

(async () => {
  const browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
    args: ['--host-resolver-rules=MAP *.catalogohoy.com 127.0.0.1', '--proxy-bypass-list=*.catalogohoy.com'],
  });
  // `on(route, name, nth)` puede contestar por su cuenta (devuelve true).
  const open = async (slug, on, video) => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, locale: 'es-VE', ...(video ? { recordVideo: { dir: path.join(OUT, video), size: { width: 412, height: 839 } } } : {}) });
    const page = await ctx.newPage();
    const count = {};
    await page.route((u) => /posthog|sentry|facebook|googletagmanager/.test(u.host), (r) => r.fulfill({ status: 200, body: '' }));
    await page.route(/supabase\.co\/(rest|functions)/, async (route) => {
      const q = route.request();
      const n = nameOf(q.url());
      const read = ['GET', 'HEAD', 'OPTIONS'].includes(q.method()) || /exists_by_slug|get_public_catalog/.test(n);
      if (!read) return route.abort();
      if (n && q.method() !== 'OPTIONS') {
        count[n] = (count[n] || 0) + 1;
        if (on && (await on(route, n, count[n]))) return;
      }
      return route.continue();
    });
    await page.goto(`http://${slug}.catalogohoy.com:${PORT}/`);
    return { ctx, page, count };
  };

  // 1. La petición adelantada coincide con la de la app: nada se pide dos veces.
  const queue = [...STORES];
  await Promise.all([1, 2, 3].map(async () => {
    for (let slug; (slug = queue.shift()); ) {
      const { ctx, page, count } = await open(slug);
      const seen = await page.locator('.product-card').first().waitFor({ timeout: 25000 }).then(() => true, () => false);
      const dup = Object.entries(count).filter(([, v]) => v > 1);
      check(`${slug}: productos en pantalla y sin pedidos repetidos`, seen && !dup.length, JSON.stringify(count));
      await ctx.close();
    }
  }));

  // 2. Siempre fresco: cambia el precio entre dos aperturas del MISMO navegador.
  {
    let price = 111;
    const { ctx, page } = await open(STORES[0], async (route, n) => {
      if (n !== '/products') return false;
      const r = await route.fetch();
      const d = await r.json();
      d[0] = { ...d[0], name: 'PRODUCTO DE PRUEBA', price, discount_price: null };
      await route.fulfill({ response: r, json: d });
      return true;
    });
    const card = page.locator('.product-card').first();
    await card.waitFor();
    const before = (await card.innerText()).replace(/\s+/g, ' ');
    price = 222;
    await page.reload();
    await card.waitFor();
    const after = (await card.innerText()).replace(/\s+/g, ' ');
    const num = (t) => t.match(/[\d.]+,\d\d|\$\s?\d+/)?.[0];
    check('Precio cambiado se ve al volver a abrir', num(before) !== num(after), `${num(before)} → ${num(after)}`);
    await ctx.close();
  }

  // 3. Una respuesta que nunca llega: el catálogo abre igual.
  await Promise.all(['exists_by_slug', 'get_public_catalog', 'business_hours', '/products'].map(async (lost) => {
    const { ctx, page, count } = await open(STORES[0], async (_r, n, nth) => n === lost && nth === 1, `perdida-${lost.replace(/\W/g, '')}`);
    const t = Date.now();
    const seen = await page.locator('.product-card').first().waitFor({ timeout: 30000 }).then(() => true, () => false);
    check(`Se pierde ${lost}: abre solo`, seen, `${Math.round((Date.now() - t) / 1000)} s, ${count[lost]} intentos`);
    await page.waitForTimeout(1500);
    await ctx.close();
  }));

  // 4. Sin conexión con el servidor: aviso con "Reintentar", nunca precios en otra moneda.
  {
    let down = true;
    const { ctx, page } = await open(STORES[0], async (route, n) => (n === 'get_public_catalog' && down ? (await route.abort('connectionreset'), true) : false));
    const warn = page.getByTestId('catalog-load-failed');
    const shown = await warn.waitFor({ timeout: 20000 }).then(() => true, () => false);
    await page.screenshot({ path: path.join(OUT, 'sin-conexion.png') });
    check('Servidor caído: aviso y sin productos a medias', shown && !(await page.locator('.product-card').count()));
    down = false;
    await warn.getByRole('button').click();
    check('"Reintentar" abre la tienda', await page.locator('.product-card').first().waitFor({ timeout: 20000 }).then(() => true, () => false));
    await ctx.close();
  }
  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
