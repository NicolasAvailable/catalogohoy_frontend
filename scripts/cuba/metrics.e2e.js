// Métricas (Visión general · Ventas y clientes · Productos · Visitas) contra el
// dev server local con backend falso. Recorre el plan pago y el gratuito
// (mockup bloqueado + modal de subir de plan) y el Básico (Ventas y Visitas
// abiertas, Visión general y Productos piden Pro). Datos sintéticos con la forma de
// la tienda demo (16 órdenes en 2 meses, sus estados propios, visitas de PostHog).
//   PLAN=gratis|basico|pago node scripts/cuba/metrics.e2e.js   → solo ese plan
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
// Inventario: costo y stock. Kit de embrague y Radiador no se venden → stock parado.
const INVENTORY = [
  // NOCOST=1: tienda sin costos cargados (la ganancia muestra "—" y cómo verla).
  ...PRODUCTS.map(([id, name, price], i) => ({ id, name, price, production_cost: process.env.NOCOST ? null : [22, 4, 18, 40, 25, 80][i], stock: [12, 30, 8, 0, 5, 3][i] })),
  { id: 'p7', name: 'Kit de embrague', price: 160, production_cost: process.env.NOCOST ? null : 95, stock: 4 },
  { id: 'p8', name: 'Radiador', price: 140, production_cost: null, stock: 2 },
].map((p, i) => ({ ...p, tenant_id: 1, position: i, photos: [], is_hidden: false, is_sold_out: false, is_sized: false, sizes: [], is_variant: false, variants: [], sell_base: true, created_at: '2026-01-01T00:00:00Z', product_categories: [] }));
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

// Orden con 6 productos adicionales (líneas manuales) → 12 productos vendidos en 30 días:
// los KPIs de Productos tienen que sumar todos, no solo los 10 de la gráfica.
{
  const d = new Date(now - 3 * DAY); d.setHours(11, 40, 0, 0);
  const products = ['Tapa de radiador', 'Fusible 15A', 'Bombillo H4', 'Limpiaparabrisas', 'Refrigerante 1L', 'Tornillo de rueda']
    .map((name, i) => ({ productId: null, isCustom: true, name, price: 5 + i, quantity: 1, total: 5 + i }));
  const total = products.reduce((a, p) => a + p.total, 0);
  ORDERS.push({
    id: 12200, order_number: 104, tenant_id: 1, name: CUSTOMERS[6], phone: '+10000000006', products, status: 'completed',
    stage_id: null, total_usd: total, total_bs: total, created_at: d.toISOString(), updated_at: d.toISOString(),
    payment_method: 'Efectivo', delivery_date: d.toISOString().slice(0, 10),
  });
}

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

const PLANS = { gratis: ['Gratis', 0, true, 0], basico: ['Básico', 11.99, false, 1], avanzado: ['Avanzado', 35, false, 3] };
const planRow = (id) => { const [name, price, is_free, position] = PLANS[id]; return { id, name, description: '', price, max_products: 5000, max_catalogs: 1, max_team_members: 5, max_variants: 10, max_addons: 10, max_photos: 5, is_free, position }; };

