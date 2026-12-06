// Crear orden → "Producto adicional" con COSTO DE PRODUCCIÓN (pedido Arriaga Cars:
// tienda sin inventario que solo lleva órdenes). El costo se guarda en la línea
// (products[].productionCost) y Órdenes → Métricas lo descuenta en la ganancia,
// aunque la tienda no tenga ni un producto con costo en el catálogo.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-shots');
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const db = { orders: [] };
let nextId = 7001;

const metrics = () => {
  const live = db.orders.filter((o) => o.status !== 'cancelled');
  const amt = (s) => db.orders.filter((o) => o.status === s).reduce((a, o) => a + o.total_usd, 0);
  const sum = live.reduce((a, o) => a + o.total_usd, 0);
  return {
    todayAmount: sum, todayOrders: live.length, rangeTotalOrders: live.length, rangeTotalAmount: sum, rangeAvgTicket: 0,
    byStatus: ['completed', 'pending', 'credit', 'cancelled'].map((s) => ({ status: s, count: db.orders.filter((o) => o.status === s).length, amount: amt(s) })),
    byDay: [], byPaymentMethod: [],
  };
};

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  await setupMock(page, {
    routes: {
      // Sin inventario: la tienda no tiene productos (ni costos en el catálogo).
      '/rest/v1/products': (route) => route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, json: [] }),
      '/rest/v1/orders': (route, req, url, _db, single) => {
        if (process.env.DEBUG) console.log(req.method(), url.search);
        if (req.method() === 'POST') {
          const b = JSON.parse(req.postData() || '{}');
          const row = { ...(Array.isArray(b) ? b[0] : b), id: nextId, order_number: nextId - 7000, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
          nextId++;
          db.orders.push(row);
          return route.fulfill({ status: 201, json: single ? row : [row] });
        }
        const id = url.searchParams.get('id')?.replace('eq.', '');
        let rows = [...db.orders].reverse();
        if (id) rows = rows.filter((o) => String(o.id) === id);
        return route.fulfill({ status: 200, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/rpc/order_metrics': (route) => route.fulfill({ json: metrics() }),
      '/rest/v1/rpc/order_metrics_by_day_status': (route) => route.fulfill({ json: [] }),
    },
  });
  await page.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div'); cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:50%;top:14px;transform:translateX(-50%);background:rgba(17,24,39,.92);color:#fff;font:600 17px/1.35 system-ui,sans-serif;padding:9px 16px;border-radius:12px;max-width:80%;text-align:center;display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const caption = async (t, ms = 1500) => { await page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t); if (ms) await page.waitForTimeout(ms); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, `costo-${n}.png`) });
  const moveClick = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 }); await page.waitForTimeout(150); await loc.click(); };
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`); }
  };
  const typeMoney = async (sel, v) => { await moveClick(page.locator(sel)); await page.waitForTimeout(250); await page.locator(sel).pressSequentially(v, { delay: 120 }); };

  const createOrder = async (client, lines, shotName) => {
    await page.goto(`${BASE}/admin/orders/create`);
    await page.getByRole('button', { name: 'Agregar producto' }).waitFor({ timeout: 30000 });
    await page.locator('input[placeholder="Juan Pérez"]').fill(client);
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      await moveClick(page.getByRole('button', { name: 'Agregar producto' }));
      await moveClick(page.locator(`#product-${i}`));
      await moveClick(page.getByText('Producto personalizado'));
      await page.locator(`#custom-name-${i}`).fill(l.name);
      await typeMoney(`#custom-price-${i}`, String(l.price));
      if (l.cost != null) { await caption('Costo de producción del producto adicional', 0); await typeMoney(`#custom-cost-${i}`, String(l.cost)); }
      if (l.qty > 1) { const plus = page.locator(`#quantity-${i}`).locator('xpath=ancestor::p-inputnumber').locator('button').first(); for (let k = 1; k < l.qty; k++) await moveClick(plus); }
      await page.waitForTimeout(400);
    }
    if (shotName) { await page.locator('#custom-cost-0').scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await shot(shotName); }
    await page.getByText('Completada', { exact: true }).first().click();
    const before = db.orders.length;
    await caption('Guardar la orden', 0);
    await moveClick(page.getByRole('button', { name: 'Guardar' }));
    for (let i = 0; i < 40 && db.orders.length === before; i++) await page.waitForTimeout(150);
    if (db.orders.length === before) throw new Error('no se envió la orden');
    return db.orders[db.orders.length - 1];
  };

  await step('Crea orden: "Pastillas de freno" $27 × 2 con costo $15 c/u', async () => {
    await caption('Tienda sin inventario: Crear orden con un producto adicional', 0);
    const o = await createOrder('Taller Prueba', [{ name: 'Pastillas de freno', price: 27, qty: 2, cost: 15 }], '1-campo-costo');
    const it = o.products[0];
    console.log('línea guardada:', JSON.stringify(it));
    if (it.productionCost !== 15 || it.quantity !== 2 || it.total !== 54 || o.total_usd !== 54) throw new Error(`guardado ${JSON.stringify(it)} total ${o.total_usd}`);
  });

  await step('Crea orden: "Mano de obra" $20 sin costo (no resta nada)', async () => {
    const o = await createOrder('Cliente Dos', [{ name: 'Mano de obra', price: 20, qty: 1 }]);
    console.log('orden 2:', JSON.stringify({ t: o.total_usd, st: o.status, p: o.products }));
    if (o.products[0].productionCost != null) throw new Error('no debería guardar costo');
  });

  // Ventas 54 + 20 = 74. Costo 15 × 2 = 30. Ganancia 44.
  await step('Métricas: ventas $74, ganancia $44 (descuenta el costo del adicional)', async () => {
    await page.goto(`${BASE}/admin/orders`);
    await page.getByText('Métricas', { exact: true }).first().click({ timeout: 30000 });
    await caption('Órdenes → Métricas: ganancia = ventas − costo de producción', 0);
    const header = page.locator('h3', { hasText: 'Órdenes del periodo' }).locator('xpath=..');
    const card = page.locator('div', { has: page.locator('p', { hasText: /^\s*Ganancia\s*$/ }) }).last();
    await card.filter({ hasText: '$44,00' }).first().waitFor({ timeout: 15000 });
    await header.first().waitFor({ timeout: 15000 });
    const htxt = (await header.first().innerText()).replace(/\s+/g, ' ');
    if (!/2 órdenes.*ventas \$74[.,]00.*ganancia.*\$44[.,]00/i.test(htxt)) throw new Error(`desglose: ${htxt.slice(0, 160)}`);
    await page.locator('p', { hasText: /^\s*Ganancia\s*$/ }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot('2-metricas-ganancia');
    await header.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot('3-desglose-por-orden');
    const top = await page.locator('h3', { hasText: 'Productos más vendidos' }).locator('xpath=..').innerText();
    if (!/Pastillas de freno[\s\S]*24[.,]00/.test(top)) throw new Error(`top productos sin ganancia 24: ${top.slice(0, 200)}`);
    await page.locator('h3', { hasText: 'Productos más vendidos' }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot('4-top-productos');
    await caption('Ganancia $44.00 ✓', 1800);
  });

  if (errors.length) results.push(`⚠️ errores de página: ${errors.slice(0, 3).join(' | ')}`);
  console.log(results.join('\n'));
  const vid = page.video();
  await context.close();
  if (vid) fs.renameSync(await vid.path(), path.join(OUT, 'costo-producto-adicional.webm'));
  await browser.close();
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
