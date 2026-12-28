// Datos del cliente → "Dirección" (pedido de Motofox): un switch en Editar
// catálogo → Envío que pide la dirección del cliente en el checkout aunque el
// método de envío sea "Retiro en local". Se guarda en orders.shipping_address.
//
// Parte A (admin, backend falso con mock.js): activar Pedir + Obligatorio y
// guardar → el upsert de tenant_ecommerce_config lleva customer_fields.address.
// Parte B (storefront): catálogo real del tenant del DEV_TENANT_SLUG leído de
// prod (solo lectura), con customer_fields.address inyectado en la respuesta.
// El INSERT de la orden se intercepta: NO se escribe nada en prod.
//
//   npx nx serve catalogohoy --port 4200
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-address node scripts/cuba/checkout-customer-address.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-address');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); }
}
const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });

  // ---------- Parte A: admin ----------
  const actx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: { width: 1366, height: 900 } } });
  const admin = await actx.newPage();
  if (process.env.DEBUG) admin.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
  const saved = [];
  await setupMock(admin, {
    routes: {
      // Catálogo sin config guardada (la pantalla usa sus valores por defecto);
      // solo se capturan las escrituras.
      '/rest/v1/tenant_ecommerce_config': (route, req, url, db, single) => {
        if (req.method() !== 'GET') {
          const body = JSON.parse(req.postData() || '{}');
          const row = Array.isArray(body) ? body[0] : body;
          saved.push(row);
          return route.fulfill({ json: single ? row : [row] });
        }
        return route.fulfill({ json: single ? null : [] });
      },
    },
  });

  await step('Admin: Editar catálogo → Envío muestra la fila "Dirección"', async () => {
    await admin.goto(`${BASE}/admin/catalog/edit?tab=shipping`);
    const row = admin.locator('.customer-field-row', { hasText: 'Dirección' });
    await row.waitFor({ timeout: 60000 });
    await row.scrollIntoViewIfNeeded();
    // Espera a que termine de cargar la config (si no, pisa el borrador).
    await admin.waitForTimeout(2500);
    await shot(admin, '01-admin-direccion-apagada');
  });

  await step('Admin: activar Pedir + Obligatorio y guardar → customer_fields.address', async () => {
    const row = admin.locator('.customer-field-row', { hasText: 'Dirección' });
    const toggles = row.locator('ui-toggle');
    await toggles.nth(0).click();
    // El switch "Obligatorio" se habilita recién cuando "Pedir" queda activo.
    await row.locator('ui-toggle').nth(1).locator('.p-toggleswitch:not(.p-disabled)').waitFor({ timeout: 5000 })
      .catch(async (e) => { if (process.env.DEBUG) console.log(await row.innerHTML()); throw e; });
    await admin.waitForTimeout(400);
    await toggles.nth(1).click();
    await admin.waitForTimeout(1200);
    await shot(admin, '02-admin-direccion-activada');
    const btn = admin.getByRole('button', { name: /Guardar cambios/ }).first();
    await btn.click();
    await admin.waitForTimeout(1500);
    const withAddr = saved.find((b) => b && b.customer_fields && b.customer_fields.address);
    if (!withAddr) throw new Error(`no se guardó address (${saved.length} escrituras)`);
    const a = withAddr.customer_fields.address;
    if (!a.visible || !a.required) throw new Error(JSON.stringify(a));
  });
  await actx.close();

  // ---------- Parte B: storefront ----------
  const sctx = await browser.newContext({ viewport: { width: 420, height: 900 }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: { width: 420, height: 900 } } });
  const page = await sctx.newPage();
  let orderBody = null;
  await page.route(/supabase\.co\/rest\/v1\/rpc\/get_public_catalog/, async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    const patch = (o) => {
      if (!o || typeof o !== 'object') return;
      if (o.customer_fields && typeof o.customer_fields === 'object') {
        o.customer_fields.address = { visible: true, required: true };
      }
      Object.values(o).forEach(patch);
    };
    patch(json);
    return route.fulfill({ response: res, json });
  });
  await page.route(/supabase\.co\/rest\/v1\/orders(\?|$)/, async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      orderBody = JSON.parse(req.postData() || '[]');
      return route.fulfill({ status: 201, json: { id: 999999 } });
    }
    return route.continue();
  });
  await page.route(/supabase\.co\/(functions\/v1|rest\/v1\/rpc\/(notify|send))/, (route) => route.fulfill({ json: {} }));

  await step('Catálogo: agregar un producto y abrir el checkout', async () => {
    await page.goto(`${BASE}/`);
    const add = page.getByRole('button', { name: /Agregar/ }).first();
    for (let i = 0; i < 12 && !(await add.isVisible().catch(() => false)); i++) {
      await page.mouse.wheel(0, 700);
      await page.waitForTimeout(500);
    }
    await add.click();
    await page.waitForTimeout(500);
    await page.goto(`${BASE}/checkout`);
    await page.getByText('Datos del cliente', { exact: false }).first().waitFor({ timeout: 30000 }).catch(() => {});
  });

  await step('Checkout: aparece "Dirección *" con los datos del cliente y es obligatoria', async () => {
    const field = page.locator('label.checkout__field', { hasText: 'Dirección' }).first();
    await field.waitFor({ timeout: 30000 });
    const txt = (await field.locator('.checkout__label').innerText()).trim();
    if (!/Dirección\s*\*/.test(txt)) throw new Error(`label = ${txt}`);
    await page.getByPlaceholder('Tu nombre').first().fill('PRUEBA Claude');
    await field.scrollIntoViewIfNeeded();
    await shot(page, '03-checkout-direccion-vacia');
    const missing = await page.getByText(/falta completar/).innerText().catch(() => '');
    if (!/Dirección/.test(missing)) throw new Error(`falta completar = ${missing}`);
  });

  await step('Checkout: con la dirección escrita, el pedido sale con shipping_address', async () => {
    const field = page.locator('label.checkout__field', { hasText: 'Dirección' }).first();
    await field.locator('textarea').fill('Av. Bolívar, local 12, frente a la plaza');
    const pay = page.locator('label, div', { hasText: /^Efectivo$/ }).last();
    if (await pay.isVisible().catch(() => false)) await pay.click();
    await page.waitForTimeout(300);
    await shot(page, '04-checkout-direccion-llena', true);
    await page.getByRole('button', { name: /Realizar pedido/ }).first().click();
    for (let i = 0; i < 20 && !orderBody; i++) await page.waitForTimeout(250);
    if (!orderBody) throw new Error('no se envió la orden');
    const row = Array.isArray(orderBody) ? orderBody[0] : orderBody;
    if (row.shipping_address !== 'Av. Bolívar, local 12, frente a la plaza') throw new Error(`shipping_address = ${row.shipping_address}`);
    await page.waitForTimeout(800);
    await shot(page, '05-pedido-realizado');
  });
  await sctx.close();
  await browser.close();
  console.log(results.join('\n'));
  console.log(`Capturas y videos en ${OUT}`);
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
