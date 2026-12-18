// Modal "¿Quieres que Otto retome la conversación?" (pedido de Nicolas,
// 2026-12-18). Al prender el interruptor "Agente IA" en un chat de WhatsApp
// de la tienda de soporte donde el cliente quedó esperando, la bandeja pregunta
// antes de que Otto le responda. La respuesta viaja en el header
// `x-agent-resume: yes|no` que lee el trigger chats_agent_resume_reply
// (migración 20261218150000_agent_resume_header.sql, probada contra la BD en
// una transacción con rollback).
//
// Backend falso (mock.js): chats de prueba, ningún mensaje sale a nadie.
//   npx nx serve catalogohoy --port 4200
//   CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-resume node scripts/cuba/agent-resume-modal.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-resume');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const results = [];
let n = 0;

const now = Date.now();
const iso = (msAgo) => new Date(now - msAgo).toISOString();
const TENANT = { id: 6, name: 'CatalogoHoy Soporte (prueba)', slug: 'catalogohoy', plan: 'avanzado', plan_id: 'avanzado', country_code: 'VE', plans: { id: 'avanzado', name: 'Avanzado', price: 25, is_free: false, position: 3 } };
const chat = (id, name, last, mine, ago) => ({
  id, tenant_id: 6, customer_name: name, customer_phone: '58412000' + id, channel: 'whatsapp', channel_account_id: 'pn-soporte',
  last_message: last, last_message_at: iso(ago), last_message_is_mine: mine, unread_count: 0,
  created_at: iso(86_400_000 * 3), agent_enabled: false, tags: [], internal_notes: [],
});
const CHATS = [
  chat(801, 'Prueba Espera', '¿Y cuánto cuesta el plan Pro?', false, 60_000),
  chat(802, 'Prueba Respondido', 'Listo, ya te lo activé 🙌', true, 600_000),
];
const msg = (id, chatId, content, mine, ago, extra = {}) => ({ id, chat_id: chatId, content, is_mine: mine, created_at: iso(ago), message_type: 'text', ...extra });
const MESSAGES = {
  801: [
    msg(9001, 801, 'Hola, quiero saber de los planes', false, 900_000),
    msg(9002, 801, '¡Hola! Te atiende el equipo 👋 ¿Qué necesitas saber?', true, 800_000),
    msg(9003, 801, '¿Y cuánto cuesta el plan Pro?', false, 60_000),
  ],
  802: [
    msg(9011, 802, '¿Me activan la tienda?', false, 700_000),
    msg(9012, 802, 'Listo, ya te lo activé 🙌', true, 600_000),
  ],
};
const eqParam = (url, key) => (url.searchParams.get(key) || '').replace(/^eq\./, '') || null;

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const W = 1360, H = 860;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir: OUT, size: { width: W, height: H } } });
  await ctx.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div');
      cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:16px;bottom:16px;background:rgba(17,24,39,.92);color:#fff;font:600 15px/1.35 system-ui,sans-serif;padding:9px 14px;border-radius:12px;max-width:380px;display:none;pointer-events:none';
      document.body.appendChild(cap);
      // Sin Supabase real el websocket se cae y el aviso de "tiempo real" tapa el interruptor.
      const st = document.createElement('style');
      st.textContent = '.bg-amber-100.border-amber-300.rounded-full{display:none!important}';
      document.head.appendChild(st);
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const patches = []; // { chatId, body, resume }
  const sends = [];
  await setupMock(page, {
    routes: {
      '/rest/v1/users_tenants': (route) => route.fulfill({ json: [{ tenant_id: 6, is_default: true, role: 'owner', tenants: TENANT }] }),
      '/rest/v1/rpc/get_my_profile_with_tenants': (route) => route.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...TENANT, role: 'owner', is_default: true }] } }),
      '/rest/v1/rpc/get_my_tenant': (route) => route.fulfill({ json: 6 }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? TENANT : [TENANT] }),
      '/rest/v1/whatsapp_accounts': (route) => route.fulfill({ json: [{ id: 1, tenant_id: 6, phone_number: '+58 412-0000000', display_name: 'Soporte', phone_number_id: 'pn-soporte', status: 'active', created_at: iso(9e9) }] }),
      '/rest/v1/inbox_agents': (route, req, url, db, single) => {
        const row = { tenant_id: 6, name: 'Asistente', enabled: true, channels: ['whatsapp'], onboarded_at: iso(9e8) };
        return route.fulfill({ json: single ? row : [row] });
      },
      '/rest/v1/inbox_accounts': (route) => route.fulfill({ json: [{ tenant_id: 6, channel: 'whatsapp', account_key: 'pn-soporte', label: 'Soporte', color: '#3b6ef6', handle: '+58 412-0000000', name: 'Soporte', status: 'active', can_send: true, created_at: iso(9e9) }] }),
      '/rest/v1/chats': (route, req, url, db, single) => {
        const id = Number(eqParam(url, 'id'));
        if (req.method() === 'PATCH') {
          const body = JSON.parse(req.postData() || '{}');
          if ('agent_enabled' in body) {
            patches.push({ chatId: id, body, resume: req.headers()['x-agent-resume'] ?? null });
            const c = CHATS.find((x) => x.id === id); if (c) c.agent_enabled = body.agent_enabled;
          }
          return route.fulfill({ status: 204, body: '' });
        }
        if (req.method() !== 'GET') return route.fulfill({ status: 204, body: '' });
        const rows = id ? CHATS.filter((c) => c.id === id) : CHATS;
        return route.fulfill({ json: single ? rows[0] ?? null : rows });
      },
      '/rest/v1/chat_messages': (route, req, url, db, single) => {
        const rows = MESSAGES[Number(eqParam(url, 'chat_id'))] ?? [];
        return route.fulfill({ json: single ? rows[0] ?? null : rows });
      },
      '/functions/v1/wa-send': (route, req) => { sends.push(req.postData()); return route.fulfill({ status: 500, json: { error: 'bloqueado en la prueba' } }); },
    },
  });

  const caption = (t) => page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t);
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); await shot('error'); }
  };
  const sw = () => page.locator('[data-testid="agent-switch"]');
  const isOn = async () => (await sw().getAttribute('aria-checked')) === 'true';
  const dialog = () => page.locator('.p-dialog', { hasText: '¿Quieres que Otto retome la conversación?' });
  const clickSwitch = async () => { const b = await sw().boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 }); await sw().click(); };
  const clickBtn = async (text) => { const b = page.locator('.p-dialog button', { hasText: text }); const bb = await b.boundingBox(); await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 12 }); await page.waitForTimeout(400); await b.click(); };

  await step('Abrir el chat donde el cliente quedó esperando, con Otto apagado', async () => {
    await page.goto(`${BASE}/admin/chat/conversations`);
    await page.getByText('Prueba Espera').first().waitFor({ timeout: 90_000 });
    await page.locator('li[role="button"]', { hasText: 'Prueba Espera' }).first().click();
    await sw().waitFor({ timeout: 20_000 });
    if (await isOn()) throw new Error('el interruptor arrancó encendido');
    await caption('El cliente escribió y nadie le respondió. Otto está apagado.');
    await page.waitForTimeout(1500);
    await shot('chat-esperando-otto-apagado');
  });

  await step('Prender el interruptor muestra el modal y todavía no cambia nada', async () => {
    await caption('Prendo el interruptor "Agente IA"…');
    await clickSwitch();
    await dialog().waitFor({ timeout: 5000 });
    const txt = await dialog().innerText();
    for (const t of ['Sí, que responda', 'No, solo encender', 'esperando respuesta']) if (!txt.includes(t)) throw new Error('falta en el modal: ' + t);
    if (patches.length) throw new Error('se guardó antes de responder el modal');
    await caption('…y antes de nada pregunta si Otto retoma');
    await page.waitForTimeout(1500);
    await shot('modal-otto-retoma');
  });

  await step('"No, solo encender": queda encendido sin que Otto responda (header x-agent-resume: no)', async () => {
    await clickBtn('No, solo encender');
    await page.waitForTimeout(1200);
    if (!(await isOn())) throw new Error('el interruptor no quedó encendido');
    const p = patches.at(-1);
    if (!p || p.chatId !== 801 || p.body.agent_enabled !== true || p.resume !== 'no') throw new Error('update: ' + JSON.stringify(patches));
    await page.getByText('Otto quedó encendido').first().waitFor({ timeout: 4000 });
    await caption('Elegí "No": Otto queda encendido para el próximo mensaje');
    await shot('no-solo-encender');
  });

  await step('Apagar no pregunta nada', async () => {
    await page.waitForTimeout(1500);
    await clickSwitch();
    await page.waitForTimeout(900);
    if (await isOn()) throw new Error('no se apagó');
    if (await dialog().isVisible()) throw new Error('salió el modal al apagar');
    const p = patches.at(-1);
    if (p.body.agent_enabled !== false || p.resume !== null) throw new Error('update al apagar: ' + JSON.stringify(p));
    await caption('Apagar es directo, sin modal');
    await shot('apagado-sin-modal');
  });

  await step('Cerrar el modal (Esc) deja el interruptor apagado y no guarda nada', async () => {
    const before = patches.length;
    await clickSwitch();
    await dialog().waitFor({ timeout: 5000 });
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1000);
    if (await dialog().isVisible()) {
      await page.locator('.p-dialog .p-dialog-close-button, .p-dialog [aria-label="Close"]').first().click();
      await page.waitForTimeout(800);
    }
    if (await isOn()) throw new Error('quedó encendido al cerrar el modal');
    if (patches.length !== before) throw new Error('guardó al cerrar el modal');
    await caption('Si cierro el modal, todo queda como estaba');
    await shot('cerrar-modal-sin-cambios');
  });

  await step('"Sí, que responda": se prende y Otto retoma (header x-agent-resume: yes)', async () => {
    await clickSwitch();
    await dialog().waitFor({ timeout: 5000 });
    await caption('Ahora elijo "Sí"');
    await page.waitForTimeout(900);
    await clickBtn('Sí, que responda');
    await page.waitForTimeout(1200);
    if (!(await isOn())) throw new Error('el interruptor no quedó encendido');
    const p = patches.at(-1);
    if (p.chatId !== 801 || p.body.agent_enabled !== true || p.resume !== 'yes') throw new Error('update: ' + JSON.stringify(p));
    await page.getByText('Otto retomó la conversación').first().waitFor({ timeout: 4000 });
    await caption('Elegí "Sí": Otto le responde al último mensaje del cliente');
    await shot('si-otto-retoma');
  });

  await step('Chat donde el último mensaje es nuestro: se prende directo, sin modal', async () => {
    await page.waitForTimeout(1200);
    await page.locator('li[role="button"]', { hasText: 'Prueba Respondido' }).first().click();
    await page.getByText('Listo, ya te lo activé').last().waitFor({ timeout: 10_000 });
    await page.waitForTimeout(800);
    if (await isOn()) throw new Error('arrancó encendido');
    await clickSwitch();
    await page.waitForTimeout(1000);
    if (await dialog().isVisible()) throw new Error('salió el modal sin cliente esperando');
    if (!(await isOn())) throw new Error('no se encendió');
    const p = patches.at(-1);
    if (p.chatId !== 802 || p.body.agent_enabled !== true || p.resume !== null) throw new Error('update: ' + JSON.stringify(p));
    await caption('Si el cliente no está esperando, no hay nada que retomar: sin modal');
    await shot('sin-cliente-esperando-sin-modal');
  });

  await step('La prueba no envió ningún mensaje', async () => { if (sends.length) throw new Error('envíos: ' + sends.length); });

  await page.waitForTimeout(1500);
  await ctx.close();
  await browser.close();
  const vids = fs.readdirSync(OUT).filter((f) => f.endsWith('.webm'));
  if (vids[0]) fs.renameSync(path.join(OUT, vids[0]), path.join(OUT, 'otto-retoma-modal.webm'));
  console.log(results.join('\n'));
  if (errors.length) console.log('Errores de página:\n' + errors.join('\n'));
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
