// Modal "¿Devolver al inventario estos productos?" al editar una orden
// (Distribuidora Motofox, 2026-12-15). Si al guardar la orden deja de tener
// unidades que ya había descontado (fila quitada, cantidad menor o cambio a
// un estado que no descuenta), se pregunta si se devuelven al stock. La
// respuesta viaja en el header `x-stock-return: yes|no` que lee el trigger
// orders_sync_stock (migración 20261215170000_order_stock_return_header.sql,
// probada contra la BD en una transacción con rollback).
//
//   npx nx serve catalogohoy --port 4200
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-modal node scripts/cuba/order-return-stock-modal.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-modal');
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];

const base = (id, name, over = {}) => ({
  id, name, description: '', price: 10, price_promotional: null, auth_user_id: 'u', photos: [],
  stock: 5, sku: null, production_cost: null, product_categories: [], created_at: '2026-01-01',
  position: id, is_wholesale: false, wholesale_tiers: [], is_sold_out: false, is_hidden: false,
  is_sized: false, sizes: [], is_variant: false, variants: [], addons: [], sell_base: true, ...over,
});
const products = [
  base(5001, 'ANTI CAÍDA AZUL', { price: 4, stock: 6 }),
  base(5002, 'TAPA CADENA MD COMPLETO', { price: 10, stock: 3 }),
];
const now = new Date().toISOString();
const line = (p, quantity) => ({ productId: p.id, name: p.name, price: p.price, quantity, total: p.price * quantity, photo: null, isCustom: false });
const freshOrders = () => [
  {
    id: 7001, order_number: 892, name: 'Cliente de prueba', phone: null, status: 'credit', created_at: now, updated_at: now,
    delivery_date: now.slice(0, 10), total_usd: 50, total: 50, comments: '', payment_method: null,
    products: [line(products[0], 10), line(products[1], 1)],
    stock_applied: [{ productId: 5001, quantity: 10 }, { productId: 5002, quantity: 1 }],
  },
  {
    id: 7002, order_number: 909, name: 'Cliente completado', phone: null, status: 'completed', created_at: now, updated_at: now,
    delivery_date: now.slice(0, 10), total_usd: 12, total: 12, comments: '', payment_method: null,
    products: [line(products[0], 3)],
    stock_applied: [{ productId: 5001, quantity: 3 }],
  },
];

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  let orders = freshOrders();
  const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', plan: 'pro', country_code: 'VE', order_edit_returns_stock: true };
  const patched = [];
  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? tenant : [tenant] }),
      '/rest/v1/products': (route, req, url, _db, single) => {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const rows = id ? products.filter((p) => String(p.id) === id) : products;
        return route.fulfill({ status: 200, headers: { 'content-range': `0-${rows.length - 1}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/orders': (route, req, url, _db, single) => {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const rows = id ? orders.filter((o) => String(o.id) === id) : orders;
        if (req.method() === 'PATCH') {
          const b = JSON.parse(req.postData() || '{}');
          patched.push({ id, body: b, header: req.headers()['x-stock-return'] ?? null, sync: req.headers()['x-stock-sync'] ?? null });
          Object.assign(rows[0], b);
          return route.fulfill({ status: 200, json: single ? rows[0] : rows });
        }
        return route.fulfill({ status: 200, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
      },
    },
  });
  await page.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div'); cap.id = '__caption'; cap.setAttribute('translate', 'no');
      cap.style.cssText = 'position:fixed;z-index:999998;left:50%;top:14px;transform:translateX(-50%);background:rgba(17,24,39,.92);color:#fff;font:600 17px/1.35 system-ui,sans-serif;padding:9px 16px;border-radius:12px;max-width:80%;text-align:center;display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const caption = async (t, ms = 1600) => { await page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t); if (ms) await page.waitForTimeout(ms); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const moveClick = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 }); await page.waitForTimeout(150); await loc.click(); };
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`); }
  };
  const dialog = () => page.locator('.p-dialog').filter({ hasText: '¿Devolver al inventario estos productos?' });

  const openOrder = async (id) => {
    orders = freshOrders();
    await page.goto(`${BASE}/admin/orders/edit/${id}`);
    await page.getByRole('button', { name: 'Guardar' }).waitFor({ timeout: 60000 });
    await page.getByText('ANTI CAÍDA AZUL').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(1200);
  };
  const editLines = async () => {
    // Baja ANTI CAÍDA AZUL de 10 a 6 (como la orden #892) y quita TAPA CADENA.
    const q = page.locator('#quantity-0');
    await q.scrollIntoViewIfNeeded();
    await q.click({ clickCount: 3 });
    await q.pressSequentially('6', { delay: 120 });
    await q.press('Tab');
    await page.waitForTimeout(400);
    await moveClick(page.locator('button:has(ui-icon[name="trash"][size="20"])').nth(1));
    await page.waitForTimeout(500);
  };
  const save = async () => moveClick(page.getByRole('button', { name: 'Guardar' }).last());
  const waitPatch = async (n) => { for (let i = 0; i < 40 && patched.length < n; i++) await page.waitForTimeout(150); };

  await step('Editar orden #892: bajar 10 → 6 y quitar un producto → sale el modal con lo que se devolvería', async () => {
    await openOrder(7001);
    await caption('Editar orden #892 (a crédito, ya descontó stock)');
    await editLines();
    await caption('Bajamos ANTI CAÍDA AZUL de 10 a 6 y quitamos TAPA CADENA', 1200);
    await save();
    await dialog().waitFor({ timeout: 8000 }); await page.waitForTimeout(600);
    const txt = await dialog().innerText();
    if (!/4\s*×\s*ANTI CAÍDA AZUL/.test(txt) || !/1\s*×\s*TAPA CADENA/.test(txt)) throw new Error(txt.replace(/\n/g, ' | '));
    if (patched.length) throw new Error('guardó antes de responder el modal');
    await caption('Al guardar, pregunta si devolvemos esas unidades al inventario', 1400);
    await shot('01-modal');
  });

  await step('"No devolver" → guarda con x-stock-return: no', async () => {
    await moveClick(dialog().getByRole('button', { name: 'No devolver' }));
    await waitPatch(1);
    const p = patched[0];
    if (!p || p.header !== 'no' || p.sync !== 'db') throw new Error(JSON.stringify(patched));
    const q = p.body.products.map((l) => `${l.quantity}×${l.name}`).join(', ');
    if (q !== '6×ANTI CAÍDA AZUL') throw new Error(q);
    await page.waitForURL(/\/admin\/orders(\?|$)/, { timeout: 10000 });
    await caption('Guardada sin devolver stock (header x-stock-return: no) ✓', 1600);
    await shot('02-no-devolver-guardada');
  });

  await step('Mismo cambio, "Sí, devolver" → guarda con x-stock-return: yes', async () => {
    await openOrder(7001);
    await editLines();
    await save();
    await dialog().waitFor({ timeout: 8000 }); await page.waitForTimeout(600);
    await caption('Ahora elegimos "Sí, devolver"', 1000);
    await shot('03-modal-si');
    await moveClick(dialog().getByRole('button', { name: 'Sí, devolver' }));
    await waitPatch(2);
    const p = patched[1];
    if (!p || p.header !== 'yes') throw new Error(JSON.stringify(patched));
    await page.waitForURL(/\/admin\/orders(\?|$)/, { timeout: 10000 });
    await caption('Guardada devolviendo las unidades (x-stock-return: yes) ✓', 1600);
  });

  await step('Cerrar el modal con Esc → no guarda nada', async () => {
    await openOrder(7001);
    await editLines();
    await save();
    await dialog().waitFor({ timeout: 8000 }); await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    if (patched.length !== 2) throw new Error(`hubo ${patched.length} guardados`);
    if (!/\/edit\/7001/.test(page.url())) throw new Error(page.url());
    await caption('Cerrar el modal no guarda: sigue en la orden ✓', 1400);
    await shot('04-cerrado-sin-guardar');
  });

  await step('Solo subir cantidades (10 → 12) → no pregunta y guarda sin header', async () => {
    await openOrder(7001);
    const q = page.locator('#quantity-0');
    await q.click({ clickCount: 3 });
    await q.pressSequentially('12', { delay: 120 });
    await q.press('Tab');
    await page.waitForTimeout(400);
    await save();
    await waitPatch(3);
    if (await dialog().isVisible()) throw new Error('salió el modal');
    const p = patched[2];
    if (!p || p.header !== null) throw new Error(JSON.stringify(p));
    await caption('Si no sale nada de la orden, no pregunta ✓', 1400);
  });

  await step('Orden completada → pasar a Cancelada también pregunta', async () => {
    await openOrder(7002);
    await caption('Orden #909 completada → la cancelamos', 1000);
    await moveClick(page.getByRole('radio', { name: /Cancelad/ }).first());
    await page.waitForTimeout(400);
    await save();
    await dialog().waitFor({ timeout: 8000 }); await page.waitForTimeout(600);
    const txt = await dialog().innerText();
    if (!/3\s*×\s*ANTI CAÍDA AZUL/.test(txt)) throw new Error(txt.replace(/\n/g, ' | '));
    await shot('05-cancelar-completada');
    await moveClick(dialog().getByRole('button', { name: 'No devolver' }));
    await waitPatch(4);
    const p = patched[3];
    if (!p || p.header !== 'no' || p.body.status !== 'cancelled') throw new Error(JSON.stringify(p));
    await caption('Cancelada sin devolver stock ✓', 1400);
  });

  await step('Catálogo con el switch apagado (Motofox) → nunca pregunta y no devuelve', async () => {
    tenant.order_edit_returns_stock = false;
    await page.goto(`${BASE}/admin/orders`);
    await page.reload();
    await openOrder(7001);
    await caption('Catálogo con "Devolver al inventario" apagado', 1000);
    await editLines();
    await save();
    await waitPatch(5);
    if (await dialog().isVisible()) throw new Error('salió el modal');
    const p = patched[4];
    if (!p || p.header !== null) throw new Error(JSON.stringify(p));
    await caption('No pregunta: la base no devuelve nada (switch apagado) ✓', 1600);
    await shot('06-switch-apagado');
  });

  if (errors.length) results.push(`⚠️ errores de página: ${errors.slice(0, 3).join(' / ')}`);
  await context.close();
  await browser.close();
  console.log(results.join('\n'));
  console.log(`Capturas y video en ${OUT}`);
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
