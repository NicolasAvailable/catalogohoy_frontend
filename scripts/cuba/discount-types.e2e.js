// Descuentos estilo TakeApp (pedido de Nicolas 2026-12-14, fase 1): lista de
// descuentos, "Crear descuento" con el selector de tipo, formulario por tipo
// (código, valor del pedido, automático, entrega gratuita), y su efecto en el
// checkout del catálogo y en el POS. Usa los productos reales de la cuenta demo
// (AutoRepuestos Rodriguez, tenant 1997) leídos en solo lectura a JSON:
//   DEMO_DIR=/tmp/desc  (demo-products.json, demo-categories.json)
// Los descuentos viven en memoria; los RPC quote_discount_code(_admin),
// sync_automatic_discount y el trigger orders_check_coupon se simulan aquí con
// las MISMAS reglas que el SQL (validado contra prod con ROLLBACK).
// NUNCA se crea una orden real: todo POST/PATCH/DELETE a la base se responde
// en local y el payload de la orden se revisa aquí. wa.me también se corta.
//
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/dt/out DEMO_DIR=/tmp/desc node scripts/cuba/discount-types.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || '/tmp/dt/out';
const DEMO = process.env.DEMO_DIR || '/tmp/desc';
const BASE = process.env.BASE || 'http://localhost:4200';
const SLUG = 'autorepuestos-rodriguez';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const step = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) });

const PRODUCTS = JSON.parse(fs.readFileSync(path.join(DEMO, 'demo-products.json'), 'utf8'));
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(DEMO, 'demo-categories.json'), 'utf8'));
const BUJIAS = 4304;
const catsOf = (pid) => (PRODUCTS.find((p) => String(p.id) === String(pid))?.product_categories ?? []).map((pc) => pc.category_id);

// ── tenant_discounts en memoria ─────────────────────────────────────────────
const DISC = [];
let nextId = 1;
const round2 = (n) => Math.round(n * 100) / 100;
const amountOf = (type, value, base) => Math.max(0, Math.min(base, type === 'percent' ? round2(base * Math.min(value, 100) / 100) : round2(value)));
const ORDERS = [];

// Espejo de _coupon_quote (SQL).
function quote(code, items, phone) {
  const d = DISC.find((x) => x.type === 'code' && x.code.toLowerCase() === String(code).trim().toLowerCase());
  if (!d || !d.is_active) return { valid: false, error: 'not_found' };
  if (d.starts_at && new Date(d.starts_at) > new Date()) return { valid: false, error: 'not_started' };
  if (d.ends_at && new Date(d.ends_at) < new Date()) return { valid: false, error: 'expired' };
  if (d.usage_limit != null && d.usage_count >= d.usage_limit) return { valid: false, error: 'usage_limit' };
  const tot = (i) => (i.total != null ? +i.total : (+i.price || 0) * (+i.quantity || 1));
  const sub = items.reduce((s, i) => s + tot(i), 0);
  const qty = items.reduce((s, i) => s + (+i.quantity || 1), 0);
  if (sub < (d.min_order || 0)) return { valid: false, error: 'min_order', min_order: d.min_order };
  if (qty < (d.min_items || 0)) return { valid: false, error: 'min_items', min_items: d.min_items };
  const elig = items.filter((i) => d.applies_to === 'order' || d.applies_to === 'all'
    || (d.applies_to === 'products' && d.target_ids.includes(+i.productId))
    || (d.applies_to === 'categories' && catsOf(i.productId).some((c) => d.target_ids.includes(c)))).reduce((s, i) => s + tot(i), 0);
  if (elig <= 0) return { valid: false, error: 'not_applicable' };
  const digits = String(phone || '').replace(/\D/g, '');
  const mine = ORDERS.filter((o) => (o.discount_code || '').toLowerCase() === d.code.toLowerCase());
  if (d.usage_limit_per_customer != null && digits) {
    const used = mine.filter((o) => String(o.phone || '').replace(/\D/g, '').slice(-8) === digits.slice(-8)).length;
    if (used >= d.usage_limit_per_customer) return { valid: false, error: 'customer_limit' };
  }
  let disc = amountOf(d.value_type, +d.value, elig);
  if (d.max_discount_total != null) {
    const spent = mine.reduce((s, o) => s + (+o.discount_amount || 0), 0);
    if (spent >= d.max_discount_total) return { valid: false, error: 'usage_limit' };
    disc = Math.min(disc, round2(d.max_discount_total - spent));
  }
  return { valid: true, id: d.id, name: d.name, code: d.code, value_type: d.value_type, value: +d.value, min_order: d.min_order || 0, min_items: d.min_items || 0, applies_to: d.applies_to, free_shipping: false, eligible_subtotal: elig, discount: disc };
}

