// Datos de la cuenta demo (AutoRepuestos Rodriguez, tenant 1997) para grabar los
// clips de los modales de bienvenida y probarlos. Productos y categorías salen
// de prod en solo lectura (Supabase MCP); clientes y órdenes son inventados
// (nombres y teléfonos ficticios) para no mostrar datos de nadie.
const { setupMock } = require('../cuba/mock');

const CDN = 'https://cdn.catalogohoy.com/multimedia/';
const P = (id, name, sku, price, stock, photo, cat = 4304) => ({
  id, name, sku, price, stock, photos: [CDN + photo], description: '', price_promotional: null,
  auth_user_id: 'u', production_cost: null, position: id, is_wholesale: false, wholesale_tiers: [],
  is_sold_out: false, is_hidden: false, is_sized: false, sizes: [], is_variant: false, variants: [],
  addons: [], sell_base: true, tenant_id: 1, created_at: '2026-05-17T00:00:00Z',
  product_categories: [{ categories: { id: cat, name: 'BUJÍAS Y CABLES DE BUJÍAS', position: 4, tenant_id: 1 } }],
});
const PRODUCTS = [
  P(17840, 'BUJIA PLATINO FIESTA 1.6L / EXPLORER 3.5L / SUPER DUTY 6.2L', 'SP-411 / AYFS22FM', 10, 216, '1778089156781_1_SP-411.jpeg'),
  P(17824, 'BUJIA PLATINO 5.4L 3v 2006-08 / EXPLORER Eddie Bauer 4.6L 3v', 'SP-515 / PZH14F', 150, 19, '1778990480656_1_Bujia_SP-515.jpeg'),
  P(17683, 'BUJIA PLATINO FORD F150/F350/EXPLORER 4.6L(2V) y 5.4L(2v)', 'SP-500 / AGSF22FM', 4.5, 88, '1778089069163_1_SP-500_CATALOGO.jpeg'),
  P(17825, 'BUJIA NUCLEO DE COBRE FORD FIESTA', 'AYFS22C', 4.5, 158, '1779050713761_1_AYFS22C.jpeg'),
  P(17789, 'BUJIA MOTOR 250/ 262/ 302/ 305/ 350 F150/ BRONCO V8 92-97', 'SP-450 / ASF42C', 5, 22, '1779037626259_1_SP-450.jpeg'),
  P(17684, 'BUJIA MOTORES 232 / 302 / 351 / BRONCO FULL INJECTION 1992-97', 'SP-409 / AWSF44C', 4.5, 460, '1779031003898_1_SP-409.jpeg'),
  P(17685, 'BUJIA MOTOR 200 / 250 / 300 / 318 F150/BRONCO 1987-97 (F14)', 'SP-420 / BSF42C', 4.5, 498, '1779032981325_1_SP-420.jpeg'),
  P(17769, 'BUJIA TEMP. COMBUSTION FRÍA: AVEO / OPTRA / JIMNY / GRAND VITARA', 'MMFR1LS', 3.5, 47, '1779063168831_1_Bujia_MFR1LS.jpeg'),
  P(17688, 'BUJIA C1500/ BLAZER 4.3(262)/ MOTORES 305/350 (BL15)', 'CR43TS / 19157996', 3, 282, '1778530971761_1_Bujia_CR43TS.jpeg'),
  P(17826, 'CABLES BUJIAS F150 4.2L 2000-05 (6 Cables)', 'WR-6110', 150, 4, '1778253463838_1_F150_Cables_Bujias_WR-6110.jpeg'),
  P(17690, 'CABLES BUJIAS FOCUS 2.0 ZETEC/ ESCAPE 2.0 ZETEC', 'WR-5974', 50, 1, '1778681071828_1_Focus_Cables_Bujias.jpeg'),
  P(17692, 'PROTECTOR BOBINA (CHUPON CURVO) F150 / EXPLORER / F350', 'WR-6128', 10, 24, '1779157394591_1_F150_Chupon_Protector_Bobina_F7TZ-12A402-AA.jpeg'),
  P(17693, 'CABLES BUJIAS OPTRA 1.8L Apexx-PACKARD', 'HY39273G1J', 20, 3, '1778367401596_1_Optra_Cables_Bujias_Apexx.jpeg'),
];
const C = (id, name, position, extra = {}) => ({ id, name, position, tenant_id: 1, is_visible: true, is_view_all: false, description: null, created_at: '2026-05-01T00:00:00Z', updated_at: '2026-05-01T00:00:00Z', ...extra });
const CATEGORIES = [
  C(4305, 'Ver todos', 0, { is_view_all: true }), C(4295, 'BASES ó SOPORTES', 1), C(4309, 'BOBINAS', 2), C(4306, 'BUJIAS', 3),
  C(4304, 'BUJÍAS Y CABLES DE BUJÍAS', 4), C(4297, 'CARROCERÍAS', 5), C(4293, 'CARROCERIAS E ILUMINACIÓN', 6), C(4314, 'CORREAS', 7),
];
const STAGES = [
  ['e0fd5a6f-e0a5-4fdc-98c9-0b1b1f8e5eb0', '#fb923c', 'Pendiente', 'pending', 'pending'],
  ['560d23ea-ed4a-4132-ac7f-245bc69634da', '#ec4899', 'Empacado', 'credit', null],
  ['e147cea1-ff4e-4d40-acd2-f60565a0ef12', '#8b5cf6', 'Despachado', 'credit', null],
  ['c5c7fe8c-3534-4bd8-9be4-a93449efaeaa', '#22c55e', 'Completada', 'completed', 'completed'],
  ['1ae5dbe7-1255-4624-b717-3573d9a892c4', '#3b82f6', 'A crédito', 'credit', 'credit'],
  ['39e1c600-4d5e-4683-98dc-c0dcb3ae2211', '#ef4444', 'Cancelada', 'cancelled', 'cancelled'],
].map(([id, color, label, base_status, system_status], position) => ({ id, tenant_id: 1, color, label, base_status, system_status, position, is_hidden: false, created_at: '2026-12-02T00:00:00Z' }));

