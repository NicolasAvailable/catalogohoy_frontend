// Métricas (Visión general · Ventas y clientes · Productos · Visitas) contra el
// dev server local con backend falso. Recorre el plan pago y el gratuito
// (mockup bloqueado + modal de subir de plan). Datos sintéticos con la forma de
// la tienda demo (16 órdenes en 2 meses, sus estados propios, visitas de PostHog).
//   PLAN=gratis node scripts/cuba/metrics.e2e.js   → solo el flujo gratuito
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-shots');
fs.mkdirSync(OUT, { recursive: true });
const results = [];

const DAY = 86400000;
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();

const STAGES = [
  ['Pendiente', 'pending', '#f59e0b', 'pending'],
  ['Revisión', 'credit', '#6366f1', null],
  ['Empacado', 'credit', '#0ea5e9', null],
  ['Despachado', 'cancelled', '#8b5cf6', null],
  ['Completada', 'completed', '#10b981', 'completed'],
  ['A crédito', 'credit', '#f97316', 'credit'],
  ['Cancelada', 'cancelled', '#ef4444', 'cancelled'],
].map(([label, base_status, color, system_status], i) => ({
  id: `00000000-0000-0000-0000-00000000000${i + 1}`, tenant_id: 1, label, color, base_status, position: i, is_hidden: false, system_status,
}));

const PRODUCTS = [
  ['p1', 'Pastillas de freno delanteras', 38], ['p2', 'Filtro de aceite', 9], ['p3', 'Bujías iridium (x4)', 32],
  ['p4', 'Amortiguador trasero', 74], ['p5', 'Correa de distribución', 45], ['p6', 'Batería 12V 60Ah', 120],
];
const CUSTOMERS = ['María Pérez', 'Carlos Gómez', 'Ana Rodríguez', 'Luis Fernández', 'Sofía Martínez', 'Jorge Díaz', 'Valentina Ruiz'];
// [díasAtrás, hora local, cliente, estado, stage, [[producto, cant]], pago]
const RAW = [
  [0, 19, 0, 'pending', 0, [[0, 1], [1, 2]], 'Zelle'], [1, 20, 1, 'completed', 4, [[5, 1]], 'Efectivo'],
  [2, 18, 2, 'credit', 2, [[3, 2]], 'Transferencia'], [4, 21, 0, 'completed', 4, [[2, 1], [1, 1]], 'Zelle'],
  [5, 12, 3, 'completed', 4, [[0, 2]], 'Pago móvil'], [7, 19, 4, 'cancelled', 6, [[4, 1]], 'Efectivo'],
  [9, 20, 1, 'completed', 4, [[1, 4]], 'Zelle'], [11, 10, 5, 'credit', 5, [[5, 1], [0, 1]], 'Transferencia'],
  [14, 19, 0, 'completed', 4, [[3, 1]], 'Zelle'], [17, 22, 6, 'pending', 1, [[2, 2]], 'Pago móvil'],
  [21, 18, 2, 'completed', 4, [[0, 1], [4, 1]], 'Efectivo'], [26, 20, 3, 'completed', 4, [[1, 3]], 'Zelle'],
  [35, 19, 1, 'completed', 4, [[5, 1]], 'Transferencia'], [42, 13, 4, 'completed', 4, [[2, 1]], 'Zelle'],
  [50, 20, 0, 'cancelled', 6, [[3, 1]], 'Efectivo'], [58, 21, 5, 'completed', 4, [[0, 2], [1, 2]], 'Zelle'],
];
const ORDERS = RAW.map(([ago, hour, c, status, st, items, pay], i) => {
  const d = new Date(now - ago * DAY); d.setHours(hour, 15 + i, 0, 0);
  const products = items.map(([p, q]) => ({ productId: PRODUCTS[p][0], name: PRODUCTS[p][1], price: PRODUCTS[p][2], quantity: q, total: PRODUCTS[p][2] * q }));
  const total = products.reduce((a, p) => a + p.total, 0);
  return {
    id: 12300 - i, order_number: 120 - i, tenant_id: 1, name: CUSTOMERS[c], phone: `+1000000000${c}`, products, status,
    stage_id: STAGES[st].system_status ? null : STAGES[st].id, total_usd: total, total_bs: total,
    created_at: d.toISOString(), updated_at: d.toISOString(), payment_method: pay, delivery_date: d.toISOString().slice(0, 10),
  };
});

