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
      PluginHeaders: [{ name: 'Browser', methods: [{ name: 'open', rtype: 'promise' }] }],
      nativePromise: async (p, m, o) => { if (p === 'Browser' && m === 'open') window.__opened(o.url); return {}; },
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
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.scroll').scrollWidth <= innerWidth);
const brokenImages = async (page) => {
  await page.evaluate(() => Promise.all([...document.querySelectorAll('app-native-landing img')].map((i) => { i.loading = 'eager'; return i.decode().catch(() => 0); })));
  return page.evaluate(() => [...document.querySelectorAll('app-native-landing img')].filter((i) => !i.naturalWidth).map((i) => i.src));
};

(async () => {
  const browser = await chromium.launch();
  const run = (name, fn) => fn().catch((e) => step(name, false, e.message.split('\n').slice(0, 3).join(' ')));

  await run('Recorrido', async () => {
    const { ctx, page, errors, opened } = await open(browser, { video: 'video' });
    await page.waitForURL(/\/inicio$/, { timeout: 25000 });
    const h1 = page.locator('app-native-landing h1'); await h1.waitFor();
    await page.waitForTimeout(1500);
    step('Sin sesión: la app abre en la bienvenida', /minutos/.test(await h1.innerText()));
    step('Cabe en el ancho', await noOverflow(page));
    step('Todas las imágenes cargan', !(await brokenImages(page)).length, (await brokenImages(page)).join());
    step('Sin precios', !/\$\s?\d|USD/.test(await page.locator('app-native-landing').innerText()));
    await page.screenshot({ path: path.join(OUT, '1-portada.png') });
    const max = await page.locator('.scroll').evaluate((e) => e.scrollHeight - e.clientHeight);
    for (let y = 0, i = 2, next = 640; y < max; y += 16) {
      await page.locator('.scroll').evaluate((e, top) => { e.scrollTop = top; }, y);
      await page.waitForTimeout(16);
      if (y >= next) { await page.screenshot({ path: path.join(OUT, `${i++}-seccion.png`) }); next += 640; }
    }
    await page.locator('.scroll').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, '9-final.png') });
    step('Los botones quedan siempre a la vista', await page.getByText('Crear cuenta gratis').isVisible());
    const shop = page.locator('[data-testid=stores] button').nth(1);
    await shop.scrollIntoViewIfNeeded(); await shop.tap(); await page.waitForTimeout(600);
    step('Tocar un catálogo lo abre', opened[0] === 'https://delineat-ve.catalogohoy.com/', opened[0]);
    await page.getByText('Crear cuenta gratis').tap();
    await page.getByText('Elige cómo quieres registrarte').waitFor();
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
    run('Teléfono pequeño', async () => {
      const { ctx, page } = await open(browser, { width: 320, height: 568 });
      await page.locator('app-native-landing h1').waitFor({ timeout: 25000 }); await page.waitForTimeout(1200);
      step('Teléfono pequeño (320): cabe', await noOverflow(page));
      await page.screenshot({ path: path.join(OUT, 'chico.png') });
      await ctx.close();
    }),
    run('Tienda vencida', async () => {
      const { ctx, page } = await open(browser, { stores: ['carneando', 'fabimar'] });
      await page.locator('app-native-landing h1').waitFor({ timeout: 25000 }); await page.waitForTimeout(1000);
      const n = await page.locator('[data-testid=stores] button').count();
      step('Una tienda sin plan vigente deja de mostrarse', n === 2, String(n));
      await ctx.close();
    }),
    run('Sin internet', async () => {
      const { ctx, page } = await open(browser, { stores: null });
      await page.locator('app-native-landing h1').waitFor({ timeout: 25000 }); await page.waitForTimeout(1000);
      const n = await page.locator('[data-testid=stores] button').count();
      step('Si no puede consultar, muestra todas', n === 8, String(n));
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