const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const line = (p, quantity) => ({ productId: p.id, name: p.name, price: p.price, quantity, total: p.price * quantity, photo: p.photos[0], isCustom: false });
const O = (id, n, name, phone, status, h, items, pay = 'Pago Móvil') => {
  const total = items.reduce((a, l) => a + l.total, 0);
  return { id, order_number: n, tenant_id: 1, name, phone, status, stage_id: STAGES.find((s) => s.system_status === status)?.id ?? null, created_at: ago(h), updated_at: ago(h), delivery_date: ago(h).slice(0, 10), total_usd: total, total_bs: total * 300, comments: '', payment_method: pay, products: items, stock_applied: items.map((l) => ({ productId: l.productId, quantity: l.quantity })), source: 'catalog', internal_notes: [], payments: [] };
};
const ORDERS = [
  O(9101, 131, 'María González', '584121112233', 'pending', 0.3, [line(PRODUCTS[0], 4), line(PRODUCTS[11], 1)]),
  O(9102, 130, 'José Pérez', '584142223344', 'pending', 2, [line(PRODUCTS[9], 1)], 'Zelle'),
  O(9103, 129, 'Carla Rodríguez', '584243334455', 'credit', 6, [line(PRODUCTS[3], 8)]),
  O(9104, 128, 'Luis Fernández', '584164445566', 'completed', 26, [line(PRODUCTS[1], 1), line(PRODUCTS[5], 6)], 'Efectivo'),
  O(9105, 127, 'Ana Martínez', '584125556677', 'completed', 30, [line(PRODUCTS[12], 1)]),
  O(9106, 126, 'Pedro Castillo', '584146667788', 'completed', 50, [line(PRODUCTS[2], 8)], 'Zelle'),
];
const CUSTOMERS = ORDERS.map((o, i) => ({
  id: 500 + i, phone: o.phone, name: o.name, nickname: null, email: null, birthday: null, address: 'Caracas', notes: null,
  referral_code: null, document: null, tags: i === 0 ? [{ id: 1, name: 'Mayorista', color: '#3b82f6' }] : i === 3 ? [{ id: 2, name: 'Frecuente', color: '#22c55e' }] : [],
  total_orders: i === 0 ? 3 : 1, total_spent_usd: o.total_usd * (i === 0 ? 3 : 1), total_spent_bs: o.total_bs, avg_order_usd: o.total_usd,
  first_order_at: ago(24 * 40), last_order_at: o.created_at,
}));
const TAGS = [{ id: 1, name: 'Mayorista', color: '#3b82f6' }, { id: 2, name: 'Frecuente', color: '#22c55e' }];

