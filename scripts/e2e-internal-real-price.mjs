// E2E: "Precio real para métricas" en el detalle del catálogo (panel interno).
//
// 1) En la cuenta demo catalogohoy-demo (#1992, no cuenta en métricas):
//    edita el precio real a $9.99 con motivo, recarga y comprueba que quedó
//    guardado; lo pasa a $0 (comparte plan) y lo vuelve a vacío (precio de lista).
// 2) Abre un cliente con precio viejo cargado (multparts #454) y comprueba que
//    muestra $20.00/mes con su motivo.
// 3) Abre Inicio y deja captura del MRR.
//
// Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-internal-real-price.mjs <baseUrl>
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:6200';
const OUT = process.env.SHOTS_DIR ?? '/tmp/e2e-internal-real-price';
mkdirSync(OUT, { recursive: true });
const SUPA = 'https://yvkurjivijnhliofmfmj.supabase.co';
const APIKEY = 'sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs';
const DEMO = Number(process.env.DEMO_TENANT ?? 1992);
const REAL = Number(process.env.REAL_TENANT ?? 454);
const log = (m) => console.log(`[e2e] ${m}`);
const fails = [];
const check = (ok, msg) => { log(`${ok ? '✅' : '❌'} ${msg}`); if (!ok) fails.push(msg); };

const session = await (await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: APIKEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: process.env.E2E_EMAIL, password: process.env.E2E_PASSWORD }),
})).json();
if (!session.access_token) throw new Error('login falló');

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1366, height: 860 },
  recordVideo: { dir: OUT, size: { width: 1366, height: 860 } },
});
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v),
  ['sb-yvkurjivijnhliofmfmj-auth-token', JSON.stringify(session)]);
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());

const value = () => page.locator('[data-testid="internal-price-value"]');
async function openTenant(id) {
  await page.goto(`${BASE}/tenants/${id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="internal-price"]', { timeout: 45000 });
  await page.waitForTimeout(1500);
  await page.locator('[data-testid="internal-price"]').scrollIntoViewIfNeeded();
}
async function setPrice(amount, note) {
  await page.click('[data-testid="internal-price-edit"]');
  await page.fill('[data-testid="internal-price-input"]', amount);
  await page.fill('[data-testid="internal-price-note-input"]', note);
  await page.waitForTimeout(600);
  await page.click('[data-testid="internal-price-save"]');
  await page.waitForSelector('[data-testid="internal-price-edit"]', { timeout: 15000 });
  await page.waitForTimeout(800);
}

// 1) Demo: editar → recargar → 0 → vacío
await openTenant(DEMO);
await page.screenshot({ path: `${OUT}/01-demo-antes.png` });
await setPrice('9.99', 'Prueba E2E: básico viejo');
await page.screenshot({ path: `${OUT}/02-demo-9-99.png` });
await openTenant(DEMO);
check((await value().innerText()).includes('9.99'), 'Demo: $9.99 quedó guardado tras recargar');
check((await page.locator('[data-testid="internal-price-note"]').innerText()).includes('Prueba E2E'), 'Demo: motivo guardado');
await setPrice('0', 'Prueba E2E: comparte plan');
check((await value().innerText()).includes('comparte el plan'), 'Demo: $0 se muestra como "comparte el plan"');
await page.screenshot({ path: `${OUT}/03-demo-cero.png` });
await setPrice('', '');
await openTenant(DEMO);
check((await value().innerText()).includes('Precio de lista'), 'Demo: vacío vuelve a precio de lista');
await page.screenshot({ path: `${OUT}/04-demo-restaurado.png` });

// 2) Cliente real con precio viejo cargado
await openTenant(REAL);
const realTxt = await value().innerText();
check(realTxt.includes('20.00'), `Cliente #${REAL}: muestra $20.00/mes (${realTxt})`);
await page.screenshot({ path: `${OUT}/05-cliente-precio-viejo.png` });

// 3) Inicio con el MRR
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(9000);
await page.screenshot({ path: `${OUT}/06-inicio-mrr.png`, fullPage: false });

await ctx.close();
await browser.close();
log(fails.length ? `FALLÓ: ${fails.join(' | ')}` : 'TODO OK');
process.exit(fails.length ? 1 : 0);
