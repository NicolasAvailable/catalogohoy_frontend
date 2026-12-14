// Cupones de descuento (Productos → Descuentos → Cupones, pedido de Nicolas
// 2026-12-14): se crean en el panel, el comprador los usa en el checkout del
// catálogo y el vendedor en el POS. Usa los productos reales de la cuenta demo
// (AutoRepuestos Rodriguez, tenant 1997) leídos en solo lectura a JSON:
//   DEMO_DIR=/tmp/desc  (demo-products.json, demo-categories.json)
// Los cupones viven en memoria y los RPC `validate_discount_code` /
// `store_has_coupons` y el trigger `orders_check_coupon` se simulan aquí con
// las MISMAS reglas que el SQL (validado aparte contra prod con ROLLBACK).
// NUNCA se crea una orden real: todo POST/PATCH/DELETE a la base se responde
// en local y el payload de la orden se revisa aquí. wa.me también se corta.
//
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cup/out DEMO_DIR=/tmp/desc node scripts/cuba/coupons.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || '/tmp/cup/out';
const DEMO = process.env.DEMO_DIR || '/tmp/desc';
const BASE = process.env.BASE || 'http://localhost:4200';
const SLUG = 'autorepuestos-rodriguez';
fs.mkdirSync(OUT, { recursive: true });
let fails = 0;
const step = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };

const PRODUCTS = JSON.parse(fs.readFileSync(path.join(DEMO, 'demo-products.json'), 'utf8'));
const CATEGORIES = JSON.parse(fs.readFileSync(path.join(DEMO, 'demo-categories.json'), 'utf8'));

// ── Cupones en memoria (tabla tenant_discounts, type='code') ────────────────
const COUPONS = [];
let nextId = 1;
const round2 = (n) => Math.round(n * 100) / 100;
const discountOf = (type, value, subtotal) => Math.max(0, Math.min(subtotal, type === 'percent' ? round2(subtotal * Math.min(value, 100) / 100) : round2(value)));
const usable = (c) => c.is_active && (!c.starts_at || new Date(c.starts_at) <= new Date()) && (!c.ends_at || new Date(c.ends_at) >= new Date()) && (c.usage_limit == null || c.usage_count < c.usage_limit);
const findCode = (code) => COUPONS.find((c) => c.code.toLowerCase() === String(code).trim().toLowerCase());

function validate({ p_code, p_subtotal }) {
  const c = findCode(p_code);
  if (!c || !c.is_active) return { valid: false, error: 'not_found' };
  if (c.ends_at && new Date(c.ends_at) < new Date()) return { valid: false, error: 'expired' };
  if (c.usage_limit != null && c.usage_count >= c.usage_limit) return { valid: false, error: 'usage_limit' };
  if ((p_subtotal || 0) < c.min_order) return { valid: false, error: 'min_order', min_order: c.min_order };
  return { valid: true, id: c.id, name: c.name, code: c.code, value_type: c.value_type, value: c.value, min_order: c.min_order, free_shipping: false, discount: discountOf(c.value_type, c.value, p_subtotal) };
}

// Espejo del trigger orders_check_coupon (BEFORE INSERT) + trg_increment_discount_usage.
function checkOrder(o) {
  if (!o.discount_code) { o.discount_code = null; if ((o.source ?? 'public') === 'public') o.discount_amount = null; return { ok: true, o }; }
  const c = findCode(o.discount_code);
  if (!c || !usable(c)) return { ok: false, msg: 'coupon_invalid' };
  const sub = (o.products || []).reduce((s, p) => s + (p.total != null ? +p.total : (+p.price || 0) * (+p.quantity || 1)), 0);
  if (sub < c.min_order) return { ok: false, msg: 'coupon_min_order' };
  const max = discountOf(c.value_type, c.value, sub);
  o.discount_code = c.code;
  o.discount_amount = Math.min(o.discount_amount ?? max, max);
  o.discount_label = o.discount_label || c.name;
  c.usage_count++;
  return { ok: true, o };
}