let analyticsCalls = [];
async function run(browser, tag) {
  analyticsCalls = [];
  const free = tag === 'gratis';
  const planId = { pago: 'avanzado', gratis: 'gratis', basico: 'basico' }[tag];
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1400, height: 950 } } });
  const page = await ctx.newPage();
  const json = (data) => (route, req, url, db, single) => route.fulfill({ json: single && Array.isArray(data) ? data[0] ?? null : data });
  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': json([{ id: 1, name: 'AutoRepuestos Demo', slug: 'catalogohoy', country_code: 'US', plan_expired: false, plans: planRow(planId) }]),
      '/rest/v1/tenant_currency_config': json([{ product_currency: 'USD', display_currency: 'USD', show_dual_currency: false, currency_symbol: '$' }]),
      '/rest/v1/order_stages': json(STAGES),
      '/rest/v1/orders': (route, req, url) => {
        const q = url.searchParams;
        const from = q.getAll('created_at').find((v) => v.startsWith('gte.'))?.slice(4);
        const to = q.getAll('created_at').find((v) => v.startsWith('lt.'))?.slice(3);
        const rows = ORDERS.filter((o) => inRange(o, from, to));
        return route.fulfill({ json: rows, headers: { 'content-range': `0-${Math.max(rows.length - 1, 0)}/${rows.length}` } });
      },
      // Con algo de latencia, como en producción, para que se vea el skeleton.
      '/rest/v1/rpc/order_metrics': async (route, req) => { await new Promise((r) => setTimeout(r, 900)); return route.fulfill({ json: orderMetrics(JSON.parse(req.postData() || '{}')) }); },
      '/rest/v1/rpc/order_metrics_by_day_status': (route, req) => route.fulfill({ json: byDayStatus(JSON.parse(req.postData() || '{}')) }),
      '/functions/v1/posthog-analytics': (route, req) => {
        const { from, to } = JSON.parse(req.postData() || '{}');
        analyticsCalls.push({ from, to });
        if (!from) return route.fulfill({ json: ANALYTICS });
        // Visitas dentro del periodo pedido (y el anterior del mismo largo).
        const f = new Date(from).getTime(); const t = new Date(to).getTime();
        const days = series(PV).filter((p) => p.x >= f - DAY && p.x < t);
        const total = days.reduce((a, p) => a + p.y, 0);
        const ratio = total / PV.reduce((a, v) => a + v, 0);
        const uu = Math.round(151 * ratio);
        return route.fulfill({ json: { ...ANALYTICS, users: spark(uu, PV), pageViewsMetric: spark(total, PV), previous: { pageviews: total + 10, sessions: total, uniqueUsers: uu + 7 }, range: { from, to }, rangeDays: days } });
      },
      '/rest/v1/products': json(INVENTORY),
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

  if (tag === 'basico') {
    await page.goto('http://localhost:4200/admin/metrics/sales');
    await step('Básico: Ventas y clientes abierta con datos', async () => {
      await page.getByTestId('orders-status-daily-chart').waitFor({ state: 'attached', timeout: 30000 });
      if (await page.getByTestId('metrics-free-banner').count()) throw new Error('se ve el banner de bloqueo');
      await page.getByTestId('metrics-tabs').getByText('Pro').first().waitFor();
      await pause(1200); await shot('1-ventas-abierta');
    });
    await step('Básico: Visitas abierta con datos', async () => {
      await page.getByTestId('metrics-tabs').getByText('Visitas').click();
      await page.getByTestId('metrics-visit-sources').waitFor({ timeout: 15000 });
    });
    await step('Básico: Visión general y Productos bloqueadas (plan Pro)', async () => {
      for (const tab of ['Visión general', 'Productos']) {
        await page.getByTestId('metrics-tabs').getByText(tab).click();
        await page.getByTestId('metrics-locked').waitFor({ timeout: 10000 });
        await page.getByTestId('metrics-free-banner').getByText(/plan Pro/).waitFor();
        if (await page.getByTestId('metrics-idle-stock').count()) throw new Error('se ve stock parado');
      }
      await pause(800); await shot('2-productos-bloqueada');
      await page.getByTestId('metrics-lock').first().click();
      const d = page.getByTestId('metrics-upgrade-dialog');
      await d.getByText('Esta parte de Métricas es del plan Pro').waitFor({ timeout: 5000 });
      await pause(); await shot('3-modal-pro');
      await d.getByText('Ahora no').click();
    });
  } else if (!free) {
    await page.goto('http://localhost:4200/admin/orders');
    await step('Sidebar: Métricas colapsada; al abrirla entra a Visión general', async () => {
      const sb = page.getByTestId('sidebar-metrics');
      await sb.waitFor({ timeout: 30000 });
      if (await sb.getByText('Visión general').isVisible()) throw new Error('Métricas arrancó abierta');
      await pause(600); await shot('0a-sidebar-colapsada');
      await sb.getByText('Métricas', { exact: true }).click();
      await page.waitForURL(/\/admin\/metrics\/overview/, { timeout: 10000 });
      await page.getByTestId('metrics-skeleton').first().waitFor({ timeout: 5000 });
      await page.waitForTimeout(350); await shot('0c-skeleton-cargando');
      await sb.getByText('Visión general').waitFor({ timeout: 5000 });
      await pause(800); await shot('0b-sidebar-metricas-abierta');
    });
    await step('Sidebar: cerrar y abrir Productos entra a Listado de productos', async () => {
      const toggle = page.getByText('Productos', { exact: true }).first();
      await toggle.click(); // cierra (no navega)
      await pause(500);
      if (!page.url().includes('/admin/metrics/overview')) throw new Error(`cerrar navegó a ${page.url()}`);
      await toggle.click(); // abre → Listado de productos
      await page.waitForURL(/\/admin\/products$/, { timeout: 10000 });
    });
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
    await step('Visión general: heatmap ancho completo con Usuarios únicos / Vistas de página', async () => {
      const h = page.getByTestId('overview-visit-hours');
      const box = await h.boundingBox();
      if (!box || box.width < 1000) throw new Error(`ancho ${box && box.width}`);
      await h.getByText('Vistas de página').click();
      await h.getByText('Vistas de página').evaluate((b) => { if (!b.className.includes('bg-white')) throw new Error('toggle no activo'); });
      await pause(); await shot('2b-heatmap-vistas');
      await h.getByText('Usuarios únicos').click();
    });
    await step('Filtro de periodo: 7 días recarga órdenes y visitas', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      const before = await page.getByTestId('kpi-orders').locator('p').nth(1).innerText();
      await page.getByTestId('metrics-period').getByText('7 días').click();
      await page.waitForFunction((b) => document.querySelector('[data-testid="kpi-orders"] p:nth-of-type(2)')?.textContent?.trim() !== b, before.trim(), { timeout: 10000 });
      // Con el skeleton el KPI desaparece al instante: esperar la petición de 7 días y el contenido de vuelta.
      const lastDays = () => { const l = analyticsCalls[analyticsCalls.length - 1]; return l && l.from ? Math.round((new Date(l.to) - new Date(l.from)) / DAY) : null; };
      for (let i = 0; i < 50 && lastDays() !== 7; i++) await page.waitForTimeout(200);
      if (lastDays() !== 7) throw new Error(`visitas pidieron ${lastDays()} días`);
      await page.getByTestId('kpi-orders').waitFor({ timeout: 10000 });
      await pause(1200); await shot('2c-periodo-7-dias');
      await page.getByTestId('metrics-period').getByText('30 días').click();
      await pause(800);
    });
    await step('Ventas y clientes: gráficas, mejores clientes y horario de compra', async () => {
      await page.getByTestId('metrics-tabs').getByText('Ventas y clientes').click();
      await page.getByTestId('metrics-skeleton').first().waitFor({ timeout: 5000 });
      await page.getByTestId('orders-status-daily-chart').locator('.apexcharts-bar-area').first().waitFor({ state: 'attached', timeout: 15000 });
      const profit = page.getByTestId('metrics-sales-profit');
      await profit.getByText('Ganancia total').waitFor({ timeout: 5000 });
      if (process.env.NOCOST) await profit.getByText('Carga el costo de tus productos para verla').waitFor({ timeout: 5000 });
      else await profit.getByText(/^\$\d/).first().waitFor({ timeout: 5000 });
      await pause(1200); await shot('3-ventas');
      const c = page.getByTestId('metrics-top-customers');
      await c.scrollIntoViewIfNeeded();
      await c.getByText('María Pérez').waitFor({ timeout: 5000 });
      await c.getByText('Carlos Gómez').waitFor({ timeout: 5000 });
      const ph = page.getByTestId('metrics-purchase-hours');
      await ph.locator('.apexcharts-heatmap-rect').first().waitFor({ timeout: 5000 });
      const phBox = await ph.boundingBox();
      if (!phBox || phBox.width < 1000) throw new Error(`horario de compra no ocupa el ancho: ${phBox && phBox.width}`);
      await ph.scrollIntoViewIfNeeded();
      await pause(); await shot('4-ventas-clientes');
    });
    await step('Productos: más vendidos y más vistos', async () => {
      await page.getByTestId('metrics-tabs').getByText('Productos').click();
      await page.getByTestId('metrics-top-products-chart').locator('.apexcharts-bar-area').first().waitFor({ timeout: 15000 });
      await page.getByText('Pastillas de freno delanteras').first().waitFor();
      if (await page.getByTestId('metrics-product-kpis').getByText('Ganancia total').count()) throw new Error('Ganancia total sigue en Productos');
      // 24 unidades de catálogo + 6 adicionales; 12 productos (la gráfica solo muestra 10).
      const kpis = page.getByTestId('metrics-product-kpis');
      await kpis.getByText('12 productos distintos').waitFor({ timeout: 10000 });
      await kpis.getByText('30', { exact: true }).waitFor({ timeout: 5000 });
      await page.getByTestId('metrics-idle-kpi').getByText(/6 unidades en 2 productos/).waitFor({ timeout: 10000 });
      await pause(1200); await shot('5-productos');
      const idle = page.getByTestId('metrics-idle-stock');
      await idle.scrollIntoViewIfNeeded();
      await idle.getByText('Kit de embrague').waitFor();
      await idle.getByText('a precio de venta', { exact: true }).waitFor();
      await pause(); await shot('5b-stock-parado');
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
    await step('Teléfono: los heatmaps hacen scroll horizontal sin deformarse', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      const checkScroll = async (testid, name) => {
        const card = page.getByTestId(testid);
        await card.waitFor({ timeout: 15000 });
        await card.locator('.apexcharts-heatmap-rect').first().waitFor({ state: 'attached', timeout: 15000 });
        await card.scrollIntoViewIfNeeded(); await pause(800);
        const sc = card.getByTestId('heatmap-scroll');
        const m = await sc.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
        if (!(m.sw >= 700 && m.sw > m.cw)) throw new Error(`${testid} sin scroll horizontal ${JSON.stringify(m)}`);
        await pause(); await shot(name + '-inicio');
        await sc.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: 'smooth' }));
        await pause(1200); await shot(name + '-scroll');
      };
      await page.goto('http://localhost:4200/admin/metrics/sales');
      await checkScroll('metrics-purchase-hours', '8-movil-compras');
      await page.goto('http://localhost:4200/admin/metrics/overview');
      await checkScroll('overview-visit-hours', '8b-movil-visitas-overview');
      await page.goto('http://localhost:4200/admin/metrics/visits');
      await checkScroll('visits-active-hours', '8c-movil-visitas');
      await page.setViewportSize({ width: 1400, height: 950 });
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
  for (const tag of ['pago', 'basico', 'gratis']) if (!process.env.PLAN || process.env.PLAN === tag) await run(browser, tag);
  await browser.close();
  console.log(results.join('\n'));
  console.log(`Evidencia en ${OUT}`);
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
