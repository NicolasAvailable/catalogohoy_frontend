// E2E + video: tarjeta/tab "Free trials" en Catálogos activos y free trial
// desde "Ajustar plan" (detalle del cliente).
//
// Corre contra el build local del interno (:6200) apuntando a la base REAL.
// Solo lee: la llamada que asignaría el trial se intercepta (no llega a la
// base), así que no cambia ningún plan ni manda mensajes a nadie.
//
// Uso: E2E_EMAIL=... E2E_PASSWORD=... node scripts/e2e-free-trials-card.mjs [outDir]
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const PHASE = 'card';
const OUT = process.argv[2] ?? '/tmp/e2e-free-trials-card';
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

// Intercepta escrituras de plan: registramos el body y respondemos OK sin tocar la base.
const calls = [];
await ctx.route(/\/rest\/v1\/rpc\/(assign_tenant_trial_admin|assign_tenant_plan_admin|remove_tenant_plan_admin)/, async (route) => {
  const name = route.request().url().split('/rpc/')[1];
  calls.push({ name, body: JSON.parse(route.request().postData() || '{}') });
  await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
});

try {
  await page.goto(`${INT}/paying-clients`);
  await page.getByTestId('free-trials-card').waitFor();
  await page.getByText('Cargando clientes...').waitFor({ state: 'detached' }).catch(() => {});
  await pause(2500);
  await caption('Catálogos activos: nueva tarjeta "Free trials"');
  const cardText = (await page.getByTestId('free-trials-card').innerText()).replace(/\s+/g, ' ');
  const trialCount = Number((cardText.match(/Free trials (\d+)/) ?? [])[1] ?? NaN);
  check(trialCount >= 1, `tarjeta Free trials muestra ${trialCount}`);
  check(/No suman en el total/.test(cardText), 'la tarjeta aclara que no suman en el total');
  const rowsAll = await page.locator('tbody tr').allInnerTexts();
  check(!rowsAll.some((r) => /Free trial/.test(r)), 'en "Todos" no aparece ningún free trial');
  check(!rowsAll.some((r) => /\bUmma\b/i.test(r)), 'Umma (en free trial) no está en el listado de pagos');
  await shot('01-tarjeta-free-trials');

  const card = page.getByTestId('free-trials-card');
  const box = await card.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 });
  await card.click();
  await pause(1500);
  await caption('Click en la tarjeta → tab Free trials');
  const rowsTrial = await page.locator('tbody tr').allInnerTexts();
  check(rowsTrial.length === trialCount, `el tab muestra ${rowsTrial.length} fila(s), igual a la tarjeta`);
  check(rowsTrial.every((r) => /Free trial/.test(r)), 'todas las filas tienen el badge "Free trial"');
  check(rowsTrial.some((r) => /umma/i.test(r)), 'Umma aparece en el tab Free trials');
  await shot('02-tab-free-trials');

  // Free trial desde Ajustar plan (detalle del cliente)
  await page.locator('tbody tr', { hasText: /umma/i }).first().click();
  await page.getByText('Ajustar plan', { exact: true }).waitFor();
  await pause(1500);
  await caption('Detalle del cliente → Ajustar plan');
  await shot('03-detalle');
  await clickText('Ajustar plan');
  await page.getByTestId('mode-trial').waitFor();
  await pause();
  await page.getByTestId('mode-trial').click();
  await pause();
  await clickText('Avanzado', page.locator('.p-dialog:visible'));
  const days = page.getByTestId('trial-days');
  await days.click();
  await days.fill('');
  await days.type('14', { delay: 150 });
  await pause();
  await caption('Pestaña Free trial: Avanzado · 14 días');
  await shot('04-ajustar-plan-free-trial');
  await clickText('Dar free trial');
  await pause(2500);
  const trialCall = calls.find((c) => c.name === 'assign_tenant_trial_admin');
  check(!!trialCall, 'llama a assign_tenant_trial_admin (free trial), no a asignar plan pagado');
  check(!calls.some((c) => c.name === 'assign_tenant_plan_admin'), 'no llama a assign_tenant_plan_admin');
  check(trialCall?.body?.p_days === 14 && trialCall?.body?.p_tier === 'avanzado', `parámetros: ${JSON.stringify(trialCall?.body)}`);
  await caption('Se envía como free trial de 14 días (interceptado en la prueba)');
  await shot('05-enviado');
  await pause(1500);
} catch (e) {
  failures++;
  console.log('ERROR', e.message);
  await shot('error').catch(() => {});
}

await ctx.close();
await browser.close();
const vids = readdirSync(OUT).filter((f) => f.endsWith('.webm'));
if (vids[0]) renameSync(join(OUT, vids[0]), join(OUT, 'free-trials-card.webm'));
console.log(failures ? `FALLÓ (${failures})` : 'OK');
process.exit(failures ? 1 : 0);