const inRange = (o, start, end) => (!start || o.created_at >= start) && (!end || o.created_at < end);
const dayKey = (s) => { const d = new Date(s); d.setHours(0, 0, 0, 0); return d.toISOString(); };
function orderMetrics({ p_start, p_end, p_today_start }) {
  const all = ORDERS.filter((o) => inRange(o, p_start, p_end));
  const ok = all.filter((o) => o.status !== 'cancelled');
  const amount = (xs) => xs.reduce((a, o) => a + o.total_usd, 0);
  const days = [];
  for (let t = new Date(p_start).getTime(); t < new Date(p_end).getTime(); t += DAY) {
    const k = dayKey(iso(t)); const xs = ok.filter((o) => dayKey(o.created_at) === k);
    days.push({ date: k, count: xs.length, amount: amount(xs) });
  }
  const group = (key) => Object.values(all.reduce((acc, o) => {
    const k = o[key]; acc[k] ??= { k, count: 0, amount: 0 }; acc[k].count++; acc[k].amount += o.total_usd; return acc;
  }, {}));
  const today = ok.filter((o) => o.created_at >= p_today_start);
  return {
    todayAmount: amount(today), todayOrders: today.length, rangeTotalOrders: ok.length, rangeTotalAmount: amount(ok),
    rangeAvgTicket: ok.length ? amount(ok) / ok.length : 0,
    byStatus: group('status').map((g) => ({ status: g.k, count: g.count, amount: g.amount })),
    byDay: days,
    byPaymentMethod: group('payment_method').map((g) => ({ method: g.k, count: g.count, amount: g.amount })),
  };
}
function byDayStatus({ p_start, p_end }) {
  const acc = {};
  for (const o of ORDERS.filter((x) => inRange(x, p_start, p_end))) {
    const k = `${dayKey(o.created_at)}|${o.status}|${o.stage_id}`;
    acc[k] ??= { date: dayKey(o.created_at), status: o.status, stageId: o.stage_id, count: 0, amount: 0 };
    acc[k].count++; acc[k].amount += o.total_usd;
  }
  return Object.values(acc);
}

// Visitas: números de PostHog de la tienda demo (151 visitantes vs 190 antes).
const PV = [7, 15, 16, 14, 13, 15, 11, 13, 15, 37, 55, 19, 18, 2, 4, 6, 3, 5, 2, 4, 3, 2, 5, 3, 2, 4, 2, 3, 1, 2];
const series = (vals) => vals.map((y, i) => ({ x: now - (vals.length - 1 - i) * DAY, y }));
const hours = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) =>
  Math.round((h >= 18 && h <= 21 ? 9 : h >= 11 && h <= 14 ? 5 : h >= 8 && h <= 23 ? 2 : 0) * (d === 5 || d === 6 ? 1.4 : 1))));
const spark = (amount, vals) => ({ amount, labels: vals.map((_, i) => String(i)), series: [{ name: 'v', data: vals }] });
const donut = (labels, values) => ({ uniqueVisitors: 151, labels, series: values });
const ANALYTICS = {
  pageViews: { series: { today: [{ name: 'Visitas', data: series([1, 2, 0, 3]) }], 'one-month': [{ name: 'Visitas', data: series(PV) }], 'one-year': [{ name: 'Visitas', data: series(PV) }] } },
  sessions: spark(180, PV), pageViewsMetric: spark(256, PV), users: spark(151, PV),
  activeHours: { byPageViews: hours, byUniqueUsers: hours.map((r) => r.map((v) => Math.ceil(v / 2))) },
  browser: donut(['Chrome', 'Mobile Safari', 'Samsung Internet', 'Firefox'], [85, 57, 6, 3]),
  os: donut(['Android', 'iOS', 'Windows', 'Mac OS X', 'Linux'], [62, 60, 20, 7, 3]),
  device: donut(['Mobile', 'Desktop'], [122, 30]),
  language: donut(['es-US', 'es-419', 'es-ES', 'en-US'], [54, 52, 16, 13]),
  previous: { pageviews: 310, sessions: 230, uniqueUsers: 190 },
  sources: [{ source: '$direct', uniqueUsers: 147 }, { source: 'instagram.com', uniqueUsers: 9 }, { source: 'm.facebook.com', uniqueUsers: 4 }, { source: 'wa.me', uniqueUsers: 6 }, { source: 'google.com', uniqueUsers: 3 }],
  topViewedProducts: [
    { productId: 'p6', name: 'Batería 12V 60Ah', views: 48, uniqueUsers: 31 }, { productId: 'p1', name: 'Pastillas de freno delanteras', views: 36, uniqueUsers: 25 },
    { productId: 'p4', name: 'Amortiguador trasero', views: 22, uniqueUsers: 17 }, { productId: 'p2', name: 'Filtro de aceite', views: 15, uniqueUsers: 12 },
  ],
};

