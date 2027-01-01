// Registro de clientes (CAT-239): el interruptor vive en Clientes (botón +
// aviso) y en Editar catálogo → Checkout → "Registro de clientes" (con vista
// previa en vivo). Los dos cambian customer_fields.customerAccounts.
//
// Admin con backend falso (mock.js). La vista previa del editor carga el
// catálogo real de Motorhub (demo, solo lectura). NO se escribe nada en prod.
//
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 OUT=/tmp/cuba-signup node scripts/cuba/customer-signup-settings.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-signup');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
const DEMO_SLUG = 'motorhub';
const results = [];
async function step(name, fn) {
  try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); }
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const vp = { width: 1440, height: 900 };
  const ctx = await browser.newContext({ viewport: vp, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: vp } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && /TypeError/.test(m.text())) console.log('CONSOLE', m.text().slice(0, 200)); });
  if (process.env.DEBUG) page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));

  // Fila de config en memoria: otras opciones del checkout que NO deben perderse.
  const cfg = { tenant_id: 1, customer_fields: { name: { visible: true, required: true }, phone: { visible: true, required: true }, email: { visible: true, required: false }, address: { visible: false, required: false }, document: { visible: false, required: false }, showStock: true, creditEnabled: true, customerAccounts: false } };
  const writes = [];
  await setupMock(page, {
    routes: {
      '/rest/v1/tenant_ecommerce_config': (route, req, url, db, single) => {
        if (req.method() === 'GET') return route.fulfill({ json: single ? cfg : [cfg] });
        const body = JSON.parse(req.postData() || '{}');
        const row = Array.isArray(body) ? body[0] : body;
        writes.push(row);
        Object.assign(cfg, row);
        return route.fulfill({ json: single ? cfg : [cfg] });
      },
      '/rest/v1/rpc/get_customers_by_tenant': (route) => route.fulfill({ json: [
        { id: 1, tenant_id: 1, name: 'Cliente de prueba', phone: '+584120000001', email: 'prueba1@example.com', total_orders: 2, total_spent_usd: 40, total_spent_bs: 0, tags: [] },
        { id: 2, tenant_id: 1, name: 'Otra prueba', phone: '+584120000002', email: null, total_orders: 1, total_spent_usd: 18, total_spent_bs: 0, tags: [] },
      ] }),
      // Uno entró con código (correo confirmado) y otro se registró sin código.
      '/rest/v1/rpc/get_customer_accounts_by_tenant': (route) => route.fulfill({ json: [
        { customer_id: 1, email: 'prueba1@example.com', email_verified: true },
        { customer_id: 2, email: 'prueba2@example.com', email_verified: false },
      ] }),
    },
  });

  // Vista previa del editor (iframe): catálogo real de la tienda demo, solo
  // lectura. Va después de setupMock, así tiene prioridad.
  await page.route(/supabase\.co\/(rest|functions)\//, async (route) => {
    const req = route.request();
    if (process.env.DEBUG) console.log('ROUTE', req.frame() === page.mainFrame() ? 'main' : 'iframe', req.method(), req.url().slice(40, 110));
    if (req.frame() === page.mainFrame()) return route.fallback();
    if (req.method() !== 'GET' && !req.url().includes('/rpc/')) return route.fulfill({ status: 204, body: '' });
    // Como visitante anónimo: la sesión falsa del mock no vale en prod.
    const headers = { ...req.headers(), authorization: `Bearer ${req.headers()['apikey']}` };
    if (req.url().includes('/rpc/get_public_catalog')) {
      const body = JSON.parse(req.postData() || '{}');
      body.p_slug = DEMO_SLUG;
      const res = await route.fetch({ postData: JSON.stringify(body), headers });
      if (process.env.DEBUG) console.log('CATALOG', res.status(), (await res.text()).slice(0, 200));
      return route.fulfill({ response: res });
    }
    return route.continue({ url: req.url().replace('slug=eq.catalogohoy', `slug=eq.${DEMO_SLUG}`), headers });
  });

  const banner = page.getByTestId('clients-signup-banner');

  await step('Clientes: arriba solo "Exportar/Importar" y "Añadir cliente"; el aviso invita a activar el registro', async () => {
    await page.goto(`${BASE}/admin/clients`);
    await banner.waitFor({ timeout: 90000 });
    await page.waitForTimeout(1500);
    assert((await page.getByTestId('clients-signup-settings').count()) === 0, 'sigue el botón "Registro de clientes" arriba');
    assert(await page.getByTestId('clients-import-export').isVisible(), 'falta Exportar/Importar');
    assert((await page.locator('header button:visible').count()) === 2, 'arriba no hay exactamente 2 botones');
    await shot(page, '01-clientes-registro-apagado');
  });

  await step('Clientes: distintivos "Correo confirmado" y "Sin confirmar"', async () => {
    const ok = page.getByTestId('client-email-verified').filter({ visible: true });
    const no = page.getByTestId('client-email-unverified').filter({ visible: true });
    await ok.first().waitFor({ timeout: 10000 });
    assert((await ok.count()) === 1 && (await no.count()) === 1, 'no salen los dos distintivos');
    await shot(page, '01b-clientes-correo-confirmado');
  });

  const tour = page.getByTestId('signup-tour');
  const tourTitle = page.getByTestId('signup-tour-title');
  const onStep = (re, msg) => tourTitle.filter({ hasText: re }).waitFor({ timeout: 8000 }).catch(() => { throw new Error(msg); });
  const videoPlays = async () => {
    const v = page.getByTestId('signup-tour-video');
    await v.waitFor({ timeout: 10000 });
    await page.waitForFunction(() => { const el = document.querySelector('[data-testid=signup-tour-video]'); return el && el.readyState >= 2 && el.videoWidth === 800; }, null, { timeout: 15000 });
  };

  await step('Clientes: la primera vez, "Activar registro" abre el paso a paso (pantalla 1 con su clip)', async () => {
    await banner.getByRole('button', { name: /Activar registro/ }).click();
    await tour.waitFor({ timeout: 10000 });
    await onStep(/registran en tu catálogo/, 'no abrió en la pantalla 1');
    await videoPlays();
    await page.waitForTimeout(2500);
    await shot(page, '02-paso-1');
  });

  await step('Paso a paso: Siguiente → pantallas 2 y 3, la última termina en "Activar registro"', async () => {
    await page.getByTestId('signup-tour-next').click();
    await onStep(/Compran más rápido/, 'no pasó a la 2');
    await videoPlays();
    await page.waitForTimeout(3500);
    await shot(page, '03-paso-2');
    await page.getByTestId('signup-tour-next').click();
    await onStep(/Arma tu base de clientes/, 'no pasó a la 3');
    await videoPlays();
    await page.waitForTimeout(2500);
    assert(await page.getByTestId('signup-tour-activate').isVisible(), 'falta "Activar registro"');
    assert(await page.getByTestId('signup-tour-later').isVisible(), 'falta "Ahora no"');
    await shot(page, '04-paso-3-activar');
  });

  await step('"Activar registro" guarda customerAccounts=true sin perder las demás opciones', async () => {
    await page.getByTestId('signup-tour-activate').click();
    await tour.waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(1200);
    const last = writes.at(-1)?.customer_fields ?? {};
    assert(last.customerAccounts === true, 'no guardó customerAccounts=true');
    assert(last.showStock === true && last.creditEnabled === true && last.email?.visible === true, 'perdió otras opciones de customer_fields');
    assert(!(await banner.isVisible()), 'el aviso sigue visible');
    await shot(page, '05-clientes-registro-activo');
  });

  await step('Exportar/Importar abre un solo cuadro con las dos opciones, como en Productos', async () => {
    await page.getByTestId('clients-import-export').click();
    await page.getByTestId('clients-import-export-dialog').waitFor({ timeout: 10000 });
    await page.waitForTimeout(700);
    assert(await page.getByTestId('clients-export').isVisible(), 'falta Exportar');
    assert(await page.getByTestId('clients-import').isVisible(), 'falta Importar');
    await shot(page, '06-clientes-exportar-importar');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.getByTestId('clients-export').click()]);
    assert(/\.xlsx$/.test(dl.suggestedFilename()), 'no descargó el Excel');
    await page.getByTestId('clients-import-export-dialog').waitFor({ state: 'hidden', timeout: 5000 });
  });

  await step('Clientes en el teléfono: encabezado en una fila, aviso y paso a paso se ven bien', async () => {
    cfg.customer_fields = { ...cfg.customer_fields, customerAccounts: false };
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => localStorage.removeItem('chy_customer_signup_tour_seen'));
    await page.reload();
    await banner.waitFor({ timeout: 90000 });
    await page.waitForTimeout(1500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert(!overflow, 'la página se sale de ancho en el teléfono');
    const t = await page.locator('header h1').boundingBox();
    const a = await page.getByTestId('clients-header-actions').boundingBox();
    assert(a.y < t.y + t.height && a.y + a.height > t.y, 'los botones no quedan en la línea del título');
    assert(await page.getByTestId('clients-import-export-mobile').isVisible(), 'falta Exportar/Importar en el teléfono');
    await shot(page, '07-movil-clientes');
    await banner.getByRole('button', { name: /Activar registro/ }).click();
    await tour.waitFor({ timeout: 10000 });
    await videoPlays();
    await page.waitForTimeout(1500);
    await shot(page, '08-movil-paso-a-paso');
    await page.keyboard.press('Escape');
    await tour.waitFor({ state: 'hidden', timeout: 10000 });
  });

  await step('Ya visto el paso a paso, "Activar registro" del aviso activa directo', async () => {
    await page.setViewportSize(vp);
    const n = writes.length;
    await banner.getByRole('button', { name: /Activar registro/ }).click();
    await banner.waitFor({ state: 'hidden', timeout: 10000 });
    assert(!(await tour.isVisible()), 'volvió a salir el paso a paso');
    assert(writes.length === n + 1 && writes.at(-1).customer_fields.customerAccounts === true, 'no guardó');
  });

  await step('El aviso se puede cerrar con la X y no vuelve a salir', async () => {
    cfg.customer_fields = { ...cfg.customer_fields, customerAccounts: false };
    await page.reload();
    await banner.waitFor({ timeout: 90000 });
    await page.waitForTimeout(800);
    await shot(page, '07b-aviso-con-x');
    await page.getByTestId('clients-signup-banner-close').click();
    await banner.waitFor({ state: 'hidden', timeout: 5000 });
    await page.reload();
    await page.getByTestId('clients-import-export').waitFor({ timeout: 90000 });
    await page.waitForTimeout(2500);
    assert(!(await banner.isVisible()), 'el aviso volvió a salir');
    await shot(page, '07c-sin-aviso');
    cfg.customer_fields = { ...cfg.customer_fields, customerAccounts: true };
  });

  await step('Editar catálogo → Registro de clientes', async () => {
    await page.goto(`${BASE}/admin/catalog/edit?seccion=clientes`);
    const card = page.getByTestId('config-customer-accounts');
    await card.waitFor({ state: 'visible', timeout: 90000 });
  });

  const frame = () => page.frameLocator('iframe').first();
  await step('Editor: sección "Registro de clientes" en Checkout, encendida, y la vista previa muestra "Mi cuenta"', async () => {
    const nav = page.locator(':text-is("Registro de clientes"):visible').first();
    await nav.waitFor({ timeout: 10000 });
    await page.waitForTimeout(8000);
    if (process.env.DEBUG) {
      const f = page.frames().find((x) => x !== page.mainFrame());
      console.log('FRAME', f?.url());
      console.log('FRAMEHTML', (await f.evaluate(() => document.querySelector('.ecommerce')?.outerHTML.slice(0, 600) ?? document.body.innerHTML.slice(0, 600))).replace(/\s+/g, ' '));
    }
    await frame().getByTestId('buyer-account-btn').waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    const checked = await page.getByTestId('config-customer-accounts-toggle').locator('input').isChecked();
    assert(checked, 'el interruptor del editor no está encendido');
    assert(!(await tour.isVisible()), 'el editor abrió el paso a paso con el registro ya encendido');
    await shot(page, '09-editor-registro-encendido');
  });

  await step('Editor: "Verificar el correo con un código" viene prendido; al apagarlo explica qué pasa y se guarda', async () => {
    const t = page.getByTestId('config-email-verification-toggle');
    await t.waitFor({ timeout: 10000 });
    assert(await t.locator('input').isChecked(), 'no viene prendido por defecto');
    await t.locator('.p-toggleswitch').click();
    await page.getByTestId('config-email-verification-off').waitFor({ timeout: 5000 });
    await page.getByTestId('config-email-verification').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await shot(page, '09b-editor-verificacion-apagada');
    const n = writes.length;
    await page.getByRole('button', { name: /Guardar cambios/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(2000);
    const w = writes.slice(n).map((r) => r.customer_fields).filter(Boolean).at(-1) ?? {};
    assert(w.emailVerification === false, 'no guardó emailVerification=false');
    assert(w.customerAccounts === true && w.showStock === true, 'perdió otras opciones');
    // Volver a prenderla para los pasos que siguen.
    await t.locator('.p-toggleswitch').click();
    await page.getByRole('button', { name: /Guardar cambios/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(1500);
  });

  await step('Editor: "Datos obligatorios al registrarse" (cédula y dirección) vienen apagados y se guardan', async () => {
    const box = page.getByTestId('config-signup-required');
    await box.waitFor({ timeout: 10000 });
    const doc = page.getByTestId('config-signup-require-document');
    const addr = page.getByTestId('config-signup-require-address');
    assert(!(await doc.locator('input').isChecked()) && !(await addr.locator('input').isChecked()), 'no vienen apagados');
    await doc.locator('.p-toggleswitch').click();
    await addr.locator('.p-toggleswitch').click();
    await box.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await shot(page, '09c-editor-datos-obligatorios');
    const n = writes.length;
    await page.getByRole('button', { name: /Guardar cambios/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(2000);
    const w = writes.slice(n).map((r) => r.customer_fields).filter(Boolean).at(-1) ?? {};
    assert(w.signupRequireDocument === true && w.signupRequireAddress === true, 'no guardó los obligatorios');
    assert(w.customerAccounts === true && w.showStock === true && w.emailVerification !== false, 'perdió otras opciones');
  });

  await step('Editor: "Permitir comprar sin cuenta" viene apagado (cuenta obligatoria); al prenderlo explica y se guarda', async () => {
    const t = page.getByTestId('config-guest-checkout-toggle');
    await t.waitFor({ timeout: 10000 });
    assert(!(await t.locator('input').isChecked()), 'no viene apagado');
    await t.locator('.p-toggleswitch').click();
    await page.getByTestId('config-guest-checkout-on').waitFor({ timeout: 5000 });
    await page.getByTestId('config-guest-checkout').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    await shot(page, '09d-editor-comprar-sin-cuenta');
    const n = writes.length;
    await page.getByRole('button', { name: /Guardar cambios/ }).filter({ visible: true }).first().click();
    await page.waitForTimeout(2000);
    const w = writes.slice(n).map((r) => r.customer_fields).filter(Boolean).at(-1) ?? {};
    assert(w.guestCheckout === true, 'no guardó guestCheckout=true');
    assert(w.customerAccounts === true && w.showStock === true, 'perdió otras opciones');
  });

  await step('Editor: apagar muestra al instante la vista previa sin "Mi cuenta"', async () => {
    await page.getByTestId('config-customer-accounts-toggle').locator('.p-toggleswitch').click();
    await page.waitForTimeout(1500);
    const n = await frame().getByTestId('buyer-account-btn').count();
    assert(n === 0, 'la vista previa sigue mostrando Mi cuenta');
    await shot(page, '10-editor-registro-apagado-preview');
  });

  await step('Editor: Envío ya no trae la tarjeta de cuentas', async () => {
    await page.locator(':text-is("Envío"):visible').first().click();
    await page.waitForTimeout(1500);
    assert((await page.locator('[data-testid=config-customer-accounts]:visible').count()) === 0, 'la tarjeta sigue en Envío');
  });

  await step('Editor: la primera vez con el registro apagado sale el paso a paso; "Activar registro" prende el switch y la vista previa', async () => {
    cfg.customer_fields = { ...cfg.customer_fields, customerAccounts: false };
    await page.evaluate(() => localStorage.removeItem('chy_customer_signup_tour_seen'));
    await page.goto(`${BASE}/admin/catalog/edit?seccion=clientes`);
    await tour.waitFor({ timeout: 90000 });
    await videoPlays();
    await page.waitForTimeout(1500);
    await shot(page, '11-editor-paso-a-paso');
    await page.getByTestId('signup-tour-next').click();
    await page.getByTestId('signup-tour-next').click();
    await page.getByTestId('signup-tour-activate').click();
    await tour.waitFor({ state: 'hidden', timeout: 10000 });
    assert(await page.getByTestId('config-customer-accounts-toggle').locator('input').isChecked(), 'no prendió el switch');
    await frame().getByTestId('buyer-account-btn').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await shot(page, '12-editor-activado');
  });

  await step('Editor: después ya no se abre solo; "¿Cómo funciona?" lo vuelve a mostrar', async () => {
    cfg.customer_fields = { ...cfg.customer_fields, customerAccounts: false };
    await page.goto(`${BASE}/admin/catalog/edit?seccion=clientes`);
    await page.getByTestId('config-customer-accounts').waitFor({ state: 'visible', timeout: 90000 });
    await page.waitForTimeout(4000);
    assert(!(await tour.isVisible()), 'volvió a abrirse solo');
    await shot(page, '13-editor-solo-switch');
    await page.getByTestId('config-customer-accounts-how').click();
    await tour.waitFor({ timeout: 10000 });
    await page.getByTestId('signup-tour-next').click();
    await page.getByTestId('signup-tour-next').click();
    await page.getByTestId('signup-tour-later').click();
    await tour.waitFor({ state: 'hidden', timeout: 10000 });
    assert(!(await page.getByTestId('config-customer-accounts-toggle').locator('input').isChecked()), '"Ahora no" prendió el switch');
  });

  await ctx.close();
  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
