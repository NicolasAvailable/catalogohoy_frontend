// Recorrido grabado del plan trimestral (para mostrar, no para asertar):
// landing /pricing → Planes en la app → selector Trimestral → checkout Pro y
// Avanzado → "Pagar" abre Stripe (simulado). Backend falso con los datos de la
// cuenta demo (AutoRepuestos Rodriguez, US/USD) en plan Gratis.
// LANDING=http://127.0.0.1:8081 (vite de la rama landing) BASE=http://localhost:4200
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'tour-trimestral');
const BASE = process.env.BASE || 'http://localhost:4200';
const LANDING = process.env.LANDING || 'http://127.0.0.1:8081';
fs.mkdirSync(OUT, { recursive: true });
const W = 1280, H = 800;

const PLANS = [
  { id: 'gratis', name: 'Gratis', description: '', price: 0, max_products: 10, max_catalogs: 1, is_free: true, position: 0 },
  { id: 'basico', name: 'Básico', description: '', price: 11.99, max_products: 100, max_catalogs: 1, is_free: false, position: 1 },
  { id: 'pro', name: 'Pro', description: '', price: 19.99, max_products: 500, max_catalogs: 1, is_free: false, position: 2 },
  { id: 'avanzado', name: 'Avanzado', description: '', price: 34.99, max_products: 0, max_catalogs: 2, is_free: false, position: 3 },
];
const DEMO = { id: 1997, name: 'AutoRepuestos Rodriguez', slug: 'autorepuestos-rodriguez' };

// Cursor visible en el video (Playwright no lo graba).
const CURSOR = () => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.style.cssText = 'position:fixed;z-index:2147483647;width:22px;height:22px;border-radius:50%;background:rgba(99,102,241,.35);border:2px solid #4f46e5;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px;transition:transform .12s';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { c.style.transform = 'translate(-50%,-50%) scale(.7)'; }, true);
    addEventListener('mouseup', () => { c.style.transform = 'translate(-50%,-50%)'; }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
};