// Espejo del trigger orders_check_coupon + trg_increment_discount_usage.
function checkOrder(o) {
  if (!o.discount_code) { o.discount_code = null; if ((o.source ?? 'public') === 'public') o.discount_amount = 0; return { ok: true, o }; }
  const q = quote(o.discount_code, o.products || [], o.phone);
  if (!q.valid) {
    const map = { min_order: 'coupon_min_order', min_items: 'coupon_min_order', customer_limit: 'coupon_customer_limit', not_applicable: 'coupon_not_applicable' };
    return { ok: false, msg: map[q.error] || 'coupon_invalid' };
  }
  o.discount_code = q.code;
  o.discount_amount = Math.min(o.discount_amount ?? q.discount, q.discount);
  o.discount_label = o.discount_label || q.name;
  DISC.find((d) => d.id === q.id).usage_count++;
  return { ok: true, o };
}

// Espejo de sync_automatic_discount: qué productos pone en oferta.
function syncAutomatic(id) {
  const d = DISC.find((x) => x.id === +id);
  if (!d || d.type !== 'automatic') return { error: 'not_found' };
  const live = d.is_active && (!d.starts_at || new Date(d.starts_at) <= new Date()) && (!d.ends_at || new Date(d.ends_at) >= new Date()) && d.value > 0;
  if (!live) { d.applied_at = null; d.applied_product_ids = null; return { live: false }; }
  const ids = PRODUCTS.filter((p) => d.applies_to === 'all' || (d.applies_to === 'products' && d.target_ids.includes(p.id))
    || (d.applies_to === 'categories' && catsOf(p.id).some((c) => d.target_ids.includes(c)))).map((p) => p.id);
  d.applied_at = new Date().toISOString();
  d.applied_product_ids = ids;
  return { live: true, total: ids.length, changed: ids.length, skipped: 0, sample: [] };
}

function discountsHandler(route, req, url, single) {
  const m = req.method();
  const q = url.searchParams;
  const reply = (data, status = 200) => route.fulfill({ status, json: single ? (Array.isArray(data) ? data[0] ?? null : data) : data });
  const id = q.get('id')?.replace('eq.', '');
  if (m === 'GET') {
    let rows = [...DISC].reverse();
    if (id) rows = rows.filter((d) => String(d.id) === id);
    return reply(rows);
  }
  if (m === 'POST') {
    const body = JSON.parse(req.postData() || '{}');
    if (body.code && DISC.some((d) => d.code && d.code.toLowerCase() === body.code.toLowerCase())) return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "tenant_discounts_tenant_code_uniq"' } });
    const row = { id: nextId++, usage_count: 0, min_order: 0, min_items: 0, usage_limit: null, usage_limit_per_customer: null, max_discount_total: null, applies_to: 'order', target_ids: [], free_shipping: false, starts_at: null, ends_at: null, is_active: true, applied_product_ids: null, created_at: new Date().toISOString(), ...body };
    DISC.push(row);
    return reply([row], 201);
  }
  if (m === 'PATCH') {
    const row = DISC.find((d) => String(d.id) === id);
    Object.assign(row, JSON.parse(req.postData() || '{}'));
    return reply([row]);
  }
  if (m === 'DELETE') {
    const i = DISC.findIndex((d) => String(d.id) === id);
    if (i >= 0) DISC.splice(i, 1);
    return route.fulfill({ status: 204, body: '' });
  }
  return reply([]);
}