function couponsHandler(route, req, url, single) {
  const m = req.method();
  const q = url.searchParams;
  const reply = (data, status = 200) => route.fulfill({ status, json: single ? (Array.isArray(data) ? data[0] ?? null : data) : data, headers: { 'access-control-allow-origin': '*' } });
  const id = q.get('id')?.replace('eq.', '');
  if (m === 'GET') {
    let rows = [...COUPONS].reverse();
    const code = q.get('code')?.replace('eq.', '');
    if (code) rows = rows.filter((c) => c.code === code);
    return reply(rows);
  }
  if (m === 'POST') {
    const body = JSON.parse(req.postData() || '{}');
    if (findCode(body.code)) return route.fulfill({ status: 409, json: { code: '23505', message: 'duplicate key value violates unique constraint "tenant_discounts_tenant_code_uniq"' } });
    const row = { id: nextId++, usage_count: 0, min_order: 0, usage_limit: null, starts_at: null, ends_at: null, is_active: true, created_at: new Date().toISOString(), ...body };
    COUPONS.push(row);
    return reply([row], 201);
  }
  if (m === 'PATCH') {
    const row = COUPONS.find((c) => String(c.id) === id);
    Object.assign(row, JSON.parse(req.postData() || '{}'));
    return reply([row]);
  }
  if (m === 'DELETE') {
    const i = COUPONS.findIndex((c) => String(c.id) === id);
    if (i >= 0) COUPONS.splice(i, 1);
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
const ORDERS = [];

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
      // Venta en dólares (sin tasa del día): el POS no exige el monto en Bs.
      '/rest/v1/tenant_currency_config': (route, req, url, db, single) => { const r = { product_currency: 'USD', display_currency: 'USD', show_dual_currency: false, currency_symbol: '$' }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/tenant_discounts': (route, req, url, db, single) => couponsHandler(route, req, url, single),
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

async function catalogContext(browser, name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'es-ES', recordVideo: { dir: path.join(OUT, name), size: { width: 390, height: 844 } } });
  const rpcCalls = [];
  // Seguridad: ninguna escritura sale a la base real (POST/PATCH/DELETE en tablas).
  await ctx.route(/supabase\.co\/rest\/v1\/(?!rpc\/)/, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === '/rest/v1/products') return productsHandler(route, req, url);
    if (url.pathname === '/rest/v1/orders' && req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}');
      const o = Array.isArray(body) ? body[0] : body;
      const res = checkOrder(o);
      if (!res.ok) return route.fulfill({ status: 400, json: { code: 'P0001', message: res.msg } });
      const row = { id: 990000 + ORDERS.length, ...res.o };
      ORDERS.push(row);
      return route.fulfill({ status: 201, json: { id: row.id } });
    }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fulfill({ status: 201, json: {} });
    return route.continue();
  });
  await ctx.route(/rpc\/get_public_catalog/, (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    return route.continue({ postData: JSON.stringify({ ...body, p_slug: SLUG }) });
  });
  await ctx.route(/rpc\/store_has_coupons/, (route) => { rpcCalls.push('store_has_coupons'); return route.fulfill({ json: COUPONS.some(usable) }); });
  await ctx.route(/rpc\/validate_discount_code/, (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    rpcCalls.push(body);
    return route.fulfill({ json: validate(body) });
  });
  await ctx.route(/^https:\/\/([^/]*\.)?(wa\.me|api\.whatsapp\.com|posthog\.com|sentry\.io|facebook\.(com|net))\//, (r) => r.fulfill({ status: 200, body: '' }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 160)));
  if (process.env.DEBUG) page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text().slice(0, 200)));
  return { ctx, page, rpcCalls };
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {});

  // 1) Admin: Productos → Descuentos → Cupones
  let { ctx, page, unmatched } = await adminContext(browser, '1-admin-cupones');
  await page.goto(`${BASE}/admin/products/discounts?slug=${SLUG}`, { waitUntil: 'networkidle' });
  await page.getByTestId('discounts').waitFor();
  await page.getByTestId('tab-coupons').click();
  await page.getByTestId('coupons').waitFor();
  await page.waitForTimeout(800);
  step('La pestaña "Cupones" está en Descuentos', await page.getByText('Todavía no tienes cupones.').isVisible());
  await page.screenshot({ path: path.join(OUT, '01-cupones-vacio.png') });

  const fillCoupon = async ({ code, type, value, min, limit, ends }) => {
    await page.getByTestId('coupon-new').click();
    await page.getByTestId('coupon-form').waitFor();
    await page.getByTestId('coupon-code').locator('input').fill(code);
    if (type === 'fixed') {
      await page.getByTestId('coupon-type').click();
      await page.getByRole('option', { name: /monto/i }).click();
    }
    await page.getByTestId('coupon-value').locator('input').fill(String(value));
    if (min) await page.getByTestId('coupon-min').locator('input').fill(String(min));
    if (limit) await page.getByTestId('coupon-limit').locator('input').fill(String(limit));
    if (ends) await page.getByTestId('coupon-ends').fill(ends);
  };
  const ends = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  await fillCoupon({ code: 'verano20', value: 20, min: 10, limit: 50, ends });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, '02-nuevo-cupon.png') });
  await page.getByTestId('coupon-save').click();
  await page.getByTestId('coupon-VERANO20').waitFor();
  const c1 = COUPONS.find((c) => c.code === 'VERANO20');
  step('Crea VERANO20 en mayúsculas con 20%, mínimo 10, 50 usos y vencimiento', !!c1 && c1.value_type === 'percent' && +c1.value === 20 && +c1.min_order === 10 && c1.usage_limit === 50 && !!c1.ends_at && c1.type === 'code', JSON.stringify(c1 && { code: c1.code, value: c1.value, min_order: c1.min_order, usage_limit: c1.usage_limit, ends_at: c1.ends_at }));
  await fillCoupon({ code: 'FIJO5', type: 'fixed', value: 5 });
  await page.getByTestId('coupon-save').click();
  await page.getByTestId('coupon-FIJO5').waitFor();
  await fillCoupon({ code: 'MAYOR500', value: 10, min: 500 });
  await page.getByTestId('coupon-save').click();
  await page.getByTestId('coupon-MAYOR500').waitFor();
  // Código repetido → aviso claro
  await fillCoupon({ code: 'Verano20', value: 15 });
  await page.getByTestId('coupon-save').click();
  const dupToast = await page.getByText('Ya tienes un cupón con ese código.').waitFor({ timeout: 4000 }).then(() => true).catch(() => false);
  step('Un código repetido avisa "Ya tienes un cupón con ese código."', dupToast);
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await page.waitForTimeout(1200);
  const summary = await page.getByTestId('coupon-VERANO20').innerText();
  step('La fila resume el cupón (20%, compra mínima, vence, usos)', /20% de descuento/.test(summary) && /compra mínima/.test(summary) && /vence el/.test(summary) && /0 usos de 50/.test(summary.replace(/\s+/g, ' ')), summary.replace(/\s+/g, ' ').trim());
  // Pausar FIJO5
  await page.getByTestId('coupon-FIJO5').locator('ui-toggle, p-toggleswitch').first().click();
  await page.waitForTimeout(1000);
  step('El interruptor pausa el cupón', COUPONS.find((c) => c.code === 'FIJO5')?.is_active === false && /Pausado/i.test(await page.getByTestId('coupon-FIJO5').innerText()));
  await page.screenshot({ path: path.join(OUT, '03-lista-cupones.png') });
  if (unmatched.size && process.env.DEBUG) console.log('sin mock:', [...unmatched].slice(0, 12).join(', '));
  await ctx.close();

  // 2) Catálogo: el comprador usa el cupón en el checkout
  let rpcCalls;
  ({ ctx, page, rpcCalls } = await catalogContext(browser, '2-checkout'));
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const addBtns = page.locator('.product-card__add-full-btn');
  await addBtns.nth(0).click();
  await page.waitForTimeout(500);
  await addBtns.nth(1).click().catch(() => {});
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  const couponBox = page.getByTestId('checkout-coupon');
  step('El checkout muestra "¿Tienes un cupón?"', await couponBox.isVisible().catch(() => false));
  await couponBox.scrollIntoViewIfNeeded();
  const totalBefore = (await page.locator('.checkout__summary-total').innerText()).replace(/\s+/g, ' ');
  // Código inexistente
  await page.getByTestId('coupon-input').fill('NOEXISTE');
  await page.getByTestId('coupon-apply').click();
  await page.getByTestId('coupon-error').waitFor();
  step('Un código que no existe muestra "Cupón no válido."', (await page.getByTestId('coupon-error').innerText()).includes('Cupón no válido.'));
  // Compra mínima no alcanzada
  await page.getByTestId('coupon-input').fill('mayor500');
  await page.getByTestId('coupon-apply').click();
  await page.waitForTimeout(600);
  const minErr = await page.getByTestId('coupon-error').innerText();
  step('Con compra mínima no alcanzada lo explica', /compra mínima de .*500/.test(minErr), minErr.trim());
  await page.screenshot({ path: path.join(OUT, '04-checkout-cupon-minimo.png') });
  // Pausado
  await page.getByTestId('coupon-input').fill('FIJO5');
  await page.getByTestId('coupon-apply').click();
  await page.waitForTimeout(600);
  step('Un cupón pausado no se acepta', (await page.getByTestId('coupon-error').innerText()).includes('Cupón no válido.'));
  // Válido
  await page.getByTestId('coupon-input').fill('verano20');
  await page.getByTestId('coupon-apply').click();
  await page.getByTestId('coupon-applied').waitFor();
  await page.waitForTimeout(800);
  const adjRow = (await page.locator('.checkout__summary-adj').innerText()).replace(/\s+/g, ' ');
  const totalAfter = (await page.locator('.checkout__summary-total').innerText()).replace(/\s+/g, ' ');
  step('VERANO20 aplicado: línea "Cupón VERANO20" con el descuento y total menor', /Cupón VERANO20/.test(adjRow) && totalAfter !== totalBefore, `${adjRow} | ${totalBefore} → ${totalAfter}`);
  await page.screenshot({ path: path.join(OUT, '05-checkout-cupon-aplicado.png'), fullPage: false });
  // Datos y pedido (la orden NO se crea: se responde en local)
  await page.locator('ui-input-text').first().locator('input').fill('Prueba e2e');
  const phoneInput = page.locator('input[placeholder="4121234567"]');
  if (await phoneInput.isVisible().catch(() => false)) await phoneInput.fill('4120000000');
  // Método de pago: el primero que ofrezca la tienda (si pide uno).
  const missing = await page.locator('.checkout__missing').innerText().catch(() => '');
  if (/Método de pago/.test(missing)) {
    const payBtn = page.locator('section').filter({ hasText: /Método de pago/i }).locator('button.checkout__ship').first();
    await payBtn.click();
  }
  if (/Dirección de entrega/.test(await page.locator('.checkout__missing').innerText().catch(() => ''))) {
    await page.locator('ui-textarea textarea').first().fill('Dirección de prueba (e2e)');
  }
  await page.waitForTimeout(400);
  const stillMissing = await page.locator('.checkout__missing').innerText().catch(() => '');
  if (stillMissing) console.log('faltan:', stillMissing.replace(/\s+/g, ' '));
  await page.locator('.checkout__submit').first().click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(OUT, '06-pedido-listo.png') });
  const popupP = ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null);
  await page.locator('.checkout__wa').first().click().catch(() => {});
  const popup = await popupP;
  const order = ORDERS.at(-1);
  const subtotal = order ? order.products.reduce((s, p) => s + +p.total, 0) : 0;
  const expectDisc = round2(subtotal * 0.2);
  step('La orden lleva discount_code, discount_amount y discount_label', order?.discount_code === 'VERANO20' && Math.abs(order?.discount_amount - expectDisc) < 0.01 && !!order?.discount_label, order && `${order.discount_code} -${order.discount_amount} (${order.discount_label})`);
  step('El total de la orden ya resta el cupón y la factura lo itemiza (payment_adjustment)', order && Math.abs(order.total_usd - (subtotal + (+order.shipping_fee || 0) - expectDisc)) < 0.02 && /Cupón VERANO20/.test(order.payment_adjustment?.label || ''), order && `subtotal ${subtotal} → total ${order.total_usd}`);
  step('Se usó el uso del cupón (usage_count +1)', COUPONS.find((c) => c.code === 'VERANO20')?.usage_count === 1);
  const waUrl = popup ? popup.url() : '';
  const waMsg = decodeURIComponent(waUrl.split('text=')[1] || '');
  if (popup) await popup.close().catch(() => {});
  step('El mensaje de WhatsApp incluye la línea del cupón', /^\*Cupón VERANO20:\* -/m.test(waMsg), waMsg ? waMsg.split('\n').find((l) => l.startsWith('*Cupón')) : '(sin popup)');
  await ctx.close();

  // 3) Servidor: un monto inventado se recorta y un cupón vencido se rechaza
  const fake = checkOrder({ source: 'public', discount_code: 'verano20', discount_amount: 999, products: [{ total: 30 }] });
  step('Trigger: recorta un descuento inventado al que da el cupón', fake.ok && fake.o.discount_amount === 6, `999 → ${fake.o?.discount_amount}`);
  COUPONS.find((c) => c.code === 'MAYOR500').ends_at = new Date(Date.now() - 86400000).toISOString();
  step('Trigger: un cupón vencido no entra', checkOrder({ discount_code: 'MAYOR500', products: [{ total: 900 }] }).msg === 'coupon_invalid');

  // 4) POS: pestaña "Cupón" del descuento
  ({ ctx, page, unmatched } = await adminContext(browser, '4-pos', { width: 1280, height: 800 }));
  await page.goto(`${BASE}/pos?slug=${SLUG}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  await page.locator('.search-field').click();
  await page.waitForTimeout(600);
  await page.getByPlaceholder(/Buscar por nombre/).fill('BUJIA PLATINO');
  await page.waitForTimeout(1500);
  await page.locator('.ps-card').first().waitFor({ timeout: 15000 }).catch(() => {});
  step('POS: carga los productos de la tienda', (await page.locator('.ps-card').count()) > 0);
  await page.locator('.ps-card').first().click();
  await page.waitForTimeout(600);
  if (await page.locator('.option-row').first().isVisible().catch(() => false)) await page.locator('.option-row').first().click();
  await page.waitForTimeout(600);
  await page.locator('.ps-card').nth(1).click();
  await page.waitForTimeout(600);
  // Cierra el buscador.
  await page.locator('.ps-backdrop .modal-x').first().click().catch(() => {});
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, '07-pos-carrito.png') });
  await page.getByText(/Aplicar descuento/).first().click();
  await page.getByTestId('pos-coupon-tab').click();
  await page.getByTestId('pos-coupon-input').fill('verano20');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, '08-pos-cupon.png') });
  await page.getByTestId('pos-discount-save').click();
  await page.waitForTimeout(1200);
  const foot = (await page.locator('.foot-row.discount').innerText().catch(() => '')).replace(/\s+/g, ' ');
  step('POS: el cupón queda aplicado en el carrito', /Cupón VERANO20/.test(foot), foot);
  await page.screenshot({ path: path.join(OUT, '09-pos-cupon-aplicado.png') });
  await page.locator('.cobrar-btn').click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, '10-pos-cobrar.png') });
  const nBefore = ORDERS.length;
  const usesBefore = COUPONS.find((c) => c.code === 'VERANO20').usage_count;
  await page.getByRole('button', { name: /Confirmar cobro/ }).click();
  await page.waitForTimeout(2500);
  const posOrder = ORDERS.length > nBefore ? ORDERS.at(-1) : null;
  step('POS: la venta guarda el cupón en la orden', posOrder?.discount_code === 'VERANO20' && posOrder?.source === 'pos' && posOrder?.discount_amount > 0, posOrder && `${posOrder.discount_code} -${posOrder.discount_amount}`);
  step('POS: la venta suma un uso al cupón', COUPONS.find((c) => c.code === 'VERANO20')?.usage_count === usesBefore + 1);
  await page.screenshot({ path: path.join(OUT, '11-pos-venta.png') });
  if (unmatched.size && process.env.DEBUG) console.log('sin mock:', [...unmatched].slice(0, 20).join(', '));
  await ctx.close();

  await browser.close();
  console.log(fails ? `FALLÓ (${fails})` : 'OK');
  process.exit(fails ? 1 : 0);
})();
