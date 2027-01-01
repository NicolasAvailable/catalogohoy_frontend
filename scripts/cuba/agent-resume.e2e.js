// "Reanudar IA" en la bandeja (pedido de Nicolas 2026-12-11).
// Un chat de WhatsApp con el agente en pausa (respondió una persona) muestra el
// aviso "El agente IA está en pausa" con el botón "Reanudar IA". Al tocarlo:
// se guarda agent_enabled=true, sale el aviso de confirmación, el interruptor
// queda prendido y sigue prendido al cambiar de chat y volver. En producción el
// trigger chats_agent_resume_reply hace que el agente lea el chat y responda si
// el cliente quedó esperando; aquí se muestra con la respuesta real que Otto
// mandó en la prueba al chat de Nicolas (REAL_REPLY), sin escribirle a nadie.
//
// Backend falso (mock.js): tienda de soporte (tenant 6), chats de prueba.
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-resume node scripts/cuba/agent-resume.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-resume');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const REAL_REPLY = process.env.REAL_REPLY ||
  'Sí se puede. Con el plan Avanzado puede tener hasta 2 catálogos, y si necesita más, puede sumar catálogos adicionales como complemento. Cuántos catálogos le gustaría manejar?';

const now = Date.now();
const iso = (msAgo) => new Date(now - msAgo).toISOString();
const TENANT = { id: 6, name: 'CatalogoHoy Company', slug: 'catalogohoy', plan: 'avanzado', plan_id: 'avanzado', country_code: 'VE' };

