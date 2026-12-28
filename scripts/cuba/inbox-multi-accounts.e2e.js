// Bandeja con varias cuentas por canal (2026-12-07): dos números de WhatsApp
// ("Ventas" y "Customer Success"), Instagram y TikTok en la misma tienda.
// Prueba: chips por chat, filtro por cuenta, "Llegó por", "también escribe por",
// "Respondiendo desde", envío por el chat correcto, nombre y color de una cuenta
// en Conectar, cupo "Agregar otra cuenta", y que una tienda con UNA sola cuenta
// ve la bandeja igual que antes.
//
// Corre contra el dev server local con backend falso (mock.js): todos los chats
// son de prueba, `wa-send` y el guardado de ajustes se simulan. No se le escribe
// a ningún cliente real ni se toca producción.
//
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-multi \
//      node scripts/cuba/inbox-multi-accounts.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-multi');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let n = 0;

const now = Date.now();
const iso = (msAgo) => new Date(now - msAgo).toISOString();

const ACCOUNTS = [
  { tenant_id: 1, channel: 'whatsapp', account_key: 'pn-ventas', label: 'Ventas', color: '#3b6ef6', handle: '+58 412-0000001', name: 'Tienda Demo', status: 'active', can_send: true, created_at: iso(9e9) },
  { tenant_id: 1, channel: 'whatsapp', account_key: 'pn-cs', label: 'Customer Success', color: '#0d9488', handle: '+58 412-0000002', name: 'Tienda Demo CS', status: 'active', can_send: true, created_at: iso(8e9) },
  { tenant_id: 1, channel: 'instagram', account_key: 'ig-1', label: null, color: null, handle: '@tiendademo', name: 'Tienda Demo', status: 'active', can_send: true, created_at: iso(7e9) },
  { tenant_id: 1, channel: 'tiktok', account_key: 'tt-1', label: 'TikTok tienda', color: '#475569', handle: null, name: null, status: 'active', can_send: true, created_at: iso(6e9) },
];

const chat = (id, name, channel, account, phone, last, ago, unread = 0, extra = {}) => ({
  id, tenant_id: 1, customer_name: name, customer_phone: phone, channel, channel_account_id: account,
  external_user_id: extra.external_user_id ?? null, customer_username: extra.customer_username ?? null,
  last_message: last, last_message_at: iso(ago), last_message_is_mine: false, unread_count: unread,
  created_at: iso(86_400_000 * 3), agent_enabled: false, tags: [], internal_notes: [],
});

const CHATS = [
  chat(601, 'Prueba Lore', 'whatsapp', 'pn-cs', '584120000011', '¿Puedo importar desde Excel?', 60_000, 2),
  chat(602, 'Prueba Lore', 'whatsapp', 'pn-ventas', '584120000011', 'Quiero el plan Avanzado', 3 * 86_400_000),
  chat(603, 'Prueba Victor', 'whatsapp', 'pn-cs', '584120000012', 'Gracias por la ayuda', 600_000),
  chat(604, 'Prueba Didier', 'whatsapp', 'pn-ventas', '584120000013', '¿Tienen envíos a Valencia?', 1_200_000, 1),
  chat(605, 'prueba.instagram', 'instagram', 'ig-1', null, 'Hola, vi su publicación', 1_800_000, 0, { external_user_id: 'igs-1', customer_username: 'prueba.instagram' }),
  chat(606, 'prueba.tiktok', 'tiktok', 'tt-1', null, '¿Precio del combo?', 2_400_000, 0, { external_user_id: 'tt-u1', customer_username: 'prueba.tiktok' }),
];

const MESSAGES = {
  601: [{ id: 9601, chat_id: 601, content: '¿Puedo importar desde Excel?', is_mine: false, created_at: iso(60_000), message_type: 'text' }],
  602: [{ id: 9602, chat_id: 602, content: 'Quiero el plan Avanzado', is_mine: false, created_at: iso(3 * 86_400_000), message_type: 'text' }],
  603: [{ id: 9603, chat_id: 603, content: 'Gracias por la ayuda', is_mine: false, created_at: iso(600_000), message_type: 'text' }],
  604: [{ id: 9604, chat_id: 604, content: '¿Tienen envíos a Valencia?', is_mine: false, created_at: iso(1_200_000), message_type: 'text' }],
  605: [{ id: 9605, chat_id: 605, content: 'Hola, vi su publicación', is_mine: false, created_at: iso(1_800_000), message_type: 'text' }],
  606: [{ id: 9606, chat_id: 606, content: '¿Precio del combo?', is_mine: false, created_at: iso(2_400_000), message_type: 'text' }],
};

