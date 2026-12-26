// "Inicia sesión para finalizar tu compra" (CAT-239, como Dobelu): con "Mi
// cuenta" activo, al ir a pagar sin sesión sale un aviso para entrar o crear la
// cuenta; al terminar sigue directo al checkout con el carrito. Teléfono y
// escritorio. buyer-auth y las RPC buyer_* son falsas: no manda correos.
//
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 OUT=/tmp/checkout-gate node scripts/customer-signup-tour/checkout-gate.e2e.js
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupStorefront, CURSOR, helpers } = require('./record-clips');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || '/tmp/checkout-gate';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); } };
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const dev = devices['iPhone 14'];
const phone = { ...dev, hasTouch: false, isMobile: false, locale: 'es-ES' };

/** Agrega el primer producto y abre el carrito (como el clip 2 del paso a paso). */
async function addToCartAndOpen(page, h) {
  await page.goto(`${BASE}/`);
  await page.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(1500);
  const click = (loc, ms) => (h ? h.click(loc, ms) : loc.click());
  await click(page.locator('.product-card__title-link').first(), 1300);
  await click(page.getByRole('button', { name: /Agregar al carrito/ }).last(), 1000);
  const goPay = page.getByRole('button', { name: /Ir a pagar/ });
  if (!(await goPay.isVisible().catch(() => false))) {
    await click(page.getByRole('button', { name: /Ver carrito|Ver Carrito/ }).first(), 900);
  }
  await goPay.waitFor({ timeout: 10000 });
  return goPay;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });

  // --- 1. Video principal: aviso → crear cuenta (con código) → checkout ---
  const ctx = await browser.newContext({ ...phone, recordVideo: { dir: OUT, size: dev.viewport } });
  const page = await ctx.newPage();
  await page.addInitScript(CURSOR);
  const h = helpers(page, { x: 195, y: 420 });
  const shot = (p, n) => p.screenshot({ path: path.join(OUT, `${n}.png`) });
  await setupStorefront(page, { loggedIn: false, profileComplete: false });

  await step('Sin sesión, "Ir a pagar" abre "Inicia sesión para finalizar tu compra"', async () => {
    const goPay = await addToCartAndOpen(page, h);
    await h.click(goPay, 1200);
    await page.getByTestId('cart-login-gate').waitFor({ timeout: 10000 });
    assert(!page.url().includes('/checkout'), 'se fue al checkout sin preguntar');
    // Por defecto la cuenta es obligatoria: no hay "Continuar sin cuenta".
    assert((await page.getByTestId('cart-gate-guest').count()) === 0, 'ofrece seguir sin cuenta');
    await shot(page, '01-aviso-inicia-sesion');
  });

  await step('"Crear mi cuenta" → código → datos → vuelve al checkout con su carrito y "Comprando como"', async () => {
    await h.click(page.getByTestId('cart-gate-signup'), 1200);
    await page.getByTestId('buyer-email').locator('input').waitFor({ timeout: 10000 });
    await h.click(page.getByTestId('buyer-email').locator('input'), 200);
    await h.type('ana.prueba@example.com', 40);
    await h.click(page.getByTestId('buyer-send-code'), 1000);
    await h.click(page.getByTestId('buyer-code').locator('input'), 200);
    await h.type('482915', 100);
    await page.getByTestId('buyer-step-profile').waitFor({ timeout: 15000 });
    await h.click(page.getByTestId('buyer-name').locator('input'), 200);
    await h.type('Ana Prueba', 50);
    await h.click(page.getByTestId('buyer-phone').locator('input'), 200);
    await h.type('4141234567', 50);
    await h.click(page.getByTestId('buyer-save'), 1500);
    await page.getByTestId('checkout-buyer-logged').waitFor({ timeout: 15000 });
    assert(page.url().includes('/checkout'), 'no llegó al checkout');
    assert(!/[?&](volver|modo)=/.test(page.url()), 'quedaron parámetros en la URL');
    assert((await page.getByText(/Ir a pagar|Realizar pedido/).count()) > 0, 'no se ve el botón de pedir');
    await h.wait(1500);
    await shot(page, '02-checkout-comprando-como');
  });
  await ctx.close();

  // --- 2. Tienda sin verificación: "Crear mi cuenta" abre el registro y sigue al checkout ---
  await step('Sin verificación: "Crear mi cuenta" abre el registro y al crearla sigue al checkout', async () => {
    const c = await browser.newContext(phone);
    const p = await c.newPage();
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: false, profileComplete: false, noVerify: true });
    const goPay = await addToCartAndOpen(p, helpers(p, { x: 195, y: 420 }));
    await goPay.click();
    await p.getByTestId('cart-gate-signup').click();
    await p.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    await shot(p, '03-crear-cuenta-desde-carrito');
    await p.getByTestId('buyer-email').locator('input').fill('luis.prueba@example.com');
    await p.getByTestId('buyer-name').locator('input').fill('Luis Prueba');
    await p.getByTestId('buyer-phone').locator('input').fill('4241234567');
    await p.getByTestId('buyer-register').click();
    await p.getByTestId('checkout-buyer-logged').waitFor({ timeout: 15000 });
    assert(p.url().includes('/checkout'), 'no llegó al checkout');
    await c.close();
  });

  await step('Sin verificación: "Iniciar sesión" abre la entrada con código, no el registro', async () => {
    const c = await browser.newContext(phone);
    const p = await c.newPage();
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: false, profileComplete: false, noVerify: true });
    const goPay = await addToCartAndOpen(p, helpers(p, { x: 195, y: 420 }));
    await goPay.click();
    await p.getByTestId('cart-gate-login').click();
    await p.getByTestId('buyer-step-email').waitFor({ timeout: 10000 });
    assert((await p.getByTestId('buyer-step-signup').count()) === 0, 'abrió el registro');
    await c.close();
  });

  await step('Cuenta obligatoria: abrir el checkout directo sin sesión lleva a entrar o crear la cuenta', async () => {
    const c = await browser.newContext(phone);
    const p = await c.newPage();
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: false, profileComplete: false });
    await addToCartAndOpen(p, helpers(p, { x: 195, y: 420 }));
    await p.goto(`${BASE}/checkout`);
    await p.waitForURL(/\/cuenta/, { timeout: 20000 });
    await p.getByTestId('buyer-step-email').waitFor({ timeout: 10000 });
    assert(p.url().includes('volver=checkout'), 'no vuelve al checkout al terminar');
    await shot(p, '03b-checkout-directo-pide-cuenta');
    await c.close();
  });

  await step('Si la tienda permite comprar sin cuenta, sale "Continuar sin cuenta" y lleva al checkout', async () => {
    const c = await browser.newContext(phone);
    const p = await c.newPage();
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: false, profileComplete: false, guest: true });
    const goPay = await addToCartAndOpen(p, helpers(p, { x: 195, y: 420 }));
    await goPay.click();
    await p.getByTestId('cart-gate-guest').waitFor({ timeout: 10000 });
    await shot(p, '03c-aviso-con-continuar-sin-cuenta');
    await p.getByTestId('cart-gate-guest').click();
    await p.getByTestId('checkout-buyer-login').waitFor({ timeout: 15000 });
    assert(p.url().includes('/checkout'), 'no llegó al checkout');
    await c.close();
  });

  await step('Con sesión, "Ir a pagar" va directo al checkout (sin aviso)', async () => {
    const c = await browser.newContext(phone);
    const p = await c.newPage();
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: true, profileComplete: true });
    const goPay = await addToCartAndOpen(p, helpers(p, { x: 195, y: 420 }));
    await goPay.click();
    await p.getByTestId('checkout-buyer-logged').waitFor({ timeout: 15000 });
    assert((await p.getByTestId('cart-login-gate').count()) === 0, 'salió el aviso con sesión');
    await c.close();
  });

  await step('Mi cuenta con productos en el carrito muestra "Ir a pagar (1)" y lleva al checkout', async () => {
    const c = await browser.newContext(phone);
    const p = await c.newPage();
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: true, profileComplete: true });
    const hp = helpers(p, { x: 195, y: 420 });
    await addToCartAndOpen(p, hp);
    // Cerrar el carrito tocando el fondo, a la izquierda del panel.
    await p.mouse.click(8, 300);
    await p.waitForTimeout(600);
    if (await p.locator('.cart-drawer').count()) await p.locator('.cart-drawer__backdrop').dispatchEvent('click');
    await hp.click(p.getByTestId('buyer-account-btn').first(), 1000);
    const btn = p.getByTestId('buyer-go-checkout');
    await btn.waitFor({ timeout: 15000 });
    assert(/Ir a pagar \(\d+\)/.test(await btn.innerText()), 'el botón no dice cuántos productos');
    await shot(p, '04-mi-cuenta-ir-a-pagar');
    await hp.click(btn, 800);
    await p.getByTestId('checkout-buyer-logged').waitFor({ timeout: 15000 });
    await c.close();
  });

  await step('Escritorio: el aviso se ve bien sobre el carrito', async () => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'es-ES' });
    await p.addInitScript(CURSOR);
    await setupStorefront(p, { loggedIn: false, profileComplete: false });
    const goPay = await addToCartAndOpen(p, helpers(p, { x: 640, y: 400 }));
    await goPay.click();
    await p.getByTestId('cart-login-gate').waitFor({ timeout: 10000 });
    await p.waitForTimeout(600);
    await shot(p, '05-escritorio-aviso');
    await p.close();
  });

  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
