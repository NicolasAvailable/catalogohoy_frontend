// Velocidad de Métricas en teléfono, con las demoras reales de producción
// (órdenes ~0,15 s; visitas VISITS_MS, por defecto 3,8 s = percentil 90).
// Mide cuánto tarda en verse cada cosa y comprueba el arranque con datos
// guardados y el aviso cuando las visitas fallan.
//   OUT=<carpeta> [BASE=http://localhost:4200] node scripts/cuba/metrics-speed.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-metrics-speed');
const BASE = process.env.BASE || 'http://localhost:4200';
const VISITS_MS = Number(process.env.VISITS_MS || 3800);
fs.mkdirSync(OUT, { recursive: true });
const DAY = 86400000;
const now = Date.now();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ORDERS = Array.from({ length: 14 }, (_, i) => ({
  id: 100 + i, order_number: 100 + i, tenant_id: 1, name: ['María Pérez', 'Carlos Gómez', 'Ana Rodríguez'][i % 3], phone: `+100000000${i % 3}`,
  products: [{ productId: 'p1', name: 'Pastillas de freno', price: 30, quantity: 1, total: 30 }], status: 'completed', stage_id: null,
  total_usd: 30, total_bs: 30, payment_method: 'Zelle', created_at: new Date(now - (i * 2 + 0.1) * DAY).toISOString(), updated_at: new Date(now).toISOString(),
}));
const metrics = ({ p_start, p_end }) => {
  const rows = ORDERS.filter((o) => o.created_at >= p_start && o.created_at < p_end);
  const amount = rows.length * 30;
  const byDay = [];
  for (let t = +new Date(p_start); t < +new Date(p_end); t += DAY) byDay.push({ date: new Date(t).toISOString(), amount: 30 * rows.filter((o) => +new Date(o.created_at) >= t && +new Date(o.created_at) < t + DAY).length, count: 1 });
  return { todayAmount: 0, todayOrders: 0, rangeTotalOrders: rows.length, rangeTotalAmount: amount, rangeAvgTicket: rows.length ? 30 : 0, byStatus: [{ status: 'completed', count: rows.length, amount }], byDay, byPaymentMethod: [{ method: 'Zelle', count: rows.length, amount }] };
};
const pv = Array.from({ length: 30 }, (_, i) => ({ x: now - (29 - i) * DAY, y: 3 + (i * 7) % 11 }));
const hours = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (h > 10 ? (h * (d + 1)) % 9 : 0)));
const donut = { uniqueVisitors: 151, labels: ['A', 'B'], series: [70, 30] };
let visitors = 151; let failVisits = false; let visitCalls = 0;
const analytics = (b) => ({
  pageViews: { series: { today: [{ name: 'Visitas', data: pv.slice(-4) }], 'one-month': [{ name: 'Visitas', data: pv }], 'one-year': [{ name: 'Visitas', data: pv }] } },
  sessions: { amount: 180, labels: [], series: [] }, pageViewsMetric: { amount: 256, labels: [], series: [] }, users: { amount: visitors, labels: [], series: [] },
  activeHours: { byPageViews: hours, byUniqueUsers: hours }, browser: donut, os: donut, device: donut, language: donut,
  previous: { pageviews: 200, sessions: 150, uniqueUsers: 120 }, sources: [{ source: 'instagram.com', uniqueUsers: 9 }, { source: '$direct', uniqueUsers: 40 }],
  topViewedProducts: [{ productId: 'p1', name: 'Batería 12V 60Ah', views: 48, uniqueUsers: 31 }], range: { from: b.from, to: b.to }, rangeDays: pv,
});
const plan = { id: 'avanzado', name: 'Avanzado', description: '', price: 35, max_products: 5000, max_catalogs: 1, max_team_members: 5, max_variants: 10, max_addons: 10, max_photos: 10, is_free: false, position: 3, is_active: true };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 390, height: 844 } } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const json = (data, ms = 0) => async (r, q, u, d, single) => { if (ms) await wait(ms); return r.fulfill({ json: single && Array.isArray(data) ? data[0] ?? null : data }).catch(() => {}); };
  await setupMock(page, { routes: {
    '/rest/v1/tenants': json([{ id: 1, name: 'AutoRepuestos Demo', slug: 'catalogohoy', country_code: 'US', plan_expired: false, plans: plan }]),
    '/rest/v1/tenant_currency_config': json([{ product_currency: 'USD', display_currency: 'USD', show_dual_currency: false, currency_symbol: '$' }]),
    '/rest/v1/order_stages': json([]),
    '/rest/v1/orders': async (r, q, u) => { await wait(580); const s = u.searchParams.getAll('created_at').find((v) => v.startsWith('gte.'))?.slice(4) ?? ''; const rows = ORDERS.filter((o) => o.created_at >= s); return r.fulfill({ json: rows, headers: { 'content-range': `0-${rows.length}/${rows.length}` } }).catch(() => {}); },
    '/rest/v1/rpc/order_metrics': async (r, q) => { await wait(150); return r.fulfill({ json: metrics(JSON.parse(q.postData() || '{}')) }).catch(() => {}); },
    '/rest/v1/rpc/order_metrics_by_day_status': json([], 150),
    '/functions/v1/posthog-analytics': async (r, q) => { visitCalls++; await wait(VISITS_MS); return (failVisits ? r.fulfill({ status: 500, json: { error: 'x' } }) : r.fulfill({ json: analytics(JSON.parse(q.postData() || '{}')) })).catch(() => {}); },
    '/rest/v1/products': json([]),
  } });
  const out = []; let ok = true;
  const step = (n, pass, d = '') => { ok &&= pass; out.push(`${pass ? '✅' : '❌'} ${n}${d ? ` — ${d}` : ''}`); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const kpi = (id) => page.getByTestId(id).locator('p').nth(1);
  // Reloj desde que se ven las pestañas (sin contar el arranque de la app).
  const measure = async (name, loc) => { const t = Date.now(); try { await loc.waitFor(); const s = (Date.now() - t) / 1000; out.push(`⏱  ${name}: ${s.toFixed(1)} s`); return s; } catch { step(name, false, 'no apareció'); return 99; } };
  const tab = (n) => page.getByTestId('metrics-tabs').getByText(n).click();
  const open = async (p) => { await page.goto(`${BASE}/admin/metrics/${p}`); await page.getByTestId('metrics-tabs').waitFor({ timeout: 40000 }); };
  try {
    await open('sales'); // precarga los módulos: se mide la carga de datos
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('metrics.')).forEach((k) => localStorage.removeItem(k)));
    await open('overview');
    const first = await measure('Primera vez · Órdenes y facturación', kpi('kpi-orders'));
    await shot('1-primera-vez');
    const visits = await measure('Primera vez · Visitantes (después de lo anterior)', kpi('kpi-visitors'));
    await page.waitForTimeout(600); await shot('2-completa');
    const calls = visitCalls;
    await tab('Ventas y clientes'); await measure('Pasar a Ventas y clientes', page.getByText('Monto facturado'));
    await measure('  … mejores clientes', page.getByText('María Pérez').first()); await shot('3-ventas');
    await tab('Productos'); await measure('Pasar a Productos', page.getByTestId('metrics-top-products-chart'));
    await tab('Visitas'); await measure('Pasar a Visitas', page.getByTestId('metrics-visit-sources')); await shot('4-visitas');
    await tab('Visión general'); await measure('Volver a Visión general', kpi('kpi-orders'));
    step('Cambiar de pestaña no vuelve a pedir las visitas', visitCalls === calls, `${visitCalls - calls} pedidos`);
    if (process.env.ONLY_TIMES) throw null;
    step('Las órdenes no esperan a las visitas', first < 2 && visits > 1);

    // Otro día: hay datos guardados → se ven de una vez y se actualizan.
    await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('metrics.visits.')) { const c = JSON.parse(localStorage[k]); c.savedAt -= 3600000; localStorage[k] = JSON.stringify(c); } });
    visitors = 163;
    await open('overview');
    const again = await measure('Volver a abrir la app · Visitantes', kpi('kpi-visitors'));
    step('Al reabrir muestra los datos guardados de una vez', again < 1.5 && (await kpi('kpi-visitors').innerText()).trim() === '151');
    step('Avisa que está actualizando', await page.getByTestId('metrics-refreshing').isVisible()); await shot('5-reabrir');
    await page.getByTestId('metrics-refreshing').waitFor({ state: 'hidden' });
    step('Los cambia por los nuevos al llegar', (await kpi('kpi-visitors').innerText()).trim() === '163');

    // Fallan las visitas: con y sin datos guardados.
    failVisits = true;
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('metrics.visits')).forEach((k) => localStorage.removeItem(k)));
    await open('overview');
    await page.getByTestId('metrics-visits-error').waitFor();
    step('Si las visitas fallan, avisa y no muestra un 0 falso', (await kpi('kpi-visitors').innerText()).trim() === '—' && /\d/.test(await kpi('kpi-orders').innerText())); await shot('6-falla');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    step('Nada se sale del ancho', over <= 0, `${over}px`);
  } catch (e) { if (e) { step('Recorrido completo', false, e.message.split('\n')[0]); await shot('error'); } }
  step('Sin errores de JavaScript', !errors.length, errors[0]);
  await ctx.close(); await browser.close();
  console.log(out.join('\n')); process.exit(ok ? 0 : 1);
})();
