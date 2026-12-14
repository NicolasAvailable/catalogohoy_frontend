// Tasas del día → Calculadora de divisas (tiendas de Venezuela).
// Backend falso: tienda demo venezolana (tenant 1, VE) con las tasas BCV reales
// de prod (leídas en solo lectura) y una tasa personalizada de ejemplo.
// Comprueba: arranca en la divisa del catálogo, convierte en ambos sentidos,
// cambia de divisa sin tocar la config de la tienda, copia montos, variación diaria.
//
//   npx nx serve catalogohoy --port 4200
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-calculadora node scripts/cuba/rate-calculator.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-calculadora');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
const results = [];
const step = (ok, msg) => { results.push(`${ok ? '✅' : '❌'} ${msg}`); console.log(results.at(-1)); };

// Tasas BCV reales (exchange_rates id=1 y las últimas filas de bcv_rates, 2026-12-14).
const BCV_USD = 939.5581;
const BCV_EUR = 1013.58588269;
const CUSTOM = 1150;
const BCV_HISTORY = [
  { usd: 939.5581, eur: 1013.58588269, fetched_at: '2026-12-12T00:00:00.272224+00:00' },
  { usd: 939.3233, eur: 1014.03707528, fetched_at: '2026-12-11T00:00:00.358697+00:00' },
  { usd: 938.4037, eur: 1021.45242745, fetched_at: '2026-12-10T00:00:00.598554+00:00' },
];
const fmt = (n) => new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const W = 1300, H = 1000;
  const context = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: W, height: H } } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await context.newPage();
  const writes = [];
  await setupMock(page, {
    routes: {
      '/rest/v1/exchange_rates': (route, req, url, db, single) => {
        if (req.method() !== 'GET') { writes.push(`exchange_rates ${req.method()}`); return route.fulfill({ status: 204, body: '' }); }
        const row = { bcv_usd: BCV_USD, bcv_eur: BCV_EUR, active_rate: 'bcv_usd', custom_rate: 0, updated_at: '2026-12-14T15:01:57Z' };
        return route.fulfill({ json: single ? row : [row] });
      },
      '/rest/v1/bcv_rates': (route, req, url, db, single) => {
        const limit = Number(url.searchParams.get('limit') || BCV_HISTORY.length);
        const rows = BCV_HISTORY.slice(0, limit);
        return route.fulfill({ json: single ? rows[0] : rows });
      },
      '/rest/v1/tenant_currency_config': (route, req, url, db, single) => {
        if (req.method() !== 'GET') { writes.push(`tenant_currency_config ${req.method()} ${req.postData()}`); return route.fulfill({ status: 201, json: [] }); }
        const row = {
          product_currency: 'USD', display_currency: 'USD', show_dual_currency: true, currency_symbol: '$',
          exchange_rate_type: 'bcv_usd', custom_rate: CUSTOM,
        };
        return route.fulfill({ json: single ? row : [row] });
      },
    },
  });

  const calc = page.locator('[data-testid="rate-calculator"]');
  const foreign = page.locator('[data-testid="calc-foreign"]');
  const bs = page.locator('[data-testid="calc-bs"]');
  const pill = page.locator('[data-testid="calc-currency"]');
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const type = async (loc, text) => { await loc.click(); await loc.fill(''); await loc.pressSequentially(text, { delay: 90 }); };

  try {
    await page.goto(`${BASE}/admin/exchange-rates?slug=catalogohoy`, { waitUntil: 'networkidle' });
    await calc.waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);

    // 1) Arranca en la divisa del catálogo (Dólar BCV) con 1 $.
    step((await pill.innerText()).includes('Dólar BCV'), `Arranca en la divisa del catálogo: "${(await pill.innerText()).trim()}"`);
    step(await foreign.inputValue() === '1,00' && await bs.inputValue() === fmt(BCV_USD), `1,00 $ = ${await bs.inputValue()} Bs`);
    const change = (await page.locator('[data-testid="calc-change"]').innerText()).replace(/\s+/g, ' ').trim();
    step(/\+0,23 Bs \(\+0,02%\)/.test(change), `Variación diaria del dólar: ${change}`);
    step(/Viernes, 11\/12\/2026/i.test(await page.locator('[data-testid="calc-date"]').innerText()), `Fecha: ${(await page.locator('[data-testid="calc-date"]').innerText()).trim()}`);
    await calc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot('01-calculadora-dolar');

    // 2) Escribe 25 $ → Bs.
    await type(foreign, '25');
    await page.waitForTimeout(400);
    step(await bs.inputValue() === fmt(25 * BCV_USD), `25 $ = ${await bs.inputValue()} Bs`);
    await page.locator('[data-testid="calc-copy-bs"]').click();
    await page.waitForTimeout(600);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    step(clip === fmt(25 * BCV_USD), `Copiar Bs deja en el portapapeles "${clip}"`);
    await shot('02-25-dolares-copiado');
    await page.waitForTimeout(1200);

    // 3) Abre el selector y cambia a Euro BCV.
    await pill.click();
    await page.waitForTimeout(500);
    const optionsText = (await page.locator('[data-testid="calc-menu"]').innerText()).replace(/\s+/g, ' ');
    step(/Dólar BCV/.test(optionsText) && /Euro BCV/.test(optionsText) && /Tasa personalizada/.test(optionsText) && /Tasa del catálogo/.test(optionsText), `Selector: ${optionsText.trim()}`);
    await shot('03-selector-divisas');
    await page.locator('[data-testid="calc-option-bcv_eur"]').click();
    await page.waitForTimeout(500);
    step((await pill.innerText()).includes('Euro BCV') && await bs.inputValue() === fmt(25 * BCV_EUR), `25 € = ${await bs.inputValue()} Bs`);
    const changeEur = (await page.locator('[data-testid="calc-change"]').innerText()).replace(/\s+/g, ' ').trim();
    const isRed = await page.locator('[data-testid="calc-change"]').evaluate((el) => el.classList.contains('down'));
    step(/-0,45 Bs \(-0,04%\)/.test(changeEur) && isRed, `Variación diaria del euro (en rojo): ${changeEur}`);
    await shot('04-euro');

    // 4) Al revés: escribe Bs y calcula euros.
    await type(bs, '100.000');
    await page.waitForTimeout(400);
    step(await foreign.inputValue() === fmt(100000 / BCV_EUR), `100.000 Bs = ${await foreign.inputValue()} €`);
    await foreign.click();
    await page.waitForTimeout(300);
    step(await bs.inputValue() === '100.000,00', `Al salir del campo queda formateado: ${await bs.inputValue()} Bs`);
    await shot('05-bolivares-a-euros');

    // 5) Tasa personalizada: recalcula desde los Bs escritos.
    await pill.click();
    await page.waitForTimeout(300);
    await page.locator('[data-testid="calc-option-custom"]').click();
    await page.waitForTimeout(500);
    step(await foreign.inputValue() === fmt(100000 / CUSTOM), `Con la tasa personalizada (${fmt(CUSTOM)}), 100.000 Bs = ${await foreign.inputValue()} $`);
    await shot('06-tasa-personalizada');

    // 6) Elegir divisa en la calculadora NO cambia la tasa del catálogo.
    const cfgWrites = writes.filter((w) => w.startsWith('tenant_currency_config'));
    step(cfgWrites.length === 0, `Cambiar de divisa en la calculadora no toca la tasa del catálogo (${cfgWrites.length} escrituras)`);

    // 7) Teléfono.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    await pill.click();
    await page.locator('[data-testid="calc-option-bcv_usd"]').click();
    await type(foreign, '1');
    await page.waitForTimeout(300);
    await calc.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    step(await bs.inputValue() === fmt(BCV_USD), `Teléfono: 1 $ = ${await bs.inputValue()} Bs`);
    await shot('07-telefono');
  } catch (e) {
    step(false, `Error: ${e.message}`);
    await shot('error');
  }

  await context.close();
  await browser.close();
  const vids = fs.readdirSync(OUT).filter((f) => f.endsWith('.webm'));
  if (vids[0]) fs.renameSync(path.join(OUT, vids[0]), path.join(OUT, 'calculadora-divisas.webm'));
  fs.writeFileSync(path.join(OUT, 'resultados.txt'), results.join('\n') + '\n');
  console.log(results.some((r) => r.startsWith('❌')) ? 'HAY FALLAS' : 'Todo OK');
})();
