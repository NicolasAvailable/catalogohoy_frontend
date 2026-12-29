// Bienvenida de la app (/inicio): sin sesión se ve la bienvenida y de ahí se crea cuenta
// o se inicia sesión; con sesión va directo al panel; en la web no existe.
//   OUT=/tmp/landing node scripts/cuba/native-landing.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-landing');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
let failed = 0;
const step = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };
const ALL = ['comercializadora-ds', 'delineat-ve', 'carneando', 'woman-boutique', 'a1-caraudio', 'luana-store', 'fabimar', 'bethel-collection'];

async function open(browser, { width = 390, height = 844, native = true, signedIn = false, stores = ALL, lang, video }) {
  const viewport = { width, height };
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-VE', ...(video ? { recordVideo: { dir: path.join(OUT, video), size: viewport } } : {}) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [], opened = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeFunction('__opened', (u) => opened.push(u));
  if (native) await page.addInitScript(() => {
    window.webkit = { messageHandlers: { bridge: { postMessage: () => {} } } };
    window.Capacitor = {
      PluginHeaders: [{ name: 'StatusBar', methods: [{ name: 'setStyle', rtype: 'promise' }] }],
      nativePromise: async (p, m, o) => { if (p === 'StatusBar') window.__opened(o.style); return {}; },
      nativeCallback: () => '1',
    };
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = ':root,:root.native-app{--safe-area-top:59px !important;--safe-area-bottom:34px !important}';
      document.documentElement.appendChild(s);
    });
  });
  if (lang) await page.addInitScript((l) => ['lang', 'language', 'locale'].forEach((k) => localStorage.setItem(k, l)), lang);
  const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', country_code: 'VE', plan_id: 'pro' };
  await setupMock(page, { signedIn, routes: {
    '/rest/v1/rpc/get_my_tenant': (r) => r.fulfill({ json: [{ slug: 'catalogohoy' }] }),
    '/rest/v1/tenants': (r, q, u, d, single) => (stores === null && !signedIn ? r.abort() : r.fulfill({ json: signedIn ? (single ? tenant : [tenant]) : stores.map((slug) => ({ slug })) })),
  } });
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  return { ctx, page, errors, opened };
}
const L = 'app-native-landing';
const slide = (page, i) => page.locator(`${L} .slide`).nth(i);
// Nada se corta: texto, teléfono y botones dentro de la pantalla y sin encimarse.
const fits = (page, i) => page.evaluate((n) => {
  const box = (e) => e.getBoundingClientRect();
  const s = document.querySelectorAll('app-native-landing .slide')[n];
  const screen = box(s.querySelector('.app, .catalog')), copy = box(s.querySelector('.copy')), cta = box(document.querySelector('.cta')), top = box(document.querySelector('.brand'));
  // Dentro de la pantalla dibujada nada se sale a los lados, y se ven completos el carrito del POS y el chat.
  const rows = [...s.querySelectorAll('.title, .row, .line, .card, .tier, .msg, .kpis, .checkout')].every((e) => e.scrollWidth <= e.clientWidth + 1);
  const fields = [...s.querySelectorAll('.tier .field')].every((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right <= box(e).right - 1; });
  const cart = s.querySelector('.cart, .talk');
  return document.documentElement.scrollWidth <= innerWidth && screen.height > 150 && screen.left >= -1 && screen.right <= innerWidth + 1 && screen.top >= top.bottom - 1 && screen.bottom <= copy.top + 1 && copy.bottom <= cta.top + 1 && cta.bottom <= innerHeight + 1 && rows && fields && (!cart || cart.scrollHeight <= cart.clientHeight + 1);
}, i);
const brokenImages = async (page) => {
  await page.evaluate(() => Promise.all([...document.querySelectorAll('app-native-landing img')].map((i) => i.decode().catch(() => 0))));
  return page.evaluate(() => [...document.querySelectorAll('app-native-landing img')].filter((i) => !i.naturalWidth).map((i) => i.src));
};
const onDot = (page) => page.evaluate(() => [...document.querySelectorAll('.dots button')].findIndex((b) => b.classList.contains('on')));

