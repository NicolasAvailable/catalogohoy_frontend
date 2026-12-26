// Cómo ve el cliente final el registro (CAT-239), en el teléfono: catálogo →
// "Mi cuenta" → correo → código → sus datos → su cuenta con "Mis pedidos" →
// compra con el checkout lleno. Catálogo demo Motorhub en solo lectura;
// buyer-auth y la cuenta son falsos (no manda correos ni crea pedidos).
//
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 OUT=/tmp/buyer-demo node scripts/customer-signup-tour/buyer-demo.e2e.js
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupStorefront, CURSOR, helpers } = require('./record-clips');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || '/tmp/buyer-demo';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); } };
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const dev = devices['iPhone 14'];
  const ctx = await browser.newContext({ ...dev, hasTouch: false, isMobile: false, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: dev.viewport } });
  const page = await ctx.newPage();
  await page.addInitScript(CURSOR);
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const h = helpers(page, { x: 195, y: 420 });
  await setupStorefront(page, { loggedIn: false, profileComplete: false, guest: true });

  await step('Catálogo: botón "Mi cuenta" arriba, a la derecha de los demás íconos', async () => {
    await page.goto(`${BASE}/`);
    await page.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await h.wait(2500);
    const last = await page.evaluate(() => document.querySelector('.ecommerce__top-actions')?.lastElementChild?.getAttribute('data-testid'));
    assert(last === 'buyer-account-btn', 'el ícono de cuenta no es el último');
    const n = await page.locator('.ecommerce__top-actions .ecommerce__action-btn').count();
    assert(n === 3, `arriba hay ${n} íconos, no 3`);
    assert((await page.getByTestId('favorite-btn').count()) === 0, 'sigue el corazón');
    await shot('01-catalogo-mi-cuenta');
  });

  await step('Se registra con su correo y un código (sin contraseña)', async () => {
    await h.click(page.getByTestId('buyer-account-btn').first(), 1300);
    await shot('02-entra-o-crea-cuenta');
    await h.click(page.getByTestId('buyer-email').locator('input'), 200);
    await h.type('ana.prueba@example.com', 50);
    await h.click(page.getByTestId('buyer-send-code'), 1200);
    await shot('03-codigo');
    await h.click(page.getByTestId('buyer-code').locator('input'), 200);
    await h.type('482915', 110);
    await page.getByTestId('buyer-step-profile').waitFor({ timeout: 15000 });
    await h.wait(700);
  });

  await step('Completa nombre y WhatsApp una sola vez', async () => {
    await h.click(page.getByTestId('buyer-name').locator('input'), 200);
    await h.type('Ana Prueba', 60);
    await h.click(page.getByTestId('buyer-phone').locator('input'), 200);
    await h.type('4141234567', 60);
    await shot('04-sus-datos');
    await h.click(page.getByTestId('buyer-save'), 1500);
  });

  await step('Su cuenta: datos, cantidad de pedidos y cada pedido con su estado', async () => {
    await page.getByTestId('buyer-home').waitFor({ timeout: 15000 });
    await h.wait(1000);
    await shot('05-mi-cuenta');
    const orders = page.getByTestId('buyer-order');
    await orders.first().scrollIntoViewIfNeeded();
    await h.moveTo(orders.first());
    await h.wait(1500);
    assert((await orders.count()) === 2, 'no muestra los 2 pedidos');
    await shot('06-mis-pedidos');
  });

  await step('Vuelve al catálogo: el ícono de cuenta queda marcado y el checkout se llena solo', async () => {
    await page.goto(`${BASE}/`);
    await page.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await h.wait(2000);
    await h.click(page.locator('.product-card__title-link').first(), 1500);
    await h.click(page.getByRole('button', { name: /Agregar al carrito/ }).last(), 1100);
    const goPay = page.getByRole('button', { name: /Ir a pagar/ });
    if (!(await goPay.isVisible().catch(() => false))) await h.click(page.getByRole('button', { name: /Ver carrito|Ver Carrito/ }).first(), 900);
    await h.click(goPay, 1500);
    const logged = page.getByTestId('checkout-buyer-logged');
    await logged.waitFor({ timeout: 20000 });
    await h.moveTo(logged);
    await h.wait(1800);
    await shot('07-checkout-lleno');
  });

  await step('"Salir" junto a "Comprando como Ana" pide confirmación', async () => {
    await h.click(page.getByTestId('checkout-buyer-exit'), 900);
    await page.getByTestId('checkout-exit-confirm').waitFor({ timeout: 5000 });
    await h.wait(900);
    const b = await page.locator('.checkout__exit-sheet').boundingBox();
    const vh = page.viewportSize().height;
    assert(Math.abs(b.y + b.height / 2 - vh / 2) < 40, 'el aviso no está centrado en el teléfono');
    await shot('08-salir-confirmacion');
  });

  await step('"Cerrar sesión" quita sus datos y ofrece entrar con otra cuenta', async () => {
    await h.click(page.getByTestId('checkout-exit-yes'), 1200);
    await page.getByTestId('checkout-buyer-login').waitFor({ timeout: 10000 });
    const name = await page.locator('input').filter({ hasNot: page.locator('[type=hidden]') }).evaluateAll((els) => els.map((e) => e.value));
    assert(!name.includes('Ana Prueba'), 'el nombre de Ana sigue en el pedido');
    const tokens = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('chy_buyer_')).length);
    assert(tokens === 0, 'quedó la sesión guardada');
    await h.moveTo(page.getByTestId('checkout-buyer-login'));
    await h.wait(1800);
    await shot('09-sesion-cerrada');
  });

  await step('En escritorio: "Salir" y su confirmación centrada', async () => {
    const p3 = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'es-ES' });
    await setupStorefront(p3, { loggedIn: true, profileComplete: true });
    await p3.goto(`${BASE}/`);
    await p3.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await p3.waitForTimeout(1500);
    await p3.screenshot({ path: path.join(OUT, '11-escritorio-iconos.png') });
    await p3.locator('.product-card__title-link').first().click();
    await p3.getByRole('button', { name: /Agregar al carrito/ }).last().click();
    await p3.waitForTimeout(800);
    const goPay = p3.getByRole('button', { name: /Ir a pagar/ });
    if (!(await goPay.isVisible().catch(() => false))) await p3.getByRole('button', { name: /Ver carrito|Ver Carrito/ }).first().click();
    await goPay.click();
    await p3.getByTestId('checkout-buyer-exit').click();
    const sheet = p3.locator('.checkout__exit-sheet');
    await sheet.waitFor({ timeout: 5000 });
    await p3.waitForTimeout(600);
    const b = await sheet.boundingBox();
    assert(Math.abs(b.y + b.height / 2 - 400) < 40, 'el aviso no está centrado en escritorio');
    await p3.screenshot({ path: path.join(OUT, '12-escritorio-salir.png') });
    await p3.close();
  });

  await step('Tienda sin registro de clientes: siguen 3 íconos (corazón, compartir, WhatsApp)', async () => {
    const p2 = await ctx.newPage();
    await setupStorefront(p2, { loggedIn: false, profileComplete: false });
    await p2.route(/rpc\/get_public_catalog/, async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      body.p_slug = 'motorhub';
      const res = await route.fetch({ postData: JSON.stringify(body) });
      const text = (await res.text()).replace(/"customerAccounts"\s*:\s*true/g, '"customerAccounts": false');
      return route.fulfill({ response: res, body: text });
    });
    await p2.goto(`${BASE}/`);
    await p2.getByTestId('favorite-btn').waitFor({ timeout: 90000 });
    await p2.waitForTimeout(1500);
    const n = await p2.locator('.ecommerce__top-actions .ecommerce__action-btn').count();
    assert(n === 3, `arriba hay ${n} íconos, no 3`);
    assert((await p2.getByTestId('buyer-account-btn').count()) === 0, 'salió Mi cuenta con el registro apagado');
    await p2.screenshot({ path: path.join(OUT, '10-sin-registro-3-iconos.png') });
    await p2.close();
  });

  await ctx.close();
  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
