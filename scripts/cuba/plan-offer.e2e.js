// Pantalla "prueba gratis / elige un plan" al volver a la app: a quién le sale, qué dice,
// cada cuánto, y que el botón activa la prueba o lleva a Planes. Todo con datos falsos.
//   OUT=/tmp/oferta node scripts/cuba/plan-offer.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-oferta');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
let failed = 0;
const step = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };
const PLANS = [['gratis', 'Gratis', 0], ['basico', 'Básico', 11.99], ['pro', 'Pro', 19.99], ['avanzado', 'Avanzado', 34.99]]
  .map(([id, name, price], position) => ({ id, name, description: '', price, max_products: 500, max_catalogs: 1, is_free: !position, position }));
const iso = (days) => new Date(Date.now() + days * 864e5).toISOString();

async function open(browser, { plan = 'gratis', reason = null, tenant = {}, native = true, member = false, startFails = false, path: url = '/admin', seen = null, width = 390, height = 844, video }) {
  const viewport = { width, height };
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-VE', ...(video ? { recordVideo: { dir: path.join(OUT, video), size: viewport } } : {}) });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [], started = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (native) await page.addInitScript(() => {
    window.webkit = { messageHandlers: { bridge: { postMessage: () => {} } } };
    window.Capacitor = { PluginHeaders: [], nativePromise: async () => ({}), nativeCallback: () => '1' };
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = ':root,:root.native-app{--safe-area-top:59px !important;--safe-area-bottom:34px !important}';
      document.documentElement.appendChild(s);
    });
  });
  await page.addInitScript((t) => { localStorage.setItem('slug', 'catalogohoy'); if (t && !localStorage.getItem('plan_offer_shown_1')) localStorage.setItem('plan_offer_shown_1', t); }, seen === null ? null : String(Date.now() + seen * 864e5));
  let T = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', country_code: 'VE', plan_id: plan, plans: PLANS.find((x) => x.id === plan), plan_expired: false, plan_started_at: iso(-5), plan_expires_at: null, stripe_subscription_status: null, manual_trial_ends_at: null, manual_trial_ended_at: null, trial_used_at: null, ...tenant };
  const role = member ? 'member' : 'owner';
  await setupMock(page, { routes: {
    '/rest/v1/users_tenants': (r, q, u, d, single) => { const v = { tenant_id: 1, is_default: true, role, tenants: T }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/rpc/get_my_profile_with_tenants': (r) => r.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...T, role, is_default: true }] } }),
    '/rest/v1/tenants': (r, q, u, d, single) => r.fulfill({ json: single ? T : [T] }),
    '/rest/v1/plans': (r) => r.fulfill({ json: PLANS }),
    '/rest/v1/rpc/get_my_trial_offer': (r) => r.fulfill({ json: [{ eligible: !reason, requires_card: false, country_code: 'VE', trial_days: 7, tier: 'avanzado', reason }] }),
    '/rest/v1/rpc/start_self_service_trial': (r, q) => {
      started.push(JSON.parse(q.postData()));
      if (startFails) return r.fulfill({ status: 400, json: { message: 'falla de prueba' } });
      T = { ...T, plan_id: 'avanzado', plans: PLANS[3], plan_expires_at: iso(7), manual_trial_ends_at: iso(7), trial_used_at: iso(0) };
      return r.fulfill({ json: iso(7) });
    },
    ...(member ? { '/rest/v1/rpc/get_my_team_permissions': (r) => r.fulfill({ json: [{ module: 'ordenes', action: 'view', is_member: true, is_owner: false }] }) } : {}),
  } });
  await page.goto(BASE + url, { waitUntil: 'domcontentloaded' });
  const offer = page.getByTestId('plan-offer');
  return { ctx, page, errors, started, offer, title: async () => { await offer.waitFor({ timeout: 25000 }); await page.waitForTimeout(700); return (await offer.locator('h1').innerText()).trim(); } };
}
// La tabla completa se ve sin deslizar y el botón queda dentro de la pantalla.
const fits = (page, scroll) => page.evaluate((s) => {
  const b = document.querySelector('app-plan-offer .body'), f = document.querySelector('app-plan-offer footer').getBoundingClientRect();
  return b.scrollWidth <= b.clientWidth && f.bottom <= innerHeight + 1 && (s || b.scrollHeight <= b.clientHeight + 1);
}, scroll);

