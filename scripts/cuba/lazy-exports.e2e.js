// Peso del catálogo público (caso Evania): xlsx, jsPDF y el wizard de onboarding ya no van en
// la carga inicial. Verifica que el admin los siga usando bien al pedirlos (QR en PDF, recibo de
// la orden en PDF) y que la carga inicial no los baje. Correr contra el build de producción.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-shots');
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const now = new Date().toISOString();
const order = { id: 9001, order_number: 1, tenant_id: 1, name: 'Cliente de prueba', status: 'completed', source: 'pos', payment_method: 'Efectivo', products: [{ productId: 501, name: 'Blusa de lino', quantity: 2, price: 10, total: 20, photo: null }], total_usd: 20, total_bs: 5000, created_at: now, updated_at: now };

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', acceptDownloads: true, recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  const errors = [];
  const scripts = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', async (r) => { if (/chunk-.*\.js/.test(r.url())) { const t = await r.text().catch(() => ''); if (/SheetJS|AcroForm/.test(t)) scripts.push(r.url().split('/').pop()); } });
  await setupMock(page, {
    routes: {
      '/rest/v1/orders': (route, req, url, _db, single) => route.fulfill({ status: 200, headers: { 'content-range': '0-0/1' }, json: single ? order : [order] }),
    },
  });
  const step = async (name, fn) => {
    try { const d = await fn(); results.push(`✅ ${name}${d ? ` — ${d}` : ''}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); }
    await page.screenshot({ path: path.join(OUT, `lazy-${results.length}.png`) });
  };
  const pdf = async (click) => {
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), click()]);
    const f = path.join(OUT, d.suggestedFilename());
    await d.saveAs(f);
    const b = fs.readFileSync(f);
    if (b.subarray(0, 5).toString() !== '%PDF-') throw new Error('no es un PDF');
    return `${d.suggestedFilename()} (${Math.round(b.length / 1024)} KB)`;
  };

  await page.goto(`${BASE}/admin/orders`);
  await page.getByText('Cliente de prueba').filter({ visible: true }).first().waitFor({ timeout: 30000 });
  await step('Abrir Órdenes no descarga ni xlsx ni jsPDF', async () => { if (scripts.length) throw new Error(scripts.join(', ')); });
  await step('El QR del catálogo se descarga en PDF', () => pdf(() => page.locator('#button-qr').filter({ visible: true }).first().click()));
  await step('El recibo de la orden se descarga en PDF', () => pdf(() => page.locator('ui-button[icon="download"], ui-button:has(ui-icon[name="download"])').filter({ visible: true }).first().click()));
  await step('Las órdenes se exportan a Excel', async () => {
    await page.getByRole('button', { name: 'Exportar/Importar' }).filter({ visible: true }).first().click();
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByText(/exportar/i).filter({ visible: true }).last().click()]);
    const f = path.join(OUT, d.suggestedFilename());
    await d.saveAs(f);
    const book = require('xlsx').readFile(f);
    const text = book.SheetNames.map((n) => require('xlsx').utils.sheet_to_csv(book.Sheets[n])).join('\n');
    if (!text.includes('Cliente de prueba')) throw new Error('la orden no está en el archivo');
    return d.suggestedFilename();
  });
  await step('Sin errores en la página', async () => { if (errors.length) throw new Error(errors.join(' | ')); });

  console.log(results.join('\n'));
  await context.close();
  await browser.close();
  process.exit(results.every((r) => r.startsWith('✅')) ? 0 : 1);
})();
