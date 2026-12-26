// Graba los 3 clips del paso a paso "Registro de clientes" (CAT-239) que sale
// al activarlo desde Clientes o Editar catálogo. Se guardan en
// apps/catalogohoy/public/tours/customer-signup/<n>.mp4 (800x500, en bucle).
//
//  1. Catálogo: "Mi cuenta" → correo → código → nombre y WhatsApp.
//  2. Checkout que se llena solo con la cuenta del cliente.
//  3. Clientes: filtro "Con cuenta".
//
// El catálogo es el de la tienda demo Motorhub (891) en solo lectura; la
// entrada con código (edge buyer-auth) y la cuenta del comprador son falsas:
// no se envían correos ni se escribe nada en prod. El admin usa el backend
// falso de scripts/cuba/mock.js con clientes inventados.
//
//   npx nx serve catalogohoy --port 4300
//   CHROME_PATH=/opt/pw-browsers/chromium BASE=http://localhost:4300 node scripts/customer-signup-tour/record-clips.js [1 2 3]
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { setupMock } = require('../cuba/mock');

const BASE = process.env.BASE || 'http://localhost:4200';
const DEST = process.env.DEST || path.join(__dirname, '../../apps/catalogohoy/public/tours/customer-signup');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'signup-clips-'));
const W = 1280, H = 800;
const OUT_W = 800, OUT_H = 500;
const DEMO_SLUG = 'motorhub';
const DEMO_TENANT = 891;
const TOKEN = 'demo-token-clip';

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

const helpers = (page, start = { x: 320, y: 200 }) => {
  let pos = { ...start };
  const moveTo = async (loc, dx = 0, dy = 0) => {
    await loc.waitFor({ state: 'visible', timeout: 30000 });
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    const to = { x: b.x + b.width / 2 + dx, y: b.y + b.height / 2 + dy };
    const steps = 26;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      await page.mouse.move(pos.x + (to.x - pos.x) * e, pos.y + (to.y - pos.y) * e);
      await page.waitForTimeout(16);
    }
    pos = to;
  };
  const click = async (loc, wait = 900) => { await moveTo(loc); await page.waitForTimeout(220); await page.mouse.down(); await page.waitForTimeout(90); await page.mouse.up(); await page.waitForTimeout(wait); };
  const type = (text, delay = 70) => page.keyboard.type(text, { delay });
  const park = async (x, y) => { pos = { x, y }; await page.mouse.move(x, y); };
  return { moveTo, click, type, park, wait: (ms) => page.waitForTimeout(ms) };
};

const ACCOUNT = { id: 77, tenantId: DEMO_TENANT, email: 'ana.prueba@example.com', name: 'Ana Prueba', phone: '+58 4141234567', address: 'Av. Principal, Torre Demo, piso 3', document: null, createdAt: '2026-12-01T00:00:00Z' };