// Vendedores, comisiones, bitácora, reportes, analíticas y referidos (inventados).
const SELLERS = [
  { id: 's1', tenant_id: 1, name: 'Juan Rivas', slug: 'juan', whatsapp: '584121230000', email: null, commission_pct: 10, is_active: true, created_at: '2026-11-02T00:00:00Z' },
  { id: 's2', tenant_id: 1, name: 'Daniela Mora', slug: 'daniela', whatsapp: '584141230000', email: null, commission_pct: 8, is_active: true, created_at: '2026-11-10T00:00:00Z' },
];
const COMMISSIONS = [
  { seller_id: 's1', name: 'Juan Rivas', slug: 'juan', whatsapp: '584121230000', commission_pct: 10, is_active: true, completed_orders: 14, sales: 1240, commission: 124, commission_paid: 60, commission_pending: 64, open_orders: 2, open_sales: 180 },
  { seller_id: 's2', name: 'Daniela Mora', slug: 'daniela', whatsapp: '584141230000', commission_pct: 8, is_active: true, completed_orders: 9, sales: 860, commission: 68.8, commission_paid: 0, commission_pending: 68.8, open_orders: 1, open_sales: 45 },
];
const AUDIT = [
  [1, 'product', '17840', 'BUJIA PLATINO FIESTA 1.6L', 'updated', [{ field: 'price', from: 10, to: 11 }], null, null, 'equipo', 'daniela@ejemplo.com', 0.5],
  [2, 'product', '17826', 'CABLES BUJIAS F150 4.2L', 'updated', [], 6, 4, 'cliente', null, 2],
  [3, 'order', '9104', 'Orden #128', 'updated', [{ field: 'status', from: 'pending', to: 'completed' }], null, null, 'equipo', 'juan@ejemplo.com', 26],
  [4, 'product', '17693', 'CABLES BUJIAS OPTRA 1.8L', 'created', [], null, null, 'equipo', 'demo@catalogohoy.com', 30],
].map(([id, entity_type, entity_id, entity_name, event, changes, stock_before, stock_after, actor_kind, actor_email, h]) => ({ id, entity_type, entity_id, entity_name, event, changes, stock_before, stock_after, actor_kind, actor_email, source: null, order_id: entity_type === 'order' ? Number(entity_id) : null, reason: null, created_at: new Date(Date.now() - h * 3600e3).toISOString(), total_count: 4 }));
const EXPENSES = [
  ['Distribuidora Motorcraft', 'mercancia', 640, 'paid', 2], ['Repuestos del Centro', 'mercancia', 315.5, 'pending', 5],
  ['Alquiler del local', 'alquiler', 400, 'paid', 1], ['Corpoelec', 'servicios', 38.2, 'pending', 8], ['MRW envíos', 'envios', 54, 'paid', 11],
].map(([supplier, category, amount, status, day], i) => {
  const ym = new Date().toISOString().slice(0, 7);
  return { id: `seed-${i}`, created_at: new Date().toISOString(), supplier, invoice_number: `F-00${120 + i}`, category, description: null, amount, currency: 'USD', issue_date: `${ym}-${String(day).padStart(2, '0')}`, due_date: null, status, paid_at: null, attachments: [], notes: null };
});
function analytics() {
  const day = 86400e3, now = Date.now();
  const wave = (n, base, amp, step) => Array.from({ length: n }, (_, i) => ({ x: now - (n - 1 - i) * step, y: Math.round(base + amp * Math.sin(i / 2.3) + ((i * 37) % 11)) }));
  const spark = (amount) => ({ amount, labels: Array.from({ length: 12 }, (_, i) => String(i)), series: [{ name: 'v', data: Array.from({ length: 12 }, (_, i) => Math.round(amount / 12 + 6 * Math.sin(i))) }] });
  const hours = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (h < 8 ? 0 : Math.round(18 * Math.exp(-((h - (d === 6 ? 16 : 20)) ** 2) / 18) + (h > 11 && h < 14 ? 6 : 0)))));
  return {
    pageViews: { series: { today: [{ name: 'Vistas', data: wave(24, 18, 10, 3600e3) }], 'one-month': [{ name: 'Vistas', data: wave(30, 140, 50, day) }], 'one-year': [{ name: 'Vistas', data: wave(12, 3400, 900, 30 * day) }] } },
    sessions: spark(1180), pageViewsMetric: spark(4210), users: spark(860),
    activeHours: { byPageViews: hours, byUniqueUsers: hours.map((r) => r.map((v) => Math.round(v * 0.6))) },
    browser: { uniqueVisitors: 860, series: [610, 180, 70], labels: ['Chrome', 'Safari', 'Instagram'] },
    os: { uniqueVisitors: 860, series: [520, 300, 40], labels: ['Android', 'iOS', 'Windows'] },
    device: { uniqueVisitors: 860, series: [760, 100], labels: ['Teléfono', 'Computadora'] },
    language: { uniqueVisitors: 860, series: [830, 30], labels: ['Español', 'Inglés'] },
  };
}

