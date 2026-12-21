// Tarjeta del plan Gratis oculta en Planes (2026-12-21): el grid muestra solo
// Básico / Pro / Avanzado en 3 columnas, tanto para un catálogo en Gratis como
// para uno con plan pago. El plan Gratis sigue existiendo (el catálogo de prueba
// está en Gratis). Backend falso; datos de la cuenta demo (tenant 1997).
// MODE=antes sobre main muestra la tarjeta Gratis. Video + capturas en OUT.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-sin-gratis');
const MODE = process.env.MODE || 'despues';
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

async function run(browser, planId, label, viewport) {
  const context = await browser.newContext({ viewport, locale: 'es-ES', recordVideo: { dir: OUT, size: viewport } });
  const page = await context.newPage();
  const plan = PLANS.find((p) => p.id === planId);
  const tenant = {
    id: 1997, name: 'AutoRepuestos Rodriguez', slug: 'autorepuestos-rodriguez', country_code: 'US', plan_id: planId,
    plans: plan, plan_expires_at: planId === 'gratis' ? null : '2027-01-20T00:00:00Z', plan_expired: false,
    stripe_subscription_id: planId === 'gratis' ? null : 'sub_demo', stripe_subscription_status: planId === 'gratis' ? null : 'active',
    locked_plan_price: null, trial_used_at: '2026-01-01T00:00:00Z', extra_catalogs: 0, referral_credit_usd: 0,
  };
  await setupMock(page, {
    routes: {
      '/rest/v1/plans': (route) => route.fulfill({ json: PLANS }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? tenant : [tenant] }),
      '/rest/v1/tenant_currency_config': (route, req, url, db, single) => route.fulfill({ json: single ? null : [] }),
    },
  });
  await page.goto(`${BASE}/admin/plans?slug=autorepuestos-rodriguez`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.plan-card__name', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const names = (await page.locator('.plans-grid .plan-card__name').allInnerTexts()).map((t) => t.trim());
  const four = await page.locator('.plans-grid--four').count();
  if (MODE === 'antes') {
    step(names.includes('Gratis'), `[antes] ${label}: tarjetas ${names.join(' · ')}`);
  } else {
    step(!names.includes('Gratis') && names.join(',') === 'Básico,Pro,Avanzado', `${label}: tarjetas ${names.join(' · ')}`);
    step(viewport.width < 700 || four === 0, `${label}: grid de 3 columnas`);
  }
  await page.screenshot({ path: path.join(OUT, `${MODE}-${planId}-${viewport.width < 700 ? 'movil' : 'escritorio'}.png`) });
  await page.mouse.wheel(0, 500); await page.waitForTimeout(1200);
  await context.close();
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    await run(browser, 'gratis', 'catálogo en Gratis (escritorio)', { width: 1300, height: 900 });
    await run(browser, 'pro', 'catálogo en Pro (escritorio)', { width: 1300, height: 900 });
    await run(browser, 'gratis', 'catálogo en Gratis (teléfono)', { width: 390, height: 844 });
  } catch (e) {
    step(false, `error: ${e.message.split('\n')[0]}`);
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, `resultados-${MODE}.txt`), results.join('\n'));
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
