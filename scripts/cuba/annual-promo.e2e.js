// Banner de Inicio "Planes anuales con 50% de descuento" → Planes en modo anual.
// Web (computadora) y app (puente nativo y RevenueCat falsos), y a qué planes se muestra.
//   OUT=/tmp/annual node scripts/cuba/annual-promo.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-annual');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
let failed = 0;
const step = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };
const PLANS = [['gratis', 'Gratis', 0], ['basico', 'Básico', 11.99], ['pro', 'Pro', 19.99], ['avanzado', 'Avanzado', 34.99]]
  .map(([id, name, price], position) => ({ id, name, description: '', price, max_products: 500, max_catalogs: 1, is_free: !position, position }));
const days = (n) => new Date(Date.now() + n * 864e5).toISOString();

async function open(browser, { plan = 'gratis', left = null, native = false, member = false, stripe = null, video = false }) {
  const phone = native;
  const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone, locale: 'es-ES', ...(video ? { recordVideo: { dir: path.join(OUT, video), size: viewport } } : {}) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (native) await page.addInitScript(() => {
    window.webkit = { messageHandlers: { bridge: { postMessage: () => {} } } };
    const pkg = (plan, per, priceString) => ({ identifier: `${plan}_${per}`, product: { identifier: `ch_${plan}_${per}`, priceString, pricePerMonthString: per === 'annual' ? '$' + (priceString.slice(1) / 12).toFixed(2) : priceString } });
    const availablePackages = [['basico', '$11.99', '$71.99'], ['pro', '$19.99', '$119.99'], ['avanzado', '$34.99', '$209.99']]
      .flatMap(([p, m, a]) => [pkg(p, 'monthly', m), pkg(p, 'annual', a)]);
    const methods = ['configure', 'setLogLevel', 'getOfferings', 'getProducts', 'enableAdServicesAttributionTokenCollection'].map((name) => ({ name, rtype: 'promise' }));
    window.Capacitor = {
      PluginHeaders: [{ name: 'Purchases', methods }],
      nativePromise: async (p, m) => (m === 'getOfferings' ? { current: { availablePackages }, all: {} } : m === 'getProducts' ? { products: [] } : {}),
      nativeCallback: () => '1',
    };
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = ':root,:root.native-app{--safe-area-top:59px !important;--safe-area-bottom:34px !important}';
      document.documentElement.appendChild(s);
    });
  });
  await page.addInitScript(() => localStorage.setItem('slug', 'catalogohoy'));
  const P = PLANS.find((x) => x.id === plan);
  const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', country_code: 'US', plan_id: plan, plans: P, plan_expired: false, plan_started_at: days(-5), plan_expires_at: left == null ? null : days(left), stripe_subscription_status: stripe };
  const one = (v) => (r, q, u, d, single) => r.fulfill({ json: single ? v : [v] });
  await setupMock(page, { routes: {
    '/rest/v1/users_tenants': one({ tenant_id: 1, is_default: true, role: member ? 'member' : 'owner', tenants: tenant }),
    '/rest/v1/rpc/get_my_profile_with_tenants': (r) => r.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...tenant, role: member ? 'member' : 'owner', is_default: true }] } }),
    '/rest/v1/tenants': one(tenant),
    '/rest/v1/plans': (r) => r.fulfill({ json: PLANS }),
    ...(member ? { '/rest/v1/rpc/get_my_team_permissions': (r) => r.fulfill({ json: [{ module: 'ordenes', action: 'view', is_member: true, is_owner: false }] }) } : {}),
  } });
  await page.goto(BASE + '/admin', { waitUntil: 'domcontentloaded' });
  await page.getByText(/Hola/).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(2500);
  return { ctx, page, errors, promo: page.getByTestId('annual-promo') };
}

const fits = (page) => page.evaluate(() => { const r = document.querySelector('[data-testid=annual-promo]').getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth; });