const eqParam = (url, key) => (url.searchParams.get(key) || '').replace(/^eq\./, '') || null;

async function newPage(browser, { accounts, chats, video }) {
  const W = 1360;
  const H = 860;
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    locale: 'es-ES',
    ...(video ? { recordVideo: { dir: OUT, size: { width: W, height: H } } } : {}),
  });
  await ctx.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.3);pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div');
      cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:16px;bottom:16px;background:rgba(17,24,39,.92);color:#fff;font:600 15px/1.35 system-ui,sans-serif;padding:9px 14px;border-radius:12px;max-width:340px;border:1px solid rgba(255,255,255,.25);display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const sends = [];
  const settings = [];
  const ttProfileCalls = [];
  const tenant = { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', plan: 'avanzado', plan_id: 'avanzado', country_code: 'VE', plans: { id: 'avanzado', name: 'Avanzado', price: 25, is_free: false, position: 3 } };

  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? tenant : [tenant] }),
      '/rest/v1/inbox_accounts': (route) => route.fulfill({ json: accounts }),
      '/rest/v1/rpc/inbox_accounts_limit': (route) => route.fulfill({ json: 3 }),
      '/rest/v1/inbox_account_settings': (route, req) => {
        settings.push(JSON.parse(req.postData() || '{}'));
        return route.fulfill({ status: 201, body: '' });
      },
      '/rest/v1/whatsapp_accounts': (route) =>
        route.fulfill({
          json: accounts.filter((a) => a.channel === 'whatsapp' && a.can_send).map((a, i) => ({
            id: i + 1, tenant_id: 1, phone_number: a.handle, display_name: a.name, phone_number_id: a.account_key, status: a.status, created_at: a.created_at,
          })),
        }),
      '/rest/v1/social_accounts': (route, req, url, db, single) => {
        const ch = eqParam(url, 'channel');
        const rows = accounts
          .filter((a) => a.channel !== 'whatsapp' && (!ch || a.channel === ch))
          .map((a, i) => ({ id: i + 1, username: (a.handle || '').replace('@', '') || null, display_name: a.name, status: a.status }));
        return route.fulfill({ json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/chats': (route, req, url, db, single) => {
        const id = Number(eqParam(url, 'id'));
        if (req.method() !== 'GET') return route.fulfill({ status: 204, body: '' });
        const rows = id ? chats.filter((c) => c.id === id) : chats;
        return route.fulfill({ json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/chat_messages': (route, req, url, db, single) => {
        const id = Number(eqParam(url, 'chat_id'));
        const rows = MESSAGES[id] ?? [];
        return route.fulfill({ json: single ? rows[0] ?? null : rows });
      },
      '/functions/v1/tiktok-oauth': (route, req) => {
        const body = JSON.parse(req.postData() || '{}');
        if (body.action !== 'profile') return route.fulfill({ json: { success: false } });
        ttProfileCalls.push(body);
        for (const a of accounts) if (a.channel === 'tiktok' && !a.handle) a.handle = 'tienda.tiktok';
        return route.fulfill({ json: { success: true, updated: 1 } });
      },
      '/functions/v1/wa-send': (route, req) => {
        const body = JSON.parse(req.postData() || '{}');
        sends.push(body);
        const msg = { id: 9700 + sends.length, chat_id: body.chatId, content: body.text, is_mine: true, created_at: new Date().toISOString(), message_type: 'text', delivery_status: 'sent' };
        (MESSAGES[body.chatId] ??= []).push(msg);
        return route.fulfill({ json: { success: true, message: msg } });
      },
    },
  });
  return { ctx, page, errors, sends, settings, ttProfileCalls };
}

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const { ctx, page, errors, sends, settings, ttProfileCalls } = await newPage(browser, { accounts: ACCOUNTS, chats: CHATS, video: true });

  const caption = async (text) => {
    await page.evaluate((t) => { const c = document.getElementById('__caption'); if (!c) return; c.textContent = t; c.style.display = t ? 'block' : 'none'; }, text);
  };
  const shot = async (name, p = page) => p.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); await shot('error'); }
  };
  const rowOf = (name) => page.locator('li[role="button"]', { hasText: name });
  const visibleNames = async () => page.locator('li[role="button"] .font-semibold.truncate').allInnerTexts();

  await step('La bandeja muestra el filtro de cuentas y un chip por chat', async () => {
    await page.goto(`${BASE}/admin/chat/conversations`);
    await page.getByText('Prueba Victor').first().waitFor({ timeout: 90_000 });
    await caption('Tienda con 2 números de WhatsApp, Instagram y TikTok');
    await page.locator('[data-testid="account-filter"]').waitFor();
    const chips = await page.locator('li[role="button"] [data-testid="account-chip"]').allInnerTexts();
    if (!chips.includes('Customer Success') || !chips.includes('Ventas') || !chips.includes('@tiendademo') || !chips.includes('TikTok tienda')) {
      throw new Error('chips: ' + chips.join(', '));
    }
    await page.waitForTimeout(1200);
    await shot('bandeja-chips');
  });

  await step('El filtro lista las cuentas por canal con sus sin leer', async () => {
    await caption('Filtro por cuenta, agrupado por canal');
    await page.locator('[data-testid="account-filter"]').click();
    const menu = page.locator('[data-testid="account-filter-menu"]');
    await menu.waitFor();
    const text = await menu.innerText();
    for (const t of ['Todas las cuentas', 'WhatsApp', 'Ventas', 'Customer Success', 'Instagram', '@tiendademo', 'TikTok']) {
      if (!text.includes(t)) throw new Error('falta en el filtro: ' + t);
    }
    await page.waitForTimeout(900);
    await shot('filtro-abierto');
  });

  await step('Elegir "Customer Success" deja solo sus chats', async () => {
    await page.locator('[data-testid="account-option-pn-cs"]').click();
    await page.waitForTimeout(700);
    const names = await visibleNames();
    const ok = names.length === 2 && names.some((x) => x.includes('Prueba Lore')) && names.some((x) => x.includes('Prueba Victor'));
    if (!ok) throw new Error('visibles: ' + names.join(' | '));
    await caption('Solo los chats que llegaron por Customer Success');
    await page.waitForTimeout(1000);
    await shot('filtro-customer-success');
  });

  await step('El chat muestra por dónde llegó, que el cliente también escribe por Ventas y desde dónde se responde', async () => {
    await rowOf('Prueba Lore').first().click();
    const arrived = page.locator('[data-testid="chat-arrived-by"]');
    await arrived.waitFor();
    const a = await arrived.innerText();
    if (!a.includes('Customer Success') || !a.includes('también escribe por') || !a.includes('Ventas')) throw new Error('cabecera: ' + a);
    // Cabecera compacta: nombre + una sola línea (sin la línea extra «Llegó por»).
    const hdr = await arrived.boundingBox();
    const name = await page.locator('[data-testid="chat-arrived-by"]').locator('xpath=ancestor::div[contains(@class,"flex-1")][1]/p').boundingBox();
    if (hdr.y - (name.y + name.height) > 8) throw new Error('la línea «vía» no va pegada al nombre');
    if (hdr.height > 26) throw new Error('la línea «vía» ocupa más de una línea: ' + hdr.height);
    const from = await page.locator('[data-testid="replying-from"]').innerText();
    if (!from.includes('Customer Success') || !from.includes('+58 412-0000002')) throw new Error('respondiendo desde: ' + from);
    await caption('Cabecera en dos líneas: vía Customer Success · también escribe por Ventas');
    await page.waitForTimeout(1200);
    await shot('chat-customer-success');
  });

  await step('Responder envía por el chat de Customer Success (el backend usa su número)', async () => {
    await page.locator('textarea').first().fill('Hola, sí: Productos → Exportar/Importar → Excel (mensaje de prueba)');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    if (sends.length !== 1 || sends[0].chatId !== 601) throw new Error('envíos: ' + JSON.stringify(sends));
    await caption('Enviado (simulado) desde Customer Success');
    await shot('enviado-customer-success');
  });

  await step('"También escribe por Ventas" abre el otro chat del mismo cliente, que responde por Ventas', async () => {
    await page.locator('[data-testid="also-writes-by"]').first().click();
    await page.waitForTimeout(1000);
    const from = await page.locator('[data-testid="replying-from"]').innerText();
    if (!from.includes('Ventas') || !from.includes('+58 412-0000001')) throw new Error('respondiendo desde: ' + from);
    await caption('El mismo cliente por el número de Ventas: chat aparte');
    await page.waitForTimeout(1000);
    await shot('chat-ventas');
  });

  await step('"Todas las cuentas" vuelve a mostrar todo, incluido Instagram y TikTok', async () => {
    await page.locator('[data-testid="account-filter"]').click();
    await page.locator('[data-testid="account-filter-menu"] button').first().click();
    await page.waitForTimeout(700);
    const names = await visibleNames();
    if (names.length !== 6) throw new Error('visibles: ' + names.length);
    await rowOf('prueba.instagram').first().click();
    await page.waitForTimeout(900);
    const from = await page.locator('[data-testid="replying-from"]').innerText();
    if (!from.includes('@tiendademo')) throw new Error('IG respondiendo desde: ' + from);
    await caption('Instagram: también marca la cuenta');
    await shot('chat-instagram');
  });

  await step('Conectar: cada red lista sus cuentas con papelera y «Conectar otra cuenta»', async () => {
    // Caso real de TikTok: conectado sin nombre propio ni @usuario guardado.
    ACCOUNTS[3].label = null;
    await page.goto(`${BASE}/admin/chat/connect`);
    const wa = page.locator('[data-testid="channel-card-whatsapp"]');
    await wa.locator('[data-testid="card-account-pn-cs"]').waitFor({ timeout: 60_000 });
    const waText = await wa.innerText();
    for (const x of ['Ventas', 'Customer Success']) if (!waText.includes(x)) throw new Error('card WhatsApp sin ' + x);
    if (!(await page.locator('[data-testid="card-account-ig-1"]').innerText()).includes('@tiendademo')) throw new Error('card IG sin @usuario');
    const tt = page.locator('[data-testid="card-account-tt-1"]');
    await tt.getByText('@tienda.tiktok').waitFor({ timeout: 15_000 });
    if (ttProfileCalls.length !== 1) throw new Error('perfil TikTok pedido ' + ttProfileCalls.length + ' veces');
    for (const k of ['pn-ventas', 'pn-cs', 'ig-1', 'tt-1']) await page.locator(`[data-testid="unlink-${k}"]`).waitFor();
    for (const ch of ['whatsapp', 'instagram', 'tiktok']) {
      const href = await page.locator(`[data-testid="add-another-${ch}"]`).getAttribute('href');
      if (!href || !href.includes('add=1')) throw new Error('add-another ' + ch + ': ' + href);
    }
    if (await page.getByText('Desvincular', { exact: true }).count()) throw new Error('queda texto «Desvincular» suelto');
    if (await page.locator('[data-testid="connected-accounts"]').count()) throw new Error('sigue la sección «Nombre y color» en Conectar');
    // Tabla: check, nombre y papelera alineados en columnas, pegados a la izquierda.
    const rows = [wa.locator('[data-testid="card-account-pn-ventas"]'), wa.locator('[data-testid="card-account-pn-cs"]')];
    const boxes = [];
    for (const r of rows) {
      boxes.push({
        icon: await r.locator('ui-icon, svg').first().boundingBox(),
        name: await r.locator('span').first().boundingBox(),
        trash: await r.locator('button').boundingBox(),
      });
    }
    const card = await wa.boundingBox();
    for (const k of ['icon', 'name', 'trash']) {
      if (Math.abs(boxes[0][k].x - boxes[1][k].x) > 1) throw new Error(k + ' desalineado: ' + boxes[0][k].x + ' vs ' + boxes[1][k].x);
    }
    if (boxes[0].icon.x - card.x > 40) throw new Error('lista no está a la izquierda: ' + (boxes[0].icon.x - card.x));
    await caption('Cada red muestra sus cuentas, con papelera y «Conectar otra cuenta» · TikTok ya muestra su @usuario');
    await page.waitForTimeout(1500);
    await shot('conectar-cards');
  });

  await step('La papelera pide confirmar antes de desvincular', async () => {
    await page.locator('[data-testid="unlink-pn-cs"]').click();
    const dialog = page.locator('[role="dialog"], [role="alertdialog"]').getByText('¿Desvincular Customer Success?');
    await dialog.waitFor({ timeout: 10_000 });
    await caption('Papelera → «¿Desvincular Customer Success?» con Cancelar / Desvincular');
    await page.waitForTimeout(1200);
    await shot('confirmar-desvincular');
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await dialog.waitFor({ state: 'hidden', timeout: 10_000 });
    await page.locator('[data-testid="card-account-pn-cs"]').waitFor();
  });

  await step('«Conectar otra cuenta» de Instagram abre la conexión aunque ya haya una', async () => {
    await page.locator('[data-testid="add-another-instagram"]').click();
    await page.waitForURL(/connect\/instagram\?add=1/, { timeout: 30_000 });
    await page.locator('[data-testid="add-account-hint"]').waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Conectar Instagram' }).waitFor();
    await caption('Pantalla de Instagram en modo «otra cuenta»: botón Conectar + aviso');
    await page.waitForTimeout(1200);
    await shot('conectar-otra-instagram');
    await page.goto(`${BASE}/admin/chat/conversations`);
    await page.locator('[data-testid="account-filter"]').waitFor({ timeout: 60_000 });
  });

  await step('⋮ → «Personalizar canales» abre el panel lateral derecho', async () => {
    await page.getByTitle('Más opciones').click();
    await page.locator('[data-testid="menu-customize-channels"]').click();
    const drawer = page.locator('[data-testid="channels-drawer"] [role="dialog"]');
    await drawer.waitFor({ timeout: 10_000 });
    const box = await drawer.boundingBox();
    const vw = page.viewportSize().width;
    if (Math.abs(box.x + box.width - vw) > 2) throw new Error('el panel no sale del lado derecho');
    for (const k of ['pn-ventas', 'pn-cs', 'ig-1', 'tt-1']) await drawer.locator(`[data-testid="account-row-${k}"]`).waitFor();
    await caption('Menú ⋮ → «Personalizar canales»: panel a la derecha, sobre la bandeja');
    await page.waitForTimeout(1200);
    await shot('panel-personalizar');
  });

  await step('Ponerle nombre y color a la cuenta de Instagram', async () => {
    const row = page.locator('[data-testid="channels-drawer"] [data-testid="account-row-ig-1"]');
    await row.locator('[data-testid="edit-account"]').click();
    await row.locator('[data-testid="account-label-input"]').fill('Instagram tienda');
    await row.locator('[data-testid="color-db2777"]').click();
    await caption('Nombre «Instagram tienda» y color rosado');
    await page.waitForTimeout(900);
    await shot('editar-cuenta');
    await row.locator('[data-testid="save-account"]').click();
    await page.waitForTimeout(1000);
    const saved = settings[0] || {};
    if (saved.channel !== 'instagram' || saved.account_key !== 'ig-1' || saved.label !== 'Instagram tienda' || saved.color !== '#db2777') {
      throw new Error('guardado: ' + JSON.stringify(saved));
    }
    const chip = await row.locator('[data-testid="account-chip"]').innerText();
    if (!chip.includes('Instagram tienda')) throw new Error('chip: ' + chip);
    await shot('cuenta-guardada');
    await page.locator('[data-testid="channels-drawer-close"]').click();
    await page.locator('[data-testid="channels-drawer"]').waitFor({ state: 'hidden' });
    const listChip = page.locator('[data-testid="account-chip"]').filter({ hasText: 'Instagram tienda' }).first();
    await listChip.waitFor({ timeout: 10_000 });
    await caption('Cerrado: los chats de Instagram ya se marcan «Instagram tienda»');
    await page.waitForTimeout(1200);
    await shot('bandeja-con-nombre');
  });

  await caption('');
  await ctx.close();

  // Regresión: tienda con UNA sola cuenta → sin filtro ni chips (como antes).
  const one = await newPage(browser, { accounts: [ACCOUNTS[0]], chats: CHATS.filter((c) => c.channel_account_id === 'pn-ventas'), video: false });
  await step('Tienda con un solo número: la bandeja se ve igual que antes', async () => {
    await one.page.goto(`${BASE}/admin/chat/conversations`);
    await one.page.getByText('Prueba Didier').first().waitFor({ timeout: 90_000 });
    await one.page.waitForTimeout(1500);
    const filter = await one.page.locator('[data-testid="account-filter"]').count();
    const chips = await one.page.locator('[data-testid="account-chip"]').count();
    if (filter || chips) throw new Error(`filtro=${filter} chips=${chips}`);
    await one.page.locator('li[role="button"]').first().click();
    await one.page.waitForTimeout(800);
    if (await one.page.locator('[data-testid="replying-from"]').count()) throw new Error('muestra "Respondiendo desde"');
    await shot('una-sola-cuenta', one.page);
  });
  await one.ctx.close();
  await browser.close();

  const video = fs.readdirSync(OUT).find((f) => f.endsWith('.webm'));
  if (video) fs.renameSync(path.join(OUT, video), path.join(OUT, 'varias-cuentas.webm'));
  console.log(results.join('\n'));
  if (errors.length) console.log('Errores de página:', [...new Set(errors)].slice(0, 5));
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
