// E2E + video del menú "/" de respuestas rápidas en el composer de Chats (CAT-207).
// Corre contra la app local (build del PR) con una cuenta REAL, pero en solo lectura:
// toda escritura a Supabase y toda edge function se bloquean en la red, así que
// NUNCA se envía un mensaje ni se guarda nada. Solo abre chats del propio dueño.
//
// Uso:
//   E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-chat-slash-quick-replies.mjs \
//     [baseUrl=http://localhost:4274] [outDir=/tmp/e2e-slash] [video=1]
//   E2E_CHATS="Nicolas Soto|Nicolás Soto|sotic" → chats PROPIOS a usar (IG, WhatsApp, TikTok).
//   CHROME_PATH=/opt/pw-browsers/chromium si el Playwright del repo no trae su navegador.
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4274';
const OUT = process.argv[3] ?? '/tmp/e2e-slash';
const VIDEO = (process.argv[4] ?? '1') === '1';
const { E2E_EMAIL, E2E_PASSWORD } = process.env;
const CHATS = (process.env.E2E_CHATS ?? 'Nicolas Soto|Nicolás Soto|sotic').split('|');
if (!E2E_EMAIL || !E2E_PASSWORD) throw new Error('Falta E2E_EMAIL / E2E_PASSWORD');
mkdirSync(OUT, { recursive: true });

const SUPA = 'https://yvkurjivijnhliofmfmj.supabase.co';
const APIKEY = 'sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs';
const log = (m) => console.log(`[slash] ${m}`);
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
      'position:fixed;z-index:999998;left:50%;top:18px;transform:translateX(-50%);background:rgba(17,24,39,.9);color:#fff;font:600 18px/1.35 system-ui,sans-serif;padding:10px 18px;border-radius:12px;max-width:80%;text-align:center;display:none';
    document.body.appendChild(cap);
  });
});

