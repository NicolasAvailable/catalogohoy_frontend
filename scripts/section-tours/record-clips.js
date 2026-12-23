// Graba los clips de los modales de bienvenida por sección ("¿Cómo funciona?").
// Cada clip es un gesto corto en la app (cursor visible), recortado y en bucle,
// que se guarda en apps/catalogohoy/public/tours/<seccion>/<n>.mp4.
//
// Backend falso con los datos de la cuenta demo (ver fixtures.js): no toca prod
// ni envía mensajes. Necesita el dev server y ffmpeg:
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 node scripts/section-tours/record-clips.js [products/1 ...]
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { setupDemo } = require('./fixtures');

const BASE = process.env.BASE || 'http://localhost:4200';
const DEST = process.env.DEST || path.join(__dirname, '../../apps/catalogohoy/public/tours');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-clips-'));
const W = 1280, H = 800;
const OUT_W = 800, OUT_H = 500; // 16:10, igual que el recuadro del modal

// Cursor de flecha con "clic" visible (Playwright no graba el cursor real).
const CURSOR = () => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.6.9 3.9 7.3-2.7 1.4-3.9-7.4L4 20z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg><span></span>';
    c.style.cssText = 'position:fixed;z-index:2147483647;left:-60px;top:-60px;pointer-events:none;transform-origin:4px 2px;transition:transform .12s';
    const ring = c.querySelector('span');
    ring.style.cssText = 'position:absolute;left:-14px;top:-16px;width:36px;height:36px;border-radius:50%;background:rgba(59,130,246,.35);transform:scale(0);opacity:0;transition:transform .35s,opacity .45s';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX - 4 + 'px'; c.style.top = e.clientY - 2 + 'px'; }, true);
    addEventListener('mousedown', () => { c.style.transform = 'scale(.85)'; ring.style.transition = 'none'; ring.style.transform = 'scale(.2)'; ring.style.opacity = '1'; requestAnimationFrame(() => { ring.style.transition = 'transform .35s, opacity .45s'; ring.style.transform = 'scale(1.3)'; ring.style.opacity = '0'; }); }, true);
    addEventListener('mouseup', () => { c.style.transform = ''; }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
};

const helpers = (page) => {
  let pos = { x: W / 2, y: H / 2 };
  const moveTo = async (loc, dx = 0, dy = 0) => {
    await loc.waitFor({ state: 'visible', timeout: 20000 });
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    const to = { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 + dy };
    const steps = 28;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      await page.mouse.move(pos.x + (to.x - pos.x) * e, pos.y + (to.y - pos.y) * e);
      await page.waitForTimeout(16);
    }
    pos = to;
  };
  const click = async (loc, wait = 900) => { await moveTo(loc); await page.waitForTimeout(250); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); await page.waitForTimeout(wait); };
  const type = async (text, delay = 85) => { await page.keyboard.type(text, { delay }); };
  const park = async (x, y) => { pos = { x, y }; await page.mouse.move(x, y); };
  return { moveTo, click, type, park, wait: (ms) => page.waitForTimeout(ms) };
};

const input = (page, name) => page.locator(`[formcontrolname="${name}"] input, input[formcontrolname="${name}"], textarea[formcontrolname="${name}"]`).filter({ visible: true }).first();
const btn = (page, name) => page.getByRole('button', { name }).filter({ visible: true }).first();