(async () => {
  const browser = await chromium.launch();
  const run = (name, fn) => fn().catch((e) => step(name, false, e.message.split('\n').slice(0, 3).join(' ')));

  await Promise.all([
    run('Nunca probó', async () => {
      const { ctx, page, errors, started, offer, title } = await open(browser, { video: 'video' });
      const t = await title();
      step('Gratis que nunca probó: ofrece los 7 días', t === 'Tus primeros 7 días son gratis', t);
      step('Cabe completa', await fits(page));
      await page.screenshot({ path: path.join(OUT, '1-prueba.png') });
      await page.waitForTimeout(1200);
      await offer.getByLabel('Cerrar').tap();
      await offer.waitFor({ state: 'detached' });
      step('La X la cierra', true);
      await page.reload(); await page.getByText(/Hola/).first().waitFor({ timeout: 25000 }); await page.waitForTimeout(2500);
      step('No vuelve a salir al reabrir el mismo día', !(await offer.count()));
      await page.evaluate(() => { localStorage.setItem('plan_offer_shown_1', String(Date.now() - 4 * 864e5)); document.dispatchEvent(new Event('visibilitychange')); });
      await offer.waitFor();
      step('A los 3 días vuelve a salir al entrar otra vez a la app', true);
      await page.waitForTimeout(700);
      await offer.getByText('Empezar prueba gratis').tap();
      await page.getByText('¡Listo! Ya estás probando el plan Avanzado.').waitFor();
      step('El botón activa la prueba una sola vez y cierra', started.length === 1 && started[0].p_tenant_id === 1 && !(await offer.count()));
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(OUT, '2-activada.png') });
      step('Sin errores de JavaScript', !errors.length, errors[0]);
      await ctx.close();
    }),
    run('Falla', async () => {
      const { ctx, page, offer, title } = await open(browser, { startFails: true });
      await title(); await offer.getByText('Empezar prueba gratis').tap();
      await page.getByText('No pudimos activar tu prueba').waitFor();
      step('Si falla, avisa y deja intentar otra vez', await offer.getByText('Empezar prueba gratis').isVisible());
      await ctx.close();
    }),
    run('Prueba terminada', async () => {
      const { ctx, page, offer, title } = await open(browser, { reason: 'trial_used', tenant: { trial_used_at: iso(-20), manual_trial_ended_at: iso(-13) } });
      const t = await title();
      step('Ya usó la prueba: no la vuelve a ofrecer, invita a un plan', /Haz crecer/.test(t) && !(await offer.getByText('Empezar prueba gratis').count()), t);
      await page.screenshot({ path: path.join(OUT, '3-terminada.png') });
      await offer.getByText('Ver planes').tap(); await page.waitForURL(/\/admin\/plans/);
      step('"Ver planes" lleva a Planes', !(await offer.count()));
      await ctx.close();
    }),
  ]);
  await Promise.all([
    run('En prueba', async () => {
      const { ctx, page, title } = await open(browser, { plan: 'avanzado', tenant: { plan_expires_at: iso(2.5), manual_trial_ends_at: iso(2.5), trial_used_at: iso(-4) } });
      const t = await title();
      step('En prueba: dice cuántos días le quedan', t === 'Te quedan 3 días de prueba', t);
      await page.screenshot({ path: path.join(OUT, '4-en-prueba.png') });
      await ctx.close();
    }),
    run('Vencido', async () => {
      const { ctx, title } = await open(browser, { plan: 'pro', tenant: { plan_expires_at: iso(-2), plan_expired: true } });
      const t = await title();
      step('Plan vencido: lo avisa', t === 'Tu plan venció', t);
      await ctx.close();
    }),
    run('Pequeño', async () => {
      const { ctx, page, title } = await open(browser, { width: 320, height: 568 });
      await title();
      step('Teléfono pequeño: el botón queda a la vista', await fits(page, true));
      await page.screenshot({ path: path.join(OUT, 'pequeno.png') });
      await ctx.close();
    }),
  ]);
  const no = [
    ['Con plan pago', { plan: 'pro', tenant: { plan_expires_at: iso(20) } }],
    ['Suscripción web activa', { plan: 'pro', tenant: { plan_expires_at: iso(2), stripe_subscription_status: 'active' } }],
    ['Miembro del equipo', { member: true }],
    ['En la web', { native: false }],
    ['Abre en otra pantalla (una orden)', { path: '/admin/orders' }],
    ['Recién vio la oferta al registrarse', { seen: 0 }],
  ];
  for (let i = 0; i < no.length; i += 3) await Promise.all(no.slice(i, i + 3).map(([name, o]) => run(name, async () => {
    const { ctx, page, offer } = await open(browser, o);
    if (!o.path) await page.getByText(/Hola/).first().waitFor({ timeout: 25000 });
    await page.waitForTimeout(o.path ? 5000 : 3000);
    step(`${name}: no sale`, !(await offer.count()), new URL(page.url()).pathname);
    await ctx.close();
  })));
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
