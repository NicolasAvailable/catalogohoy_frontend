// E2E + video del buscador del listado de categorías (CAT-204).
// Corre contra la app local (build del PR) con una cuenta REAL, en solo lectura:
// toda escritura a Supabase y toda edge function no-lectura se bloquean en la
// red, así que no se guarda nada ni se le escribe a nadie.
//
// Uso:
//   E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-category-search.mjs \
//     [baseUrl=http://localhost:4300] [outDir=/tmp/e2e-category-search] [video=1]
//   E2E_TERM=gor → texto a buscar (debe coincidir con alguna categoría real).
//   CHROME_PATH=/opt/pw-browsers/chromium si el Playwright del repo no trae su navegador.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4300';
const OUT = process.argv[3] ?? '/tmp/e2e-category-search';
const VIDEO = (process.argv[4] ?? '1') === '1';
const TERM = process.env.E2E_TERM ?? 'gor';
const { E2E_EMAIL, E2E_PASSWORD } = process.env;
if (!E2E_EMAIL || !E2E_PASSWORD) throw new Error('Falta E2E_EMAIL / E2E_PASSWORD');
mkdirSync(OUT, { recursive: true });

const SUPA = 'https://yvkurjivijnhliofmfmj.supabase.co';
const APIKEY = 'sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs';
const log = (m) => console.log(`[categorias] ${m}`);
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`);
  if (!ok) failures++;
};

const res = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: APIKEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: E2E_EMAIL, password: E2E_PASSWORD }),
});
const session = await res.json();
if (!session.access_token) throw new Error('login falló');

const W = 1440;
const H = 900;
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  locale: 'es-ES',
  ...(VIDEO ? { recordVideo: { dir: OUT, size: { width: W, height: H } } } : {}),
});
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [
  'sb-yvkurjivijnhliofmfmj-auth-token',
  JSON.stringify(session),
]);
// Cursor visible + subtítulos en el video.
await ctx.addInitScript(() => {
  window.addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div');
    dot.style.cssText =
      'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.3);pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
    document.body.appendChild(dot);
    addEventListener('mousemove', (e) => {
      dot.style.left = e.clientX + 'px';
      dot.style.top = e.clientY + 'px';
    }, true);
    const cap = document.createElement('div');
    cap.id = '__caption';
    cap.style.cssText =
      'position:fixed;z-index:999998;left:50%;bottom:24px;transform:translateX(-50%);background:rgba(17,24,39,.9);color:#fff;font:600 18px/1.35 system-ui,sans-serif;padding:10px 18px;border-radius:12px;max-width:80%;text-align:center;display:none';
    document.body.appendChild(cap);
  });
});

// ---- Red en solo lectura ----
const READ_RPC = /^(get|list|count|search|is|has|check|can|fetch|my|current|tenant_exists)_/;
const READ_FN = /^get-/;
const blocked = [];
const categoryQueries = [];
await ctx.route(`${SUPA}/**`, (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const m = req.method();
  if (m === 'GET' && url.pathname === '/rest/v1/categories') {
    categoryQueries.push(url.searchParams.get('name') ?? '');
  }
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
  if (url.pathname.startsWith('/auth/v1/token')) return route.continue();
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    if (READ_RPC.test(url.pathname.split('/').pop())) return route.continue();
  }
  if (url.pathname.startsWith('/functions/v1/')) {
    if (READ_FN.test(url.pathname.split('/').pop())) return route.continue();
  }
  blocked.push(`${m} ${url.pathname}`);
  return route.fulfill({ status: 200, json: m === 'POST' ? {} : [] });
});

const page = await ctx.newPage();
const caption = async (text, ms = 1800) => {
  await page.evaluate((t) => {
    const c = document.getElementById('__caption');
    if (!c) return;
    c.textContent = t;
    c.style.display = t ? 'block' : 'none';
  }, text);
  if (ms) await page.waitForTimeout(ms);
};
const pause = (ms = 600) => page.waitForTimeout(ms);
const moveClick = async (loc) => {
  const b = await loc.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 15 });
  await pause(200);
  await loc.click();
};
const shot = (name) => page.screenshot({ path: join(OUT, `${name}.png`) });

const search = page.locator('input[placeholder="Buscar categoría por nombre..."]');
const rows = page.locator('.category-list > div');
const rowNames = () => rows.locator('span.font-semibold').allInnerTexts();
const grips = page.locator('.category-list [cdkdraghandle]');
const waitList = async () => {
  await page.waitForFunction(() => !document.querySelector('ui-skeleton-list'), null, { timeout: 30000 });
  await pause(500);
};

log('abriendo Categorías');
await page.goto(`${BASE}/admin/categories`);
await search.waitFor({ timeout: 60000 });
await waitList();
await caption('Listado de categorías con el nuevo buscador (CAT-204)', 2200);
const initial = await rowNames();
const total = await page.locator('.p-paginator-current').innerText().catch(() => '');
log(`filas: ${initial.join(', ')} · paginador: "${total}"`);
check(initial.length > 0, `el listado carga (${initial.length} filas)`);
check(await page.getByText('Acciones', { exact: true }).isVisible(), 'encabezado de tabla con "Acciones" como en Productos');
check(/categorías/.test(total), `paginador muestra "${total}"`);
check((await grips.count()) === initial.length, 'sin búsqueda se puede arrastrar (agarre en cada fila)');
await shot('01-listado');

await caption(`Busco "${TERM}"…`, 600);
await moveClick(search);
await page.keyboard.type(TERM, { delay: 160 });
await pause(900);
await waitList();
const filtered = await rowNames();
const expected = initial.filter((n) => n.toLowerCase().includes(TERM.toLowerCase()));
log(`resultado "${TERM}": ${filtered.join(', ')}`);
check(filtered.length > 0 && filtered.every((n) => n.toLowerCase().includes(TERM.toLowerCase())),
  `solo quedan categorías que contienen "${TERM}"`);
check(filtered.length === expected.length, `coincide con lo esperado (${expected.join(', ')})`);
check(categoryQueries.some((q) => q.toLowerCase() === `ilike.%${TERM.toLowerCase()}%`),
  'la búsqueda se hace en el servidor (ilike por nombre)');
check((await grips.count()) === 0, 'con búsqueda activa no se puede arrastrar');
await caption(`Solo aparecen las categorías con "${TERM}" y se desactiva el arrastre`, 2200);
await shot('02-busqueda');

await caption('Una búsqueda sin resultados…', 600);
await search.fill('');
await page.keyboard.type('zzqxw', { delay: 140 });
await pause(900);
await waitList();
check(await page.getByText('No encontramos categorías').isVisible(), 'aviso "No encontramos categorías"');
await caption('…muestra el aviso "No encontramos categorías"', 2000);
await shot('03-sin-resultados');

await caption('Al borrar el texto vuelve el listado completo', 600);
await moveClick(search);
await search.press('Control+A');
await search.press('Backspace');
await pause(900);
await waitList();
const restored = await rowNames();
check(restored.length === initial.length, `al limpiar vuelve el listado completo (${restored.length})`);
check((await search.inputValue()) === '', 'el input queda vacío');
check((await page.locator('header + div ui-button, header + div button').count()) === 0,
  'el buscador es solo el input, igual que en Productos (sin botón extra)');
await shot('04-limpio');

await caption('Al ir a Productos, el filtro de categorías no hereda la búsqueda', 600);
await search.fill(TERM);
await pause(1200);
await page.goto(`${BASE}/admin/products`);
await page.locator('input[placeholder="Buscar por nombre, descripción o SKU..."]').waitFor({ timeout: 60000 });
await pause(2000);
const select = page.locator('ui-select').filter({ hasText: 'Categoría' }).first();
await moveClick(select);
await pause(800);
const opts = await page.locator('.p-select-overlay [role="option"]').allInnerTexts();
log(`opciones en Productos: ${opts.join(', ')}`);
check(opts.length >= initial.length, `Productos muestra todas las categorías en el filtro (${opts.length})`);
await caption('Todas las categorías siguen disponibles en Productos', 2000);
await shot('05-productos-filtro');
await page.keyboard.press('Escape');

// Móvil
const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'es-ES', deviceScaleFactor: 2 });
await mob.addInitScript(([k, v]) => localStorage.setItem(k, v), [
  'sb-yvkurjivijnhliofmfmj-auth-token',
  JSON.stringify(session),
]);
await mob.route(`${SUPA}/**`, (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const m = req.method();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
  if (url.pathname.startsWith('/auth/v1/token')) return route.continue();
  const fn = url.pathname.split('/').pop();
  if (url.pathname.startsWith('/rest/v1/rpc/') && READ_RPC.test(fn)) return route.continue();
  if (url.pathname.startsWith('/functions/v1/') && READ_FN.test(fn)) return route.continue();
  blocked.push(`${m} ${url.pathname}`);
  return route.fulfill({ status: 200, json: m === 'POST' ? {} : [] });
});
const mp = await mob.newPage();
await mp.goto(`${BASE}/admin/categories`);
const ms = mp.locator('input[placeholder="Buscar categoría por nombre..."]');
await ms.waitFor({ timeout: 60000 });
await mp.waitForTimeout(2500);
await mp.screenshot({ path: join(OUT, '06-movil.png') });
await ms.fill(TERM);
await mp.waitForTimeout(2000);
await mp.screenshot({ path: join(OUT, '07-movil-busqueda.png') });
const mobOverflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
check(!mobOverflow, 'en móvil no hay scroll horizontal');
await mob.close();

check(blocked.length === 0, `ninguna escritura intentada (${blocked.length})`);
if (blocked.length) log(`bloqueadas: ${blocked.join(' · ')}`);

await caption('', 0);
await ctx.close();
await browser.close();
log(failures ? `FALLÓ: ${failures} chequeos` : 'OK: todos los chequeos en verde');
process.exit(failures ? 1 : 0);