// crop: [x, y, w, h] en px del viewport (16:10). Se escala a 800x500.
const CLIPS = {
  'products/1': { url: '/admin/products', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 300);
    await h.click(btn(page, /Crear producto/), 1600);
    await h.click(input(page, 'name'), 300);
    await h.type('Bujía NGK Iridium IX');
    await h.click(input(page, 'price'), 300);
    await h.type('12');
    await h.wait(1400);
  } },
  'products/2': { url: '/admin/products', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 300);
    await h.click(btn(page, /Edición masiva/), 2000);
    const price = (i) => page.locator('td[data-col="price"]').nth(i);
    for (const [i, v] of [[0, '11'], [1, '145'], [2, '5']]) {
      await h.click(price(i), 250);
      await h.type(v, 110);
      await page.keyboard.press('Enter');
      await h.wait(350);
    }
    await h.moveTo(btn(page, /Guardar cambios/));
    await h.wait(1500);
  } },
  'products/3': { url: '/admin/products', crop: [440, 40, 840, 525], run: async (page, h) => {
    await h.park(900, 300);
    await h.click(btn(page, /Exportar\/Importar/), 1500);
    const imp = page.getByRole('heading', { name: 'Importar', exact: true }).filter({ visible: true }).first();
    await h.moveTo(imp);
    await h.wait(1800);
  } },
  'orders/1': { url: '/admin/orders', crop: [250, 180, 760, 475], run: async (page, h) => {
    await h.park(900, 650);
    const row = page.locator('tr').filter({ hasText: 'María González' }).first();
    await h.moveTo(row.getByText('María González'));
    await h.wait(700);
    await h.moveTo(row.getByText('BUJIA PLATINO FIESTA', { exact: false }));
    await h.wait(700);
    await h.moveTo(row.getByText('Pendiente', { exact: true }));
    await h.wait(1500);
  } },
  'orders/2': { url: '/admin/orders', crop: [330, 200, 720, 450], run: async (page, h) => {
    await h.park(900, 650);
    const row = page.locator('tr').filter({ hasText: 'María González' }).first();
    await h.click(row.locator('p-select, [role="combobox"]').first(), 1000);
    await h.click(page.getByRole('option', { name: /Empacado/ }).first(), 1800);
  } },
  'orders/3': { url: '/admin/orders', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(800, 400);
    await h.click(btn(page, /Crear orden manual/), 2000);
    await h.wait(1500);
  } },
  'categories/1': { url: '/admin/categories', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(800, 400);
    await h.click(btn(page, /Crear categoría/), 1200);
    await h.click(page.getByPlaceholder('Nombre de la categoría').filter({ visible: true }), 300);
    await h.type('Filtros de aceite');
    await h.wait(1400);
  } },
  'categories/2': { url: '/admin/categories', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(900, 500);
    // Pasar por los botones de BOBINAS (compartir, editar, ocultar).
    const name = page.getByText('BOBINAS', { exact: true }).filter({ visible: true }).first();
    const row = name.locator('xpath=ancestor::*[.//button][1]');
    const btns = row.locator('button').filter({ visible: true });
    for (let i = 0; i < 3; i++) { await h.moveTo(btns.nth(i)); await h.wait(800); }
    await h.wait(800);
  } },
  'clients/1': { url: '/admin/clients', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(700, 650);
    await h.moveTo(page.getByText('María González').filter({ visible: true }).first());
    await h.wait(600);
    await h.moveTo(page.locator('tr').filter({ hasText: 'María González' }).getByText('Mayorista').first());
    await h.wait(600);
    await h.moveTo(btn(page, /Añadir cliente/));
    await h.wait(1400);
  } },
  'clients/2': { url: '/admin/clients', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(700, 650);
    await h.click(page.getByText('María González').filter({ visible: true }).first(), 2200);
    await h.wait(1200);
  } },
  'exchange-rates/1': { url: '/admin/exchange-rates', crop: [250, 60, 1000, 625], run: async (page, h) => {
    await h.park(700, 650);
    await h.moveTo(page.getByText('Dólar BCV').first());
    await h.wait(900);
    await h.moveTo(page.getByText('Euro BCV').first());
    await h.wait(900);
    await h.wait(600);
  } },
  'exchange-rates/2': { url: '/admin/exchange-rates', crop: [520, 60, 760, 475], run: async (page, h) => {
    await h.park(800, 650);
    const card = page.locator('div').filter({ hasText: /^Tasa personalizada/ }).first();
    const field = page.getByText('Ajustar tasa manualmente').locator('xpath=following::input[1]');
    await h.click(field, 300);
    await page.keyboard.press('Control+A');
    await h.type('305,50');
    await h.click(btn(page, /Guardar/), 1500);
    void card;
  } },
  // Editar catálogo (pantalla completa: sin sidebar del admin).
  'catalog/1': { url: '/admin/catalog/edit', crop: [0, 0, 1280, 800], run: async (page, h) => {
    await h.park(640, 500);
    await h.click(page.getByText('Tema').filter({ visible: true }).first(), 1200);
    for (const t of ['Mineral', 'Eléctrico', 'Bloque']) await h.click(page.getByText(t).filter({ visible: true }).first(), 1300);
    await h.wait(600);
  } },
  'catalog/2': { url: '/admin/catalog/edit', crop: [0, 0, 1280, 800], run: async (page, h) => {
    await h.park(640, 500);
    await h.click(page.getByText('Escritorio', { exact: true }).filter({ visible: true }).first(), 2200);
    await h.click(page.getByText('Móvil', { exact: true }).filter({ visible: true }).first(), 1800);
  } },
  'catalog/3': { url: '/admin/catalog/edit', crop: [0, 0, 1280, 800], run: async (page, h) => {
    await h.park(640, 500);
    await h.click(page.getByText('Envío', { exact: true }).filter({ visible: true }).first(), 1300);
    const row = page.getByText('Correo electrónico', { exact: true }).filter({ visible: true }).first().locator('xpath=ancestor::*[.//p-toggleswitch or .//*[@role="switch"]][1]');
    await h.click(row.locator('p-toggleswitch, [role="switch"]').first(), 1000);
    await h.click(page.getByText('Pagos', { exact: true }).filter({ visible: true }).first(), 1300);
    await h.moveTo(btn(page, /Guardar cambios/));
    await h.wait(1200);
  } },
  'expenses/1': { url: '/admin/expenses', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 400);
    await h.click(btn(page, /Registrar gasto/), 1200);
    await h.click(page.getByPlaceholder(/Distribuidora/).filter({ visible: true }).first(), 300);
    await h.type('Distribuidora Motorcraft');
    await h.click(page.getByPlaceholder('0,00').filter({ visible: true }).first(), 300);
    await h.type('250');
    await h.moveTo(page.getByText(/Arrastra, suelta o sube/).filter({ visible: true }).first());
    await h.wait(1300);
  } },
  'expenses/2': { url: '/admin/expenses', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    for (const t of ['Gastado en el mes', 'Pagado', 'Por pagar']) { await h.moveTo(page.getByText(t, { exact: true }).filter({ visible: true }).first()); await h.wait(700); }
    await h.click(page.getByText('Por categoría', { exact: true }).filter({ visible: true }).first(), 600);
    await h.click(page.getByText('Por estado', { exact: true }).filter({ visible: true }).first(), 1600);
  } },
  'sellers/1': { url: '/admin/sellers', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 400);
    await h.click(btn(page, /Agregar vendedor/), 1200);
    await h.click(input(page, 'name').or(page.getByPlaceholder(/Juan Pérez/)).filter({ visible: true }).first(), 300);
    await h.type('Carlos Peña');
    await h.wait(500);
    await h.moveTo(page.getByText(/catalogohoy\.com\/v\//).filter({ visible: true }).last());
    await h.wait(1500);
  } },
  'sellers/2': { url: '/admin/sellers', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 600);
    for (const t of ['Ventas de vendedores', 'Comisiones del mes', 'Por pagar']) { await h.moveTo(page.getByText(t, { exact: true }).filter({ visible: true }).first()); await h.wait(600); }
    await h.moveTo(page.getByText('Juan Rivas').filter({ visible: true }).first());
    await h.wait(500);
    await h.moveTo(btn(page, /Marcar pagad/));
    await h.wait(1500);
  } },
  'reports/1': { url: '/admin/reports', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 400);
    await h.click(btn(page, /Crear reporte/), 1600);
    await h.click(page.getByText('Resumen del mes', { exact: true }).filter({ visible: true }).first(), 1000);
    await h.click(page.getByText('Mes pasado', { exact: true }).filter({ visible: true }).first(), 1500);
  } },
  'reports/2': { url: '/admin/reports', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    const name = page.getByText('Resumen de noviembre').filter({ visible: true }).first();
    const row = name.locator('xpath=ancestor::*[.//button][1]');
    await h.moveTo(name);
    await h.wait(700);
    await h.click(row.locator('button').first(), 2000);
  } },
  'teams/1': { url: '/admin/teams', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 400);
    await h.click(btn(page, /Invitar/), 1400);
    await h.click(page.getByPlaceholder(/correo|@/i).filter({ visible: true }).first(), 300);
    await h.type('ana@mitienda.com');
    await h.wait(1500);
  } },
  'teams/2': { url: '/admin/teams', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    await h.click(page.getByText('Historial', { exact: true }).filter({ visible: true }).first(), 1300);
    for (const t of ['BUJIA PLATINO FIESTA 1.6L', 'Orden #128']) { await h.moveTo(page.getByText(t).filter({ visible: true }).first()); await h.wait(900); }
    await h.wait(700);
  } },
  'analytics/1': { url: '/admin/analytics', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    await h.click(page.getByText('Un mes', { exact: true }).filter({ visible: true }).first(), 1500);
    await h.click(page.getByText('Un año', { exact: true }).filter({ visible: true }).first(), 1500);
    await h.moveTo(page.getByText('Visitantes únicos', { exact: true }).filter({ visible: true }).first());
    await h.wait(1000);
  } },
  'analytics/2': { url: '/admin/analytics', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    const t = page.getByText('Horas activas', { exact: true }).filter({ visible: true }).first();
    await t.evaluate((e) => e.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    await h.wait(1300);
    await h.moveTo(t, 300, 120);
    await h.wait(900);
    await h.moveTo(t, 420, 160);
    await h.wait(1300);
  } },
  'referrals/1': { url: '/admin/referrals', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 600);
    await h.moveTo(page.getByText(/catalogohoy\.com\/\?ref=/).filter({ visible: true }).first());
    await h.wait(600);
    await h.click(btn(page, /Copiar/), 1500);
  } },
  'referrals/2': { url: '/admin/referrals', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 300);
    await h.moveTo(page.getByText('$26,85').filter({ visible: true }).first());
    await h.wait(600);
    await h.click(btn(page, /Retirar dinero/), 2000);
  } },
  'home/1': { url: '/admin', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(900, 600);
    await h.moveTo(page.getByText(/Tu progreso en CatalogoHoy/).filter({ visible: true }).first());
    await h.wait(600);
    for (const t of [/Personalizar/, /Configurar pagos/, /Configurar entregas/]) { await h.moveTo(btn(page, t)); await h.wait(700); }
    await h.wait(600);
  } },
  'home/2': { url: '/admin', crop: [0, 0, 1280, 800], run: async (page, h) => {
    await h.park(700, 500);
    for (const t of ['Productos', 'Órdenes', 'Clientes', 'Editar catálogo']) { await h.moveTo(page.locator('main').getByText(t, { exact: true }).filter({ visible: true }).last()); await h.wait(500); }
    await h.moveTo(page.locator('app-sidebar').getByText('Ordenes', { exact: true }).first());
    await h.wait(500);
    await h.moveTo(page.locator('app-sidebar').getByText('Clientes', { exact: true }).first());
    await h.wait(900);
  } },
  'chat/1': { url: '/admin/chat/conversations', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 300);
    const t = page.getByText('Todos tus chats en un solo lugar').filter({ visible: true }).first();
    await t.evaluate((e) => e.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    await h.wait(1200);
    for (const x of ['Todos tus chats en un solo lugar', 'Conoce a tu cliente mientras chateas', 'Trabaja en equipo']) { await h.moveTo(page.getByText(x).filter({ visible: true }).first()); await h.wait(800); }
    await h.wait(500);
  } },
  'chat/2': { url: '/admin/chat/conversations', plan: 'avanzado', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    await h.click(page.getByText('Configurar Chat').filter({ visible: true }).first(), 1800);
    for (const x of ['WhatsApp Business', 'Instagram', 'TikTok']) { await h.moveTo(page.getByText(x, { exact: true }).filter({ visible: true }).first()); await h.wait(700); }
    await h.wait(600);
  } },
  'pos/1': { url: '/pos', plan: 'avanzado', crop: [0, 0, 1280, 800], run: async (page, h) => {
    await h.park(800, 600);
    await h.click(page.getByText('Buscar por nombre, descripción o SKU').filter({ visible: true }).first(), 1000);
    await h.click(page.getByPlaceholder(/Buscar por nombre/).filter({ visible: true }).last(), 300);
    await h.type('platino', 90);
    await h.wait(1000);
    await h.click(page.getByText(/BUJIA PLATINO FIESTA/).filter({ visible: true }).first(), 1200);
    if (await page.getByText('Agregar productos', { exact: true }).last().isVisible()) await h.click(page.getByText(/BUJIA PLATINO FORD/).filter({ visible: true }).first(), 1200);
    if (await page.locator('button.modal-x').filter({ visible: true }).count()) await h.click(page.locator('button.modal-x').filter({ visible: true }).first(), 700);
    await h.moveTo(btn(page, /Cobrar/));
    await h.wait(1300);
  } },
  'pos/2': { url: '/pos', plan: 'avanzado', crop: [0, 0, 1280, 800], setup: async (page) => {
    await page.getByText('Buscar por nombre, descripción o SKU').filter({ visible: true }).first().click();
    await page.waitForTimeout(800);
    await page.getByText(/BUJIA PLATINO FIESTA/).filter({ visible: true }).first().click();
    await page.waitForTimeout(600);
    if (await page.locator('button.modal-x').filter({ visible: true }).count()) { await page.locator('button.modal-x').filter({ visible: true }).first().click(); await page.waitForTimeout(600); }
    await page.waitForTimeout(4000); // que se vaya el aviso de "agregado"
  }, run: async (page, h) => {
    await h.park(800, 600);
    await h.click(page.getByText('Aplicar descuento', { exact: true }).filter({ visible: true }).first(), 1800);
    const x = page.locator('button.modal-x').filter({ visible: true });
    if (await x.count()) await h.click(x.first(), 600); else { await page.keyboard.press('Escape'); await h.wait(600); }
    await h.moveTo(page.getByText('Iniciar caja').filter({ visible: true }).first());
    await h.wait(1000);
    await h.moveTo(btn(page, /Cobrar/));
    await h.wait(1000);
  } },
  'meta/1': { url: '/admin/meta', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 200);
    for (const x of [/sincronizado solo/, /productos en tus publicaciones/]) { await h.moveTo(page.getByText(x).filter({ visible: true }).first()); await h.wait(1100); }
    await h.wait(500);
  } },
  'meta/2': { url: '/admin/meta', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 650);
    for (const x of [/Conversions API sin configurar/, /Anuncios dinámicos/]) { await h.moveTo(page.getByText(x).filter({ visible: true }).first()); await h.wait(1000); }
    await h.moveTo(btn(page, /Conectar con Meta/));
    await h.wait(1300);
  } },
  'whatsapp-bot/1': { url: '/admin/whatsapp-bot', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 300);
    for (const x of [/Cuántas bujías SP-411/, /Te quedan 216/, /Súbele el precio/, /Listo, la BUJIA/]) { await h.moveTo(page.getByText(x).filter({ visible: true }).first()); await h.wait(900); }
    await h.wait(500);
  } },
  'whatsapp-bot/2': { url: '/admin/whatsapp-bot', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 300);
    await h.moveTo(page.getByText('Números conectados').filter({ visible: true }).first());
    await h.wait(600);
    await h.click(btn(page, /Conectar otro número/), 2200);
  } },
  'profile/1': { url: '/admin/profile', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    await h.moveTo(page.getByText('Datos personales').filter({ visible: true }).first());
    await h.wait(700);
    await h.click(page.getByText('Suscripción', { exact: true }).filter({ visible: true }).first(), 1800);
  } },
  'profile/2': { url: '/admin/profile', crop: [234, 0, 1046, 654], run: async (page, h) => {
    await h.park(760, 500);
    for (const x of ['Notificaciones', 'Dominio', 'API']) await h.click(page.getByText(x, { exact: true }).filter({ visible: true }).first(), 1400);
  } },
};