/** Catálogo demo en solo lectura + cuenta del comprador falsa. */
async function setupStorefront(page, { loggedIn, profileComplete, noVerify = false, required = null, guest = false, account: startAccount = null }) {
  let account = loggedIn ? { ...ACCOUNT, ...(startAccount ?? {}) } : null;
  // Logo y portada de la demo (placehold.co) dibujados aquí, sin pedirlos afuera.
  await page.route(/^https:\/\/placehold\.co\//, (r) => {
    const logo = /512x512/.test(r.request().url());
    const svg = logo
      ? '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#ea580c"/><text x="256" y="300" font-family="Arial,sans-serif" font-weight="700" font-size="170" fill="#fff" text-anchor="middle">MH</text></svg>'
      : '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="600"><defs><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="#f97316"/><stop offset="1" stop-color="#c2410c"/></linearGradient></defs><rect width="1600" height="600" fill="url(#g)"/></svg>';
    return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: svg });
  });
  await page.route(/^https:\/\/(wa\.me|api\.whatsapp\.com|[^/]*posthog\.com|[^/]*sentry\.io)\//, (r) => r.fulfill({ status: 200, body: '' }));
  await page.route(/supabase\.co\/(rest|functions|auth|storage)\//, async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.includes('/functions/v1/buyer-auth')) {
      const body = JSON.parse(req.postData() || '{}');
      if (body.action === 'send_code') return route.fulfill({ json: { ok: true, hint: 'a***@example.com' } });
      if (body.action === 'register') {
        // Correo que "ya tiene cuenta": el servidor pide el código.
        if (/^ya@/.test(body.email)) return route.fulfill({ status: 409, json: { error: 'needs_code' } });
        account = { ...ACCOUNT, email: body.email, name: body.name, phone: body.phone, address: null };
        return route.fulfill({ json: { token: TOKEN, isNew: true, profileComplete: true } });
      }
      account = profileComplete ? { ...ACCOUNT } : { ...ACCOUNT, name: null, phone: null, address: null };
      return route.fulfill({ json: { token: TOKEN, isNew: !profileComplete, profileComplete } });
    }
    if (url.includes('/rpc/buyer_account_me')) return route.fulfill({ json: account ? { account, orders: [
      { id: 1, orderNumber: 14, status: 'pending', stageLabel: null, totalUsd: 38, createdAt: new Date().toISOString(), items: 2 },
      { id: 2, orderNumber: 9, status: 'completed', stageLabel: null, totalUsd: 21.5, createdAt: '2026-12-05T15:00:00Z', items: 1 },
    ] } : null });
    if (url.includes('/rpc/buyer_account_update')) {
      const b = JSON.parse(req.postData() || '{}');
      account = { ...account, name: b.p_name, phone: b.p_phone, address: b.p_address, document: b.p_document };
      return route.fulfill({ json: true });
    }
    if (url.includes('/rpc/buyer_')) return route.fulfill({ json: true });
    // Nada de escrituras ni sesiones contra prod.
    if (url.includes('/auth/')) return route.fulfill({ json: {} });
    if (req.method() !== 'GET' && !url.includes('/rpc/')) return route.fulfill({ status: 204, body: '' });
    if (url.includes('/rpc/') && !/get_public|get_tenant|get_catalog|get_exchange|public_/.test(url)) {
      const res = await route.fetch().catch(() => null);
      return res ? route.fulfill({ response: res }) : route.fulfill({ json: null });
    }
    if (url.includes('/rpc/get_public_catalog')) {
      const body = JSON.parse(req.postData() || '{}');
      body.p_slug = DEMO_SLUG;
      const res = await route.fetch({ postData: JSON.stringify(body) });
      if (!noVerify && !required && !guest) return route.fulfill({ response: res });
      // Tienda que apagó la verificación del correo y/o exige cédula y dirección.
      const extra = [noVerify ? '"emailVerification": false' : null,
        required?.document ? '"signupRequireDocument": true' : null,
        required?.address ? '"signupRequireAddress": true' : null,
        guest ? '"guestCheckout": true' : null].filter(Boolean).join(', ');
      const text = (await res.text()).replace(/"customerAccounts"\s*:\s*true/, `"customerAccounts": true, ${extra}`);
      return route.fulfill({ response: res, body: text });
    }
    return route.continue({ url: url.replace(/slug=eq\.catalogohoy/g, `slug=eq.${DEMO_SLUG}`) });
  });
  if (loggedIn) await page.addInitScript(([k, t]) => localStorage.setItem(k, t), [`chy_buyer_${DEMO_TENANT}`, TOKEN]);
}