const PLANS = [{ id: 'pro', name: 'Pro', description: '', price: 19.99, max_products: 500, max_catalogs: 1, max_team_members: 3, max_variants: 50, max_addons: 20, max_photos: 10, is_free: false, position: 2 }];
const TENANT = { id: 1, name: 'AutoRepuestos Rodriguez', slug: 'catalogohoy', country_code: 'VE', plan: 'pro', plan_id: 'pro', plans: PLANS[0], plan_expires_at: new Date(Date.now() + 200 * 86400e3).toISOString(), plan_expired: false };
const BASE_TENANT = { ...TENANT };

const list = (rows) => (route, req, url, _db, single) => {
  const id = url.searchParams.get('id')?.replace('eq.', '');
  const r = id ? rows.filter((x) => String(x.id) === id) : rows;
  if (req.method() === 'PATCH') { const b = JSON.parse(req.postData() || '{}'); r.forEach((x) => Object.assign(x, b)); return route.fulfill({ json: single ? r[0] ?? null : r }); }
  if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.fulfill({ json: single ? r[0] ?? null : r });
  return route.fulfill({ status: 200, headers: { 'content-range': `0-${Math.max(r.length - 1, 0)}/${r.length}`, 'access-control-expose-headers': 'content-range' }, json: single ? r[0] ?? null : r });
};

/**
 * Backend falso con los datos de la demo. `seen`: qué responde
 * `has_seen_announcement` (true = no mostrar los modales, para grabar clips).
 * Devuelve `marked`: claves que la app marcó como vistas.
 */
