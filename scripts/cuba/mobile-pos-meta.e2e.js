// App móvil: menú "Más", Punto de venta e "Instagram y Facebook" en tamaño teléfono.
// Simula el puente nativo de Capacitor (isNativeApp() = true) y las zonas seguras del
// iPhone; Supabase va mockeado, así que no toca producción.
//   PLAN=pro (por defecto avanzado) hace el mismo recorrido con ese plan.
//   OUT=/tmp/cuba-mobile node scripts/cuba/mobile-pos-meta.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-mobile');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:4200';
const W = Number(process.env.WIDTH || 390);
const H = Number(process.env.HEIGHT || 844);
let failed = 0;
const step = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`); };

const PLAN_ID = process.env.PLAN || 'avanzado';
const PLAN = { id: PLAN_ID, name: { basico: 'Básico', pro: 'Pro', avanzado: 'Avanzado' }[PLAN_ID], description: '', price: 34.99, max_products: 5000, max_catalogs: 5, is_free: false, position: 3 };
const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', country_code: 'VE', plan_id: PLAN_ID, plans: PLAN, plan_expires_at: new Date(Date.now() + 30 * 864e5).toISOString(), plan_expired: false };
const base = { tenant_id: 1, description: '', production_cost: null, is_wholesale: false, wholesale_tiers: [], is_sized: false, sizes: [], is_variant: false, variants: [], addons: [], product_categories: [], photos: [], is_visible: true, is_sold_out: false, created_at: '2026-11-14T00:00:00Z' };
const PRODUCTS = ['Bujía platino Fiesta', 'Pastillas de freno delanteras Corolla 2009-2014', 'Aceite 20W50 semisintético', 'Filtro de aire Aveo', 'Correa de tiempo', 'Batería 700 Amp'].map((name, i) => ({ ...base, id: i + 1, name, price: 8.5 + i * 12, stock: 3 + i * 4, sku: `SKU-${i}`, position: i }));

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Puente nativo falso: registra las llamadas a los plugins.
  await page.addInitScript(() => {
    window.__native = JSON.parse(sessionStorage.getItem('__native') || '[]');
    window.webkit = { messageHandlers: { bridge: { postMessage: () => {} } } };
    const save = (pluginId, methodName, options) => {
      window.__native.push({ pluginId, methodName, options });
      sessionStorage.setItem('__native', JSON.stringify(window.__native));
    };
    window.Capacitor = {
      PluginHeaders: [{ name: 'Browser', methods: [{ name: 'open', rtype: 'promise' }, { name: 'close', rtype: 'promise' }, { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] }, { name: 'CapacitorBarcodeScanner', methods: [{ name: 'scanBarcode', rtype: 'promise' }] }],
      nativePromise: async (p, m, o) => {
        save(p, m, o);
        // Lector del iPhone: window.__scan = código leído, o el código de error del plugin.
        if (p === 'CapacitorBarcodeScanner') {
          if (/^OS-PLUG/.test(window.__scan)) throw { code: window.__scan, message: 'scan' };
          return { ScanResult: window.__scan, format: 9 };
        }
        return {};
      },
      nativeCallback: (p, m, o, cb) => { save(p, m, o); (window.__cb ??= {})[o?.eventName] = cb; return '1'; },
    };
    localStorage.setItem('slug', 'catalogohoy');
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = ':root,:root.native-app{--safe-area-top:59px !important;--safe-area-bottom:34px !important}';
      document.documentElement.appendChild(s);
    });
  });
  let session = null;
  const orders = [];
  let meta = { connected: false };
  let metaStart = null;
  let rate = {}; // cambios sobre tenant_currency_config
  let orderFail = false;
  const sends = []; // facturas "enviadas" (mock: nunca sale un WhatsApp real)
  let sendFail = null;
  await setupMock(page, { routes: {
    '/rest/v1/users_tenants': (r, q, u, d, single) => { const v = { tenant_id: 1, is_default: true, role: 'owner', tenants: tenant }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/rpc/get_my_profile_with_tenants': (r) => r.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...tenant, role: 'owner', is_default: true }] } }),
    '/rest/v1/exchange_rates': (r, q, u, d, single) => { const v = { id: 1, bcv_usd: 300, bcv_eur: 340 }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/tenant_currency_config': (r, q, u, d, single) => { const v = { product_currency: 'VES', display_currency: 'USD', show_dual_currency: true, currency_symbol: 'Bs', exchange_rate_type: 'bcv_usd', custom_rate: null, ...rate }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/plans': (r) => r.fulfill({ json: [PLAN] }),
    '/rest/v1/tenants': (r, q, u, d, single) => r.fulfill({ json: single ? tenant : [tenant] }),
    '/rest/v1/products': (r) => r.fulfill({ json: PRODUCTS, headers: { 'content-range': `0-5/6`, 'access-control-expose-headers': 'content-range' } }),
    '/rest/v1/tenant_ecommerce_config': (r, q, u, d, single) => { const v = { id: 1, tenant_id: 1, name: 'Tienda Demo', currency: 'USD', currency_symbol: '$', payment_methods: [{ id: 'a', name: 'Efectivo', enabled: true, isEnabled: true }, { id: 'b', name: 'Pago móvil', enabled: true, isEnabled: true }, { id: 'c', name: 'Zelle', enabled: true, isEnabled: true }] }; return r.fulfill({ json: single ? v : [v] }); },
    '/rest/v1/pos_cash_sessions': (r, q, u, d, single) => {
      if (q.method() === 'POST') session = { id: 7, tenant_id: 1, status: 'open', opened_at: new Date().toISOString(), opening_float: 20, ...JSON.parse(q.postData()) };
      return r.fulfill({ json: single ? session : session ? [session] : [] });
    },
    '/rest/v1/orders': (r, q, u, d, single) => {
      if (q.method() === 'POST' && orderFail) return r.fulfill({ status: 400, json: { message: 'Falla de prueba del servidor' } });
      if (q.method() === 'POST') { const o = { id: 100 + orders.length, created_at: new Date().toISOString(), status: 'completed', ...JSON.parse(q.postData()) }; orders.push(o); return r.fulfill({ status: 201, json: single ? o : [o] }); }
      if (q.method() === 'PATCH') { const o = orders.find((x) => q.url().includes(`id=eq.${x.id}&`)); Object.assign(o, JSON.parse(q.postData())); return r.fulfill({ json: single ? o : [{ id: o.id }] }); }
      return r.fulfill({ json: single ? orders[0] ?? null : orders, headers: { 'content-range': `0-0/${orders.length}` } });
    },
    '/rest/v1/rpc/get_customers_by_tenant': (r) => r.fulfill({ json: [['María Pérez', '+584121112233', 'V-12345678', 'Av. Bolívar'], ['José Gregorio Rodríguez de la Santísima Trinidad', '+584145556677', null, null], ['Taller El Pistón', '+582125550000', 'J-30111222', null]].map(([name, phone, document, address], i) => ({ id: i + 1, name, phone, document, address, tags: [], total_orders: 2, total_spent_usd: 40, total_spent_bs: 0, avg_order_usd: 20 })) }),
    '/rest/v1/rpc/get_customer_accounts_by_tenant': (r) => r.fulfill({ json: [] }),
    '/rest/v1/rpc/get_meta_connection_status': (r) => r.fulfill({ json: meta }),
    '/functions/v1/send-order-action': (r, q) => {
      const b = JSON.parse(q.postData());
      if (sendFail) return r.fulfill({ status: 502, json: { success: false, error: sendFail } });
      sends.push({ ...b, to: orders.find((o) => o.id === b.orderId)?.phone });
      return r.fulfill({ json: { success: true, messageId: 'mock' } });
    },
    '/functions/v1/meta-oauth': (r, q) => { metaStart = JSON.parse(q.postData()); return r.fulfill({ json: { success: true, url: 'https://www.facebook.com/v23.0/dialog/oauth?x=1' } }); },
    '/functions/v1/meta-catalog': (r) => r.fulfill({ json: { success: true, provisioned: true, catalogId: '99', productCount: 6, lastSync: { endTime: new Date().toISOString(), errorCount: 0 }, pixelId: '1234567890', capiOk: true } }),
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
    } else await require('./mobile-pos-meta.steps')({ page, go, shot, step, noOverflow, orders, setMeta: (m) => (meta = m), setRate: (v) => (rate = v), setOrderFail: (v) => (orderFail = v), getMetaStart: () => metaStart, sends, setSendFail: (v) => (sendFail = v), H });
  } catch (e) { step('Recorrido completo', false, e.message.split('\n').slice(0, 4).join(' ')); await shot('error'); }
  step('Sin errores de JavaScript', !errors.length, [...new Set(errors)].slice(0, 3).join(' | '));
  await ctx.close(); await browser.close();
  process.exit(failed ? 1 : 0);
})();
