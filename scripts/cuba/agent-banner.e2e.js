// Aviso del estado del agente IA en el chat (banner "responde la IA" / "responde tú").
//
// Corre contra el dev server local con backend falso (mock.js) como la tienda de
// soporte (tenant 6, beta del agente). Las conversaciones son de prueba ("Nicolas
// (prueba ...)"), los cambios al interruptor se guardan en memoria y cualquier envío
// se bloquea: no se le escribe a nadie ni se toca producción.
//
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-agent-banner node scripts/cuba/agent-banner.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-agent-banner');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const T = { id: 6, name: 'CatalogoHoy Soporte', slug: 'catalogohoy', plan: 'avanzado', country_code: 'VE' };
const results = [];
let n = 0;

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    locale: 'es-ES',
    deviceScaleFactor: 2,
    recordVideo: { dir: OUT, size: { width: 1280, height: 820 } },
  });
  await ctx.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const cap = document.createElement('div');
      cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:16px;bottom:16px;background:rgba(17,24,39,.92);color:#fff;font:600 15px/1.35 system-ui,sans-serif;padding:9px 14px;border-radius:12px;max-width:340px;display:none';
      document.body.appendChild(cap);
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
  const mk = (id, name, agent, ago) => ({
    id, tenant_id: 6, customer_name: name, customer_phone: '58412000000' + id % 10, channel: 'whatsapp',
    last_message: 'Hola, ¿cómo activo el catálogo?', last_message_at: iso(ago), last_message_is_mine: false,
    unread_count: 0, created_at: iso(86_400_000), agent_enabled: agent,
  });
  const chats = [mk(701, 'Nicolas (prueba IA encendida)', true, 60_000), mk(702, 'Nicolas (prueba IA apagada)', false, 120_000)];
  const agent = { tenant_id: 6, enabled: true, channels: ['whatsapp', 'instagram', 'tiktok'], onboarded_at: iso(9e8), name: 'Otto' };
  const blocked = [];
  const send = (route, single, data) => route.fulfill({ json: single ? (Array.isArray(data) ? data[0] ?? null : data) : data });

  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': (r, q, u, db, single) => send(r, single, [T]),
      '/rest/v1/users_tenants': (r, q, u, db, single) => send(r, single, [{ tenant_id: 6, is_default: true, role: 'owner', tenants: T }]),
      '/rest/v1/rpc/get_my_profile_with_tenants': (r) => r.fulfill({ json: { user: { id: 1, name: 'Demo', email: 'demo@catalogohoy.com' }, tenants: [{ ...T, role: 'owner', is_default: true }] } }),
      '/rest/v1/whatsapp_accounts': (r) => r.fulfill({ json: [{ id: 1, tenant_id: 6, phone_number: '+58 412 0000000', display_name: 'Soporte', status: 'active', created_at: iso(9e8) }] }),
      '/rest/v1/inbox_agents': (r, q, u, db, single) => send(r, single, [agent]),
      '/rest/v1/chats': (r, req, url, db, single) => {
        if (req.method() === 'PATCH') {
          const id = Number((url.searchParams.get('id') || '').replace('eq.', ''));
          const c = chats.find((x) => x.id === id);
          if (c) Object.assign(c, JSON.parse(req.postData() || '{}'));
          return r.fulfill({ status: 204, body: '' });
        }
        const id = url.searchParams.get('id');
        const rows = id ? chats.filter((c) => `eq.${c.id}` === id) : chats;
        return send(r, single, rows);
      },
      '/rest/v1/chat_messages': (r, req, url, db, single) => {
        const cid = Number((url.searchParams.get('chat_id') || '').replace('eq.', ''));
        const m = [{ id: cid * 10, chat_id: cid, content: 'Hola, ¿cómo activo el catálogo?', is_mine: false, created_at: iso(60_000), message_type: 'text', status: 'read' }];
        return send(r, single, m);
      },
    },
  });
  await page.route(/\/functions\/v1\/(wa-send|ig-send|fb-send|tiktok-send|send-whatsapp)/, (r) => { blocked.push(r.request().url()); return r.abort(); });

  const caption = (t) => page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t);
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); await shot('error'); }
  };
  const banner = page.locator('[data-testid="agent-state-banner"]');
  const open = async (name) => { await page.getByText(name).first().click(); await page.waitForTimeout(1200); };

  await step('Chat con la IA encendida → aviso azul "responde la IA"', async () => {
    await page.goto(`${BASE}/admin/chat/conversations`);
    await open('Nicolas (prueba IA encendida)');
    await caption('Chat con el agente IA encendido');
    await banner.waitFor({ timeout: 15000 });
    if ((await banner.getAttribute('data-state')) !== 'on') throw new Error('estado ' + (await banner.getAttribute('data-state')));
    await page.waitForTimeout(1200);
    await shot('ia-encendida');
  });

  await step('Chat con la IA apagada → aviso ámbar "responde tú" con botón Encender', async () => {
    await open('Nicolas (prueba IA apagada)');
    await caption('Chat con el agente IA apagado: te avisa que respondas tú');
    await banner.waitFor({ timeout: 10000 });
    if ((await banner.getAttribute('data-state')) !== 'off') throw new Error('estado ' + (await banner.getAttribute('data-state')));
    if (!(await page.locator('[data-testid="agent-banner-enable"]').isVisible())) throw new Error('sin botón Encender');
    await page.waitForTimeout(1200);
    await shot('ia-apagada');
  });

  await step('Tocar "Encender" → el aviso pasa a azul', async () => {
    await caption('Toco "Encender" en el aviso');
    await page.locator('[data-testid="agent-banner-enable"]').click();
    await page.waitForTimeout(1500);
    if ((await banner.getAttribute('data-state')) !== 'on') throw new Error('no cambió a on');
    if (!chats[1].agent_enabled) throw new Error('no se guardó agent_enabled');
    await shot('encendida-desde-aviso');
  });

  await step('Apagar con el interruptor → vuelve el aviso ámbar', async () => {
    await caption('Apago con el interruptor de arriba');
    // Con el backend falso no hay tiempo real y sale el aviso "Reconectando" encima del
    // interruptor: se dispara el click directo para que no lo tape.
    await page.locator('[data-testid="agent-switch"]').dispatchEvent('click');
    await page.waitForTimeout(1500);
    if ((await banner.getAttribute('data-state')) !== 'off') throw new Error('no volvió a off');
    await shot('apagada-con-interruptor');
  });

  await step('Cerrar con la X → desaparece y no vuelve al cambiar de chat', async () => {
    await caption('Cierro el aviso con la X');
    await page.locator('[data-testid="agent-banner-close"]').click();
    await page.waitForTimeout(800);
    if (await banner.isVisible()) throw new Error('sigue visible');
    await shot('cerrado');
    await open('Nicolas (prueba IA encendida)');
    await open('Nicolas (prueba IA apagada)');
    if (await banner.isVisible()) throw new Error('volvió a salir');
  });

  await step('Si el estado cambia, el aviso vuelve a salir', async () => {
    await caption('Si lo enciendo de nuevo, vuelve el aviso (estado nuevo)');
    // Con el backend falso no hay tiempo real y sale el aviso "Reconectando" encima del
    // interruptor: se dispara el click directo para que no lo tape.
    await page.locator('[data-testid="agent-switch"]').dispatchEvent('click');
    await page.waitForTimeout(1500);
    if ((await banner.getAttribute('data-state')) !== 'on') throw new Error('no salió el aviso on');
    await shot('vuelve-con-estado-nuevo');
  });

  await step('Agente pausado en todos los chats → aviso "pausado"', async () => {
    agent.enabled = false;
    await page.reload();
    await open('Nicolas (prueba IA encendida)');
    await caption('Agente pausado en toda la bandeja');
    await banner.waitFor({ timeout: 10000 });
    if ((await banner.getAttribute('data-state')) !== 'paused') throw new Error('estado ' + (await banner.getAttribute('data-state')));
    await page.waitForTimeout(1200);
    await shot('pausado-en-todos');
  });

  await caption('');
  await ctx.close();
  await browser.close();
  const vid = fs.readdirSync(OUT).find((f) => f.endsWith('.webm'));
  if (vid) fs.renameSync(path.join(OUT, vid), path.join(OUT, 'aviso-agente.webm'));
  console.log(results.join('\n'));
  console.log('envíos bloqueados:', blocked.length, '| errores de página:', errors.length ? errors : 0);
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
