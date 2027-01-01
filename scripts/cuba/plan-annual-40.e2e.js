// Anual al 40% de descuento (2027-01, antes 50%): selector con "-40%", precios
// del año = mensual × 7,2 (Básico $86.33, Pro $143.93, Avanzado $251.93), el
// checkout muestra el 40% y el pago sale con billingPeriod "annual". Backend
// falso; datos de la cuenta demo (AutoRepuestos Rodriguez, tenant 1997, país
// US → USD), simulada en plan Gratis. Video + capturas en OUT.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-anual-40');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
const results = [];
const step = (ok, msg) => { results.push(`${ok ? '✅' : '❌'} ${msg}`); console.log(results.at(-1)); };

const PLANS = [
  { id: 'gratis', name: 'Gratis', description: '', price: 0, max_products: 10, max_catalogs: 1, is_free: true, position: 0 },
  { id: 'basico', name: 'Básico', description: '', price: 11.99, max_products: 100, max_catalogs: 1, is_free: false, position: 1 },
  { id: 'pro', name: 'Pro', description: '', price: 19.99, max_products: 500, max_catalogs: 1, is_free: false, position: 2 },
  { id: 'avanzado', name: 'Avanzado', description: '', price: 34.99, max_products: 0, max_catalogs: 2, is_free: false, position: 3 },
];

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const W = 1300, H = 900;
  const context = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: W, height: H } } });
  const page = await context.newPage();
  const calls = [];
  const tenant = {
    id: 1997, name: 'AutoRepuestos Rodriguez', slug: 'autorepuestos-rodriguez', country_code: 'US', plan_id: 'gratis',
    plans: PLANS[0], plan_expires_at: null, plan_expired: false, stripe_subscription_id: null, stripe_subscription_status: null,
    locked_plan_price: null, trial_used_at: '2026-01-01T00:00:00Z', extra_catalogs: 0, referral_credit_usd: 0,
  };
  await setupMock(page, {
    routes: {
      '/rest/v1/plans': (route) => route.fulfill({ json: PLANS }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? tenant : [tenant] }),
      '/rest/v1/tenant_currency_config': (route, req, url, db, single) => route.fulfill({ json: single ? null : [] }),
      '/functions/v1/change-plan': (route) => route.fulfill({ status: 400, json: { success: false, error: 'no_active_subscription' } }),
      '/functions/v1/create-checkout-session': (route, req) => {
        calls.push(JSON.parse(req.postData() || '{}'));
        return route.fulfill({ json: { url: `${BASE}/__stripe_checkout_mock`, currency: 'usd' } });
      },
    },
  });
  await page.route(`${BASE}/__stripe_checkout_mock`, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<h1 style="font-family:sans-serif;padding:40px">Stripe Checkout (simulado)</h1>' }));

  const shot = (n, full = false) => page.screenshot({ path: path.join(OUT, `${n}.png`), fullPage: full });
  try {
    // 1) Planes: la pestaña Anual dice -40%.
    await page.goto(`${BASE}/admin/plans?slug=autorepuestos-rodriguez`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.billing-toggle__btn', { timeout: 60000 });
    await page.waitForTimeout(1200);
    const opts = (await page.locator('.billing-toggle__btn').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    step(opts.length === 3 && /Anual/.test(opts[2]) && /-40%/.test(opts[2]) && !opts.some((o) => /-50%/.test(o)), `Planes muestra: ${opts.join(' | ')}`);
    await shot('01-planes-mensual');

    // 2) Anual: total del año = mensual × 7,2 y "40% de descuento".
    await page.locator('.billing-toggle__btn', { hasText: 'Anual' }).click();
    await page.waitForTimeout(1200);
    const body = await page.locator('body').innerText();
    step(/86[.,]33/.test(body), 'Básico anual: $86,33 (11,99 × 7,2)');
    step(/143[.,]93/.test(body), 'Pro anual: $143,93 (19,99 × 7,2)');
    step(/251[.,]93/.test(body), 'Avanzado anual: $251,93 (34,99 × 7,2)');
    step(/40% de descuento/.test(body) && !/50% de descuento/.test(body), 'las cards dicen "40% de descuento"');
    await shot('02-planes-anual');

    // 3) Checkout Pro anual.
    const proCard = page.locator('.plan-card').filter({ has: page.locator('.plan-card__name', { hasText: /^\s*Pro\s*$/ }) }).first();
    await proCard.scrollIntoViewIfNeeded();
    await proCard.locator('.plan-card__button').click();
    await page.waitForURL(/checkout\/pro/, { timeout: 15000 });
    await page.waitForSelector('.summary-total__amount', { timeout: 20000 });
    await page.waitForTimeout(1500);
    let total = (await page.locator('.summary-total__amount').innerText()).trim();
    if (!/143[.,]93/.test(total)) {
      await page.getByRole('button', { name: /Anual/ }).first().click();
      await page.waitForTimeout(1200);
      total = (await page.locator('.summary-total__amount').innerText()).trim();
    }
    const desc = (await page.locator('.summary-line--discount').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    step(/143[.,]93/.test(total) && /40%/.test(desc), `checkout Pro anual, total ${total} · ${desc}`);
    await shot('03-checkout-pro-anual', true);

    // 4) Pagar → create-checkout-session con billingPeriod annual.
    await page.locator('.terms-label').click();
    await page.locator('.pay-btn').click();
    await page.waitForTimeout(2500);
    const c = calls.at(-1) || {};
    step(c.planId === 'pro' && c.billingPeriod === 'annual', `pago pide a Stripe: plan=${c.planId} período=${c.billingPeriod}`);
    await shot('04-redirige-a-stripe');
  } catch (e) {
    step(false, `ERROR ${e.message}`);
    await shot('error');
  }
  await context.close();
  await browser.close();
  const vid = fs.readdirSync(OUT).find((f) => f.endsWith('.webm') && f !== 'plan-anual-40-app.webm');
  if (vid) fs.renameSync(path.join(OUT, vid), path.join(OUT, 'plan-anual-40-app.webm'));
  console.log(results.join('\n'));
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