function productsHandler(route, req, url) {
  const q = url.searchParams;
  let rows = PRODUCTS.filter((p) => !q.get('is_hidden') || String(p.is_hidden) === q.get('is_hidden').replace('eq.', ''));
  const idIn = q.get('id')?.match(/^in\.\((.*)\)$/);
  if (idIn) rows = rows.filter((p) => idIn[1].split(',').map(Number).includes(p.id));
  if (q.get('has_offer') === 'eq.true') rows = [];
  rows = [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || a.id - b.id);
  const total = rows.length;
  const offset = +(q.get('offset') || 0);
  const limit = q.get('limit') ? +q.get('limit') : rows.length;
  const page = rows.slice(offset, offset + limit);
  const single = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
  const headers = { 'content-range': `${offset}-${offset + page.length - 1}/${total}`, 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*' };
  if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers, body: '' });
  return route.fulfill({ status: 200, headers, json: single ? page[0] ?? null : page });
}

const tenantRow = { id: 1, name: 'AutoRepuestos Rodriguez (demo)', slug: SLUG, country_code: 'VE', plan_id: 'avanzado', plan_expired: false, plans: { id: 'avanzado', name: 'Avanzado', max_products: 5000, is_free: false }, plan_expires_at: new Date(Date.now() + 30 * 86400000).toISOString() };
const rpcLog = [];

async function adminContext(browser, name, size = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport: size, locale: 'es-ES', recordVideo: { dir: path.join(OUT, name), size } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 160)));
  const { unmatched } = await setupMock(page, {
    log: !!process.env.DEBUG,
    routes: {
      '/rest/v1/users_tenants': (route, req, url, db, single) => { const r = { tenant_id: 1, is_default: true, role: 'owner', tenants: tenantRow }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/rpc/get_my_profile_with_tenants': (route) => route.fulfill({ json: { user: { id: 6475, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...tenantRow, role: 'owner', is_default: true }] } }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? tenantRow : [tenantRow] }),
      '/rest/v1/categories': (route, req, url, db, single) => route.fulfill({ json: single ? CATEGORIES[0] : CATEGORIES, headers: { 'content-range': `0-${CATEGORIES.length - 1}/${CATEGORIES.length}`, 'access-control-expose-headers': 'content-range' } }),
      '/rest/v1/products': productsHandler,
      '/rest/v1/tenant_currency_config': (route, req, url, db, single) => { const r = { product_currency: 'USD', display_currency: 'USD', show_dual_currency: false, currency_symbol: '$' }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/tenant_discounts': (route, req, url, db, single) => discountsHandler(route, req, url, single),
      '/rest/v1/rpc/sync_automatic_discount': (route, req) => { const b = JSON.parse(req.postData() || '{}'); rpcLog.push(['sync', b.p_id]); return route.fulfill({ json: syncAutomatic(b.p_id) }); },
      '/rest/v1/rpc/quote_discount_code_admin': (route, req) => { const b = JSON.parse(req.postData() || '{}'); rpcLog.push(['quote_admin', b]); return route.fulfill({ json: quote(b.p_code, b.p_items || [], b.p_phone) }); },
      '/rest/v1/orders': (route, req, url, db, single) => {
        if (req.method() !== 'POST') return route.fulfill({ json: single ? null : [] });
        const body = JSON.parse(req.postData() || '{}');
        const res = checkOrder(Array.isArray(body) ? body[0] : body);
        if (!res.ok) return route.fulfill({ status: 400, json: { code: 'P0001', message: res.msg } });
        const row = { id: 900000 + ORDERS.length, order_number: 9000 + ORDERS.length, created_at: new Date().toISOString(), ...res.o };
        ORDERS.push(row);
        return route.fulfill({ status: 201, json: single ? row : [row] });
      },
    },
  });
  return { ctx, page, unmatched };
}

/** Lo que get_public_catalog devuelve en `discounts` (activos, no cupón, en fecha). */
const publicDiscounts = () => DISC.filter((d) => d.type !== 'code' && d.is_active && (!d.starts_at || new Date(d.starts_at) <= new Date()) && (!d.ends_at || new Date(d.ends_at) >= new Date()))
  .map(({ id, name, type, value_type, value, min_order, min_items, free_shipping }) => ({ id, name, type, value_type, value, min_order, min_items, free_shipping, bogo_buy: null, bogo_get: null, position: 0 }));

async function catalogContext(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', recordVideo: { dir: path.join(OUT, name), size: { width: 390, height: 844 } } });
  // Seguridad: ninguna escritura sale a la base real (POST/PATCH/DELETE en tablas).
  await ctx.route(/supabase\.co\/rest\/v1\/(?!rpc\/)/, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/rest/v1/products') return productsHandler(route, req, url);
    if (url.pathname === '/rest/v1/orders' && req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}');
      const res = checkOrder(Array.isArray(body) ? body[0] : body);
      if (!res.ok) return route.fulfill({ status: 400, json: { code: 'P0001', message: res.msg } });
      const row = { id: 990000 + ORDERS.length, ...res.o };
      ORDERS.push(row);
      return route.fulfill({ status: 201, json: { id: row.id } });
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fulfill({ status: 201, json: {} });
    return route.continue();
  });
  // Catálogo real de la demo (solo lectura) + los descuentos en memoria y un
  // envío a domicilio con costo para ver la entrega gratuita.
  await ctx.route(/rpc\/get_public_catalog/, async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    const res = await route.fetch({ postData: JSON.stringify({ ...body, p_slug: SLUG }) });
    const data = await res.json();
    data.discounts = publicDiscounts();
    data.config = { ...(data.config || {}), shipping_methods: [
      { id: 'e2e-delivery', name: 'Delivery', type: 'delivery', fee: 5, isActive: true, isDefault: true, position: 0, requestCustomerAddress: false },
      { id: 'e2e-pickup', name: 'Retiro en tienda', type: 'pickup', fee: 0, isActive: true, position: 1 },
    ] };
    return route.fulfill({ response: res, json: data });
  });
  await ctx.route(/rpc\/store_has_coupons/, (route) => route.fulfill({ json: DISC.some((d) => d.type === 'code' && d.is_active) }));
  await ctx.route(/rpc\/quote_discount_code$/, (route) => {
    const b = JSON.parse(route.request().postData() || '{}');
    rpcLog.push(['quote', b]);
    return route.fulfill({ json: quote(b.p_code, b.p_items || [], b.p_phone) });
  });
  await ctx.route(/^https:\/\/([^/]*\.)?(wa\.me|api\.whatsapp\.com|posthog\.com|sentry\.io|facebook\.(com|net))\//, (r) => r.fulfill({ status: 200, body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 160)));
  if (process.env.DEBUG) page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 200)));
  return { ctx, page };
}

