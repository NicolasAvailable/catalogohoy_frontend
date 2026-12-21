// E2E: el MRR cuenta cada plan una sola vez y "Ajustar plan" guarda adicionales
// (catálogos, miembros, reportes, créditos) en el panel interno.
//
// No toca producción: el panel compilado corre con una sesión falsa y todas sus
// llamadas a Supabase se responden acá. Los RPC se ejecutan de verdad en un
// Postgres LOCAL con la migración 20261221210000, y admin-revenue-metrics corre
// con su código real y una respuesta de Stripe inventada.
//
// Uso: nx build internal --configuration=development
//      PGHOST=... PGPORT=... PGUSER=postgres node scripts/e2e-internal-plan-extras.mjs
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const DIST = join(ROOT, 'dist/apps/internal/browser');
const OUT = process.env.OUT ?? '/tmp/e2e-internal-plan-extras';
const DB = 'e2e_plan_extras';
const ADMIN_ID = '00000000-0000-0000-0000-000000000001';
mkdirSync(OUT, { recursive: true });

const fails = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fails.push(msg); };

// --- Postgres local ---------------------------------------------------------
const psql = (args, db = DB) =>
  execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', db, ...args], { encoding: 'utf8', stdio: 'pipe' });
psql(['-c', `drop database if exists ${DB}`], 'postgres');
psql(['-c', `create database ${DB}`], 'postgres');
// Los roles son del servidor: si ya existen, no se vuelven a crear.
const schema = readFileSync(join(HERE, 'e2e-internal-plan-extras.schema.sql'), 'utf8')
  .replace(/create role (\w+);/g, (m, r) => `do $r$ begin if to_regrole('${r}') is null then ${m} end if; end $r$;`);
psql(['-c', schema]);
psql(['-f', join(ROOT, 'supabase/migrations/20261221210000_shared_plans_and_plan_extras.sql')]);
psql(['-f', join(HERE, 'e2e-internal-plan-extras.sql')]);

const lit = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const query = (sql) => JSON.parse(psql(['-At', '-c', `set t.uid='${ADMIN_ID}'`, '-c', `select to_json(x) from (${sql}) x`]).trim() || 'null');
const one = (expr) => query(`select (${expr}) as v`).v;
const exists = (fn) => one(`select count(*) from pg_proc where proname = ${lit(fn)}`) > 0;
const isSet = (fn) => one(`select bool_or(proretset) from pg_proc where proname = ${lit(fn)}`);
/** { data } o { error } como lo devuelve PostgREST. */
function rpc(fn, args = {}) {
  if (!exists(fn)) return { error: { message: `sin RPC en la prueba: ${fn}` } };
  const list = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ');
  try {
    return { data: isSet(fn) ? one(`select coalesce(json_agg(r), '[]') from ${fn}(${list}) r`) : one(`select to_json(${fn}(${list}))`) };
  } catch (e) {
    return { error: { message: String(e.stderr).match(/ERROR:\s+(.*)/)?.[1] ?? String(e) } };
  }
}

// --- Edge function real, con Supabase = Postgres local y Stripe inventado ----
class Query {
  where = 'true';
  constructor(table) { this.table = table; }
  select() { return this; }
  eq(c, v) { this.where += ` and ${c} = ${lit(v)}`; return this; }
  or() { this.where += ' and (stripe_subscription_id is not null or stripe_customer_id is not null)'; return this; }
  in(c, v) { this.where += ` and ${c} in (${v.map(lit).join(',')})`; return this; }
  then(ok) { ok({ data: one(`select coalesce(json_agg(r), '[]') from ${this.table} r where ${this.where}`), error: null }); }
}
globalThis.__client = () => ({
  auth: { getUser: async () => ({ data: { user: { id: ADMIN_ID } } }) },
  rpc: async (fn, args) => ({ data: null, error: null, ...rpc(fn, args) }),
  from: (table) => new Query(table),
});
let edge;
globalThis.Deno = { env: { get: () => 'test' }, serve: (h) => { edge = h; } };
const realFetch = globalThis.fetch;
const item = (cents, quantity) => ({ quantity, price: { currency: 'usd', unit_amount: cents, recurring: { interval: 'month', interval_count: 1 } } });
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.startsWith('https://api.stripe.com/')) return realFetch(url, init);
  const data = u.includes('/subscriptions')
    ? [{ id: 'sub_test', customer: 'cus_test', status: 'active', created: 0, items: { data: [item(3499, 1), item(499, 1)] } }]
    : [];
  return new Response(JSON.stringify({ data, has_more: false }));
};
await build({
  entryPoints: [join(ROOT, 'supabase/functions/admin-revenue-metrics/index.ts')],
  outfile: join(OUT, 'edge.mjs'), bundle: true, format: 'esm', logLevel: 'error',
  plugins: [{ name: 'supabase-local', setup(b) {
    b.onResolve({ filter: /^https:/ }, (a) => ({ path: a.path, namespace: 'local' }));
    b.onLoad({ filter: /.*/, namespace: 'local' }, () => ({ contents: 'export const createClient = globalThis.__client;' }));
  } }],
});
await import(pathToFileURL(join(OUT, 'edge.mjs')).href);
const metrics = async () => (await edge(new Request('http://x', { method: 'POST' }))).json();

