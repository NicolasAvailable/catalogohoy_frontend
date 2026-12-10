// Editar una orden → "Agregar producto": los productos AGOTADOS (stock 0 o marcados
// "Agotado") se ven en el selector con la etiqueta "Agotado" pero NO se pueden elegir.
// Caso Distribuidora Motofox: "ABRE BANDA CG150 MOTOR POWER" estaba agotado en el
// catálogo y aun así se podía agregar a mano a la orden.
// También: una variante agotada no se puede elegir, las disponibles sí.
// MODE=antes (sobre main) muestra el bug: el agotado se agrega a la orden.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-agotados node scripts/cuba/order-out-of-stock.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-agotados');
const MODE = process.env.MODE || 'despues';
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];

const base = (id, name, over = {}) => ({
  id, name, description: '', price: 10, price_promotional: null, auth_user_id: 'u', photos: [],
  stock: 5, sku: null, production_cost: null, product_categories: [], created_at: '2026-01-01',
  position: id, is_wholesale: false, wholesale_tiers: [], is_sold_out: false, is_hidden: false,
  is_sized: false, sizes: [], is_variant: false, variants: [], addons: [], sell_base: true, ...over,
});
// Mismos datos que los productos de la tienda del cliente (stock 0, sin marcar agotado).
const products = [
  base(30238, 'ABRE BANDA C/PASADOR MD', { price: 1.09, stock: 0, sku: 'JC0206' }),
  base(69028, 'ABRE BANDA C/PASADOR GN 125*', { price: 1.07, stock: 0, sku: '10529' }),
  base(131961, 'ABRE BANDA CG150 MOTOR POWER*', { price: 1.04, stock: 0, sell_base: false }),
  base(5001, 'ABRE BANDA UNIVERSAL', { price: 1.2, stock: 8, sku: 'AB-UNI' }),
  base(5002, 'TAPA CADENA MD COMPLETO', { price: 10, stock: 3 }),
  base(5003, 'CAUCHO 90/90-18 TIMSUN', { price: 32, stock: 6, is_sold_out: true }),
  base(5004, 'BARRA POSA PIE', {
    price: 18, stock: null, is_variant: true,
    variants: [
      { id: 'v-jag', name: 'JAGUAR', price: 18, originalPrice: 0, sku: 'BPP-JAG', photos: [], stock: 0, sizes: [], isHidden: false },
      { id: 'v-cg', name: 'CG-150 H', price: 20, originalPrice: 0, sku: 'BPP-CG', photos: [], stock: 7, sizes: [], isHidden: false },
    ],
  }),
];
const now = new Date().toISOString();
const db = {
  orders: [{
    id: 7001, order_number: 51, name: 'Cliente de prueba', phone: null, status: 'pending', created_at: now, updated_at: now,
    delivery_date: now, total_usd: 10, total: 10, comments: '', payment_method: null,
    products: [{ productId: 5002, name: 'TAPA CADENA MD COMPLETO', price: 10, quantity: 1, total: 10, photo: null, isCustom: false }],
  }],
};

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  const patched = [];
  await setupMock(page, {
    routes: {
      '/rest/v1/products': (route, req, url, _db, single) => {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const rows = id ? products.filter((p) => String(p.id) === id) : products;
        return route.fulfill({ status: 200, headers: { 'content-range': `0-${rows.length - 1}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/orders': (route, req, url, _db, single) => {
        if (req.method() === 'PATCH') {
          const b = JSON.parse(req.postData() || '{}');
          patched.push(b);
          Object.assign(db.orders[0], b);
          return route.fulfill({ status: 200, json: single ? db.orders[0] : [db.orders[0]] });
        }
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const rows = id ? db.orders.filter((o) => String(o.id) === id) : db.orders;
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
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${MODE}-${n}.png`) });
  const moveClick = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 }); await page.waitForTimeout(150); await loc.click(); };
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`); }
  };
  const option = (name) => page.locator('li[role="option"]').filter({ hasText: name }).first();
  const rowLabel = (i) => page.locator(`#product-${i}`).innerText();

  await step('Abre Órdenes → editar la orden #51', async () => {
    await page.goto(`${BASE}/admin/orders/edit/7001`);
    await page.getByRole('button', { name: 'Agregar producto' }).waitFor({ timeout: 30000 });
    await page.getByText('TAPA CADENA MD COMPLETO').first().waitFor({ timeout: 15000 });
    await caption(MODE === 'antes' ? 'ANTES: editar orden y agregar un producto' : 'DESPUÉS: editar orden y agregar un producto');
  });

  await step('Agregar producto → buscar "ABRE"', async () => {
    await moveClick(page.getByRole('button', { name: 'Agregar producto' }));
    await moveClick(page.locator('#product-1'));
    const filter = page.locator('.p-select-filter').last();
    await filter.waitFor();
    await filter.pressSequentially('ABRE', { delay: 120 });
    await page.waitForTimeout(600);
    await shot('1-buscar-abre');
  });

  await step('Los 3 agotados se ven con "Agotado" y deshabilitados; el que tiene stock no', async () => {
    for (const n of ['ABRE BANDA C/PASADOR MD', 'ABRE BANDA C/PASADOR GN 125*', 'ABRE BANDA CG150 MOTOR POWER*']) {
      const o = option(n);
      const dis = await o.getAttribute('data-p-disabled');
      const txt = await o.innerText();
      if (MODE === 'antes') continue;
      if (dis !== 'true' || !/Agotado/.test(txt)) throw new Error(`${n}: data-p-disabled=${dis}, texto "${txt.replace(/\n/g, ' ')}"`);
    }
    const ok = option('ABRE BANDA UNIVERSAL');
    if ((await ok.getAttribute('data-p-disabled')) === 'true' || /Agotado/.test(await ok.innerText())) throw new Error('ABRE BANDA UNIVERSAL aparece agotado');
    await caption(MODE === 'antes' ? 'Los agotados se pueden elegir' : 'Los agotados aparecen con "Agotado" y no se pueden elegir');
    await shot('2-agotados-deshabilitados');
  });

  await step('Clic en "ABRE BANDA CG150 MOTOR POWER" (agotado) → no se agrega', async () => {
    // Clic real del mouse sobre la opción (como el cliente), sin esperar que esté habilitada.
    const o = option('ABRE BANDA CG150 MOTOR POWER*');
    await o.scrollIntoViewIfNeeded();
    const bx = await o.boundingBox();
    await page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2, { steps: 10 });
    await page.waitForTimeout(300);
    await page.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await page.waitForTimeout(700);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const label = await rowLabel(1);
    await shot('3-clic-agotado');
    if (MODE === 'antes') { await caption(`ANTES: se agregó "${label.trim()}" aunque está agotado ✗`, 2200); return; }
    if (/CG150/.test(label)) throw new Error(`se agregó el agotado: "${label}"`);
    await caption('No se agrega: la fila sigue en "Seleccionar producto" ✓', 2000);
  });

  if (MODE !== 'antes') {
    await step('Elige "ABRE BANDA UNIVERSAL" (con stock) → se agrega', async () => {
      await moveClick(page.locator('#product-1'));
      const filter = page.locator('.p-select-filter').last();
      await filter.fill('');
      await filter.pressSequentially('ABRE', { delay: 80 });
      await page.waitForTimeout(400);
      await moveClick(option('ABRE BANDA UNIVERSAL'));
      await page.waitForTimeout(600);
      if (!/ABRE BANDA UNIVERSAL/.test(await rowLabel(1))) throw new Error('no se agregó el producto con stock');
      await caption('El producto con stock sí se agrega ✓');
      await shot('4-con-stock');
    });

    await step('Producto marcado "Agotado" (con stock cargado) también bloqueado', async () => {
      await moveClick(page.getByRole('button', { name: 'Agregar producto' }));
      await moveClick(page.locator('#product-2'));
      const filter = page.locator('.p-select-filter').last();
      await filter.pressSequentially('CAUCHO', { delay: 80 });
      await page.waitForTimeout(400);
      if ((await option('CAUCHO 90/90-18 TIMSUN').getAttribute('data-p-disabled')) !== 'true') throw new Error('CAUCHO marcado agotado se puede elegir');
      await shot('5-marcado-agotado');
      await filter.fill('');
      await filter.pressSequentially('BARRA', { delay: 80 });
      await page.waitForTimeout(400);
      await moveClick(option('BARRA POSA PIE'));
      await page.waitForTimeout(600);
    });

    await step('Variante agotada (JAGUAR) bloqueada, CG-150 H se elige', async () => {
      await moveClick(page.locator('#variant-2'));
      await page.waitForTimeout(500);
      const jag = option('JAGUAR');
      if ((await jag.getAttribute('data-p-disabled')) !== 'true' || !/Agotado/.test(await jag.innerText())) throw new Error('JAGUAR no aparece agotada');
      await caption('Variante agotada: visible pero no se puede elegir');
      await shot('6-variante-agotada');
      await moveClick(option('CG-150 H'));
      await page.waitForTimeout(500);
      if (!/CG-150 H/.test(await page.locator('#variant-2').innerText())) throw new Error('no se eligió CG-150 H');
    });

    await step('Guarda la orden sin el agotado', async () => {
      await caption('Guardar', 0);
      await moveClick(page.getByRole('button', { name: 'Guardar' }));
      for (let i = 0; i < 40 && !patched.length; i++) await page.waitForTimeout(150);
      if (!patched.length) throw new Error('no se guardó la orden');
      const names = (patched[0].products || []).map((p) => `${p.name}${p.variantName ? ' · ' + p.variantName : ''}`);
      console.log('productos guardados:', names.join(' | '));
      if (names.some((n) => /CG150|PASADOR|CAUCHO|JAGUAR/.test(n))) throw new Error(`se guardó un agotado: ${names}`);
      await caption('Orden guardada solo con productos disponibles ✓', 2000);
      await shot('7-guardada');
    });
  }

  if (errors.length) results.push(`⚠️ errores de página: ${errors.slice(0, 3).join(' | ')}`);
  console.log(results.join('\n'));
  const vid = page.video();
  await context.close();
  if (vid) fs.renameSync(await vid.path(), path.join(OUT, `${MODE}-agotados-orden.webm`));
  await browser.close();
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
