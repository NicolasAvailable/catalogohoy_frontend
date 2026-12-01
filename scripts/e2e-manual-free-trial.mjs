// E2E + video: free trial manual por N días desde el interno.
//
// Corre contra los builds locales del PR (interno + panel) apuntando a la base
// REAL, sobre la tienda demo de Nicolas `catalogohoy-demo` (#1992, is_demo).
// No manda mensajes a nadie. El estado original del plan se restaura aparte
// (ver el hilo / PR) porque el vencimiento se simula por SQL.
//
// Fases:
//   trial → interno: Editar plan → Free trial → Avanzado 7 días → "Dar free trial";
//           vista Free trials (tipo Manual); panel del comerciante: banner violeta.
//   ended → (después de vencerla por SQL y correr expire_manual_trials())
//           panel: aviso "Tu prueba gratis terminó" + plan Gratis + "Elegir plan";
//           interno: detalle en Gratis y ya no aparece en Free trials.
//
// Uso:
//   E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-manual-free-trial.mjs <trial|ended> [outDir]
//   (interno servido en :6200 y panel en :4274; CHROME_PATH opcional)
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const PHASE = process.argv[2] ?? 'trial';
const OUT = process.argv[3] ?? '/tmp/e2e-manual-trial';
const INT = process.env.INT_BASE ?? 'http://localhost:6200';
const SLUG = 'catalogohoy-demo';
const TENANT_ID = 1992;
const APP = `http://${SLUG}.catalogohoy.com:4274`;
const { E2E_EMAIL, E2E_PASSWORD } = process.env;
if (!E2E_EMAIL || !E2E_PASSWORD) throw new Error('Falta E2E_EMAIL / E2E_PASSWORD');
mkdirSync(OUT, { recursive: true });

const SUPA = 'https://yvkurjivijnhliofmfmj.supabase.co';
const APIKEY = 'sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs';
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗'} ${msg}`);
  if (!ok) failures++;
};

const session = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
  method: 'POST',
  headers: { apikey: APIKEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: E2E_EMAIL, password: E2E_PASSWORD }),
}).then((r) => r.json());
if (!session.access_token) throw new Error('login falló');

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  args: [`--host-resolver-rules=MAP ${SLUG}.catalogohoy.com 127.0.0.1`],
});
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  locale: 'es-ES',
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
});
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ['sb-yvkurjivijnhliofmfmj-auth-token', JSON.stringify(session)]);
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
page.on('pageerror', (e) => console.log('pageerror:', e.message));
const caption = (t) => page.evaluate((t) => { const c = document.getElementById('__caption'); if (c) { c.textContent = t; c.style.display = 'block'; } }, t).catch(() => {});
const shot = (n) => page.screenshot({ path: join(OUT, `${PHASE}-${n}.png`) });
const pause = (ms = 1200) => page.waitForTimeout(ms);
const clickText = async (text, scope = page) => {
  const el = scope.getByText(text, { exact: true }).first();
  await el.scrollIntoViewIfNeeded();
  const box = await el.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  await el.click();
};

if (PHASE === 'trial') {
  console.log('Fase trial');
  await page.goto(`${INT}/tenants/${TENANT_ID}`);
  await page.getByText('Detalle del catálogo').waitFor();
  await pause(2500);
  await caption('Interno → catálogo demo (Avanzado sin vencimiento)');
  await shot('01-detalle-antes');
  await clickText('Editar plan');
  await page.getByTestId('mode-trial').waitFor();
  await pause();
  await caption('Nueva pestaña "Free trial" en Asignar plan');
  await page.getByTestId('mode-trial').click();
  await pause();
  await clickText('Avanzado', page.locator('ui-dialog, .p-dialog').first());
  const days = page.getByTestId('trial-days');
  await days.click();
  await days.fill('');
  await days.type('7', { delay: 150 });
  await pause();
  const preview = await page.getByText('La prueba termina el').textContent().catch(() => '');
  check(/termina el/.test(preview ?? ''), `muestra la fecha de fin: "${(preview ?? '').trim()}"`);
  await caption('Plan Avanzado · 7 días. Al terminar pasa solo a Gratis');
  await shot('02-dialog-free-trial');
  await clickText('Dar free trial');
  await pause(3500);
  await caption('Asignado: el plan ahora vence en 7 días');
  await shot('03-detalle-con-trial');

  await page.goto(`${INT}/free-trials`);
  await page.getByText('Free trials', { exact: true }).first().waitFor();
  await pause(2500);
  const row = page.locator('tr', { hasText: SLUG });
  check((await row.count()) > 0, 'aparece en la vista Free trials');
  check((await row.getByText('Manual', { exact: true }).count()) > 0, 'marcado como tipo "Manual"');
  await row.first().scrollIntoViewIfNeeded().catch(() => {});
  await caption('Vista Free trials: tipo Manual, vence en 7 días');
  await shot('04-vista-free-trials');

  await page.goto(`${APP}/admin`);
  const banner = page.getByTestId('expiration-banner');
  await banner.waitFor({ timeout: 30000 }).catch(() => {});
  await pause(2500);
  const text = (await banner.textContent().catch(() => '')) ?? '';
  check(/Estás probando gratis el plan/.test(text), `banner del comerciante: "${text.trim().replace(/\s+/g, ' ')}"`);
  await caption('Panel del comerciante: banner de prueba gratis');
  await shot('05-panel-banner-prueba');
  await pause(2000);
} else {
  console.log('Fase ended');
  await page.goto(`${APP}/admin`);
  const banner = page.getByTestId('expiration-banner');
  await banner.waitFor({ timeout: 30000 }).catch(() => {});
  await pause(2500);
  const text = (await banner.textContent().catch(() => '')) ?? '';
  check(/Tu prueba gratis terminó/.test(text), `aviso al terminar: "${text.trim().replace(/\s+/g, ' ')}"`);
  check((await page.getByText('Gratis', { exact: true }).count()) > 0, 'el panel muestra plan Gratis');
  await caption('Venció la prueba: pasó a Gratis y ve el aviso para elegir plan');
  await shot('06-panel-prueba-terminada');
  await clickText('Elegir plan');
  await page.waitForURL(/\/admin\/plans/, { timeout: 15000 }).catch(() => {});
  await pause(2500);
  check(/\/admin\/plans/.test(page.url()), `"Elegir plan" lleva a planes (${page.url()})`);
  await caption('"Elegir plan" → página de planes');
  await shot('07-planes');

  await page.goto(`${INT}/tenants/${TENANT_ID}`);
  await page.getByText('Detalle del catálogo').waitFor();
  await pause(2500);
  check((await page.getByText('Asignar plan', { exact: true }).count()) > 0, 'interno: el catálogo quedó en Gratis ("Asignar plan")');
  await caption('Interno: el catálogo quedó en Gratis');
  await shot('08-interno-gratis');
  await page.goto(`${INT}/free-trials`);
  await page.getByText('Free trials', { exact: true }).first().waitFor();
  await pause(2500);
  check((await page.locator('tr', { hasText: SLUG }).count()) === 0, 'ya no aparece en Free trials');
  await caption('Ya no aparece en Free trials');
  await shot('09-free-trials-sin-demo');
  await pause(1500);
}

const video = page.video();
await ctx.close();
await browser.close();
if (video) {
  const p = await video.path();
  renameSync(p, join(OUT, `${PHASE}.webm`));
}
console.log(failures ? `❌ ${failures} fallas` : '✅ todo OK');
process.exit(failures ? 1 : 0);