const planRow = (free) => ({ id: free ? 1 : 3, name: free ? 'Gratis' : 'Avanzado', description: '', price: free ? 0 : 25, max_products: free ? 20 : 5000, max_catalogs: 1, max_team_members: 5, max_variants: 10, max_addons: 10, max_photos: 5, is_free: free, position: free ? 0 : 2 });

async function run(browser, free) {
  const tag = free ? 'gratis' : 'pago';
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1400, height: 950 } } });
  const page = await ctx.newPage();
  const json = (data) => (route, req, url, db, single) => route.fulfill({ json: single && Array.isArray(data) ? data[0] ?? null : data });
  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': json([{ id: 1, name: 'AutoRepuestos Demo', slug: 'catalogohoy', country_code: 'US', plan_expired: false, plans: planRow(free) }]),
      '/rest/v1/tenant_currency_config': json([{ product_currency: 'USD', display_currency: 'USD', show_dual_currency: false, currency_symbol: '$' }]),
      '/rest/v1/order_stages': json(STAGES),
      '/rest/v1/orders': (route, req, url) => {
        const q = url.searchParams;
        const from = q.getAll('created_at').find((v) => v.startsWith('gte.'))?.slice(4);
        const to = q.getAll('created_at').find((v) => v.startsWith('lt.'))?.slice(3);
        const rows = ORDERS.filter((o) => inRange(o, from, to));
        return route.fulfill({ json: rows, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } });
      },
      '/rest/v1/rpc/order_metrics': (route, req) => route.fulfill({ json: orderMetrics(JSON.parse(req.postData() || '{}')) }),
      '/rest/v1/rpc/order_metrics_by_day_status': (route, req) => route.fulfill({ json: byDayStatus(JSON.parse(req.postData() || '{}')) }),
      '/functions/v1/posthog-analytics': json(ANALYTICS),
    },
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (name, full = false) => page.screenshot({ path: path.join(OUT, `metricas-${tag}-${name}.png`), fullPage: full });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ [${tag}] ${name}`); }
    catch (e) { results.push(`❌ [${tag}] ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`).catch(() => {}); }
  };
  const pause = (ms = 900) => page.waitForTimeout(ms);

  if (!free) {
    await page.goto('http://localhost:4200/admin/metrics');
    await step('Sidebar muestra Métricas y abre Visión general', async () => {
      await page.getByTestId('metrics-tabs').waitFor({ timeout: 30000 });
      if (!page.url().includes('/admin/metrics/overview')) throw new Error(`URL ${page.url()}`);
    });
    await step('Visión general: KPIs con variación vs período anterior', async () => {
      await page.getByTestId('kpi-visitors').getByText('151').waitFor({ timeout: 15000 });
      await page.getByTestId('kpi-visitors').getByText(/%/).first().waitFor({ timeout: 5000 });
      await page.getByTestId('kpi-orders').waitFor();
      await pause(1500); await shot('1-vision-general');
    });
    await step('Visión general: horario en que más entran los clientes', async () => {
      const h = page.getByTestId('overview-visit-hours');
      await h.scrollIntoViewIfNeeded();
      await h.getByText(/Tus clientes entran más/).waitFor({ timeout: 5000 });
      await h.locator('.apexcharts-heatmap-rect').first().waitFor({ timeout: 5000 });
      await pause(); await shot('2-vision-general-horarios');
      await page.getByTestId('overview-top-viewed').getByText('Batería 12V 60Ah').first().waitFor({ timeout: 5000 });
    });
    await step('Ventas y clientes: gráficas, mejores clientes y horario de compra', async () => {
      await page.getByTestId('metrics-tabs').getByText('Ventas y clientes').click();
      await page.getByTestId('orders-status-daily-chart').locator('.apexcharts-bar-area').first().waitFor({ state: 'attached', timeout: 15000 });
      await pause(1200); await shot('3-ventas');
      const c = page.getByTestId('metrics-top-customers');
      await c.scrollIntoViewIfNeeded();
      await c.getByText('María Pérez').waitFor({ timeout: 5000 });
      await c.getByText('Carlos Gómez').waitFor({ timeout: 5000 });
      await page.getByTestId('metrics-purchase-hours').locator('.apexcharts-heatmap-rect').first().waitFor({ timeout: 5000 });
      await pause(); await shot('4-ventas-clientes');
    });
    await step('Productos: más vendidos y más vistos', async () => {
      await page.getByTestId('metrics-tabs').getByText('Productos').click();
      await page.getByTestId('metrics-top-products-chart').locator('.apexcharts-bar-area').first().waitFor({ timeout: 15000 });
      await page.getByText('Pastillas de freno delanteras').first().waitFor();
      await pause(1200); await shot('5-productos');
      const v = page.getByTestId('metrics-top-viewed');
      await v.scrollIntoViewIfNeeded();
      await v.getByText('Batería 12V 60Ah').first().waitFor({ timeout: 5000 });
      await pause(); await shot('6-productos-vistos');
    });
    await step('Visitas: de dónde llegan (Instagram, WhatsApp, Directo…)', async () => {
      await page.getByTestId('metrics-tabs').getByText('Visitas').click();
      const s = page.getByTestId('metrics-visit-sources');
      await s.waitFor({ timeout: 15000 });
      for (const l of ['Directo', 'Instagram', 'WhatsApp']) await s.getByText(l).first().waitFor({ timeout: 5000 });
      await pause(1500); await shot('7-visitas');
    });
    await step('Órdenes → tab Métricas lleva a Métricas › Ventas', async () => {
      await page.goto('http://localhost:4200/admin/orders');
      await page.getByRole('button', { name: 'Métricas', exact: true }).last().click({ timeout: 20000 });
      await page.waitForURL(/\/admin\/metrics\/sales/, { timeout: 10000 });
    });
    await step('/admin/analytics redirige a Métricas › Visitas', async () => {
      await page.goto('http://localhost:4200/admin/analytics');
      await page.waitForURL(/\/admin\/metrics\/visits/, { timeout: 15000 });
      await page.getByTestId('metrics-visit-sources').waitFor({ timeout: 15000 });
    });
  } else {
    await page.goto('http://localhost:4200/admin/metrics/sales');
    await step('Plan gratuito: banner + mockup bloqueado, sin datos reales', async () => {
      await page.getByTestId('metrics-free-banner').waitFor({ timeout: 30000 });
      await page.getByTestId('metrics-locked').waitFor();
      if (await page.getByTestId('orders-status-daily-chart').count()) throw new Error('se ve la gráfica real');
      if (await page.getByText('María Pérez').count()) throw new Error('se ven clientes reales');
      await pause(1500); await shot('1-bloqueado');
    });
    await step('Plan gratuito: cada pestaña muestra su mockup', async () => {
      for (const tab of ['Visión general', 'Productos', 'Visitas']) {
        await page.getByTestId('metrics-tabs').getByText(tab).click();
        await page.getByTestId('metrics-locked').waitFor();
        await pause(700);
      }
      if (await page.getByTestId('metrics-visit-sources').count()) throw new Error('se ven visitas reales');
      await shot('2-bloqueado-visitas');
    });
    await step('Plan gratuito: candado abre el modal de subir de plan', async () => {
      await page.getByTestId('metrics-lock').first().click();
      const d = page.getByTestId('metrics-upgrade-dialog');
      await d.waitFor({ timeout: 5000 });
      await pause(); await shot('3-modal');
      await d.getByText('Ver planes').click();
      await page.waitForURL(/\/admin\/plans/, { timeout: 10000 });
    });
  }
  if (errors.length) results.push(`⚠️ [${tag}] errores de página: ${[...new Set(errors)].slice(0, 3).join(' | ')}`);
  const video = page.video();
  await ctx.close();
  if (video) fs.renameSync(await video.path(), path.join(OUT, `metricas-${tag}.webm`));
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  if (process.env.PLAN !== 'gratis') await run(browser, false);
  if (process.env.PLAN !== 'pago') await run(browser, true);
  await browser.close();
  console.log(results.join('\n'));
  console.log(`Evidencia en ${OUT}`);
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
