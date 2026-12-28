// Aviso de "nueva actualización" con Todd: cuándo sale, "Ahora no", "Actualizar" y obligatoria.
//   OUT=/tmp/aviso node scripts/cuba/app-update.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-aviso');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
let failed = 0;
const step = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };

async function open(browser, { store = '1.2.0', minBuild = 1, native = true, width = 390, height = 844, video }) {
  const viewport = { width, height };
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-VE', ...(video ? { recordVideo: { dir: path.join(OUT, 'video'), size: viewport } } : {}) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  const state = { store };
  page.on('pageerror', (e) => errors.push(e.message));
  if (native) await page.addInitScript(() => {
    window.webkit = { messageHandlers: { bridge: { postMessage: () => {} } } };
    window.Capacitor = {
      PluginHeaders: [{ name: 'App', methods: [{ name: 'getInfo', rtype: 'promise' }] }],
      nativePromise: async (p, m) => (p === 'App' && m === 'getInfo' ? { version: '1.1.0', build: '20', id: 'com.catalogohoy.app', name: 'CatalogoHoy' } : {}),
      nativeCallback: () => '1',
    };
    window.__opened = [];
    window.open = (u) => { window.__opened.push(u); return null; };
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = ':root,:root.native-app{--safe-area-top:59px !important;--safe-area-bottom:34px !important}';
      document.documentElement.appendChild(s);
    });
  });
  await page.addInitScript(() => { localStorage.setItem('slug', 'catalogohoy'); localStorage.setItem('plan_offer_shown_1', String(Date.now())); });
  await setupMock(page, { routes: {
    '/rest/v1/mobile_app_config': (r) => r.fulfill({ json: { latest_build: 20, min_build: minBuild, latest_version: '1.1.0', store_url: 'https://tienda.test/app', update_title: null, update_message: null } }),
    '/functions/v1/mobile-app-version': (r) => r.fulfill({ json: { latestVersion: state.store, storeUrl: 'https://tienda.test/app' } }),
  } });
  await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
  return { ctx, page, errors, state, modal: page.getByTestId('app-update') };
}
const home = (page) => page.getByText(/Hola/).first().waitFor({ timeout: 25000 });
const shown = async (page, modal) => { await modal.waitFor({ timeout: 25000 }); await modal.locator('img').evaluate((i) => i.decode()); await home(page); await page.waitForTimeout(600); };
const fits = (modal) => modal.evaluate((m) => { const b = m.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth && m.querySelector('img').naturalWidth > 0; });

(async () => {
  const browser = await chromium.launch();
  const run = (name, fn) => fn().catch((e) => step(name, false, e.message.split('\n').slice(0, 3).join(' ')));
  await Promise.all([
    run('Opcional', async () => {
      const { ctx, page, errors, state, modal } = await open(browser, { video: true });
      await shown(page, modal);
      step('Hay versión nueva: sale Todd con el aviso', /Hay una nueva actualización/.test(await modal.innerText()) && await fits(modal));
      await page.screenshot({ path: path.join(OUT, 'aviso.png') });
      await modal.getByText('Actualizar', { exact: true }).tap();
      step('"Actualizar" abre la tienda', (await page.evaluate(() => window.__opened)).join() === 'https://tienda.test/app');
      await page.waitForTimeout(1000);
      await modal.getByText('Ahora no').tap(); await modal.waitFor({ state: 'detached' });
      step('"Ahora no" lo cierra', true);
      await page.reload(); await home(page); await page.waitForTimeout(2500);
      step('No insiste con la misma versión', !(await modal.count()));
      state.store = '1.3.0'; await page.reload(); await shown(page, modal);
      step('Vuelve a salir con la siguiente versión', true);
      step('Sin errores de JavaScript', !errors.length, errors[0]);
      await ctx.close();
    }),
    run('Obligatoria', async () => {
      const { ctx, page, modal } = await open(browser, { minBuild: 21 });
      await shown(page, modal);
      await page.touchscreen.tap(195, 20); await page.waitForTimeout(400);
      step('Obligatoria: no se puede cerrar', await modal.isVisible() && !(await modal.getByText('Ahora no').count()));
      await page.screenshot({ path: path.join(OUT, 'obligatoria.png') });
      await ctx.close();
    }),
    run('Pequeño', async () => {
      const { ctx, page, modal } = await open(browser, { width: 320, height: 568 });
      await shown(page, modal);
      step('Teléfono pequeño (320): cabe', await fits(modal));
      await page.screenshot({ path: path.join(OUT, 'pequeno.png') });
      await ctx.close();
    }),
  ]);
  await Promise.all([['App al día', { store: '1.1.0' }], ['En la web', { native: false }]].map(([name, o]) => run(name, async () => {
    const { ctx, page, modal } = await open(browser, o);
    await home(page); await page.waitForTimeout(2500);
    step(`${name}: no sale`, !(await modal.count()));
    await ctx.close();
  })));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