(async () => {
  const browser = await chromium.launch();
  const run = (name, fn) => fn().catch((e) => step(name, false, e.message.split('\n').slice(0, 3).join(' ')));

  await Promise.all([
    run('Web', async () => {
      const { ctx, page, errors, promo } = await open(browser, { video: 'web' });
      step('Web, plan Gratis: se ve el banner y cabe', await promo.isVisible() && await fits(page));
      await page.screenshot({ path: path.join(OUT, 'web-1-inicio.png') });
      await promo.getByText('Ver planes').click();
      await page.locator('.plan-card').nth(1).waitFor();
      await page.waitForTimeout(1200);
      const active = (await page.locator('.billing-toggle__btn--active').innerText()).replace(/\s+/g, ' ');
      step('Web: Planes abre en Anual', /Anual/.test(active) && /period=annual/.test(page.url()), active);
      await page.screenshot({ path: path.join(OUT, 'web-2-planes.png') });
      const basico = (await page.locator('.plan-card', { hasText: 'Básico' }).first().locator('.plan-card__price').innerText()).replace(/\s+/g, ' ');
      step('Web: primero el precio al mes y debajo el del año', /^\$ ?6,00 \/mes · USD \$71,94 al año$/.test(basico), basico);
      step('Web: el precio al mes no se repite', !(await page.locator('.plan-card__monthly-equiv').count()));
      await page.getByRole('button', { name: /Mensual/ }).click();
      await page.locator('.billing-toggle__btn--active', { hasText: 'Mensual' }).waitFor();
      const mensual = (await page.locator('.plan-card', { hasText: 'Básico' }).first().locator('.plan-card__price').innerText()).replace(/\s+/g, ' ');
      step('Web: Mensual sigue igual', /11,99 \/mes · USD$/.test(mensual), mensual);
      await page.getByRole('button', { name: /Anual/ }).click();
      await page.locator('.billing-toggle__btn--active', { hasText: 'Anual' }).waitFor();
      await page.locator('.plan-card', { hasText: 'Avanzado' }).locator('.plan-card__button').first().click();
      await page.waitForURL(/checkout/);
      step('Web: el pago sigue en anual', /period=annual/.test(page.url()), page.url().replace(BASE, ''));
      await page.goto(BASE + '/admin/plans'); await page.locator('.billing-toggle__btn--active').waitFor();
      step('Web: Planes sin el banner sigue en Mensual', /Mensual/.test(await page.locator('.billing-toggle__btn--active').innerText()));
      step('Web: sin errores de JavaScript', !errors.length, errors[0]);
      await ctx.close();
    }),
    run('App', async () => {
      const { ctx, page, errors, promo } = await open(browser, { native: true, video: 'app' });
      await promo.scrollIntoViewIfNeeded();
      step('App, plan Gratis: se ve el banner y cabe', await promo.isVisible() && await fits(page));
      await page.screenshot({ path: path.join(OUT, 'app-1-inicio.png') });
      await promo.getByText('Ver planes').tap();
      await page.locator('.plan-card').first().waitFor();
      await page.waitForTimeout(1200);
      const price = (await page.locator('.plan-card__price').first().innerText()).replace(/\s+/g, '');
      step('App: la pantalla de compra abre en Anual', price.startsWith('$71.99/año'), price);
      const size = (sel) => page.locator(sel).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      step('App: debajo dice cuánto es al mes, más pequeño que el total', price.endsWith('Equivalea$6.00almes') && (await size('[data-testid=per-month]')) < (await size('.plan-card__price-amount')), price);
      await page.screenshot({ path: path.join(OUT, 'app-2-planes.png') });
      await page.goto(BASE + '/admin'); await promo.waitFor();
      await promo.getByRole('button', { name: 'Descartar' }).tap();
      await page.reload(); await page.getByText(/Hola/).first().waitFor(); await page.waitForTimeout(2500);
      step('App: al cerrarlo no vuelve a salir', !(await promo.count()));
      step('App: sin errores de JavaScript', !errors.length, errors[0]);
      await ctx.close();
    }),
  ]);

  const cases = [
    ['Pro mensual', { plan: 'pro', left: 20 }, true],
    ['Básico trimestral', { plan: 'basico', left: 88 }, true],
    ['Pro anual', { plan: 'pro', left: 300 }, false],
    ['Avanzado mensual', { plan: 'avanzado', left: 20 }, false],
    ['Miembro del equipo', { member: true }, false],
    ['App con suscripción activa de la web', { plan: 'pro', left: 20, native: true, stripe: 'active' }, false],
  ];
  for (let i = 0; i < cases.length; i += 3) await Promise.all(cases.slice(i, i + 3).map(([name, opts, want]) => run(name, async () => {
    const { ctx, promo } = await open(browser, opts);
    step(`${name}: ${want ? 'se muestra' : 'no se muestra'}`, (await promo.count() > 0) === want);
    await ctx.close();
  })));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
