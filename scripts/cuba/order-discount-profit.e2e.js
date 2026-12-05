// CAT-228 (reporte de Vania): un DESCUENTO en la orden tiene que salir de la
// ganancia, no del costo. Producto $10 con costo de producción $5:
//  - Venta POS con 10% de descuento → cobrado $9 → ganancia $4 (antes: $5).
//  - Orden con cupón/descuento del método de pago 5% (2 × $10) → cobrado $19 →
//    ganancia $9 (antes: $10).
// Las líneas guardan el precio ANTES del descuento; el descuento solo vive en
// total_usd (+ payment_adjustment), igual que en producción.
// MODE=antes solo cambia los textos del video (correr sobre main para ver el bug).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-shots');
const BASE = process.env.BASE || 'http://localhost:4200';
const ANTES = process.env.MODE === 'antes';
const TAG = ANTES ? 'antes' : 'despues';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const now = new Date().toISOString();
const PRODUCT = { id: 501, name: 'Blusa de lino', price: 10, production_cost: 5, stock: 20, tenant_id: 1, photos: [], is_hidden: false };
const line = (qty) => ({ productId: 501, name: 'Blusa de lino', quantity: qty, price: 10, total: 10 * qty, photo: null });
const orders = [
  { id: 9001, order_number: 1, tenant_id: 1, name: 'Cliente VIP', status: 'completed', source: 'pos', payment_method: 'Efectivo',
    products: [line(1)], total_usd: 9, total_bs: 9 * 250, created_at: now, updated_at: now },
  { id: 9002, order_number: 2, tenant_id: 1, name: 'Cliente con cupón', status: 'completed', source: 'public', payment_method: 'Pago móvil',
    products: [line(2)], total_usd: 19, total_bs: 19 * 250, created_at: now, updated_at: now,
    payment_adjustment: { label: 'Descuento · Pago móvil (5%)', amount: -1, magnitude: 1, kind: 'discount', visible: true } },
];

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  const sum = orders.reduce((a, o) => a + o.total_usd, 0);
  await setupMock(page, {
    routes: {
      '/rest/v1/products': (route, req, url, _db, single) =>
        route.fulfill({ status: 200, headers: { 'content-range': '0-0/1' }, json: single ? PRODUCT : [PRODUCT] }),
      '/rest/v1/orders': (route, req, url, _db, single) => {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        let rows = [...orders].reverse();
        if (id) rows = rows.filter((o) => String(o.id) === id);
        return route.fulfill({ status: 200, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/rpc/order_metrics': (route) => route.fulfill({ json: {
        todayAmount: sum, todayOrders: 2, rangeTotalOrders: 2, rangeTotalAmount: sum, rangeAvgTicket: sum / 2,
        byStatus: ['completed', 'pending', 'credit', 'cancelled'].map((s) => ({ status: s, count: s === 'completed' ? 2 : 0, amount: s === 'completed' ? sum : 0 })),
        byDay: [], byPaymentMethod: [] } }),
      '/rest/v1/rpc/order_metrics_by_day_status': (route) => route.fulfill({ json: [] }),
    },
  });
  await page.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const cap = document.createElement('div'); cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:50%;top:14px;transform:translateX(-50%);background:rgba(17,24,39,.92);color:#fff;font:600 17px/1.35 system-ui,sans-serif;padding:9px 16px;border-radius:12px;max-width:80%;text-align:center;display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const caption = async (t, ms = 1800) => { await page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t); if (ms) await page.waitForTimeout(ms); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${TAG}-${n}.png`) });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`); }
  };

  await page.goto(`${BASE}/admin/orders`);
  await page.getByText('Métricas', { exact: true }).first().click({ timeout: 40000 });
  await caption('Blusa de lino: precio $10, costo de producción $5', 2200);
  await caption('Venta POS con 10% de descuento ($9) y orden con cupón 5% (2 × $10 = $19)', 2600);

  const header = page.locator('h3', { hasText: 'Órdenes del periodo' }).locator('xpath=..');
  const profitCard = page.locator('div', { has: page.locator('p', { hasText: /^\s*Ganancia\s*$/ }) }).last();

  await step('Tarjeta Ganancia: $13 (ventas $28 − costo $15), no $15', async () => {
    await page.locator('p', { hasText: /^\s*Ganancia\s*$/ }).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await caption(ANTES ? 'ANTES: ganancia $15 → el descuento se restó del costo' : 'Ganancia $13: los $2 de descuento salen de la ganancia', 0);
    await page.waitForTimeout(1500);
    await shot('1-ganancia');
    const txt = (await profitCard.innerText()).replace(/\s+/g, ' ');
    console.log('tarjeta:', txt.slice(0, 120));
    if (!/\$13[.,]00/.test(txt)) throw new Error(`tarjeta: ${txt.slice(0, 120)}`);
  });

  await step('Desglose por orden: POS $9 → ganancia $4; cupón $19 → ganancia $9', async () => {
    await header.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await caption(ANTES ? 'ANTES: cobró $9 y la ganancia sigue en $5' : 'Cobró $9 con costo $5 → ganancia $4 ✓', 0);
    await page.waitForTimeout(1800);
    await shot('2-desglose-por-orden');
    const table = (await header.first().innerText()).replace(/\s+/g, ' ');
    console.log('desglose:', table.slice(0, 400));
    const r1 = page.locator('tr', { hasText: 'Cliente VIP' }).first();
    const r2 = page.locator('tr', { hasText: 'Cliente con cupón' }).first();
    const t1 = (await r1.innerText()).replace(/\s+/g, ' ');
    const t2 = (await r2.innerText()).replace(/\s+/g, ' ');
    if (!/\$9[.,]00.*\$4[.,]00/.test(t1)) throw new Error(`fila POS: ${t1}`);
    if (!/\$19[.,]00.*\$9[.,]00/.test(t2)) throw new Error(`fila cupón: ${t2}`);
  });

  await step('Top productos: Blusa de lino ventas $28, ganancia $13', async () => {
    const top = page.locator('h3', { hasText: 'Productos más vendidos' });
    await top.scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await caption(ANTES ? 'ANTES: top productos con ventas $30 y ganancia $15' : 'Top productos: ventas cobradas $28, ganancia $13', 0);
    await page.waitForTimeout(1600);
    await shot('3-top-productos');
    const txt = (await top.locator('xpath=..').innerText()).replace(/\s+/g, ' ');
    console.log('top:', txt.slice(0, 200));
    if (!/Blusa de lino.*28[.,]00.*13[.,]00/.test(txt)) throw new Error(`top: ${txt.slice(0, 200)}`);
  });
  await caption('', 300);

  if (errors.length) results.push(`⚠️ errores de página: ${errors.slice(0, 3).join(' | ')}`);
  console.log(results.join('\n'));
  const vid = page.video();
  await context.close();
  if (vid) fs.renameSync(await vid.path(), path.join(OUT, `${TAG}-descuento-ganancia.webm`));
  await browser.close();
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
