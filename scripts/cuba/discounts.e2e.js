// Productos → Descuentos (pedido de Gaby, 2026-12-14) + pestaña "Ofertas" del
// catálogo público. Usa los productos y categorías reales de la cuenta demo
// (AutoRepuestos Rodriguez, tenant 1997) leídos en solo lectura a JSON:
//   DEMO_DIR=/tmp/desc  (demo-products.json con product_categories, demo-categories.json)
// El admin corre con el backend falso (mock.js) y el RPC `apply_product_offer`
// se simula aquí con las MISMAS reglas que la función SQL (que se valida aparte
// contra prod en una transacción con ROLLBACK). El catálogo público usa
// Supabase real para todo menos `products`, que sale de la misma memoria para
// ver en vivo lo que se aplicó en el admin. Nada se escribe en prod.
//
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/desc/out DEMO_DIR=/tmp/desc node scripts/cuba/discounts.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || '/tmp/desc/out';
const DEMO = process.env.DEMO_DIR || '/tmp/desc';
const BASE = process.env.BASE || 'http://localhost:4200';
const SLUG = 'autorepuestos-rodriguez';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const step = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };

const PRODUCTS = JSON.parse(fs.readFileSync(path.join(DEMO, 'demo-products.json'), 'utf8'));
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(DEMO, 'demo-categories.json'), 'utf8'));
const BUJIAS = CATEGORIES.find((c) => c.name === 'BUJÍAS Y CABLES DE BUJÍAS');

// ── Reglas de la oferta (espejo de apply_product_offer / has_offer) ─────────
const round2 = (n) => Math.round(n * 100) / 100;
const offerPrice = (base, mode, value) => {
  const v = mode === 'percent' ? round2(base * (1 - value / 100)) : round2(base - value);
  return v > 0 && v < base ? v : null;
};
const hasOffer = (p) => ((+p.price_promotional || 0) > 0 && +p.price_promotional < (+p.price || 0)) ||
  (p.variants || []).some((v) => !v.isHidden && (+v.price || 0) > 0 && (+v.originalPrice || 0) > (+v.price || 0));
function applyOffer({ p_category_ids, p_mode, p_value, p_dry_run, p_product_ids }) {
  const res = { total: 0, changed: 0, skipped: 0, sample: [] };
  for (const p of PRODUCTS) {
    if (p_category_ids?.length && !(p.product_categories || []).some((pc) => p_category_ids.includes(pc.category_id))) continue;
    if (p_product_ids?.length && !p_product_ids.includes(p.id)) continue;
    res.total++;
    const promo = +p.price_promotional || null;
    let next = promo; let show = null;
    if (p_mode === 'clear') next = null;
    else if ((+p.price || 0) > 0) { const o = offerPrice(+p.price, p_mode, p_value); if (o !== null) { next = o; show = { price: +p.price, offer: o }; } }
    let changed = next !== promo;
    let vchanged = false;
    const vars = (p.variants || []).map((v) => {
      const cur = +v.price || 0; const orig = +v.originalPrice || 0; const base = Math.max(cur, orig);
      if (p_mode === 'clear') { if (orig > 0) { vchanged = true; return { ...v, price: base, originalPrice: 0 }; } return v; }
      if (base <= 0) return v;
      const o = offerPrice(base, p_mode, p_value);
      if (o === null || (o === cur && orig === base)) return v;
      vchanged = true; show = show || { price: base, offer: o };
      return { ...v, price: o, originalPrice: base };
    });
    if (vchanged) changed = true;
    if (!changed) { res.skipped++; continue; }
    res.changed++;
    if (res.sample.length < 3 && p_mode !== 'clear' && show) res.sample.push({ name: p.name, ...show });
    if (!p_dry_run) { p.price_promotional = next; if (vchanged) p.variants = vars; }
  }
  return res;
}

// GET /rest/v1/products con los filtros que usan el admin y el catálogo.
function productsHandler(route, req, url) {
  const q = url.searchParams;
  let rows = PRODUCTS.filter((p) => !q.get('is_hidden') || String(p.is_hidden) === q.get('is_hidden').replace('eq.', ''));
  if (q.get('has_offer') === 'eq.true') rows = rows.filter(hasOffer);
  rows = [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id);
  const total = rows.length;
  const offset = +(q.get('offset') || 0);
  const limit = q.get('limit') ? +q.get('limit') : rows.length;
  const page = rows.slice(offset, offset + limit);
  const headers = { 'content-range': `${offset}-${offset + page.length - 1}/${total}`, 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*' };
  if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers, body: '' });
  return route.fulfill({ status: 200, headers, json: page });
}

const tenantRow = { id: 1, name: 'AutoRepuestos Rodriguez (demo)', slug: SLUG, country_code: 'VE', plan_id: 'avanzado', plans: { id: 'avanzado', name: 'Avanzado', max_products: 5000, is_free: false }, plan_expires_at: new Date(Date.now() + 30 * 86400000).toISOString() };

