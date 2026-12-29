// Web: Punto de venta (cliente al cobrar, factura por WhatsApp, historial), banner
// anual de Inicio y precios anuales. Supabase va mockeado: no toca producción.
//   WIDTH=390 (por defecto 1440) lo recorre en tamaño teléfono; PLAN=pro|basico.
//   OUT=/tmp/web-pos node scripts/cuba/web-pos.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'web-pos');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
const W = Number(process.env.WIDTH || 1440);
const H = Number(process.env.HEIGHT || 900);
let failed = 0;
const step = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };

const PLAN_ID = process.env.PLAN || 'avanzado';
const PLAN = { id: PLAN_ID, name: { basico: 'Básico', pro: 'Pro', avanzado: 'Avanzado' }[PLAN_ID], description: '', price: 34.99, max_products: 5000, max_catalogs: 5, is_free: false, position: 3 };
const PLANS = [['basico', 'Básico', 11.99], ['pro', 'Pro', 19.99], ['avanzado', 'Avanzado', 34.99]].map(([id, name, price], i) => ({ ...PLAN, id, name, price, position: i + 1, features: [], stripe_price_id: `m-${id}`, stripe_annual_price_id: `a-${id}`, annual_price: price * 6 }));
const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', country_code: 'VE', plan_id: PLAN_ID, plans: PLAN, plan_expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), plan_expired: false };
const base = { tenant_id: 1, description: '', production_cost: null, is_wholesale: false, wholesale_tiers: [], is_sized: false, sizes: [], is_variant: false, variants: [], addons: [], product_categories: [], photos: [], is_visible: true, is_sold_out: false, created_at: '2026-11-14T00:00:00Z' };
const PRODUCTS = ['Bujía platino Fiesta', 'Pastillas de freno delanteras Corolla 2009-2014', 'Aceite 20W50 semisintético', 'Filtro de aire Aveo', 'Correa de tiempo', 'Batería 700 Amp'].map((name, i) => ({ ...base, id: i + 1, name, price: 8.5 + i * 12, stock: 3 + i * 4, sku: `SKU-${i}`, position: i }));

