// Plan trimestral de vuelta (2026-12): selector Mensual / Trimestral / Anual en
// Planes y en el checkout, con el 10% de descuento, y el pago sale con
// billingPeriod "quarterly". Backend falso; datos de la cuenta demo
// (AutoRepuestos Rodriguez, tenant 1997, país US → USD). Se simula en plan
// Gratis para poder elegir Pro y Avanzado. Video + capturas en OUT.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-trimestral');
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
  await page.route(`${BASE}/__stripe_checkout_mock`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1 style="font-family:sans-serif;padding:40px">Stripe Checkout (simulado)</h1>' }));

  const shot = (n, full = false) => page.screenshot({ path: path.join(OUT, `${n}.png`), fullPage: full });
  try {
    // 1) Planes: el selector trae las 3 opciones.
    await page.goto(`${BASE}/admin/plans?slug=autorepuestos-rodriguez`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.billing-toggle__btn', { timeout: 30000 });
    await page.waitForTimeout(1200);
    const opts = (await page.locator('.billing-toggle__btn').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    step(opts.length === 3 && /Trimestral/.test(opts[1]) && /-10%/.test(opts[1]), `Planes muestra: ${opts.join(' | ')}`);
    await shot('01-planes-mensual');

    // 2) Trimestral: precios con 10% off y "/trimestre".
    await page.locator('.billing-toggle__btn', { hasText: 'Trimestral' }).click();
    await page.waitForTimeout(1200);
    const body = await page.locator('body').innerText();
    step(/53[.,]97/.test(body), 'Pro trimestral: $53,97 (3 × 19,99 − 10%)');
    step(/80[.,]97/.test(body) && !/94[.,]47/.test(body), "Avanzado trimestral: $80,97 (precio vivo en Stripe)");
    step(/trimestre/.test(body), 'el período dice "/trimestre"');
    await shot('02-planes-trimestral');

    // 3) Elegir Pro → checkout llega con Trimestral marcado.
    const proCard = page.locator('.plan-card').filter({ has: page.locator('.plan-card__name', { hasText: /^\s*Pro\s*$/ }) }).first();
    await proCard.scrollIntoViewIfNeeded();
    await proCard.locator('.plan-card__button').click();
    await page.waitForURL(/checkout\/pro/, { timeout: 15000 });
    await page.waitForSelector('.summary-total__amount', { timeout: 20000 });
    await page.waitForTimeout(1500);
    const active = (await page.locator('.checkout-billing-toggle button[class*="active"], .checkout-billing-toggle__btn--active').first().innerText().catch(() => '')).trim();
    let total = (await page.locator('.summary-total__amount').innerText()).trim();
    if (!/Trimestral/.test(active)) {
      // Si el período no viajó en la URL, lo elige como haría el cliente.
      await page.getByRole('button', { name: /Trimestral/ }).first().click();
      await page.waitForTimeout(1200);
      total = (await page.locator('.summary-total__amount').innerText()).trim();
    }
    step(/53[.,]97/.test(total), `checkout Pro trimestral, total ${total} (período marcado: ${active || 'elegido en la pantalla'})`);
    await shot('03-checkout-pro-trimestral', true);

    // 4) Pagar → create-checkout-session con billingPeriod quarterly.
    await page.locator('.terms-label').click();
    await page.locator('.pay-btn').click();
    await page.waitForTimeout(2500);
    const c = calls.at(-1) || {};
    step(c.planId === 'pro' && c.billingPeriod === 'quarterly', `pago pide a Stripe: plan=${c.planId} período=${c.billingPeriod}`);
    await shot('04-redirige-a-stripe');

    // 5) Avanzado: elegir Trimestral en el propio checkout. (Una carga completa
    // limpia los query params, así que se elige en la pantalla como el cliente.)
    await page.goto(`${BASE}/admin/plans/checkout/avanzado?slug=autorepuestos-rodriguez`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.summary-total__amount', { timeout: 20000 });
    await page.getByRole('button', { name: /Trimestral/ }).first().click();
    await page.waitForTimeout(1500);
    const t2 = (await page.locator('.summary-total__amount').innerText()).trim();
    const desc = (await page.locator('.summary-line--discount').first().innerText()).replace(/\s+/g, ' ').trim();
    step(/80[.,]97/.test(t2) && /23%/.test(desc), `checkout Avanzado → Trimestral, total ${t2} · ${desc}`);
    await shot('05-checkout-avanzado-trimestral', true);
  } catch (e) {
    step(false, `ERROR ${e.message}`);
    await shot('error');
  }
  await context.close();
  await browser.close();
  const vid = fs.readdirSync(OUT).find((f) => f.endsWith('.webm') && f !== 'plan-trimestral-app.webm');
  if (vid) fs.renameSync(path.join(OUT, vid), path.join(OUT, 'plan-trimestral-app.webm'));
  console.log(results.join('\n'));
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