async function adminContext(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-ES', recordVideo: { dir: path.join(OUT, name), size: { width: 1280, height: 800 } } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 160)));
  const calls = [];
  const { unmatched } = await setupMock(page, {
    routes: {
      '/rest/v1/users_tenants': (route, req, url, db, single) => { const r = { tenant_id: 1, is_default: true, role: 'owner', tenants: tenantRow }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/rpc/get_my_profile_with_tenants': (route) => route.fulfill({ json: { user: { id: 6475, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...tenantRow, role: 'owner', is_default: true }] } }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? tenantRow : [tenantRow] }),
      '/rest/v1/categories': (route, req, url, db, single) => route.fulfill({ json: single ? CATEGORIES[0] : CATEGORIES, headers: { 'content-range': `0-${CATEGORIES.length - 1}/${CATEGORIES.length}`, 'access-control-expose-headers': 'content-range' } }),
      '/rest/v1/products': productsHandler,
      '/rest/v1/rpc/apply_product_offer': (route, req) => { const body = JSON.parse(req.postData() || '{}'); calls.push(body); return route.fulfill({ json: applyOffer(body) }); },
    },
  });
  return { ctx, page, calls, unmatched };
}

async function catalogContext(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', recordVideo: { dir: path.join(OUT, name), size: { width: 390, height: 844 } } });
  await ctx.route(/supabase\.co\/rest\/v1\/products(\?|$)/, (route) => productsHandler(route, route.request(), new URL(route.request().url())));
  // En local no hay subdominio: el catálogo pide el slug de desarrollo; lo
  // cambiamos por el de la cuenta demo (todo lo demás sale de su tenant_id).
  await ctx.route(/rpc\/get_public_catalog/, (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    return route.continue({ postData: JSON.stringify({ ...body, p_slug: SLUG }) });
  });
  await ctx.route(/^https:\/\/([^/]*\.)?(wa\.me|api\.whatsapp\.com|posthog\.com|sentry\.io)\//, (r) => r.fulfill({ status: 200, body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 160)));
  if (process.env.DEBUG) {
    page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 200)));
    page.on('response', (r) => { if (r.url().includes('supabase.co/rest')) console.log(r.status(), r.request().method(), r.url().slice(0, 120)); });
  }
  return { ctx, page };
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});

  // 1) Admin: Productos → Descuentos → 20% a la categoría Bujías y cables
  let { ctx, page, calls, unmatched } = await adminContext(browser, '1-admin');
  await page.goto(`${BASE}/admin/products?slug=${SLUG}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const menu = page.getByRole('link', { name: 'Descuentos' }).or(page.getByText('Descuentos', { exact: true })).first();
  step('El menú Productos tiene "Descuentos"', await menu.isVisible().catch(() => false));
  await page.screenshot({ path: path.join(OUT, '01-menu-productos-descuentos.png') });
  await page.getByTestId('open-discounts').click();
  await page.waitForURL(/\/admin\/products\/discounts/);
  await page.getByTestId('discounts').waitFor();
  // La lista de descuentos (estilo TakeApp) es la pestaña inicial; el
  // descuento masivo quedó en su propia pestaña.
  await page.getByRole('tab', { name: /Descuento masivo/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, '02-pantalla-descuentos.png') });

  // Alcance: solo algunas categorías → BUJIAS
  await page.getByTestId('discount-scope').click();
  await page.getByRole('option', { name: 'Solo algunas categorías' }).click();
  await page.getByTestId('discount-categories').click();
  await page.getByRole('option', { name: 'BUJÍAS Y CABLES DE BUJÍAS', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByTestId('quick-20').click();
  await page.waitForTimeout(400);
  const ex = await page.getByTestId('discount-example').innerText();
  step('Ejemplo en vivo del 20%', /10.*8/.test(ex.replace(/\s+/g, ' ')), ex.trim());
  await page.screenshot({ path: path.join(OUT, '03-descuento-20-bujias.png') });
  await page.getByTestId('discount-apply').click();
  const dialog = page.locator('.p-dialog').filter({ hasText: 'Aplicar descuento' });
  await dialog.waitFor();
  const dlgText = await dialog.innerText();
  const expected = PRODUCTS.filter((p) => (p.product_categories || []).some((pc) => pc.category_id === BUJIAS.id)).length;
  step('La confirmación dice cuántos productos y muestra ejemplos', dlgText.includes(`${expected} producto`) && dlgText.includes('→'), `${expected} productos en Bujías y cables`);
  step('Primero simula (dry run) solo con la categoría', calls[0]?.p_dry_run === true && calls[0]?.p_category_ids?.[0] === BUJIAS.id && calls[0]?.p_value === 20);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, '04-confirmacion.png') });
  await dialog.getByRole('button', { name: 'Aplicar' }).click();
  await page.getByTestId('offers-list').waitFor();
  await page.waitForTimeout(1200);
  const rows = await page.getByTestId('offers-list').locator('li').count();
  step('Lista "Productos en oferta" con los productos de Bujías y cables', rows === expected, `${rows} filas`);
  step('Cada fila muestra -20%', (await page.getByTestId('offers-list').getByText('-20%').count()) === expected);
  await page.screenshot({ path: path.join(OUT, '05-productos-en-oferta.png') });

  // Quitar el descuento de uno
  const firstRow = page.getByTestId('offers-list').locator('li').first();
  const firstName = (await firstRow.locator('span.truncate').innerText()).trim();
  await firstRow.getByRole('button', { name: 'Quitar' }).click();
  await page.waitForTimeout(1500);
  const rows2 = await page.getByTestId('offers-list').locator('li').count();
  step('"Quitar" saca solo ese producto', rows2 === expected - 1 && calls.at(-1)?.p_mode === 'clear' && calls.at(-1)?.p_product_ids?.length === 1, firstName);
  await page.screenshot({ path: path.join(OUT, '06-quitar-uno.png') });
  await page.waitForTimeout(800);
  if (unmatched.size) console.log('sin mock:', [...unmatched].slice(0, 12).join(', '));
  await ctx.close();

  // 2) Catálogo público: pestaña "Ofertas" y etiqueta -20%
  ({ ctx, page } = await catalogContext(browser, '2-catalogo'));
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const tab = page.locator('p-tab').filter({ hasText: /^\s*Ofertas\s*$/i }).first();
  step('El catálogo muestra la pestaña "Ofertas"', await tab.isVisible().catch(() => false));
  await page.screenshot({ path: path.join(OUT, '07-catalogo-pestana-ofertas.png') });
  await tab.click();
  await page.waitForTimeout(2500);
  const visibleOffers = PRODUCTS.filter((p) => hasOffer(p) && !p.is_hidden).length;
  const cards = await page.locator('lib-product-card').count();
  const tags = await page.getByTestId('offer-tag').count();
  step('Al tocar "Ofertas" salen solo los productos en oferta (visibles)', cards === visibleOffers, `${cards} de ${visibleOffers} productos`);
  step('Cada tarjeta lleva la etiqueta -20%', tags === cards && (await page.getByTestId('offer-tag').first().innerText()).trim() === '-20%');
  const struck = await page.locator('.product-card__price-original').count();
  step('Precio normal tachado + precio de oferta', struck > 0);
  await page.screenshot({ path: path.join(OUT, '08-catalogo-ofertas.png') });
  await page.goto(`${BASE}/?category=__offers__`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const activeTab = await page.locator('p-tab[data-p-active="true"], p-tab.p-tab-active').first().innerText().catch(() => '');
  step('El link "Ver ofertas en mi catálogo" abre directo la pestaña Ofertas', /Ofertas/i.test(activeTab) && (await page.locator('lib-product-card').count()) === visibleOffers, activeTab.trim());
  await page.screenshot({ path: path.join(OUT, '09-link-ofertas.png') });
  await ctx.close();

  // 3) Admin: quitar todos los descuentos
  ({ ctx, page, calls } = await adminContext(browser, '3-admin'));
  await page.goto(`${BASE}/admin/products/discounts?slug=${SLUG}&tab=offers`, { waitUntil: 'networkidle' });
  await page.getByTestId('offers-list').waitFor();
  await page.waitForTimeout(1000);
  await page.getByTestId('clear-all').click();
  const dlg2 = page.locator('.p-dialog').filter({ hasText: 'Quitar descuentos' });
  await dlg2.waitFor();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, '10-quitar-todos.png') });
  await dlg2.getByRole('button', { name: 'Quitar' }).click();
  await page.getByText('Todavía no tienes productos en oferta.').waitFor();
  await page.waitForTimeout(1200);
  step('"Quitar todos" deja la lista vacía', PRODUCTS.filter(hasOffer).length === 0);
  await page.screenshot({ path: path.join(OUT, '11-sin-ofertas.png') });
  await ctx.close();

  // 4) Catálogo sin ofertas → sin pestaña
  ({ ctx, page } = await catalogContext(browser, '4-catalogo'));
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  step('Sin ofertas, el catálogo no muestra la pestaña', (await page.locator('p-tab').filter({ hasText: /^\s*Ofertas\s*$/i }).count()) === 0);
  await page.screenshot({ path: path.join(OUT, '12-catalogo-sin-ofertas.png') });
  await ctx.close();

  await browser.close();
  console.log(fails ? `FALLÓ (${fails})` : 'OK');
  process.exit(fails ? 1 : 0);
})();