const localInput = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});

  // ── 1) Panel: Productos → Descuentos ────────────────────────────────────
  let { ctx, page, unmatched } = await adminContext(browser, '1-panel');
  await page.goto(`${BASE}/admin/products/discounts?slug=${SLUG}`, { waitUntil: 'networkidle' });
  await page.getByTestId('offer-a-discount').waitFor();
  await page.waitForTimeout(800);
  step('La pestaña Descuentos abre la lista con "Ofrece un descuento"', await page.getByText('Ofrece un descuento').isVisible());
  await shot(page, '01-lista-vacia.png');

  const openType = async (type) => {
    await page.getByTestId('create-discount').click();
    await page.getByTestId('discount-types').waitFor();
    await page.waitForTimeout(400);
    if (type === null) return;
    await page.getByTestId(`type-${type}`).click();
    await page.getByTestId('discount-form').waitFor();
    await page.waitForTimeout(600);
  };
  await openType(null);
  const types = await page.locator('[data-testid^="type-"]').count();
  const bogoDisabled = await page.getByTestId('type-bogo').isDisabled();
  const pkgDisabled = await page.getByTestId('type-package').isDisabled();
  step('"Crear descuento" muestra los 6 tipos; paquete y Compra X lleva Y salen "Próximamente"', types === 6 && bogoDisabled && pkgDisabled, `${types} tipos`);
  await shot(page, '02-tipos.png');
  await page.getByTestId('type-code').click();
  await page.getByTestId('discount-form').waitFor();
  await page.waitForTimeout(600);

  // Código de descuento: 15% solo a la bujía FIESTA (17840), mínimo 2 artículos,
  // 1 uso por cliente, tope $100 y fecha de fin.
  const generated = await page.getByTestId('discount-code').inputValue();
  await page.getByTestId('discount-generate').click();
  await page.waitForTimeout(400);
  const regenerated = await page.getByTestId('discount-code').inputValue();
  step('El código viene generado y "Generar" crea otro', /^[A-Z0-9]{8}$/.test(generated) && regenerated !== generated, `${generated} → ${regenerated}`);
  step('El formulario del código muestra Tipo, Valor, Se aplica a, Compra mínima, Usos máximos y Fechas', await page.getByText('Código de descuento').first().isVisible() && await page.getByText('Se aplica a').isVisible() && await page.getByText('Usos máximos').isVisible() && await page.getByText('Fechas activas').isVisible());
  await page.getByTestId('discount-name').locator('input').fill('Bujías 15%');
  await page.getByTestId('discount-code').fill('bujias15');
  await page.getByTestId('discount-value').fill('15');
  await page.getByTestId('applies-products').click();
  await page.getByTestId('discount-products').click();
  await page.locator('.p-multiselect-filter').fill('FIESTA');
  await page.waitForTimeout(400);
  await page.getByRole('option', { name: /BUJIA PLATINO FIESTA/ }).first().click();
  await page.keyboard.press('Escape');
  await page.getByTestId('req-items').click();
  await page.getByTestId('discount-min-items').fill('2');
  await page.getByTestId('limit-customer').click();
  await page.getByTestId('limit-amount').click();
  await page.getByTestId('limit-amount-value').fill('100');
  await page.getByTestId('discount-has-end').click();
  await page.getByTestId('discount-end').fill(localInput(new Date(Date.now() + 15 * 86400000)));
  await page.waitForTimeout(400);
  await shot(page, '03-form-codigo.png');
  await page.getByTestId('discount-save').click();
  await page.getByTestId('discount-BUJIAS15').waitFor({ timeout: 8000 });
  const c1 = DISC.find((d) => d.code === 'BUJIAS15');
  step('Guarda el cupón con producto específico, mínimo de artículos, límite por cliente, tope y fin',
    !!c1 && c1.type === 'code' && +c1.value === 15 && c1.applies_to === 'products' && c1.target_ids.length === 1 && c1.target_ids[0] === 17840 && c1.min_items === 2 && c1.usage_limit_per_customer === 1 && c1.max_discount_total === 100 && !!c1.ends_at && !!c1.starts_at,
    JSON.stringify(c1 && { applies_to: c1.applies_to, target_ids: c1.target_ids, min_items: c1.min_items, per: c1.usage_limit_per_customer, max: c1.max_discount_total }));

  // Valor del pedido: $3 desde $20.
  await openType('order_value');
  step('Valor del pedido no muestra "Código" ni "Usos máximos"', !(await page.getByTestId('discount-code').isVisible().catch(() => false)) && !(await page.getByText('Usos máximos').isVisible().catch(() => false)));
  await page.getByTestId('discount-name').locator('input').fill('Compra de $20 o más');
  await page.getByTestId('value-type-fixed').click();
  await page.getByTestId('discount-value').fill('3');
  await page.getByTestId('discount-min-order').fill('20');
  await shot(page, '04-form-valor-pedido.png');
  await page.getByTestId('discount-save').click();
  await page.getByText('Compra de $20 o más').first().waitFor({ timeout: 8000 });
  const ov = DISC.find((d) => d.type === 'order_value');
  step('Guarda el descuento por valor del pedido ($3 desde $20)', ov && ov.value_type === 'fixed' && +ov.value === 3 && +ov.min_order === 20 && ov.applies_to === 'order');

  // Entrega gratuita desde $30.
  await openType('free_shipping');
  step('Entrega gratuita no pide valor', !(await page.getByTestId('discount-value').isVisible().catch(() => false)));
  await page.getByTestId('discount-name').locator('input').fill('Envío gratis desde $100');
  await page.getByTestId('discount-min-order').fill('100');
  await page.getByTestId('discount-save').click();
  await page.getByText('Envío gratis desde $100').first().waitFor({ timeout: 8000 });
  const fs1 = DISC.find((d) => d.type === 'free_shipping');
  step('Guarda la entrega gratuita (mínimo $100)', fs1 && fs1.free_shipping === true && +fs1.min_order === 100);

  // Automático: 10% a la categoría Bujías → pone en oferta sus productos.
  await openType('automatic');
  await page.getByTestId('discount-name').locator('input').fill('Semana de bujías');
  await page.getByTestId('discount-value').fill('10');
  await page.getByTestId('applies-categories').click();
  await page.getByTestId('discount-categories').click();
  await page.getByRole('option', { name: /BUJÍAS Y CABLES/ }).click();
  await page.keyboard.press('Escape');
  await shot(page, '05-form-automatico.png');
  await page.getByTestId('discount-save').click();
  await page.getByText('Semana de bujías').first().waitFor({ timeout: 8000 });
  await page.waitForTimeout(800);
  const au = DISC.find((d) => d.type === 'automatic');
  const nBujias = PRODUCTS.filter((p) => catsOf(p.id).includes(BUJIAS)).length;
  step('El automático llama a sync_automatic_discount y pone en oferta las bujías', rpcLog.some(([k, id]) => k === 'sync' && id === au?.id) && au?.applied_product_ids?.length === nBujias, `${au?.applied_product_ids?.length} de ${nBujias}`);
  const auRow = (await page.getByTestId(`discount-${au.id}`).innerText()).replace(/\s+/g, ' ');
  step('La fila del automático dice cuántos productos están en oferta', new RegExp(`${nBujias} productos en oferta`).test(auRow), auRow);
  await shot(page, '06-lista-descuentos.png');

  // Pausar el automático: vuelve a sincronizar (quita las ofertas).
  await page.getByTestId(`discount-${au.id}`).locator('ui-toggle, p-toggleswitch').first().click();
  await page.waitForTimeout(1000);
  step('Pausar el automático quita sus ofertas', au.is_active === false && au.applied_product_ids === null && /Pausado/.test(await page.getByTestId(`discount-${au.id}`).innerText()));
  await page.getByTestId(`discount-${au.id}`).locator('ui-toggle, p-toggleswitch').first().click();
  await page.waitForTimeout(1000);

  // Editar el de valor del pedido: entra con los datos y guarda el cambio.
  await page.getByTestId(`discount-${ov.id}`).locator('ui-button[aria-label="Editar"]').click();
  await page.getByTestId('discount-form').waitFor();
  await page.waitForTimeout(800);
  const nameVal = await page.getByTestId('discount-name').locator('input').inputValue();
  const minVal = await page.getByTestId('discount-min-order').inputValue();
  step('Editar abre el formulario con sus datos', nameVal === 'Compra de $20 o más' && minVal === '20', `${nameVal} / ${minVal}`);
  await page.getByTestId('discount-value').fill('4');
  await page.getByTestId('discount-save').click();
  await page.getByTestId('offer-a-discount').waitFor();
  step('El cambio se guarda', +ov.value === 4);
  await page.getByTestId(`discount-${ov.id}`).locator('ui-button[aria-label="Editar"]').click();
  await page.getByTestId('discount-value').fill('3');
  await page.getByTestId('discount-save').click();
  await page.getByTestId('offer-a-discount').waitFor();
  await page.waitForTimeout(600);

  // Validaciones del formulario.
  await openType('order_value');
  await page.getByTestId('discount-save').click();
  step('Sin título no guarda y lo dice', await page.getByText('Escribe un título para el descuento.').waitFor({ timeout: 4000 }).then(() => true).catch(() => false));
  await page.getByTestId('discount-back').click();
  await page.getByTestId('offer-a-discount').waitFor();
  await page.waitForTimeout(500);
  await shot(page, '07-lista-final.png');
  if (unmatched.size && process.env.DEBUG) console.log('sin mock:', [...unmatched].slice(0, 15).join(', '));
  await ctx.close();

  // ── 2) Checkout ──────────────────────────────────────────────────────────
  const addToCart = async (page, idxs) => {
    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);
    for (const i of idxs) { await page.locator('.product-card__add-full-btn').nth(i).click(); await page.waitForTimeout(500); }
    await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(2500);
    await page.locator('.checkout__summary').scrollIntoViewIfNeeded();
  };
  // a) Solo la bujía FIESTA ($10, 1 artículo): no llega a ningún mínimo.
  ({ ctx, page } = await catalogContext(browser, '2-checkout-carrito-chico'));
  await addToCart(page, [0]);
  step('Carrito de $10: todavía no hay descuento por valor del pedido', !(await page.locator('.checkout__summary-adj').isVisible().catch(() => false)));
  const hint = (await page.getByTestId('discount-hint').innerText().catch(() => '')).replace(/\s+/g, ' ');
  step('Avisa lo que falta para el próximo descuento ("Te faltan $10 para: Compra de $20 o más")', /Te faltan .*10.* Compra de \$20 o más/.test(hint), hint);
  await page.getByTestId('coupon-input').fill('bujias15');
  await page.getByTestId('coupon-apply').click();
  await page.getByTestId('coupon-error').waitFor({ timeout: 6000 }).catch(() => {});
  const minItemsErr = await page.getByTestId('coupon-error').innerText().catch(() => '');
  step('El cupón pide 2 artículos y lo explica', /al menos 2 artículos/.test(minItemsErr), minItemsErr);
  await shot(page, '08-checkout-te-faltan.png');
  await ctx.close();

  // b) FIESTA $10 + bujía 5.4L $150 = $160: valor del pedido, envío gratis y cupón solo sobre FIESTA.
  ({ ctx, page } = await catalogContext(browser, '3-checkout-descuentos'));
  await addToCart(page, [0, 1]);
  let adj = (await page.locator('.checkout__summary-adj').innerText().catch(() => '')).replace(/\s+/g, ' ');
  step('Carrito de $160: aplica "Compra de $20 o más" (-$3)', /Compra de \$20 o más/.test(adj) && /\$3\b/.test(adj), adj);
  const fee = (await page.locator('.checkout__summary-row', { hasText: 'Delivery' }).innerText().catch(() => '')).replace(/\s+/g, ' ');
  step('Más de $100: el envío sale "Gratis" con el costo tachado', /Gratis/.test(fee) && /5/.test(fee) && await page.getByTestId('free-shipping-note').isVisible().catch(() => false), fee);
  step('Ya no muestra el aviso de lo que falta', !(await page.getByTestId('discount-hint').isVisible().catch(() => false)));
  await shot(page, '09-checkout-valor-pedido-envio-gratis.png');
  await page.getByTestId('coupon-input').fill('bujias15');
  await page.getByTestId('coupon-apply').click();
  await page.getByTestId('coupon-applied').waitFor();
  await page.waitForTimeout(800);
  adj = (await page.locator('.checkout__summary-adj').innerText()).replace(/\s+/g, ' ');
  const lastQuote = rpcLog.filter(([k]) => k === 'quote').at(-1)?.[1];
  step('El checkout cotiza el cupón con los productos del carrito', Array.isArray(lastQuote?.p_items) && lastQuote.p_items.length === 2, JSON.stringify(lastQuote?.p_items));
  step('BUJIAS15 descuenta solo la bujía FIESTA (15% de $10 = $1,50) y reemplaza al de valor del pedido', /Cupón BUJIAS15/.test(adj) && /1[.,]5/.test(adj) && !/Compra de/.test(adj), adj);
  await shot(page, '10-checkout-cupon-producto.png');
  await page.locator('ui-input-text').first().locator('input').fill('Prueba e2e');
  const phoneInput = page.locator('input[placeholder="4121234567"]');
  if (await phoneInput.isVisible().catch(() => false)) await phoneInput.fill('4120000000');
  const missing = await page.locator('.checkout__missing').innerText().catch(() => '');
  if (/Método de pago/.test(missing)) await page.locator('section').filter({ hasText: /Método de pago/i }).locator('button.checkout__ship').first().click();
  if (/Dirección de entrega/.test(await page.locator('.checkout__missing').innerText().catch(() => ''))) await page.locator('ui-textarea textarea').first().fill('Dirección de prueba (e2e)');
  await page.waitForTimeout(400);
  await page.locator('.checkout__submit').first().click();
  await page.waitForTimeout(3000);
  await shot(page, '11-pedido-listo.png');
  const order = ORDERS.at(-1);
  const sub = order ? order.products.reduce((s, p) => s + +p.total, 0) : 0;
  step('La orden lleva el cupón por $1,50 y el envío en 0', order?.discount_code === 'BUJIAS15' && Math.abs(order.discount_amount - 1.5) < 0.01 && (order.shipping_method?.fee ?? 0) === 0, order && `sub ${sub}, -${order.discount_amount}, envío ${order.shipping_method?.fee}`);
  step('El total de la orden = subtotal - cupón (envío gratis)', order && Math.abs(order.total_usd - (sub - 1.5)) < 0.02, order && `total ${order.total_usd}`);
  await ctx.close();

  // El mismo cliente no puede volver a usarlo (1 uso por cliente).
  ({ ctx, page } = await catalogContext(browser, '4-checkout-limite-cliente'));
  await addToCart(page, [0, 1]);
  const ph = page.locator('input[placeholder="4121234567"]');
  if (await ph.isVisible().catch(() => false)) await ph.fill('4120000000');
  await page.getByTestId('coupon-input').fill('BUJIAS15');
  await page.getByTestId('coupon-apply').click();
  await page.getByTestId('coupon-error').waitFor({ timeout: 6000 }).catch(() => {});
  const limErr = await page.getByTestId('coupon-error').innerText().catch(() => '');
  step('Mismo teléfono: "Ya usaste este cupón el máximo de veces permitido."', /Ya usaste este cupón/.test(limErr), limErr);
  await page.getByTestId('coupon-error').scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, '12-checkout-limite-cliente.png');
  await ctx.close();

  // ── 3) POS: el cupón con las mismas reglas ───────────────────────────────
  ({ ctx, page, unmatched } = await adminContext(browser, '5-pos'));
  await page.goto(`${BASE}/pos?slug=${SLUG}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.locator('.search-field').click();
  await page.waitForTimeout(600);
  await page.getByPlaceholder(/Buscar por nombre/).fill('BUJIA PLATINO FIESTA');
  await page.waitForTimeout(1500);
  await page.locator('.ps-card').first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.locator('.ps-card').first().click();
  await page.waitForTimeout(600);
  await page.locator('.ps-backdrop .modal-x').first().click().catch(() => {});
  await page.waitForTimeout(400);
  // Con 1 artículo el cupón (mínimo 2) se rechaza y dice cuántos faltan.
  await page.getByText(/Aplicar descuento/).first().click();
  await page.getByTestId('pos-coupon-tab').click();
  await page.getByTestId('pos-coupon-input').fill('bujias15');
  await page.getByTestId('pos-discount-save').click();
  await page.waitForTimeout(1500);
  const posMinMsg = await page.locator('.coupon-error').innerText().catch(() => '');
  step('POS: con 1 artículo dice "al menos 2 artículos"', /al menos 2 art/.test(posMinMsg), posMinMsg.trim());
  await page.locator('.modal-x').first().click().catch(() => {});
  await page.waitForTimeout(400);
  // Sube la bujía a 2 desde el carrito.
  await page.getByRole('button', { name: 'Sumar' }).first().click();
  await page.waitForTimeout(600);
  await page.getByText(/Aplicar descuento/).first().click();
  await page.getByTestId('pos-coupon-tab').click();
  await page.getByTestId('pos-coupon-input').fill('bujias15');
  await page.getByTestId('pos-discount-save').click();
  await page.waitForTimeout(1500);
  const qa = rpcLog.filter(([k]) => k === 'quote_admin').at(-1)?.[1];
  const foot = (await page.locator('.foot-row.discount').innerText().catch(() => '')).replace(/\s+/g, ' ');
  step('POS: cotiza con quote_discount_code_admin y aplica el cupón', !!qa && qa.p_items?.reduce((n, i) => n + i.quantity, 0) >= 2 && /Cupón BUJIAS15/.test(foot), foot);
  await shot(page, '13-pos-cupon.png');
  await page.locator('.cobrar-btn').click();
  await page.waitForTimeout(800);
  // Desde el POS Pro, "Cobrar" primero pregunta el cliente (opcional).
  await page.getByRole('button', { name: /Continuar sin cliente/ }).click({ timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(800);
  const nBefore = ORDERS.length;
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await page.waitForTimeout(2500);
  const posOrder = ORDERS.length > nBefore ? ORDERS.at(-1) : null;
  step('POS: la venta guarda el cupón (15% de 2 × $10 = $3)', posOrder?.discount_code === 'BUJIAS15' && posOrder?.source === 'pos' && Math.abs(posOrder.discount_amount - 3) < 0.01, posOrder && `-${posOrder.discount_amount}`);
  await shot(page, '14-pos-venta.png');
  if (unmatched.size && process.env.DEBUG) console.log('sin mock:', [...unmatched].slice(0, 20).join(', '));
  await ctx.close();

  await browser.close();
  console.log(fails ? `FALLÓ (${fails})` : 'OK');
  process.exit(fails ? 1 : 0);
})();