// --- Panel compilado + sesión falsa ------------------------------------------
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml' };
const server = createServer((req, res) => {
  const p = join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = extname(p) && existsSync(p) ? p : join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(6200);
const APP = 'http://127.0.0.1:6200';
const adminEmail = readFileSync(join(ROOT, 'apps/internal/src/app/modules/auth/auth.constants.ts'), 'utf8').match(/'([^']+@[^']+)'/)[1];
const user = { id: ADMIN_ID, aud: 'authenticated', role: 'authenticated', email: adminEmail, app_metadata: {}, user_metadata: {} };
const exp = Math.floor(Date.now() / 1000) + 86400;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ADMIN_ID, exp, role: 'authenticated' })}.sig`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user };

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 2, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1360, height: 1000 } } });
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ['sb-yvkurjivijnhliofmfmj-auth-token', JSON.stringify(session)]);
let failNext = null;
await ctx.route(/supabase\.co\//, async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  if (url.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: user });
  if (url.pathname.endsWith('/functions/v1/admin-revenue-metrics')) return route.fulfill({ json: await metrics() });
  const fn = url.pathname.match(/\/rpc\/(\w+)/)?.[1];
  if (fn) {
    if (failNext === fn) { failNext = null; return route.fulfill({ status: 400, json: { message: 'fallo simulado' } }); }
    const { data, error } = rpc(fn, JSON.parse(req.postData() || '{}'));
    return error ? route.fulfill({ status: 400, json: error }) : route.fulfill({ json: data });
  }
  if (url.pathname.startsWith('/rest/v1/')) return route.fulfill({ json: [] });
  return route.abort();
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const pause = (ms = 900) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: join(OUT, `${name}.png`) });
const t = (id) => page.getByTestId(id);
const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
const field = (id) => t(id).inputValue();
const open = async (name) => {
  await page.locator('tr', { hasText: name }).first().getByRole('button', { name: /(Editar|Asignar) plan/ }).click();
  await t('extras').waitFor();
  await pause();
};
const save = async () => { await t('confirm-plan').click(); await t('confirm-plan').waitFor({ state: 'hidden' }); await pause(); };
const home = async (name) => { await page.goto(`${APP}/`); await page.getByText('MRR actual').waitFor(); await pause(1800); await shot(name); return text(page.locator('body')); };
const usd = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2 });

// 1) MRR: el plan anual de Andina (2 catálogos) cuenta una vez y Stripe suma su adicional.
const andina = 209.94 / 12;
let mrr = andina + 11.99 + 34.99 + 4.99;
let m = await metrics();
check(Math.abs(m.mrrUsd - mrr) < 0.011, `MRR $${m.mrrUsd}: Andina una sola vez ($${usd(Math.round(andina * 100) / 100)}/mes, no $${usd(andina * 2)}) + Stripe con su catálogo adicional ($39.98)`);
const body = await home('01-inicio-mrr');
check(body.includes(m.mrrUsd.toFixed(2)) || body.includes(String(m.mrrUsd)), 'Inicio muestra ese MRR');

// 2) El segundo catálogo avisa que usa el plan del otro.
await page.goto(`${APP}/tenants`);
await page.getByText('Andina Repuestos').first().waitFor();
await open('Andina Repuestos');
check((await text(t('shares-plan'))).includes('Usa el plan de Distribuidora Andina'), 'el catálogo cubierto dice de quién es el plan');
await shot('02-comparte-plan');
await page.getByRole('button', { name: 'Cancelar' }).click();
await pause();

// 3) Solo adicionales: no renueva el plan y suma al MRR.
const state = (id) => query(`select t.plan_id, t.plan_expires_at, t.extra_catalogs, l.extra_team_members, l.extra_reports, l.extras_mrr_usd::float,
  (select count(*) from tenant_subscriptions s where s.tenant_id = t.id) as pagos,
  (select c.purchased_balance from ai_credits c join users_tenants u on u.user_id = c.user_id where u.tenant_id = t.id) as creditos
  from tenants t join tenant_limits l on l.tenant_id = t.id where t.id = ${id}`);
const before = state(10);
await open('Distribuidora Andina');
await t('mode-extras').click(); await pause();
await page.getByRole('button', { name: 'Sumar uno: Catálogos' }).click(); await pause(400);
await page.getByRole('button', { name: 'Sumar uno: Miembros' }).click(); await pause(300);
await page.getByRole('button', { name: 'Sumar uno: Miembros' }).click(); await pause(400);
await t('extra-reports').fill('5'); await pause(400);
await t('extra-credits').fill('1000'); await pause(700);
check((await field('extras-monthly')) === '14.97', `cobro mensual sugerido 3 × $4.99 = $${await field('extras-monthly')}`);
check((await text(t('extras'))).includes('La cuenta usa 2 de 3'), 'muestra el cupo de catálogos de la cuenta');
check((await text(t('credits-hint'))).includes('$19.00') || (await text(t('credits-hint'))).includes('$19,00'), 'créditos: cobro único sugerido de $19');
await t('confirm-plan').scrollIntoViewIfNeeded();
await shot('03-solo-adicionales');
await save();
let s = state(10);
check(s.extra_catalogs === 1 && s.extra_team_members === 2 && s.extra_reports === 5 && s.creditos === 1000, `guardado: ${JSON.stringify(s)}`);
check(s.plan_expires_at === before.plan_expires_at && s.pagos === before.pagos, 'no cambió el vencimiento ni el historial de pagos');
mrr += 14.97; m = await metrics();
check(Math.abs(m.mrrUsd - mrr) < 0.011, `MRR $${m.mrrUsd} (+$14.97)`);

// 4) Reabrir muestra lo guardado y no vuelve a cobrar; bajar uno lo descuenta.
await open('Distribuidora Andina');
await t('mode-extras').click(); await pause(500);
check((await field('extra-teamMembers')) === '2' && (await field('extras-monthly')) === '14.97' && (await field('extra-credits')) === '0', 'al reabrir: totales guardados, mismo cobro y créditos en 0');
await page.getByRole('button', { name: 'Quitar uno: Miembros' }).click(); await pause(500);
check((await field('extras-monthly')) === '9.98', 'quitar un miembro baja el cobro a $9.98');
await page.getByRole('button', { name: 'Cancelar' }).click(); await pause();

// 5) Plan pagado + adicionales: el sugerido los incluye por los meses del ciclo.
await open('Panadería Sol');
await page.getByRole('button', { name: /Avanzado/ }).click();
await page.getByRole('button', { name: /Anual/ }).click(); await pause(500);
await page.getByRole('button', { name: 'Sumar uno: Miembros' }).click(); await pause(700);
check((await field('paid-amount')) === '269.82', `sugerido anual: $209.94 + $4.99 × 12 = $${await field('paid-amount')}`);
await t('paid-amount').scrollIntoViewIfNeeded(); await shot('04-plan-pagado');
await save();
s = state(30);
check(s.plan_id === 'avanzado' && s.extra_team_members === 1 && s.extras_mrr_usd === 0 && s.pagos === 2, `pago registrado: ${JSON.stringify(s)}`);
mrr += 269.82 / 12 - 11.99; m = await metrics();
check(Math.abs(m.mrrUsd - mrr) < 0.011, `MRR $${m.mrrUsd}: el pago anual cuenta $22.49 al mes, sin sumar el adicional dos veces`);

// 6) Stripe: los catálogos se compran desde su panel.
await open('Tienda Stripe');
check(await t('extra-catalogs').isDisabled(), 'con Stripe no se editan los catálogos');
await shot('05-stripe'); await page.getByRole('button', { name: 'Cancelar' }).click(); await pause(500);

// 7) Gratis: no hay "Adicionales"; free trial no muestra adicionales.
await open('Boutique Luna');
check((await t('mode-extras').count()) === 0, 'en Gratis no aparece "Adicionales"');
await t('mode-trial').click(); await pause(500);
check((await t('extras').count()) === 0 && (await t('trial-days').isVisible()), 'free trial sigue igual');
await page.getByRole('button', { name: 'Cancelar' }).click(); await pause(500);

// 8) Si el RPC de adicionales falla, se avisa y no se tocan.
failNext = 'admin_get_tenant_plan_extras';
await page.locator('tr', { hasText: 'Panadería Sol' }).first().getByRole('button', { name: /plan/ }).click();
await page.getByText('No se pudieron cargar los adicionales').waitFor(); await pause(500);
check((await t('mode-extras').count()) === 0, 'si no cargan los adicionales, avisa y no deja editarlos');
await page.getByRole('button', { name: 'Cancelar' }).click(); await pause(400);

// 9) Si guardar falla, el error se ve.
await open('Panadería Sol');
await t('mode-extras').click(); failNext = 'admin_save_tenant_plan';
await t('confirm-plan').click();
await page.getByText('fallo simulado').waitFor(); check(true, 'el error al guardar se muestra');

await home('06-inicio-mrr-final');
check(errors.length === 0, `sin errores de JavaScript ${errors.join(' | ')}`);
const video = page.video();
await ctx.close();
await video.saveAs(join(OUT, 'e2e.webm'));
await browser.close();
server.close();
console.log(fails.length ? `\n${fails.length} fallaron` : '\nTodo OK');
process.exit(fails.length ? 1 : 0);
