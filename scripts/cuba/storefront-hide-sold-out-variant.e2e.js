// Catálogo público con "Ocultar productos agotados" encendido: una VARIANTE que se
// quedó sin stock (p. ej. el color rojo de un gloss) ya no aparece en "Selecciona una
// opción"; el producto sigue visible con las variantes que sí tienen stock.
// Con la opción apagada, la variante agotada se ve con "Agotado" y no se puede elegir.
// Caso Sajamax (2026-12-10): "LIP GLOSS (SIN APLICADOR)" → ROJO PASION en 0 seguía
// saliendo y el dueño tenía que ocultarla a mano. Datos replicados en la tienda demo.
// MODE=antes (sobre main) muestra el bug.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-variante node scripts/cuba/storefront-hide-sold-out-variant.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-variante');
const MODE = process.env.MODE || 'despues';
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];

const v = (id, name, stock, price = 3) => ({ id, name, price, originalPrice: 1.67, sku: null, photos: [], stock, sizes: [], isHidden: false });
const product = (id, name, over = {}) => ({
  id, name, description: '', price: 3, price_promotional: null, auth_user_id: 'u', photos: [],
  stock: null, sku: null, production_cost: null, product_categories: [], created_at: '2026-12-05',
  position: id, is_wholesale: false, wholesale_tiers: [], is_sold_out: false, is_hidden: false,
  is_sized: false, sizes: [], is_variant: false, variants: [], addons: [], sell_base: true, ...over,
});
const products = [
  product(1, 'LIP GLOSS (SIN APLICADOR)', {
    stock: 0, is_variant: true, sell_base: false,
    variants: [v('v-rojo', 'ROJO PASION', 0, 2.99), v('v-marm', 'MARMOLEADO', 1), v('v-uva', 'UVA', 1)],
  }),
  product(2, 'LIP GLOSS (CON APLICADOR)', {
    stock: 4, is_variant: true, sell_base: false,
    variants: [v('v-rosa', 'ROSA BRILLANTE', 2, 5.99), v('v-uva2', 'UVA', 2, 5.99)],
  }),
];

const catalog = (hideSoldOut) => ({
  tenant: { id: 1, name: 'Tienda Demo', country: 'Venezuela', country_code: 'VE' },
  config: {
    whatsapp_buttons: [], logo: null, banner: null, is_accepting_orders: true, theme_color: '#2563eb',
    show_design_section: true, show_payment_methods_section: false, show_categories_section: true,
    show_reference_price: true, show_local_currency_price: false, description: '', social_links: {},
    template: 'banner-centered', currency_symbol: '$', show_location_section: false, shipping_methods: [],
    show_shipping_section: false,
    customer_fields: { name: { visible: true, required: false }, phone: { visible: true, required: false }, hideSoldOut, showStock: true },
    default_language: 'es', timezone: 'America/Caracas',
  },
  currency_config: { product_currency: 'USD', display_currency: 'USD', show_dual_currency: false, currency_symbol: '$', decimal_separator: ',', thousand_separator: '.' },
  payment_methods: [], business_hours: { open_time: '00:00:00', close_time: '23:59:00', is_open: true },
  categories: [{ id: 10, name: 'Ver todos', is_view_all: true, is_visible: true }],
  discounts: [], exchange_rate: { bcv_usd: 1, active_rate: 'bcv_usd' }, plan: { plan_expired: false, is_free: false },
});

async function run(browser, hideSoldOut, tag) {
  const context = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 430, height: 900 } } });
  const page = await context.newPage();
  await setupMock(page, {
    routes: {
      '/rest/v1/rpc/get_public_catalog': (route) => route.fulfill({ json: catalog(hideSoldOut) }),
      '/rest/v1/products': (route, req, url, _db, single) => {
        const id = url.searchParams.get('id')?.replace('eq.', '');
        const rows = id ? products.filter((p) => String(p.id) === id) : products;
        return route.fulfill({ status: 200, headers: { 'content-range': `0-${rows.length - 1}/${rows.length}` }, json: single ? rows[0] ?? null : rows });
      },
    },
  });
  await page.goto(`${BASE}/catalogohoy`, { waitUntil: 'networkidle' });
  await page.getByText('LIP GLOSS (SIN APLICADOR)').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `${tag}-1-catalogo.png`) });
  await page.getByText('LIP GLOSS (SIN APLICADOR)').first().click();
  const selector = page.getByRole('radiogroup', { name: 'Variante' });
  await selector.waitFor({ timeout: 15000 });
  await page.waitForTimeout(800);
  await selector.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, `${tag}-2-opciones.png`) });
  const rojo = selector.getByRole('radio', { name: /ROJO PASION/ });
  const info = {
    rojoVisible: await rojo.count() > 0,
    rojoDisabled: (await rojo.count()) ? await rojo.isDisabled() : null,
    rojoAgotado: (await rojo.count()) ? /Agotado/.test(await rojo.innerText()) : null,
    marmoleado: await selector.getByRole('radio', { name: /MARMOLEADO/ }).count() > 0,
    uva: await selector.getByRole('radio', { name: /UVA/ }).count() > 0,
  };
  if (info.rojoVisible && !info.rojoDisabled) {
    await rojo.click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT, `${tag}-3-rojo-elegido.png`) });
  }
  await page.waitForTimeout(800);
  const video = page.video();
  await context.close();
  if (video) fs.renameSync(await video.path(), path.join(OUT, `${tag}.webm`));
  return info;
}

function step(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + JSON.stringify(detail) : ''}`);
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const on = await run(browser, true, `${MODE}-ocultar-encendido`);
  if (MODE === 'antes') {
    step('ANTES: con "Ocultar agotados" la variante ROJO PASION (stock 0) sigue en el selector', on.rojoVisible, on);
  } else {
    step('Ocultar agotados ENCENDIDO: ROJO PASION (stock 0) no aparece', !on.rojoVisible, on);
    step('Las variantes con stock (MARMOLEADO, UVA) siguen visibles', on.marmoleado && on.uva, on);
    const off = await run(browser, false, `${MODE}-ocultar-apagado`);
    step('Ocultar agotados APAGADO: ROJO PASION se ve con "Agotado" y no se puede elegir', off.rojoVisible && off.rojoDisabled && off.rojoAgotado, off);
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, `${MODE}-resultados.json`), JSON.stringify(results, null, 2));
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})();
