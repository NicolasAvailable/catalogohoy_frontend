// Responsable de la orden (Distribuidora Motofox, dic-2026): asignar una orden a una
// persona del equipo, verla en el listado y el detalle, filtrar por responsable y ver
// el cambio en Equipo → Historial.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-responsable node scripts/cuba/order-assignee.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-responsable');
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];

const people = [
  { user_id: 1, name: 'Saúl Pérez', email: 'saul@example.com', is_owner: true },
  { user_id: 2, name: 'Ana Gómez', email: 'ana@example.com', is_owner: false },
  { user_id: 3, name: 'Luis Díaz', email: 'luis@example.com', is_owner: false },
];
const now = Date.now();
const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString();
const order = (id, num, name, assigned, total, minAgo) => ({
  id, order_number: num, tenant_id: 1, name, phone: null, status: 'pending', created_at: iso(minAgo), updated_at: iso(minAgo),
  delivery_date: iso(minAgo), total_usd: total, total_bs: total * 40, comments: '', payment_method: null, shipping_fee: 0,
  assigned_user_id: assigned,
  products: [{ productId: 5002, name: 'TAPA CADENA MD COMPLETO', price: total, quantity: 1, total, photo: null, isCustom: false }],
});
const db = {
  orders: [
    order(7001, 51, 'Taller El Rápido', 2, 10, 30),
    order(7002, 52, 'Repuestos La Curva', null, 25, 60),
    order(7003, 53, 'Moto Center Valencia', 1, 40, 90),
  ],
};
const audit = [{
  id: 1, entity_type: 'orders', entity_id: '7002', entity_name: 'orden #52', event: 'updated',
  changes: [{ field: 'assigned_user_id', from: null, to: 3 }], stock_before: null, stock_after: null,
  actor_kind: 'team', actor_email: 'ana@example.com', source: '/orders', order_id: null, reason: null,
  created_at: new Date().toISOString(), total_count: 1,
}];

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES' });
  const page = await context.newPage();
  const patched = [];
  const listQueries = [];
  const routes = {
    '/rest/v1/rpc/get_order_assignees': (route) => route.fulfill({ json: people }),
    '/rest/v1/rpc/get_tenant_audit_log': (route) => route.fulfill({ json: audit }),
    '/rest/v1/orders': (route, req, url, _db, single) => {
      if (req.method() === 'PATCH') {
        const b = JSON.parse(req.postData() || '{}');
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const o = db.orders.find((x) => String(x.id) === id);
        patched.push(b);
        Object.assign(o, b);
        return route.fulfill({ status: 200, json: single ? o : [o] });
      }
      let rows = db.orders;
      const id = url.searchParams.get('id')?.replace('eq.', '');
      if (id) rows = rows.filter((o) => String(o.id) === id);
      const a = url.searchParams.get('assigned_user_id');
      if (a) listQueries.push(a);
      if (a === 'is.null') rows = rows.filter((o) => o.assigned_user_id == null);
      else if (a?.startsWith('eq.')) rows = rows.filter((o) => String(o.assigned_user_id) === a.slice(3));
      return route.fulfill({ status: 200, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
    },
  };
  await setupMock(page, { routes });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`); }
  };
  const option = (name) => page.locator('li[role="option"]').filter({ hasText: name }).first();
  const visibleNames = async () => (await page.locator('table tbody tr td:nth-child(2) > span.font-semibold').allInnerTexts()).map((t) => t.trim());

  await step('Listado: cada orden muestra su responsable', async () => {
    await page.goto(`${BASE}/admin/orders`);
    await page.locator('table tbody').getByText('Taller El Rápido').first().waitFor({ timeout: 60000 });
    await page.locator('table [data-testid="order-assignee"]').filter({ hasText: 'Ana Gómez' }).first().waitFor({ timeout: 10000 });
    await page.locator('table [data-testid="order-assignee"]').filter({ hasText: 'Saúl Pérez' }).first().waitFor();
    await shot('1-listado-con-responsable');
  });

  await step('Filtro "Ana Gómez" → solo sus órdenes', async () => {
    await page.locator('[data-testid="order-assignee-filter"]').click();
    await option('Ana Gómez').click();
    await page.waitForTimeout(800);
    const names = await visibleNames();
    if (names.join('|') !== 'Taller El Rápido') throw new Error(`se ven: ${names.join(', ')}`);
    if (!listQueries.includes('eq.2')) throw new Error(`no filtró en la base: ${listQueries}`);
    await shot('2-filtro-ana');
  });

  await step('Filtro "Sin asignar" → solo las que no tienen responsable', async () => {
    await page.locator('[data-testid="order-assignee-filter"]').click();
    await option('Sin asignar').click();
    await page.waitForTimeout(800);
    const names = await visibleNames();
    if (names.join('|') !== 'Repuestos La Curva') throw new Error(`se ven: ${names.join(', ')}`);
    await shot('3-filtro-sin-asignar');
  });

  await step('Editar la orden #52 → asignar a Luis Díaz y guardar', async () => {
    await page.goto(`${BASE}/admin/orders/edit/7002`);
    const card = page.locator('[data-testid="order-assignee"]');
    await card.waitFor({ timeout: 30000 });
    await card.scrollIntoViewIfNeeded();
    await card.locator('.p-select').click();
    await page.waitForTimeout(300);
    for (const n of ['Saúl Pérez (dueño)', 'Ana Gómez', 'Luis Díaz']) await option(n).waitFor({ timeout: 5000 });
    await shot('4-selector-responsable');
    await option('Luis Díaz').click();
    await page.waitForTimeout(300);
    await card.scrollIntoViewIfNeeded();
    await shot('5-responsable-elegido');
    await page.getByRole('button', { name: 'Guardar' }).click();
    for (let i = 0; i < 40 && !patched.length; i++) await page.waitForTimeout(150);
    if (!patched.length) throw new Error('no se guardó');
    if (patched[0].assigned_user_id !== 3) throw new Error(`se guardó assigned_user_id=${patched[0].assigned_user_id}`);
  });

  await step('Detalle de la orden #52 muestra "Responsable: Luis Díaz"', async () => {
    await page.goto(`${BASE}/admin/orders?order=7002`);
    const el = page.locator('[data-testid="order-detail-assignee"]');
    await el.waitFor({ timeout: 30000 });
    if (!/Luis Díaz/.test(await el.innerText())) throw new Error(await el.innerText());
    await page.waitForTimeout(500);
    await shot('6-detalle');
  });

  await step('Quitar el responsable (dejar "Sin asignar") guarda null', async () => {
    patched.length = 0;
    await page.goto(`${BASE}/admin/orders/edit/7001`);
    const card = page.locator('[data-testid="order-assignee"]');
    await card.waitFor({ timeout: 30000 });
    await card.scrollIntoViewIfNeeded();
    if (!/Ana Gómez/.test(await card.innerText())) throw new Error('no cargó Ana como responsable actual');
    await card.locator('[data-pc-section="clearicon"], .p-select-clear-icon').first().click();
    await page.getByRole('button', { name: 'Guardar' }).click();
    for (let i = 0; i < 40 && !patched.length; i++) await page.waitForTimeout(150);
    if (!patched.length) throw new Error('no se guardó');
    if (patched[0].assigned_user_id !== null) throw new Error(`se guardó ${patched[0].assigned_user_id}`);
    db.orders[0].assigned_user_id = 2; // volver al estado de la demo
  });

  await step('Equipo → Historial muestra el cambio de responsable con el nombre', async () => {
    await page.goto(`${BASE}/admin/teams?tab=history`);
    const t = page.getByText('Luis Díaz').first();
    await t.waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    await shot('7-historial');
  });

  await step('Teléfono: responsable en la tarjeta y filtro con icono', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/admin/orders`);
    await page.locator('[data-testid="order-assignee"]:visible').filter({ hasText: 'Ana Gómez' }).first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    await shot('8-movil');
  });

  if (errors.length) results.push(`⚠️ errores de página: ${errors.slice(0, 3).join(' | ')}`);
  console.log(results.join('\n'));
  await context.close();
  await browser.close();
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
