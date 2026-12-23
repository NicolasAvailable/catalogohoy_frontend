// E2E de los modales de bienvenida por sección. Backend falso con los datos de
// la cuenta demo (fixtures.js): no toca prod ni envía mensajes.
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 OUT=/tmp/tours-e2e node scripts/section-tours/section-tours.e2e.js
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupDemo } = require('./fixtures');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'tours-e2e');
fs.mkdirSync(OUT, { recursive: true });
let failures = 0;
const check = (ok, m) => { console.log(`${ok ? '✅' : '❌'} ${m}`); if (!ok) failures++; };

const CURSOR = () => {
  const add = () => {
    if (document.getElementById('__cur')) return;
    const c = document.createElement('div');
    c.id = '__cur';
    c.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2l15 11.5-6.6.9 3.9 7.3-2.7 1.4-3.9-7.4L4 20z" fill="#111827" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    c.style.cssText = 'position:fixed;z-index:2147483647;left:-60px;top:-60px;pointer-events:none';
    document.documentElement.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX - 4 + 'px'; c.style.top = e.clientY - 2 + 'px'; }, true);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', add); else add();
};

async function main() {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: path.join(OUT, 'v'), size: { width: 1280, height: 800 } } });
  const page = await ctx.newPage();
  const { marked } = await setupDemo(page);
  await page.addInitScript(CURSOR);
  page.on('pageerror', (e) => console.log('  pageerror:', e.message.slice(0, 150)));
  const modal = page.getByTestId('section-tour');
  const title = page.getByTestId('section-tour-title');
  const next = page.getByTestId('section-tour-next');
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const slow = async (loc, wait = 900) => { const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 }); await page.waitForTimeout(250); await loc.click(); await page.waitForTimeout(wait); };
  const videoPlaying = () => page.getByTestId('section-tour-video').evaluate((v) => new Promise((r) => setTimeout(() => r({ ok: !v.paused && v.readyState >= 2 && v.currentTime > 0, w: v.videoWidth, src: v.getAttribute('src') }), 900)));
  const nav = (text) => page.locator('app-sidebar').getByText(text, { exact: true }).first();

  // 1) Inicio: su modal se cierra con "Entendido" tras 2 pasos.
  await page.goto(`${BASE}/admin?slug=catalogohoy`, { waitUntil: 'networkidle', timeout: 120000 });
  await modal.waitFor({ timeout: 15000 });
  check(await title.innerText() === 'Tu panel de inicio', 'Inicio: se abre "Tu panel de inicio"');
  await page.waitForTimeout(2000);
  await shot('00-inicio-paso-1');
  await slow(next, 2000);
  await slow(next, 900);
  check(!(await modal.isVisible()) && marked.includes('section_tour_home_v1'), 'Inicio: Entendido lo cierra y queda visto');

  // 2) Productos por primera vez: modal de 3 pasos con video.
  await slow(nav('Listado de productos'), 2000);
  await modal.waitFor({ timeout: 15000 });
  check(await title.innerText() === 'Crea tus productos en segundos', 'Productos: se abre el modal en el paso 1');
  const v1 = await videoPlaying();
  check(v1.ok && v1.w === 800, `el clip se reproduce solo (${v1.src}, ${v1.w}px)`);
  const href = await modal.getByRole('link', { name: /Saber más/ }).getAttribute('href');
  check(href === 'https://help.catalogohoy.com/a/crear-producto', `"Saber más" lleva a la guía (${href})`);
  await page.waitForTimeout(2500);
  await shot('01-productos-paso-1');
  await slow(next, 1800);
  check(await title.innerText() === 'Edita muchos productos a la vez', 'Siguiente → paso 2');
  const v2 = await videoPlaying();
  check(v2.ok && v2.src.endsWith('/products/2.mp4'), 'paso 2 con su propio clip');
  await page.waitForTimeout(2500);
  await shot('02-productos-paso-2');
  await slow(modal.getByRole('button', { name: 'Volver' }), 1200);
  check(await title.innerText() === 'Crea tus productos en segundos', 'Volver → paso 1');
  await slow(next, 1500);
  await slow(next, 2500);
  check(await title.innerText() === 'Trae tu inventario de una vez', 'paso 3');
  check((await next.innerText()).includes('Entendido'), 'el último paso dice "Entendido"');
  await shot('03-productos-paso-3');
  await slow(next, 1200);
  check(!(await modal.isVisible()), 'Entendido cierra el modal');
  check(marked.includes('section_tour_products_v1'), 'queda marcado como visto para el usuario');

  // 3) Volver a Productos no lo repite; crear producto tampoco.
  await slow(nav('Categorías'), 1500);
  check(await modal.isVisible(), 'Categorías: aparece su propio modal');
  check(await title.innerText() === 'Ordena tu catálogo por categorías', 'Categorías: paso 1');
  await page.waitForTimeout(2500);
  await shot('04-categorias-paso-1');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  check(!(await modal.isVisible()), 'Esc cierra el modal');
  check(marked.includes('section_tour_categories_v1'), 'cerrar con Esc también cuenta como visto');
  await slow(nav('Listado de productos'), 1800);
  check(!(await modal.isVisible()), 'Productos de nuevo: no se repite');
  await page.goto(`${BASE}/admin/products/create?slug=catalogohoy`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  check(!(await modal.isVisible()), 'Crear producto: no abre modal');

  // 4) Órdenes: cerrar con la X.
  await slow(nav('Ordenes'), 1800);
  await modal.waitFor({ timeout: 15000 });
  check(await title.innerText() === 'Tus pedidos llegan solos', 'Órdenes: paso 1');
  await page.waitForTimeout(2500);
  await shot('05-ordenes-paso-1');
  await slow(modal.getByRole('button', { name: 'Cerrar' }), 900);
  check(!(await modal.isVisible()), 'la X cierra el modal');
  check(marked.includes('section_tour_orders_v1'), 'cerrar con la X cuenta como visto');

  // 5) Clientes y Tasas.
  await slow(nav('Clientes'), 1800);
  check(await title.innerText() === 'Tus clientes se guardan solos', 'Clientes: paso 1');
  await page.waitForTimeout(2000);
  await slow(next, 2500);
  await shot('06-clientes-paso-2');
  await slow(next, 900);
  await slow(nav('Tasas del día'), 1800);
  check(await title.innerText() === 'La tasa del día, siempre al día', 'Tasas del día: paso 1');
  await page.waitForTimeout(2500);
  await shot('07-tasas-paso-1');
  await slow(next, 2500);
  await shot('08-tasas-paso-2');
  await slow(next, 900);

  // 6) Recargar: lo visto no vuelve (servidor + cache local).
  await page.goto(`${BASE}/admin/orders?slug=catalogohoy`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  check(!(await modal.isVisible()), 'tras recargar, Órdenes ya no muestra el modal');
  await ctx.close();

  // 7) Otro dispositivo (sin cache local) pero el servidor dice "visto": no se muestra.
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-ES' });
  const p2 = await ctx2.newPage();
  await setupDemo(p2, { seen: true });
  await p2.goto(`${BASE}/admin/products?slug=catalogohoy`, { waitUntil: 'networkidle', timeout: 120000 });
  await p2.waitForTimeout(2000);
  check(!(await p2.getByTestId('section-tour').isVisible()), 'otro dispositivo, ya visto en el servidor: no se muestra');
  await ctx2.close();

  // 8) Resto de los módulos: cada uno abre su modal con su clip y "Entendido" lo cierra.
  const MORE = [
    ['catalog/edit', 'Elige el estilo de tu catálogo', 3, '10-editar-catalogo'],
    ['expenses', 'Anota cada gasto o factura', 2, '11-gastos'],
    ['sellers', 'Dale a cada vendedor su link', 2, '12-vendedores'],
    ['reports', 'Arma un reporte en segundos', 2, '13-reportes'],
    ['teams', 'Invita a tu equipo', 2, '14-equipo'],
    ['analytics', 'Mira cuántos visitan tu catálogo', 2, '15-analiticas'],
    ['referrals', 'Recomienda CatalogoHoy y gana', 2, '16-referidos'],
    ['chat/conversations', 'Todos tus chats en un solo lugar', 2, '17-chat'],
    ['pos', 'Vende en tu local', 2, '18-punto-de-venta'],
    ['meta', 'Tu catálogo en Instagram y Facebook', 2, '19-instagram-facebook'],
    ['whatsapp-bot', 'Maneja tu tienda por WhatsApp', 2, '20-asistente-whatsapp'],
    ['profile', 'Tu cuenta', 2, '21-perfil'],
  ];
  const ctx4 = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: path.join(OUT, 'v2'), size: { width: 1280, height: 800 } } });
  const p4 = await ctx4.newPage();
  const demo4 = await setupDemo(p4);
  await p4.addInitScript(CURSOR);
  for (const [route, first, n, file] of MORE) {
    await p4.goto(`${BASE}/admin/${route}?slug=catalogohoy`, { waitUntil: 'networkidle', timeout: 120000 });
    const m = p4.getByTestId('section-tour');
    const ok = await m.waitFor({ timeout: 15000 }).then(() => true, () => false);
    check(ok && (await p4.getByTestId('section-tour-title').innerText()) === first, `${route}: se abre "${first}"`);
    if (!ok) continue;
    const v = await p4.getByTestId('section-tour-video').evaluate((el) => new Promise((r) => setTimeout(() => r(!el.paused && el.readyState >= 2 && el.videoWidth === 800), 900)));
    check(v, `${route}: el clip se reproduce`);
    await p4.waitForTimeout(2200);
    await p4.screenshot({ path: path.join(OUT, `${file}.png`) });
    for (let i = 0; i < n; i++) {
      const b = await p4.getByTestId('section-tour-next').boundingBox();
      await p4.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 });
      await p4.getByTestId('section-tour-next').click();
      await p4.waitForTimeout(i < n - 1 ? 2200 : 900);
    }
    check(!(await m.isVisible()) && demo4.marked.some((k) => k.startsWith(`section_tour_${route.split('/')[0]}_`) || (route === 'catalog/edit' && k.startsWith('section_tour_catalog_'))), `${route}: recorre los ${n} pasos, cierra y queda visto`);
  }
  await ctx4.close();

  // 9) Teléfono.
  const ctx3 = await browser.newContext({ ...devices['iPhone 14'], locale: 'es-ES' });
  const p3 = await ctx3.newPage();
  await setupDemo(p3);
  await p3.goto(`${BASE}/admin/orders?slug=catalogohoy`, { waitUntil: 'networkidle', timeout: 120000 });
  await p3.getByTestId('section-tour').waitFor({ timeout: 15000 });
  await p3.waitForTimeout(2500);
  const box = await p3.getByTestId('section-tour').boundingBox();
  check(box && box.x >= 0 && box.x + box.width <= 390, `teléfono: el modal entra en la pantalla (${Math.round(box?.width)} px)`);
  await p3.screenshot({ path: path.join(OUT, '09-telefono-ordenes.png') });
  await ctx3.close();

  await browser.close();
  for (const [dir, name] of [['v', 'modales-bienvenida-e2e'], ['v2', 'modales-otros-modulos-e2e']]) {
    const webm = fs.readdirSync(path.join(OUT, dir)).find((f) => f.endsWith('.webm'));
    if (webm) fs.renameSync(path.join(OUT, dir, webm), path.join(OUT, `${name}.webm`));
  }
  console.log(failures ? `FALLÓ (${failures})` : 'OK');
  process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