const CLIPS = {
  1: { vp: [640, 400], run: async (page, h) => {
    await setupStorefront(page, { loggedIn: false, profileComplete: false });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    const acc = page.getByTestId('buyer-account-btn').first();
    await acc.waitFor({ timeout: 30000 });
    await page.waitForTimeout(2500);
    return async () => {
      await h.park(320, 260);
      await h.click(acc, 1300);
      await h.click(page.getByTestId('buyer-email').locator('input'), 200);
      await h.type('ana.prueba@example.com', 55);
      await h.click(page.getByTestId('buyer-send-code'), 1100);
      await h.click(page.getByTestId('buyer-code').locator('input'), 200);
      await h.type('482915', 120);
      await page.getByTestId('buyer-step-profile').waitFor({ timeout: 15000 });
      await h.wait(700);
      await h.click(page.getByTestId('buyer-name').locator('input'), 200);
      await h.type('Ana Prueba', 60);
      await h.click(page.getByTestId('buyer-phone').locator('input'), 200);
      await h.type('4141234567', 60);
      await h.click(page.getByTestId('buyer-save'), 1500);
      await h.wait(1200);
    };
  } },
  2: { vp: [640, 400], run: async (page, h) => {
    await setupStorefront(page, { loggedIn: true, profileComplete: true });
    await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('buyer-account-btn').first().waitFor({ timeout: 90000 });
    await page.waitForTimeout(2500);
    return async () => {
      await h.park(320, 260);
      const card = page.locator('.product-card__title-link').first();
      await h.click(card, 1500);
      await h.click(page.getByRole('button', { name: /Agregar al carrito/ }).last(), 1100);
      const goPay = page.getByRole('button', { name: /Ir a pagar/ });
      if (!(await goPay.isVisible().catch(() => false))) {
        await h.click(page.getByRole('button', { name: /Ver carrito|Ver Carrito/ }).first(), 900);
      }
      await h.click(goPay, 1500);
      const logged = page.getByTestId('checkout-buyer-logged');
      await logged.waitFor({ timeout: 20000 });
      await h.moveTo(logged);
      await h.wait(1600);
      await page.mouse.wheel(0, 320);
      await h.wait(2200);
    };
  } },
  3: { crop: [234, 0, 1046, 654], admin: true, run: async (page, h) => {
    const customers = [
      ['Ana Prueba', '+584141234567', 'ana.prueba@example.com', 3, 79.5, true],
      ['Luis Fernández', '+584164445566', 'luis.demo@example.com', 2, 58, true],
      ['María González', '+584121112233', null, 4, 120, false],
      ['José Pérez', '+584142223344', null, 1, 150, false],
      ['Carla Rodríguez', '+584243334455', 'carla.demo@example.com', 5, 36, true],
      ['Pedro Castillo', '+584146667788', null, 1, 36, false],
    ].map(([name, phone, email, total_orders, total_spent_usd, acc], i) => ({ id: 600 + i, tenant_id: 1, name, phone, email, total_orders, total_spent_usd, total_spent_bs: 0, tags: [], last_order_at: new Date(Date.now() - i * 864e5).toISOString(), _acc: acc }));
    const cfg = { tenant_id: 1, customer_fields: { name: { visible: true, required: true }, phone: { visible: true, required: true }, email: { visible: true, required: false }, customerAccounts: true } };
    await setupMock(page, { routes: {
      '/rest/v1/tenant_ecommerce_config': (route, req, url, db, single) => route.fulfill({ json: single ? cfg : [cfg] }),
      '/rest/v1/rpc/get_customers_by_tenant': (route) => route.fulfill({ json: customers.map(({ _acc, ...c }) => c) }),
      '/rest/v1/rpc/get_customer_accounts_by_tenant': (route) => route.fulfill({ json: customers.filter((c) => c._acc).map((c) => ({ customer_id: c.id, email: c.email })) }),
    } });
    // El modal de bienvenida de Clientes ya se vio.
    await page.route(/rpc\/has_seen_announcement/, (r) => r.fulfill({ json: true }));
    await page.goto(`${BASE}/admin/clients?slug=catalogohoy`, { waitUntil: 'networkidle', timeout: 120000 });
    await page.getByText('Ana Prueba').filter({ visible: true }).first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(1500);
    return async () => {
      await h.park(760, 600);
      await h.moveTo(page.getByText('Ana Prueba').filter({ visible: true }).first());
      await h.wait(700);
      await h.click(page.getByRole('button', { name: /Con cuenta \(/ }).filter({ visible: true }).first(), 1600);
      await h.moveTo(page.locator(':text-is("Con cuenta"):visible').first());
      await h.wait(1800);
    };
  } },
};

async function record(browser, id) {
  const clip = CLIPS[id];
  const dir = path.join(TMP, `clip-${id}`);
  const [vw, vh] = clip.vp ?? [W, H];
  // El catálogo se graba en 640x400 para que se vea grande dentro del modal.
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, locale: 'es-ES', timezoneId: 'America/Caracas', recordVideo: { dir, size: { width: vw, height: vh } } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.addInitScript(CURSOR);
  page.on('pageerror', (e) => console.log('  pageerror:', e.message.slice(0, 160)));
  const h = helpers(page);
  const go = await clip.run(page, h).catch(async (e) => { await page.screenshot({ path: path.join(TMP, `clip-${id}-error.png`) }); throw e; });
  const start = (Date.now() - t0) / 1000;
  await go();
  await page.screenshot({ path: path.join(TMP, `clip-${id}-fin.png`) });
  const dur = (Date.now() - t0) / 1000 - start;
  await ctx.close();
  const webm = fs.readdirSync(dir).find((f) => f.endsWith('.webm'));
  const [x, y, w, hh] = clip.crop ?? [0, 0, vw, vh];
  const out = path.join(DEST, `${id}.mp4`);
  fs.mkdirSync(DEST, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, start - 0.3)), '-i', path.join(dir, webm), '-t', String(dur + 0.6),
    '-vf', `crop=${w}:${hh}:${x}:${y},scale=${OUT_W}:${OUT_H}:flags=lanczos,fps=25`, '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  console.log(`✅ clip ${id} → ${path.relative(process.cwd(), out)} (${dur.toFixed(1)} s, ${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
}

module.exports = { setupStorefront, CURSOR, helpers };

if (require.main === module) (async () => {
  const only = process.argv.slice(2);
  const ids = only.length ? only : Object.keys(CLIPS);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  let failed = 0;
  for (const id of ids) {
    try { await record(browser, id); } catch (e) { failed++; console.log(`❌ clip ${id}: ${e.message.split('\n')[0]}`); }
  }
  await browser.close();
  console.log(`Capturas finales en ${TMP}`);
  process.exit(failed ? 1 : 0);
})();