let n = 0;
async function shot(page, name) { await page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) }); }
async function click(page, loc, wait = 1600) {
  await loc.scrollIntoViewIfNeeded();
  const b = await loc.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
  await page.waitForTimeout(350);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(wait);
}
async function smoothScroll(page, dy, steps = 20) {
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy / steps); await page.waitForTimeout(40); }
  await page.waitForTimeout(800);
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

  // ── 1) Landing ─────────────────────────────────────────────────────────
  const lctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', recordVideo: { dir: path.join(OUT, 'v1'), size: { width: W, height: H } } });
  await lctx.addInitScript(CURSOR);
  const lp = await lctx.newPage();
  await lp.goto(`${LANDING}/pricing`, { waitUntil: 'networkidle' });
  await lp.mouse.move(640, 300);
  await lp.waitForTimeout(1500);
  await shot(lp, 'landing-precios');
  await smoothScroll(lp, 260);
  await click(lp, lp.locator('button', { hasText: /^Trimestral/ }), 2500);
  await shot(lp, 'landing-trimestral');
  await smoothScroll(lp, 200);
  await lp.waitForTimeout(1500);
  await shot(lp, 'landing-trimestral-tarjetas');
  await click(lp, lp.locator('button', { hasText: /^Anual/ }), 1800);
  await click(lp, lp.locator('button', { hasText: /^Trimestral/ }), 1800);
  await lctx.close();

  // ── 2) App: Planes → checkout ─────────────────────────────────────────
  const actx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', recordVideo: { dir: path.join(OUT, 'v2'), size: { width: W, height: H } } });
  await actx.addInitScript(CURSOR);
  const page = await actx.newPage();
  const tenant = { ...DEMO, country_code: 'US', plan_id: 'gratis', plans: PLANS[0], plan_expires_at: null, plan_expired: false,
    stripe_subscription_id: null, stripe_subscription_status: null, locked_plan_price: null, trial_used_at: '2026-01-01T00:00:00Z', extra_catalogs: 0, referral_credit_usd: 0 };
  await setupMock(page, {
    routes: {
      '/rest/v1/plans': (r) => r.fulfill({ json: PLANS }),
      '/rest/v1/tenants': (r, req, url, db, single) => r.fulfill({ json: single ? tenant : [tenant] }),
      '/rest/v1/users_tenants': (r, req, url, db, single) => { const row = { tenant_id: DEMO.id, is_default: true, role: 'owner', tenants: DEMO }; r.fulfill({ json: single ? row : [row] }); },
      '/rest/v1/rpc/get_my_profile_with_tenants': (r) => r.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...DEMO, role: 'owner', is_default: true }] } }),
      '/rest/v1/tenant_currency_config': (r, req, url, db, single) => r.fulfill({ json: single ? null : [] }),
      '/functions/v1/change-plan': (r) => r.fulfill({ status: 400, json: { success: false, error: 'no_active_subscription' } }),
      '/functions/v1/create-checkout-session': (r, req) => {
        const b = JSON.parse(req.postData() || '{}');
        r.fulfill({ json: { url: `${BASE}/__stripe_checkout_mock?plan=${b.planId}&period=${b.billingPeriod}`, currency: 'usd' } });
      },
    },
  });
  await page.route(/__stripe_checkout_mock/, (r) => {
    const u = new URL(r.request().url());
    r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<meta charset="utf-8"><body style="margin:0;font-family:-apple-system,Segoe UI,sans-serif;background:#f6f9fc;display:flex;align-items:center;justify-content:center;height:100vh"><div style="background:#fff;border-radius:12px;box-shadow:0 4px 24px rgba(0,0,0,.08);padding:40px 48px;text-align:center"><div style="color:#635bff;font-weight:700;font-size:22px">Stripe Checkout</div><div style="color:#8792a2;margin:6px 0 22px">(simulado en esta prueba: no se cobra nada)</div><div style="font-size:15px;color:#30313d">Suscripción solicitada</div><div style="font-size:26px;font-weight:700;margin-top:6px">Plan ${u.searchParams.get('plan')} · ${u.searchParams.get('period') === 'quarterly' ? 'trimestral' : u.searchParams.get('period')}</div></div></body>` });
  });

  await page.goto(`${BASE}/admin/plans?slug=${DEMO.slug}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.billing-toggle__btn', { timeout: 30000 });
  await page.mouse.move(640, 200);
  await page.waitForTimeout(1800);
  await shot(page, 'app-planes-mensual');
  await click(page, page.locator('.billing-toggle__btn', { hasText: 'Trimestral' }), 2500);
  await shot(page, 'app-planes-trimestral');
  await click(page, page.locator('.billing-toggle__btn', { hasText: 'Anual' }), 1800);
  await click(page, page.locator('.billing-toggle__btn', { hasText: 'Trimestral' }), 1800);

  // Pro → checkout trimestral
  const pro = page.locator('.plan-card').filter({ has: page.locator('.plan-card__name', { hasText: /^\s*Pro\s*$/ }) }).first();
  await click(page, pro.locator('.plan-card__button'), 1000);
  await page.waitForSelector('.summary-total__amount', { timeout: 20000 });
  await page.mouse.move(1000, 400, { steps: 20 });
  await page.waitForTimeout(2500);
  await shot(page, 'app-checkout-pro-trimestral');
  await click(page, page.locator('.checkout-billing-toggle__btn', { hasText: 'Mensual' }), 1600);
  await click(page, page.locator('.checkout-billing-toggle__btn', { hasText: 'Trimestral' }), 2000);
  await click(page, page.locator('.terms-label'), 900);
  await click(page, page.locator('.pay-btn'), 3000);
  await shot(page, 'app-stripe-checkout-pro-trimestral');

  // Avanzado → checkout trimestral
  await page.goto(`${BASE}/admin/plans?slug=${DEMO.slug}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.billing-toggle__btn', { timeout: 30000 });
  await page.waitForTimeout(1000);
  await click(page, page.locator('.billing-toggle__btn', { hasText: 'Trimestral' }), 1500);
  const av = page.locator('.plan-card').filter({ has: page.locator('.plan-card__name', { hasText: /^\s*Avanzado\s*$/ }) }).first();
  await click(page, av.locator('.plan-card__button'), 1000);
  await page.waitForSelector('.summary-total__amount', { timeout: 20000 });
  await page.waitForTimeout(800);
  if (!/80[.,]97/.test(await page.locator('.summary-total__amount').innerText())) {
    await click(page, page.locator('.checkout-billing-toggle__btn', { hasText: 'Trimestral' }), 1500);
  }
  await page.mouse.move(1000, 450, { steps: 20 });
  await page.waitForTimeout(2500);
  await shot(page, 'app-checkout-avanzado-trimestral');
  await actx.close();
  await browser.close();

  for (const d of ['v1', 'v2']) {
    const f = fs.readdirSync(path.join(OUT, d)).find((x) => x.endsWith('.webm'));
    fs.renameSync(path.join(OUT, d, f), path.join(OUT, `${d}.webm`));
  }
  console.log('OK', OUT);
})();
