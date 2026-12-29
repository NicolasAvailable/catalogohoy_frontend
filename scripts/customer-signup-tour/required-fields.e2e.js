// Registro de clientes con cédula y dirección obligatorias (pedido de Saúl /
// Motofox, 2026-12-26). La tienda lo marca en Editar catálogo → Registro de
// clientes → "Datos obligatorios al registrarse". Teléfono y escritorio.
// buyer-auth y las RPC buyer_* son falsas: no manda correos ni crea cuentas.
//
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 OUT=/tmp/required-fields node scripts/customer-signup-tour/required-fields.e2e.js
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupStorefront, CURSOR, helpers } = require('./record-clips');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || '/tmp/required-fields';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); } };
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const REQUIRED = { document: true, address: true };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  const dev = devices['iPhone 14'];
  const ctx = await browser.newContext({ ...dev, hasTouch: false, isMobile: false, locale: 'es-ES', recordVideo: { dir: OUT, size: dev.viewport } });
  const page = await ctx.newPage();
  await page.addInitScript(CURSOR);
  const h = helpers(page, { x: 195, y: 420 });
  const shot = (p, n) => p.screenshot({ path: path.join(OUT, `${n}.png`) });
  const openAccount = async (p) => {
    await p.goto(`${BASE}/`);
    await p.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await p.waitForTimeout(1200);
    await p.getByTestId('buyer-account-btn').first().click();
  };

  // --- 1. Registro sin código: cédula y dirección en el mismo formulario ---
  await setupStorefront(page, { loggedIn: false, profileComplete: false, noVerify: true, required: REQUIRED });
  await step('Registro sin código: pide cédula y dirección con asterisco', async () => {
    await openAccount(page);
    await page.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    await page.getByTestId('buyer-signup-document').waitFor({ timeout: 5000 });
    await page.getByTestId('buyer-signup-address').waitFor({ timeout: 5000 });
    await h.click(page.getByTestId('buyer-email').locator('input'), 200);
    await h.type('saul.prueba@example.com', 40);
    await h.click(page.getByTestId('buyer-name').locator('input'), 200);
    await h.type('Saúl Prueba', 50);
    await h.click(page.getByTestId('buyer-phone').locator('input'), 200);
    await h.type('4241234567', 50);
    assert(await page.getByTestId('buyer-register').isDisabled(), 'deja registrarse sin cédula ni dirección');
    await shot(page, '01-registro-falta-cedula-direccion');
  });

  await step('Con cédula y dirección se registra y quedan guardadas en su cuenta', async () => {
    await h.click(page.getByTestId('buyer-signup-document').locator('input'), 200);
    await h.type('V-12345678', 50);
    assert(await page.getByTestId('buyer-register').isDisabled(), 'deja registrarse sin dirección');
    await h.click(page.getByTestId('buyer-signup-address').locator('textarea'), 200);
    await h.type('Av. Bolívar, local 4, Valencia', 35);
    assert(await page.getByTestId('buyer-register').isEnabled(), 'el botón sigue apagado');
    await shot(page, '02-registro-completo');
    await h.click(page.getByTestId('buyer-register'), 1500);
    const home = page.getByTestId('buyer-home');
    await home.waitFor({ timeout: 15000 });
    const text = await home.innerText();
    assert(text.includes('V-12345678') && text.includes('Av. Bolívar'), 'no guardó la cédula o la dirección');
    await h.wait(1200);
    await shot(page, '03-cuenta-con-cedula-y-direccion');
  });
  await ctx.close();

  // --- 2. Con código: "Completa tus datos" no se guarda sin lo obligatorio ---
  await step('Con código: "Completa tus datos" exige cédula y dirección', async () => {
    const c2 = await browser.newContext({ ...dev, hasTouch: false, isMobile: false, locale: 'es-ES' });
    const p2 = await c2.newPage();
    await setupStorefront(p2, { loggedIn: false, profileComplete: false, required: REQUIRED });
    await openAccount(p2);
    await p2.getByTestId('buyer-email').locator('input').fill('nuevo.prueba@example.com');
    await p2.getByTestId('buyer-send-code').click();
    await p2.getByTestId('buyer-code').locator('input').fill('482915');
    await p2.getByTestId('buyer-step-profile').waitFor({ timeout: 15000 });
    await p2.getByTestId('buyer-name').locator('input').fill('Nuevo Prueba');
    await p2.getByTestId('buyer-phone').locator('input').fill('4141234567');
    assert(await p2.getByTestId('buyer-save').isDisabled(), 'deja guardar sin cédula ni dirección');
    await p2.waitForTimeout(500);
    await shot(p2, '04-completa-tus-datos-obligatorios');
    await p2.getByTestId('buyer-document').locator('input').fill('V-87654321');
    await p2.getByTestId('buyer-address').locator('textarea').fill('Calle 5, casa 12, Maracay');
    assert(await p2.getByTestId('buyer-save').isEnabled(), 'no deja guardar con todo lleno');
    await p2.getByTestId('buyer-save').click();
    await p2.getByTestId('buyer-home').waitFor({ timeout: 15000 });
    await c2.close();
  });

  // --- 3. Cuenta vieja sin cédula: al entrar se le pide completarla ---
  await step('Cuenta que ya existía sin cédula: al abrir "Mi cuenta" le pide completarla', async () => {
    const c3 = await browser.newContext({ ...dev, hasTouch: false, isMobile: false, locale: 'es-ES' });
    const p3 = await c3.newPage();
    await setupStorefront(p3, { loggedIn: true, profileComplete: true, required: { document: true } });
    await openAccount(p3);
    await p3.getByTestId('buyer-step-profile').waitFor({ timeout: 15000 });
    assert((await p3.getByTestId('buyer-home').count()) === 0, 'la dejó pasar sin cédula');
    assert((await p3.getByTestId('buyer-step-profile').innerText()).includes('Completa tus datos'), 'no dice "Completa tus datos"');
    await p3.waitForTimeout(500);
    await shot(p3, '05-cuenta-vieja-completa-cedula');
    await c3.close();
  });

  // --- 4. Sin la opción, todo sigue igual que antes ---
  await step('Tienda sin datos obligatorios: el registro sigue igual (sin cédula ni dirección)', async () => {
    const c4 = await browser.newContext({ ...dev, hasTouch: false, isMobile: false, locale: 'es-ES' });
    const p4 = await c4.newPage();
    await setupStorefront(p4, { loggedIn: false, profileComplete: false, noVerify: true });
    await openAccount(p4);
    await p4.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    assert((await p4.getByTestId('buyer-signup-document').count()) === 0, 'pide cédula sin que la tienda lo marque');
    assert((await p4.getByTestId('buyer-signup-address').count()) === 0, 'pide dirección sin que la tienda lo marque');
    await c4.close();
  });

  await step('Escritorio: registro con cédula y dirección se ve bien', async () => {
    const p5 = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'es-ES' });
    await setupStorefront(p5, { loggedIn: false, profileComplete: false, noVerify: true, required: REQUIRED });
    await openAccount(p5);
    await p5.getByTestId('buyer-step-signup').waitFor({ timeout: 10000 });
    await p5.waitForTimeout(800);
    await shot(p5, '06-escritorio-registro');
    await p5.close();
  });

  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('❌'))) process.exit(1);
})();
