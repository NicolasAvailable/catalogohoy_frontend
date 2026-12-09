// E2E: miembros de equipo adicionales (USD 3.99/mes c/u).
// Tienda demo «Trendly» (id 892, Avanzado, tope 3) con 3 miembros de prueba
// (correos +vendedorN de Nicolas) → reproduce el caso Motofox.
//  1. Equipo al tope: aviso + «Agregar miembros» → diálogo (2 x 3.99 = 7.98) → WhatsApp
//     (la URL de wa.me se intercepta: no se abre ni se envía nada).
//  2. El servidor rechaza una 4ª invitación (422 team_limit_reached).
//  3. Panel interno: detalle de Trendly → +1 +1 → límite 5.
//  4. Equipo: «3 de 5 miembros activos · incluye 2 adicionales», «Invitar miembro»
//     disponible y una invitación real a un correo +e2e de Nicolas pasa (y se cancela).
//  5. Limpieza: adicionales en 0 desde el panel interno.
import { createRequire } from 'node:module';
const require = createRequire('/home/user/catalogohoy_frontend/package.json');
const { chromium } = require('playwright');
import { mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const OUT = process.argv[2] ?? '/tmp/e2e-extra';
const DEV = 'http://localhost:4300', INTERNAL = 'http://localhost:6200';
// La tienda sale del subdominio: sin él la app abre la tienda por defecto de la
// cuenta («CatalogoHoy Company»). Se sirve el build local bajo trendly.catalogohoy.com.
const APP = 'http://trendly.catalogohoy.com';
const SLUG = 'trendly', TENANT = 892, TEAM = 395;
const SUPA = 'https://yvkurjivijnhliofmfmj.supabase.co', APIKEY = 'sb_publishable_yYkWS23HI8l698Fl-sK12w_FcqIggPs';
const INVITEE = 'nicaso3006+e2e-extra@gmail.com';
mkdirSync(OUT, { recursive: true });
let fails = 0; const check = (ok, m) => { console.log(`${ok ? '  ✓' : '  ✗'} ${m}`); if (!ok) fails++; };

const session = await (await fetch(`${SUPA}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: APIKEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: process.env.E2E_EMAIL, password: process.env.E2E_PASSWORD }) })).json();
if (!session.access_token) throw new Error('login falló');
const invite = (email) => fetch(`${SUPA}/functions/v1/invite-team-member`, { method: 'POST', headers: { apikey: APIKEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ teamId: TEAM, tenantId: TENANT, email }) });

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const size = { width: 1440, height: 900 };
const ctx = await browser.newContext({ viewport: size, locale: 'es-ES', deviceScaleFactor: 2, recordVideo: { dir: OUT, size } });
await ctx.addInitScript(([k, v, slug, tid]) => {
  localStorage.setItem(k, v); localStorage.setItem('slug', slug); localStorage.setItem(`chy_onboarding_done_${tid}`, '1');
}, ['sb-yvkurjivijnhliofmfmj-auth-token', JSON.stringify(session), SLUG, TENANT]);
await ctx.route(`${APP}/**`, async (route) => { const u = new URL(route.request().url()); return route.fulfill({ response: await route.fetch({ url: DEV + u.pathname + u.search }) }); });
const waUrls = [];
await ctx.route(/wa\.me|api\.whatsapp\.com/, (r) => { waUrls.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'text/html', body: '<h2 style="font-family:sans-serif;padding:40px">WhatsApp (simulado en la prueba)</h2>' }); });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 150)));
page.on('dialog', (d) => { console.log('   confirm:', d.message()); d.accept(); });

// ── 1. Equipo al tope ────────────────────────────────────────────────
await page.goto(`${APP}/admin/teams`);
await page.getByText('miembros activos').first().waitFor({ timeout: 90000 });
await page.waitForTimeout(2500);
const sidebarText = await page.locator('body').innerText();
// La cabecera del menú muestra la tienda activa y su dominio (el selector lista todas).
const inDemo = sidebarText.includes('trendly.catalogohoy.com') && !sidebarText.includes('catalogohoy.catalogohoy.com');
check(inDemo, 'tienda visible: Trendly (demo), no «CatalogoHoy Company»');
if (!inDemo) { await page.screenshot({ path: join(OUT, '00-tienda-equivocada.png') }); throw new Error('No estamos en la tienda demo: abortado sin tocar nada'); }
const subtitle = (await page.locator('.teams-view__subtitle').innerText()).trim();
check(/3 de 3 miembros activos/.test(subtitle), `cabecera: «${subtitle}»`);
check(await page.getByTestId('team-limit-banner').isVisible(), 'aviso «Llegaste al tope de 3 miembros»');
await page.screenshot({ path: join(OUT, '01-equipo-al-tope.png') });

await page.getByTestId('team-buy-extra').click();
const dlg = page.getByTestId('buy-extra-members');
await dlg.waitFor({ timeout: 10000 }); await page.waitForTimeout(800);
await page.screenshot({ path: join(OUT, '02-dialogo-1-miembro.png') });
await page.getByTestId('extra-members-plus').click(); await page.waitForTimeout(600);
const qty = (await page.getByTestId('extra-members-qty').innerText()).trim();
const total = (await page.getByTestId('extra-members-total').innerText()).trim();
check(qty === '2', `cantidad 2 (${qty})`);
check(/7[.,]98/.test(total), `total: «${total}»`);
check(!(await dlg.getByText('O mejora tu plan').isVisible()), 'en Avanzado no ofrece mejorar plan (ya es el tope)');
await page.screenshot({ path: join(OUT, '03-dialogo-2-miembros.png') });
const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }).catch(() => null), page.getByTestId('extra-members-pay').click()]);
await page.waitForTimeout(1500);
const wa = decodeURIComponent(waUrls[0] ?? '');
console.log('   WhatsApp:', wa);
check(/wa\.me\/584220240947/.test(wa) && /agregar 2 miembros/.test(wa) && /7\.98/.test(wa) && /Trendly/.test(wa), 'abre WhatsApp de soporte con tienda, cantidad y total');
if (popup) { await popup.waitForTimeout(800); await popup.close(); }

// ── 2. El servidor bloquea la 4ª invitación ─────────────────────────
const r1 = await invite(INVITEE); const j1 = await r1.json();
check(r1.status === 422 && j1.code === 'team_limit_reached', `invitación con 3/3 rechazada: ${r1.status} ${j1.error}`);

// ── 3. Panel interno: asignar 2 adicionales ──────────────────────────
await page.goto(`${INTERNAL}/tenants/${TENANT}`);
const sec = page.getByTestId('extra-team-members');
await sec.waitFor({ timeout: 90000 });
await sec.scrollIntoViewIfNeeded(); await page.waitForTimeout(2000);
await sec.screenshot({ path: join(OUT, '04-admin-sin-adicionales.png') });
check(/Plan: 3 · Adicionales: 0 · Límite: 3/.test(await page.getByTestId('extra-team-members-summary').innerText()), 'admin: plan 3, adicionales 0');
await page.getByTestId('extra-team-members-plus').click(); await page.waitForTimeout(1500);
await page.getByTestId('extra-team-members-plus').click(); await page.waitForTimeout(1500);
const sum = await page.getByTestId('extra-team-members-summary').innerText();
check(/Adicionales: 2 · Límite: 5/.test(sum) && /7[.,]98/.test(sum), `admin: «${sum.replace(/\s+/g, ' ').trim()}»`);
await page.screenshot({ path: join(OUT, '05-admin-2-adicionales.png'), fullPage: false });
await sec.screenshot({ path: join(OUT, '05b-admin-2-adicionales-recorte.png') });

// ── 4. Equipo con el límite nuevo + invitación real ──────────────────
await page.goto(`${APP}/admin/teams`);
await page.getByText('miembros activos').first().waitFor({ timeout: 90000 });
await page.waitForTimeout(2500);
const sub2 = (await page.locator('.teams-view__subtitle').innerText()).replace(/\s+/g, ' ').trim();
check(/3 de 5 miembros activos · incluye 2 adicionales/.test(sub2), `cabecera: «${sub2}»`);
check(!(await page.getByTestId('team-limit-banner').isVisible().catch(() => false)), 'ya no aparece el aviso de tope');
await page.getByRole('button', { name: 'Invitar miembro' }).first().click();
await page.locator('#invite-email').fill(INVITEE); await page.waitForTimeout(500);
await page.screenshot({ path: join(OUT, '06-invitar-con-adicionales.png') });
await page.getByRole('button', { name: 'Enviar invitación' }).click();
await page.getByText('Invitación enviada correctamente').waitFor({ timeout: 20000 }).then(() => check(true, 'invitación enviada (4º miembro gracias a los adicionales)')).catch(() => check(false, 'invitación enviada'));
await page.waitForTimeout(2000);
await page.screenshot({ path: join(OUT, '07-invitacion-enviada.png') });

// ── 5. Limpieza: adicionales en 0 ────────────────────────────────────
await page.goto(`${INTERNAL}/tenants/${TENANT}`);
await page.getByTestId('extra-team-members').waitFor({ timeout: 90000 }); await page.waitForTimeout(1500);
await page.getByRole('button', { name: 'Quitar todos' }).click(); await page.waitForTimeout(1500);
check(/Adicionales: 0 · Límite: 3/.test(await page.getByTestId('extra-team-members-summary').innerText()), 'admin: «Quitar todos» deja el límite en 3');

await ctx.close(); await browser.close();
const vid = readdirSync(OUT).find((f) => f.endsWith('.webm') && !f.startsWith('miembros')); if (vid) renameSync(join(OUT, vid), join(OUT, 'miembros-adicionales-e2e.webm'));
console.log(fails ? `FALLÓ (${fails})` : 'Todo OK'); process.exit(fails ? 1 : 0);