const WA_BOT = (body) => {
  const now = Date.now();
  const at = (m) => new Date(now - m * 60e3).toISOString();
  if (body.action === 'status') return { botPhone: '584120000000', links: [{ id: 1, phone: '584121112233', created_at: at(60 * 24 * 5), last_used_at: at(4) }], maxLinks: 3 };
  if (body.action === 'create_code') return { code: '482913', botPhone: '584120000000', waLink: 'https://wa.me/584120000000?text=482913', expiresInMinutes: 10 };
  if (body.action === 'activity') return {
    hasMore: false,
    stats: { messagesToday: 6, creditsToday: 4, messages30d: 112, credits30d: 61, balance: 289, monthlyAllowance: 350, creditCost: 1 },
    messages: [
      { id: 6, phone: '584121112233', role: 'assistant', body: 'Listo, la BUJIA PLATINO FIESTA ahora cuesta $11. La cambié en tu catálogo.', media: [], actions: [{ tool: 'update_product', label: 'Ver producto', url: '/admin/products/edit/17840' }], credits: 1, created_at: at(4) },
      { id: 5, phone: '584121112233', role: 'user', body: 'Súbele el precio a 11', media: [], actions: [], credits: 0, created_at: at(5) },
      { id: 4, phone: '584121112233', role: 'assistant', body: 'Te quedan 216 de la BUJIA PLATINO FIESTA 1.6L (SP-411), a $10 cada una.', media: [], actions: [{ tool: 'get_product', label: 'Ver en el catálogo', url: '/admin/products' }], credits: 1, created_at: at(6) },
      { id: 3, phone: '584121112233', role: 'user', body: '¿Cuántas bujías SP-411 me quedan?', media: [], actions: [], credits: 0, created_at: at(7) },
    ].reverse(),
  };
  return null;
};