(async () => {
  const browser = await chromium.launch();
  const run = (name, fn) => fn().catch((e) => step(name, false, e.message.split('\n').slice(0, 3).join(' ')));

  const tour = run('Recorrido', async () => {
    const { ctx, page, errors, opened } = await open(browser, { video: 'video' });
    await page.waitForURL(/\/inicio$/, { timeout: 25000 });
    const h1 = page.locator(`${L} h2`).first(); await h1.waitFor();
    const broken = await brokenImages(page);
    step('Sin sesión: la app abre en la bienvenida', /minutos/.test(await h1.innerText()));
    step('Todas las imágenes cargan', !broken.length, broken.join());
    step('La primera pantalla muestra tres catálogos', (await slide(page, 0).locator('.catalog').count()) === 3);
    step('Asistente, Órdenes, Productos, Punto de venta, Métricas y Clientes van dibujadas, sin capturas', (await page.locator(`${L} .app`).count()) === 6 && !(await page.locator(`${L} .app img:not([src*="producto-"], [src*="tienda-logo"], [src$="/todd-phone.webp"])`).count()));
    step('Sin precios de planes', !/11.99|19.99|34.99|USD/.test(await page.locator(L).innerText()));
    for (let i = 0; i < 7; i++) {
      await page.waitForFunction((n) => document.querySelectorAll('.dots button')[n].classList.contains('on'), i, { timeout: 7000 });
      await page.waitForTimeout(900);
      step(`Pantalla ${i + 1}: avanza sola y todo cabe`, await fits(page, i), (await slide(page, i).locator('h2').innerText()));
      await page.screenshot({ path: path.join(OUT, `${i + 1}.png`) });
    }
    await page.locator('.dots button').nth(2).tap(); await page.waitForTimeout(5500);
    step('Al tocarla deja de avanzar sola', (await onDot(page)) === 2);
    await page.getByText('Crear cuenta gratis').tap();
    await page.getByText('Elige cómo quieres registrarte').waitFor();
    step('Fondo claro: la hora del teléfono se queda en oscuro', !opened.includes('DARK'), opened.join());
    step('"Crear cuenta gratis" abre el registro', /login\?crear=1/.test(page.url()));
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, '10-registro.png') });
    await page.locator('.back-home').tap(); await h1.waitFor();
    step('La flecha vuelve a la bienvenida', /inicio$/.test(page.url()));
    await page.waitForTimeout(500);
    await page.getByText('Ya tengo cuenta').tap();
    await page.getByText('Ingresa a tu cuenta').waitFor();
    step('"Ya tengo cuenta" abre el inicio de sesión', /login$/.test(page.url()));
    await page.waitForTimeout(500);
    const box = async (s) => page.locator(s).first().boundingBox();
    const back = await box('.back-home');
    step('La flecha queda debajo de la barra del teléfono', back.y >= 59 && back.width >= 28, JSON.stringify(back));
    await page.screenshot({ path: path.join(OUT, '11-login.png') });
    await page.getByText('Regístrate aquí').tap();
    await page.getByText('Continuar con el email').tap();
    await page.getByText('Volver', { exact: true }).waitFor();
    step('Dentro del registro no se duplica la flecha', !(await page.locator('.back-home').count()));
    step('Sin errores de JavaScript', !errors.length, errors[0]);
    await ctx.close();
  });

  await Promise.all([
    tour,
    ...[['pequeño', 320, 568], ['grande', 430, 932]].map(([n, width, height]) => run('Teléfono ' + n, async () => {
      const { ctx, page } = await open(browser, { width, height });
      await page.locator(`${L} h2`).first().waitFor({ timeout: 25000 });
      const ok = [];
      for (let i = 0; i < 7; i++) { await page.locator('.dots button').nth(i).tap(); await page.waitForTimeout(900); ok.push(await fits(page, i)); await page.screenshot({ path: path.join(OUT, `${n}-${i + 1}.png`) }); }
      step(`Teléfono ${n} (${width}×${height}): todo cabe`, ok.every(Boolean), ok.join());
      await ctx.close();
    })),
    run('Tienda vencida', async () => {
      const { ctx, page } = await open(browser, { stores: ['carneando', 'fabimar', 'luana-store'] });
      await page.locator('app-native-landing h2').first().waitFor({ timeout: 25000 }); await page.waitForTimeout(1000);
      const n = await page.locator('[data-testid=stores] img').count();
      step('Una tienda sin plan vigente deja de mostrarse', n === 3 && /carneando/.test(await page.locator('[data-testid=stores] img').first().getAttribute('src')), String(n));
      await ctx.close();
    }),
    run('Sin internet', async () => {
      const { ctx, page } = await open(browser, { stores: null });
      await page.locator('app-native-landing h2').first().waitFor({ timeout: 25000 }); await page.waitForTimeout(1000);
      const n = await page.locator('[data-testid=stores] img').count();
      step('Si no puede consultar, muestra todas', n === 3, String(n));
      await ctx.close();
    }),
    run('Con sesión', async () => {
      const { ctx, page } = await open(browser, { signedIn: true });
      await page.waitForURL(/\/admin/, { timeout: 25000 });
      step('Con sesión: va directo al panel', true);
      await ctx.close();
    }),
    run('Web', async () => {
      const { ctx, page } = await open(browser, { native: false });
      await page.waitForTimeout(3000);
      await page.goto(BASE + '/inicio'); await page.waitForTimeout(3000);
      step('Web: la bienvenida no existe', !(await page.locator('app-native-landing').count()), page.url());
      await ctx.close();
    }),
  ]);
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