async function steps({ page, go, shot, step, noOverflow, orders, setRate, sends, W }) {
  const tap = async (l) => { await l.click(); await page.waitForTimeout(400); };
  const cust = page.locator('.customer-modal');
  await go('/admin');
  const promo = page.getByTestId('annual-promo');
  if (PLAN_ID === 'avanzado') step('Inicio: con Avanzado no sale el banner anual', !(await promo.count()));
  else {
    step('Inicio: banner de planes anuales', await promo.isVisible());
    await shot('1-inicio'); await noOverflow('Inicio');
  }
  await go('/pos');
  step('La web sigue ofreciendo escanear', await page.locator('.scan-btn').isVisible());
  await shot('2-venta'); await noOverflow('Venta vacía');
  await tap(page.locator('.tile').first());
  for (const i of [0, 1, 2]) { if (!(await page.locator('.ps-card').count())) await tap(page.locator('.search-field')); await tap(page.locator('.ps-card').nth(i)); }
  step('Los elegidos quedan marcados con su cantidad', (await page.locator('.ps-card.selected').count()) === 3 && (await page.locator('.ps-qty').count()) === 3);
  await shot('3-buscar'); await noOverflow('Buscar');
  await tap(page.locator('.added-bar').getByText('Ir a cobrar'));
  step('Pregunta por el cliente, opcional', await cust.getByText('Continuar sin cliente').isVisible() && (await cust.locator('.cust-list .cust-row').count()) === 3);
  await shot('4-cliente'); await noOverflow('Cliente');
  await tap(cust.locator('.cust-list .cust-row').first());
  await tap(page.locator('.pay-method').first()); await shot('5-cobrar'); await noOverflow('Cobrar');
  await tap(page.locator('.modal-card .btn-blue.full')); await page.waitForTimeout(1200);
  step('Venta guardada a nombre del cliente', orders[0]?.source === 'pos' && orders[0]?.phone === '+584121112233', orders[0]?.name);
  const card = page.locator('.success-card');
  step('Venta cobrada: Imprimir recibo, WhatsApp, Cerrar y X', /Imprimir recibo[\s\S]*Enviar por WhatsApp[\s\S]*Cerrar/.test(await card.innerText()) && await page.locator('.success-x').isVisible());
  await shot('6-cobrada'); await noOverflow('Venta cobrada');
  const [recibo] = await Promise.all([page.waitForEvent('popup'), card.getByText('Imprimir recibo').click()]);
  step('Imprimir recibo sigue abriendo la impresión', !!recibo); await recibo.close().catch(() => {});
  await tap(card.getByText('Enviar por WhatsApp')); await page.getByText('Factura enviada', { exact: true }).waitFor();
  step('La factura en PDF va al número del cliente', sends.length === 1 && sends[0].to === '+584121112233' && /\.pdf/.test(sends[0].pdfUrl), sends[0]?.pdfUrl);
  await shot('7-enviada');
  await tap(page.locator('.success-x'));
  step('La X deja la venta lista para otra', !(await card.count()) && await page.locator('.tile').first().isVisible());
  setRate({ exchange_rate_type: 'custom', custom_rate: null });
  await go('/pos');
  await tap(page.locator('.tile').first()); await tap(page.locator('.ps-card').first());
  await tap(page.locator('.added-bar').getByText('Ir a cobrar')); await tap(cust.getByText('Continuar sin cliente'));
  await tap(page.locator('.pay-method').first()); await tap(page.locator('.modal-card .btn-blue.full')); await page.waitForTimeout(1000);
  step('Tasa personalizada vacía: cobra con la del BCV', orders.length === 2 && orders[1].total_bs === orders[1].total_usd * 300, `Bs ${orders[1]?.total_bs}`);
  await tap(page.locator('.success-x')); setRate({});
  await go('/pos/ventas');
  await tap(page.locator('.sale', { hasText: 'María Pérez' }).first());
  await tap(page.locator('pos-send-invoice > button')); await page.getByText('Factura enviada', { exact: true }).waitFor();
  step('Desde el historial también se envía', sends.length === 2 && sends[1].to === '+584121112233');
  await shot('8-historial'); await noOverflow('Detalle de venta');
  if (PLAN_ID === 'avanzado') return;
  await go('/admin');
  await tap(promo.getByText('Ver planes')); await page.waitForTimeout(1500);
  step('Planes abre en anual con el total del año', await page.getByTestId('annual-total').first().isVisible(), (await page.getByTestId('annual-total').first().innerText()));
  await shot('9-planes'); await noOverflow('Planes');
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let session = null;
  const orders = [];
  let rate = {}; // cambios sobre tenant_currency_config
  const sends = []; // facturas "enviadas" (mock: nunca sale un WhatsApp real)
  await setupMock(page, { routes: {
    '/rest/v1/users_tenants': (r, q, u, d, single) => { const v = { tenant_id: 1, is_default: true, role: 'owner', tenants: tenant }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/rpc/get_my_profile_with_tenants': (r) => r.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...tenant, role: 'owner', is_default: true }] } }),
    '/rest/v1/exchange_rates': (r, q, u, d, single) => { const v = { id: 1, bcv_usd: 300, bcv_eur: 340 }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/tenant_currency_config': (r, q, u, d, single) => { const v = { product_currency: 'VES', display_currency: 'USD', show_dual_currency: true, currency_symbol: 'Bs', exchange_rate_type: 'bcv_usd', custom_rate: null, ...rate }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/plans': (r) => r.fulfill({ json: PLANS }),
    '/rest/v1/tenants': (r, q, u, d, single) => r.fulfill({ json: single ? tenant : [tenant] }),
    '/rest/v1/products': (r) => r.fulfill({ json: PRODUCTS, headers: { 'content-range': `0-5/6`, 'access-control-expose-headers': 'content-range' } }),
    '/rest/v1/tenant_ecommerce_config': (r, q, u, d, single) => { const v = { id: 1, tenant_id: 1, name: 'Tienda Demo', currency: 'USD', currency_symbol: '$', payment_methods: [{ id: 'a', name: 'Efectivo', enabled: true, isEnabled: true }, { id: 'b', name: 'Pago móvil', enabled: true, isEnabled: true }, { id: 'c', name: 'Zelle', enabled: true, isEnabled: true }] }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/pos_cash_sessions': (r, q, u, d, single) => {
      if (q.method() === 'POST') session = { id: 7, tenant_id: 1, status: 'open', opened_at: new Date().toISOString(), opening_float: 20, ...JSON.parse(q.postData()) };
      return r.fulfill({ json: single ? session : session ? [session] : [] });
    },
    '/rest/v1/orders': (r, q, u, d, single) => {
      if (q.method() === 'POST') { const o = { id: 100 + orders.length, created_at: new Date().toISOString(), status: 'completed', ...JSON.parse(q.postData()) }; orders.push(o); return r.fulfill({ status: 201, json: single ? o : [o] }); }
      if (q.method() === 'PATCH') { const o = orders.find((x) => q.url().includes(`id=eq.${x.id}&`)); Object.assign(o, JSON.parse(q.postData())); return r.fulfill({ json: single ? o : [{ id: o.id }] }); }
      return r.fulfill({ json: single ? orders[0] ?? null : orders, headers: { 'content-range': `0-0/${orders.length}` } });
    },
    '/rest/v1/rpc/get_customers_by_tenant': (r) => r.fulfill({ json: [['María Pérez', '+584121112233', 'V-12345678', 'Av. Bolívar'], ['José Gregorio Rodríguez de la Santísima Trinidad', '+584145556677', null, null], ['Taller El Pistón', '+582125550000', 'J-30111222', null]].map(([name, phone, document, address], i) => ({ id: i + 1, name, phone, document, address, tags: [], total_orders: 2, total_spent_usd: 40, total_spent_bs: 0, avg_order_usd: 20 })) }),
    '/rest/v1/rpc/get_customer_accounts_by_tenant': (r) => r.fulfill({ json: [] }),
    '/functions/v1/send-order-action': (r, q) => {
      const b = JSON.parse(q.postData());
      sends.push({ ...b, to: orders.find((o) => o.id === b.orderId)?.phone });
      return r.fulfill({ json: { success: true, messageId: 'mock' } });
    },
  } });

  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const noOverflow = async (n) => {
    const o = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      return [...document.querySelectorAll('button,a,input,h1,h2,h3,p,span,select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && (r.right > w + 1 || r.left < -1) && !e.closest('aside.fixed, .action-tiles, .cfg-nav'); }).slice(0, 4).map((e) => (e.className + ':' + e.textContent.trim().slice(0, 30)));
    });
    step(`${n}: nada se sale del ancho`, !o.length, o.join(' | '));
  };
  const go = async (u) => { await page.goto(BASE + u, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500); };
  try {
    if (PLAN_ID === 'basico') {
      await go('/admin/pos');
      step('Básico: avisa que hace falta Pro o Avanzado', await page.getByText('Necesitas el plan Pro o Avanzado').isVisible() && await page.getByRole('button', { name: 'Ir a Punto de Venta' }).isDisabled());
      await shot('basico'); await noOverflow('Aviso de plan');
      await go('/pos');
      step('Básico: no entra al Punto de venta', new URL(page.url()).pathname !== '/pos', page.url());
    } else await steps({ page, go, shot, step, noOverflow, orders, setRate: (v) => (rate = v), sends, W });
  } catch (e) { step('Recorrido completo', false, e.message.split('\n').slice(0, 4).join(' ')); await shot('error'); }
  step('Sin errores de JavaScript', !errors.length, [...new Set(errors)].slice(0, 3).join(' | '));
  await ctx.close(); await browser.close();
  process.exit(failed ? 1 : 0);
})();