async function setupDemo(page, { seen = false, routes = {}, plan } = {}) {
  // `plan`: otro plan para esta página (p. ej. 'avanzado' para Chat y Punto de venta).
  Object.assign(TENANT, BASE_TENANT, plan ? { plan, plan_id: plan, plans: { ...PLANS[0], id: plan, name: plan[0].toUpperCase() + plan.slice(1) } } : {});
  const marked = [];
  const seenKeys = new Set();
  const res = await setupMock(page, {
    routes: {
      '/rest/v1/users_tenants': (route, req, url, db, single) => { const r = { tenant_id: 1, is_default: true, role: 'owner', tenants: TENANT }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/rpc/get_my_profile_with_tenants': (route) => route.fulfill({ json: { user: { id: 6475, name: 'Nicolás', email: 'demo@catalogohoy.com' }, tenants: [{ ...TENANT, role: 'owner', is_default: true }] } }),
      '/rest/v1/rpc/get_my_tenant': (route) => route.fulfill({ json: TENANT }),
      '/rest/v1/plans': (route) => route.fulfill({ json: PLANS }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? TENANT : [TENANT] }),
      '/rest/v1/products': list(PRODUCTS),
      '/rest/v1/categories': list(CATEGORIES),
      '/rest/v1/orders': list(ORDERS),
      '/rest/v1/order_stages': list(STAGES),
      '/rest/v1/customer_tags': list(TAGS),
      '/rest/v1/rpc/get_customers_by_tenant': (route) => route.fulfill({ json: CUSTOMERS }),
      '/rest/v1/bcv_rates': (route, req, url, db, single) => { const r = { usd: 298.14, eur: 347.62, fetched_at: ago(3) }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/exchange_rates': (route, req, url, db, single) => { const r = { id: 1, tenant_id: 1, bcv_usd: 298.14, bcv_eur: 347.62, custom_rate: null, rate_type: 'bcv_usd', updated_at: ago(3) }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/rpc/has_seen_announcement': (route, req) => { const k = JSON.parse(req.postData() || '{}').p_key; return route.fulfill({ json: seen || seenKeys.has(k) }); },
      '/rest/v1/rpc/mark_announcement_seen': (route, req) => { const k = JSON.parse(req.postData() || '{}').p_key; marked.push(k); seenKeys.add(k); return route.fulfill({ status: 204, body: '' }); },
      '/rest/v1/sellers': list(SELLERS),
      '/rest/v1/rpc/get_seller_commissions': (route) => route.fulfill({ json: COMMISSIONS }),
      '/rest/v1/teams': (route, req, url, db, single) => { const r = { id: 1, tenant_id: 1, created_at: '2026-06-01T00:00:00Z' }; return route.fulfill({ json: single ? r : [r] }); },
      '/rest/v1/rpc/get_tenant_audit_log': (route) => route.fulfill({ json: AUDIT }),
      '/rest/v1/rpc/get_tenant_audit_actors': (route) => route.fulfill({ json: [{ actor_email: 'daniela@ejemplo.com' }, { actor_email: 'juan@ejemplo.com' }] }),
      '/rest/v1/rpc/count_reports_this_month': (route) => route.fulfill({ json: 0 }),
      '/rest/v1/reports': (route, req, url, db, single) => {
        db.reports = db.reports || [
          { id: 41, tenant_id: 1, public_token: 'demo-noviembre', title: 'Resumen de noviembre', period_start: '2026-11-01T04:00:00Z', period_end: '2026-12-01T03:59:59Z', metrics_config: {}, snapshot: {}, template_id: null, created_at: ago(24 * 17), deleted_at: null },
          { id: 40, tenant_id: 1, public_token: 'demo-bujias', title: 'Ventas por producto', period_start: '2026-11-18T04:00:00Z', period_end: '2026-12-18T03:59:59Z', metrics_config: {}, snapshot: {}, template_id: null, created_at: ago(24 * 2), deleted_at: null },
        ];
        if (req.method() === 'POST') { const row = { id: 70 + db.reports.length, public_token: 'demo-token', created_at: new Date().toISOString(), deleted_at: null, ...JSON.parse(req.postData() || '{}') }; db.reports.unshift(row); return route.fulfill({ json: single ? row : [row] }); }
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const r = id ? db.reports.filter((x) => String(x.id) === id) : db.reports;
        return route.fulfill({ json: single ? r[0] ?? null : r });
      },
      '/functions/v1/wa-store-bot': (route, req) => route.fulfill({ json: WA_BOT(JSON.parse(req.postData() || '{}')) }),
      '/functions/v1/posthog-analytics': (route) => route.fulfill({ json: analytics() }),
      '/rest/v1/rpc/get_or_create_referral_code': (route) => route.fulfill({ json: 'AUTOREP15' }),
      '/rest/v1/rpc/get_referral_wallet': (route) => route.fulfill({ json: { earned_usd: 41.85, available_usd: 26.85, on_hold_usd: 15, next_release_at: new Date(Date.now() + 9 * 86400e3).toISOString(), requested_usd: 0, withdrawn_usd: 0, commission_pct: 15, payout_min_usd: 10, referred_discount_pct: 20, commission_hold_days: 30, next_payout_date: null } }),
      '/rest/v1/referrals': (route) => route.fulfill({ json: [{ id: 1, status: 'qualified', signup_at: ago(24 * 50), referrer_credit_usd: null }, { id: 2, status: 'qualified', signup_at: ago(24 * 20), referrer_credit_usd: null }, { id: 3, status: 'pending', signup_at: ago(24 * 3), referrer_credit_usd: null }] }),
      '/rest/v1/referral_commissions': (route) => route.fulfill({ json: [{ referral_id: 1, commission_usd: 5.25, available_at: ago(24 * 20) }, { referral_id: 1, commission_usd: 5.25, available_at: ago(24 * 1) }, { referral_id: 2, commission_usd: 16.35, available_at: ago(24 * 2) }, { referral_id: 2, commission_usd: 15, available_at: new Date(Date.now() + 9 * 86400e3).toISOString() }] }),
      ...routes,
    },
  });
  res.db.tenant_expenses.push(...EXPENSES.map((e) => ({ ...e })));
  return { ...res, marked };
}

module.exports = { setupDemo, PRODUCTS, CATEGORIES, ORDERS, CUSTOMERS, TENANT };