// ---- Red en solo lectura: nada sale ni se guarda ----
const READ_RPC = /^(get|list|count|search|is|has|check|can|fetch|my|current|tenant_exists)_/;
// Edge functions de solo lectura (todo lo demás, p. ej. wa-send, se bloquea).
const READ_FN = /^get-/;
const blocked = [];
await ctx.route(`${SUPA}/**`, (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const m = req.method();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
  if (url.pathname.startsWith('/auth/v1/token')) return route.continue();
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const fn = url.pathname.split('/').pop();
    if (READ_RPC.test(fn)) return route.continue();
  }
  if (url.pathname.startsWith('/functions/v1/')) {
    const fn = url.pathname.split('/').pop();
    if (READ_FN.test(fn)) return route.continue();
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
const typeSlow = (t) => page.keyboard.type(t, { delay: 120 });
const composer = () => page.locator('textarea').first();
const menu = page.locator('.slash-menu-wrap');
const options = menu.locator('[role="option"]');
const value = () => composer().inputValue();

log('abriendo chats');
// E2E_START_CHAT: id de un chat propio para no abrir el de un cliente al entrar.
await page.goto(`${BASE}/admin/chat/conversations${process.env.E2E_START_CHAT ? `?chat=${process.env.E2E_START_CHAT}` : ''}`);
await page.locator('input[placeholder="Buscar un chat"]').waitFor({ timeout: 60000 });
await pause(1500);
const replies = await (
  await fetch(`${SUPA}/rest/v1/quick_replies?select=shortcut,content&order=position`, {
    headers: { apikey: APIKEY, Authorization: `Bearer ${session.access_token}` },
  })
).json();
log(`respuestas rápidas: ${replies.map((r) => '/' + r.shortcut).join(' ')}`);

async function openChat(name) {
  const search = page.locator('input[placeholder="Buscar un chat"]');
  await moveClick(search);
  await search.fill('');
  await typeSlow(name);
  await pause(1200);
  const item = page.locator('li[role="button"]').filter({ hasText: name }).first();
  await item.waitFor({ timeout: 20000 });
  await moveClick(item);
  await composer().waitFor({ timeout: 20000 });
  await pause(1500);
}

async function ensureWritable() {
  if (!(await composer().isDisabled())) return 'Mensaje';
  // Ventana de 24 h cerrada en WhatsApp → se prueba en "Susurro" (nota interna).
  await moveClick(page.getByRole('button', { name: /Susurro/ }));
  await pause(800);
  return 'Susurro';
}

async function runOn(name, idx) {
  log(`chat: ${name}`);
  await openChat(name);
  const mode = await ensureWritable();
  await caption(`Chat de ${name} · pestaña ${mode}`);
  await moveClick(composer());
  await composer().fill('');
  await pause(300);

  // 1. "/" al inicio abre el menú con todas las respuestas
  await caption('Escribo "/" → se abre el menú de respuestas rápidas', 900);
  await typeSlow('/');
  await menu.waitFor({ timeout: 5000 }).catch(() => {});
  check(await menu.isVisible(), `[${name}] "/" abre el menú`);
  check((await options.count()) === replies.length, `[${name}] muestra las ${replies.length} respuestas`);
  await page.screenshot({ path: join(OUT, `${idx}-1-menu.png`) });
  await pause(1200);

  // 2. Filtrar escribiendo
  const target = replies.find((r) => r.shortcut.startsWith('pago')) ?? replies[0];
  const q = target.shortcut.slice(0, 3);
  await caption(`Escribo "${q}" → filtra por atajo`, 600);
  await typeSlow(q);
  await pause(600);
  const shown = await options.locator('span:first-child').allTextContents();
  check(shown.length > 0 && shown.length < replies.length, `[${name}] filtra (${shown.join(', ')})`);
  check(shown[0]?.trim() === `/${replies.find((r) => r.shortcut.startsWith(q)).shortcut}`, `[${name}] primero el atajo que empieza con "${q}"`);
  await page.screenshot({ path: join(OUT, `${idx}-2-filtro.png`) });
  await pause(900);

  // 3. Flechas + Enter inserta (y no envía)
  let pick = 0;
  if (shown.length > 1) {
    await caption('↓ para moverme, Enter para insertar', 600);
    await page.keyboard.press('ArrowDown');
    pick = 1;
    await pause(700);
    check((await options.nth(1).getAttribute('aria-selected')) === 'true', `[${name}] ↓ resalta la siguiente`);
  } else {
    await caption('Enter para insertar', 600);
  }
  const chosen = shown[pick].trim().slice(1);
  const content = replies.find((r) => r.shortcut === chosen).content;
  await page.keyboard.press('Enter');
  await pause(700);
  check(!(await menu.isVisible()), `[${name}] el menú se cierra al insertar`);
  check((await value()) === content, `[${name}] "/${chosen}" se reemplazó por su texto (y Enter no envió)`);
  await page.screenshot({ path: join(OUT, `${idx}-3-insertado.png`) });
  await caption(`Se insertó la respuesta /${chosen}`, 1600);

  // 4. A mitad de texto, tras un espacio, y con clic del mouse
  await caption('También funciona a mitad del mensaje, y con clic', 600);
  await page.keyboard.press('End');
  await typeSlow(' /');
  await pause(500);
  check(await menu.isVisible(), `[${name}] "/" tras un espacio abre el menú`);
  const before = await value();
  const clickOpt = options.first();
  const clickShortcut = (await clickOpt.locator('span:first-child').textContent()).trim().slice(1);
  await moveClick(clickOpt);
  await pause(600);
  const expected = before.slice(0, -1) + replies.find((r) => r.shortcut === clickShortcut).content;
  check((await value()) === expected, `[${name}] el clic inserta y conserva el texto anterior`);
  await page.screenshot({ path: join(OUT, `${idx}-4-clic.png`) });
  await pause(900);

  // 5. Sin coincidencias y Esc
  await composer().fill('');
  await caption('Sin coincidencias: lo avisa. Esc lo cierra', 600);
  await typeSlow('/zzz');
  await pause(600);
  check((await menu.textContent()).includes('Ninguna respuesta rápida coincide'), `[${name}] avisa cuando no hay coincidencias`);
  await page.screenshot({ path: join(OUT, `${idx}-5-sin-coincidencias.png`) });
  await page.keyboard.press('Escape');
  await pause(500);
  check(!(await menu.isVisible()), `[${name}] Esc cierra el menú`);
  await typeSlow('z');
  await pause(400);
  check(!(await menu.isVisible()), `[${name}] tras Esc no se reabre al seguir escribiendo`);

  // 6. No se abre dentro de una URL
  await composer().fill('');
  await caption('Dentro de un link (https://…/) no se abre', 600);
  await typeSlow('mira https://catalogohoy.com/');
  await pause(600);
  check(!(await menu.isVisible()), `[${name}] no se abre en una URL`);
  await composer().fill('');
  await pause(500);
}

for (const [i, name] of CHATS.entries()) {
  try {
    await runOn(name, i + 1);
  } catch (e) {
    failures++;
    console.log(`  ✗ [${name}] error: ${e.message}`);
    await page.screenshot({ path: join(OUT, `${i + 1}-error.png`) });
  }
}
await caption('Listo ✓', 1200);

const sends = blocked.filter((b) => /functions\/v1|chat_messages/.test(b));
check(sends.length === 0, `no se intentó enviar ningún mensaje (${sends.length})`);
log(`escrituras bloqueadas: ${blocked.length ? [...new Set(blocked)].join(', ') : 'ninguna'}`);

const vid = page.video();
await ctx.close();
await browser.close();
if (vid) {
  const p = await vid.path();
  renameSync(p, join(OUT, 'video.webm'));
}
for (const f of readdirSync(OUT)) if (f.endsWith('.webm') && f !== 'video.webm') log(`video extra: ${f}`);
log(failures ? `FALLÓ: ${failures} chequeos` : 'TODO OK');
process.exit(failures ? 1 : 0);