async function record(browser, id) {
  const clip = CLIPS[id];
  const dir = path.join(TMP, id.replace('/', '-'));
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await setupDemo(page, { seen: true, plan: clip.plan });
  await page.addInitScript(CURSOR);
  page.on('pageerror', (e) => console.log('  pageerror:', e.message.slice(0, 140)));
  await page.goto(`${BASE}${clip.url}?slug=catalogohoy`, { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForTimeout(1500);
  // `setup`: deja la pantalla lista sin que salga en el clip.
  if (clip.setup) { await clip.setup(page); await page.waitForTimeout(800); }
  const start = (Date.now() - t0) / 1000;
  const h = helpers(page);
  try { await clip.run(page, h); } catch (e) { await page.screenshot({ path: path.join(TMP, `${id.replace('/', '-')}-error.png`) }); await ctx.close(); throw e; }
  await page.screenshot({ path: path.join(TMP, `${id.replace('/', '-')}-fin.png`) });
  const dur = (Date.now() - t0) / 1000 - start;
  await ctx.close();
  const webm = fs.readdirSync(dir).find((f) => f.endsWith('.webm'));
  const [x, y, w, hh] = clip.crop;
  const out = path.join(DEST, `${id}.mp4`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, start - 0.3)), '-i', path.join(dir, webm), '-t', String(dur + 0.8),
    '-vf', `crop=${w}:${hh}:${x}:${y},scale=${OUT_W}:${OUT_H}:flags=lanczos,fps=25`, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  console.log(`✅ ${id} → ${path.relative(process.cwd(), out)} (${dur.toFixed(1)} s, ${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
}

(async () => {
  const only = process.argv.slice(2);
  const ids = only.length ? only : Object.keys(CLIPS);
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  let failed = 0;
  for (const id of ids) {
    try { await record(browser, id); } catch (e) { failed++; console.log(`❌ ${id}: ${e.message.split('\n')[0]}`); }
  }
  await browser.close();
  console.log(`Capturas finales en ${TMP}`);
  process.exit(failed ? 1 : 0);
})();