const chat = (id, name, phone, last, ago, agent, mine = false) => ({
  id, tenant_id: 6, customer_name: name, customer_phone: phone, channel: 'whatsapp', channel_account_id: '1543800455484147',
  external_user_id: null, customer_username: null, last_message: last, last_message_at: iso(ago), last_message_is_mine: mine,
  unread_count: 0, created_at: iso(86_400_000 * 2), agent_enabled: agent, tags: [], internal_notes: [],
});
const CHATS = [
  chat(701, 'Prueba Nicolás', '584124807708', '[prueba reanudar] puedo tener varios catalogos con un mismo plan?', 60_000, false),
  chat(702, 'Prueba Lore', '584120000011', 'Gracias!', 600_000, true, true),
];
const MESSAGES = {
  701: [
    { id: 9701, chat_id: 701, content: 'hola', is_mine: false, created_at: iso(300_000), message_type: 'text' },
    { id: 9702, chat_id: 701, content: 'Hola! En qué le podemos ayudar hoy?', is_mine: true, created_at: iso(240_000), message_type: 'text', delivery_status: 'read' },
    { id: 9703, chat_id: 701, content: '[prueba reanudar] puedo tener varios catalogos con un mismo plan?', is_mine: false, created_at: iso(60_000), message_type: 'text' },
  ],
  702: [{ id: 9704, chat_id: 702, content: 'Gracias!', is_mine: false, created_at: iso(600_000), message_type: 'text' }],
};
const eqParam = (url, key) => (url.searchParams.get(key) || '').replace(/^eq\./, '') || null;

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const W = 1360, H = 860;
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: W, height: H } } });
  await ctx.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div');
      cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:16px;bottom:16px;background:rgba(17,24,39,.92);color:#fff;font:600 15px/1.35 system-ui,sans-serif;padding:9px 14px;border-radius:12px;max-width:360px;display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const patches = [];

  await setupMock(page, { log: !!process.env.LOG,
    routes: {
      '/rest/v1/users_tenants': (route, req, url, db, single) => route.fulfill({ json: single ? { tenant_id: 6, is_default: true, role: 'owner', tenants: TENANT } : [{ tenant_id: 6, is_default: true, role: 'owner', tenants: TENANT }] }),
      '/rest/v1/rpc/get_my_profile_with_tenants': (route) => route.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...TENANT, role: 'owner', is_default: true }] } }),
      '/rest/v1/tenants': (route, req, url, db, single) => route.fulfill({ json: single ? TENANT : [TENANT] }),
      '/rest/v1/whatsapp_accounts': (route) => route.fulfill({ json: [{ id: 1, tenant_id: 6, phone_number: '+58 414-4893123', display_name: 'Nicolás Soto', phone_number_id: '1543800455484147', status: 'active', created_at: iso(9e9) }] }),
      '/rest/v1/inbox_accounts': (route) => route.fulfill({ json: [{ tenant_id: 6, channel: 'whatsapp', account_key: '1543800455484147', label: null, color: null, handle: '+58 414-4893123', name: 'Nicolás Soto', status: 'active', can_send: true, created_at: iso(9e9) }] }),
      '/rest/v1/inbox_agents': (route, req, url, db, single) => {
        const row = { tenant_id: 6, name: 'Otto', traits: [], personality: '', use_emojis: true, response_length: 'corto', image_reading: true, order_status: true, channels: ['whatsapp', 'instagram', 'tiktok'], enabled: true, onboarded_at: iso(9e8) };
        return route.fulfill({ json: single ? row : [row] });
      },
      '/rest/v1/chats': (route, req, url, db, single) => {
        const id = Number(eqParam(url, 'id'));
        if (req.method() === 'PATCH') {
          const body = JSON.parse(req.postData() || '{}');
          patches.push({ id, ...body });
          const c = CHATS.find((x) => x.id === id);
          if (c) Object.assign(c, body);
          // En prod el trigger hace que el agente responda; aquí se agrega la
          // respuesta real que dio Otto en la prueba con el WhatsApp de Nicolas.
          if (id === 701 && body.agent_enabled === true) {
            MESSAGES[701].push({ id: 9799, chat_id: 701, content: REAL_REPLY, is_mine: true, created_at: new Date().toISOString(), message_type: 'text', delivery_status: 'delivered' });
            Object.assign(c, { last_message: REAL_REPLY, last_message_is_mine: true });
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
    },
  });

  const results = [];
  let n = 0;
  const caption = (t) => page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t);
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
  const step = async (name, fn) => { try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); await shot('error'); } };
  const row = (name) => page.locator('li[role="button"]', { hasText: name }).first();
  const sw = page.locator('[data-testid="agent-switch"]');

  await step('El chat con el agente en pausa muestra "Reanudar IA"', async () => {
    await page.goto(`${BASE}/admin/chat/conversations`);
    await row('Prueba Nicolás').waitFor({ timeout: 90_000 });
    await row('Prueba Nicolás').click();
    await page.locator('[data-testid="agent-paused-banner"]').waitFor({ timeout: 20_000 });
    if ((await sw.getAttribute('aria-checked')) !== 'false') throw new Error('el interruptor debería estar apagado');
    await caption('Respondiste tú: el agente quedó en pausa en este chat');
    await page.waitForTimeout(1500);
    await shot('pausado-con-boton');
  });

  await step('Tocar "Reanudar IA" prende el agente y avisa', async () => {
    const btn = page.locator('[data-testid="agent-resume"]');
    await btn.hover();
    await page.waitForTimeout(600);
    await btn.click();
    await page.getByText('El agente IA retomó la conversación').first().waitFor({ timeout: 10_000 });
    if (!patches.some((p) => p.id === 701 && p.agent_enabled === true)) throw new Error('no se guardó agent_enabled=true');
    if ((await sw.getAttribute('aria-checked')) !== 'true') throw new Error('el interruptor no quedó prendido');
    if (await page.locator('[data-testid="agent-paused-banner"]').count()) throw new Error('el aviso de pausa sigue visible');
    await caption('Reanudado: el cliente estaba esperando, el agente lee el chat y responde');
    await page.waitForTimeout(1500);
    await shot('reanudado-toast');
  });

  await step('Cambiar de chat y volver: el agente sigue prendido', async () => {
    await row('Prueba Lore').click();
    await page.waitForTimeout(1200);
    await caption('Voy a otro chat…');
    await shot('otro-chat');
    await row('Prueba Nicolás').click();
    await page.waitForTimeout(1500);
    if ((await sw.getAttribute('aria-checked')) !== 'true') throw new Error('se apagó al volver');
    await caption('…y al volver sigue prendido');
    await page.waitForTimeout(1200);
    await shot('vuelve-sigue-prendido');
  });

  await step('La respuesta del agente aparece en el chat', async () => {
    await page.reload();
    await row('Prueba Nicolás').waitFor({ timeout: 90_000 });
    await row('Prueba Nicolás').click();
    await page.getByText('Con el plan Avanzado puede tener hasta 2 catálogos').first().waitFor({ timeout: 15_000 });
    await caption('Respuesta real de Otto en la prueba con el WhatsApp de Nicolas');
    await page.waitForTimeout(2000);
    await shot('respuesta-agente');
  });

  await caption('');
  await page.waitForTimeout(500);
  await ctx.close();
  await browser.close();
  const vids = fs.readdirSync(OUT).filter((f) => f.endsWith('.webm'));
  if (vids[0]) fs.renameSync(path.join(OUT, vids[0]), path.join(OUT, 'reanudar-ia.webm'));
  console.log(results.join('\n'));
  if (errors.length) console.log('pageerrors:', errors.slice(0, 5).join(' | '));
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
