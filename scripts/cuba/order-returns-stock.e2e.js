// "Devolver al inventario al editar o cancelar órdenes" (Distribuidora Motofox,
// 2026-12-15): switch de tienda en Órdenes → Estados. Apagado = las órdenes
// solo descuentan (el trigger orders_sync_stock no devuelve nada).
// La lógica del trigger se probó contra la BD en una transacción con rollback
// (ver la migración 20261215160000_order_edit_returns_stock.sql); acá se prueba
// la UI: leer el valor, apagarlo, guardar → PATCH tenants.order_edit_returns_stock.
//
//   npx nx serve catalogohoy --port 4200
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-returns node scripts/cuba/order-returns-stock.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-returns');
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); }
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', plan: 'pro', country_code: 'VE', order_edit_returns_stock: true };
  const patches = [];
  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': (route, req, url, db, single) => {
        if (req.method() === 'PATCH') {
          const b = JSON.parse(req.postData() || '{}');
          patches.push(b);
          Object.assign(tenant, b);
          return route.fulfill({ status: 200, json: single ? tenant : [tenant] });
        }
        return route.fulfill({ json: single ? tenant : [tenant] });
      },
    },
  });

  await step('Órdenes → Estados: el switch sale encendido (comportamiento de siempre)', async () => {
    await page.goto(`${BASE}/admin/orders`);
    await page.getByRole('button', { name: /Estados/ }).first().click({ timeout: 60000 });
    const row = page.getByTestId('returns-stock-row');
    await row.waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    const checked = await row.locator('input[role="switch"]').getAttribute('aria-checked');
    if (checked !== 'true') throw new Error(`aria-checked = ${checked}`);
    const txt = await row.innerText();
    if (!/vuelven al inventario/.test(txt)) throw new Error(txt);
    await shot(page, '01-switch-encendido');
  });

  await step('Apagarlo cambia la explicación a "solo descuentan"', async () => {
    const row = page.getByTestId('returns-stock-row');
    await row.locator('ui-toggle').click();
    await page.waitForTimeout(500);
    const txt = await row.innerText();
    if (!/solo descuentan/.test(txt)) throw new Error(txt);
    await shot(page, '02-switch-apagado');
  });

  await step('Guardar cambios → PATCH tenants { order_edit_returns_stock: false }', async () => {
    await page.getByRole('button', { name: /Guardar cambios/ }).last().click();
    for (let i = 0; i < 20 && !patches.length; i++) await page.waitForTimeout(250);
    const p = patches.find((b) => 'order_edit_returns_stock' in b);
    if (!p || p.order_edit_returns_stock !== false) throw new Error(JSON.stringify(patches));
    await page.waitForTimeout(800);
    await shot(page, '03-guardado');
  });

  await step('Al reabrir, el switch sigue apagado', async () => {
    await page.getByRole('button', { name: /Estados/ }).first().click();
    const row = page.getByTestId('returns-stock-row');
    await row.waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    const checked = await row.locator('input[role="switch"]').getAttribute('aria-checked');
    if (checked !== 'false') throw new Error(`aria-checked = ${checked}`);
    await shot(page, '04-reabierto-apagado');
  });

  await context.close();
  await browser.close();
  console.log(results.join('\n'));
  console.log(`Capturas y video en ${OUT}`);
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
