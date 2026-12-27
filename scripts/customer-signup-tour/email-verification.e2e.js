// Tienda que apagó "Verificar el correo con un código" (CAT-239): el cliente se
// registra sin código; con un correo que ya tiene cuenta se le pide el código.
// Teléfono y escritorio. buyer-auth falso: no manda correos ni crea cuentas.
//
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 OUT=/tmp/email-verif node scripts/customer-signup-tour/email-verification.e2e.js
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupStorefront, CURSOR, helpers } = require('./record-clips');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || '/tmp/email-verif';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); } };
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const dev = devices['iPhone 14'];
  const ctx = await browser.newContext({ ...dev, hasTouch: false, isMobile: false, locale: 'es-ES', recordVideo: { dir: OUT, size: dev.viewport } });
  const page = await ctx.newPage();
  await page.addInitScript(CURSOR);
  const h = helpers(page, { x: 195, y: 420 });
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  await setupStorefront(page, { loggedIn: false, profileComplete: false, noVerify: true });

  await step('Sin verificación: "Mi cuenta" abre "Crea tu cuenta" con correo, nombre y WhatsApp', async () => {
    await page.goto(`${BASE}/`);
    await page.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await h.wait(1500);
    await h.click(page.getByTestId('buyer-account-btn').first(), 1300);
    await page.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    await shot('01-crea-tu-cuenta');
  });

  await step('Se registra sin código y entra directo a su cuenta', async () => {
    await h.click(page.getByTestId('buyer-email').locator('input'), 200);
    await h.type('luis.prueba@example.com', 45);
    await h.click(page.getByTestId('buyer-name').locator('input'), 200);
    await h.type('Luis Prueba', 55);
    await h.click(page.getByTestId('buyer-phone').locator('input'), 200);
    await h.type('4241234567', 55);
    await shot('02-datos');
    await h.click(page.getByTestId('buyer-register'), 1500);
    await page.getByTestId('buyer-home').waitFor({ timeout: 15000 });
    assert((await page.getByTestId('buyer-step-code').count()) === 0, 'pidió código');
    await h.wait(1200);
    await shot('03-cuenta-sin-codigo');
    await h.click(page.getByTestId('buyer-logout'), 1200);
  });

  await step('Con un correo que ya tiene cuenta, le pide el código', async () => {
    await page.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    await page.getByTestId('buyer-email').locator('input').fill('');
    await page.getByTestId('buyer-name').locator('input').fill('');
    await page.getByTestId('buyer-phone').locator('input').fill('');
    await h.click(page.getByTestId('buyer-email').locator('input'), 200);
    await h.type('ya@registrado.com', 45);
    await h.click(page.getByTestId('buyer-name').locator('input'), 200);
    await h.type('Otra Persona', 50);
    await h.click(page.getByTestId('buyer-phone').locator('input'), 200);
    await h.type('4120000000', 50);
    await h.click(page.getByTestId('buyer-register'), 1500);
    await page.getByTestId('buyer-step-code').waitFor({ timeout: 10000 });
    assert(await page.getByTestId('buyer-needs-code').isVisible(), 'no explica por qué pide el código');
    await h.wait(1500);
    await shot('04-ya-tiene-cuenta-codigo');
  });

  await step('"¿Ya tienes cuenta? Entra con un código" lleva al acceso con código', async () => {
    await page.getByRole('button', { name: /Cambiar correo/ }).click();
    await page.getByTestId('buyer-have-account').click();
    await page.getByTestId('buyer-step-email').waitFor({ timeout: 5000 });
    await h.wait(800);
    await shot('05-entrar-con-codigo');
  });

  await step('Escritorio: "Crea tu cuenta" se ve bien', async () => {
    const p3 = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'es-ES' });
    await setupStorefront(p3, { loggedIn: false, profileComplete: false, noVerify: true });
    await p3.goto(`${BASE}/`);
    await p3.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await p3.getByTestId('buyer-account-btn').first().click();
    await p3.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    await p3.waitForTimeout(800);
    await p3.screenshot({ path: path.join(OUT, '06-escritorio-crea-tu-cuenta.png') });
    await p3.close();
  });

  await ctx.close();
  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
