// E2E: los reportes adicionales (tenant_limits.extra_reports) amplían el límite
// mensual de la página Reportes. Todo Supabase se responde acá: no toca producción.
// Uso: nx build catalogohoy --configuration=development
//      node scripts/e2e-extra-reports.mjs
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '../dist/apps/catalogohoy/browser');
const OUT = process.env.OUT ?? '/tmp/e2e-extra-reports';
mkdirSync(OUT, { recursive: true });
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer((req, res) => {
  const p = join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = extname(p) && existsSync(p) ? p : join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(4274);

const fails = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fails.push(msg); };
const user = { id: '00000000-0000-0000-0000-000000000002', aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: {}, user_metadata: {} };
const exp = Math.floor(Date.now() / 1000) + 86400;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated' })}.sig`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user };

const plan = { id: 'avanzado', name: 'Avanzado', description: '', price: 34.99, max_products: 5000, max_catalogs: 2, max_team_members: 3, max_variants: 10, max_addons: 10, max_photos: 10, is_free: false, position: 4 };
const tenant = { id: 1992, name: 'Catálogo demo', slug: 'catalogohoy-demo', plan_id: 'avanzado', plans: plan, plan_expired: false, plan_expires_at: new Date(Date.now() + 9e9).toISOString(), created_at: '2026-01-01', role: 'owner' };
const TABLES = {
  tenants: [tenant],
  plans: [plan],
  users: [{ id: 9, auth_id: user.id, name: 'Demo', email: user.email }],
  users_tenants: [{ id: 1, user_id: 9, tenant_id: 1992, role: 'owner', is_default: true, tenants: tenant }],
};
let limits = {};
const RPCS = {
  tenant_exists_by_slug: () => [tenant],
  get_my_tenant: () => [tenant],
  get_my_onboarding_step: () => 'done',
  get_my_profile_with_tenants: () => ({ user: { id: 9, name: 'Demo', email: user.email, phone: '584120000000' }, tenants: [tenant] }),
  get_my_team_permissions: () => [{ module: '', action: '', is_member: false, is_owner: true }],
  count_reports_this_month: () => 30,
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: 2, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1360, height: 850 } } });
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), ['sb-yvkurjivijnhliofmfmj-auth-token', JSON.stringify(session)]);
await ctx.route(/^https:\/\//, (route) => {
  const req = route.request();
  const url = new URL(req.url());
  if (!url.hostname.endsWith('supabase.co')) return route.abort();
  if (url.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: user });
  const fn = url.pathname.match(/\/rpc\/(\w+)/)?.[1];
  const table = url.pathname.match(/\/rest\/v1\/(\w+)$/)?.[1];
  if (process.env.DEBUG) console.log(fn ?? table ?? url.pathname, url.search.slice(0, 120));
  if (fn) return route.fulfill({ json: RPCS[fn]?.() ?? null });
  if (table === 'tenant_limits') {
    if (url.searchParams.get('select') === 'extra_reports' && limits === 'sin columna') {
      return route.fulfill({ status: 400, json: { message: 'column tenant_limits.extra_reports does not exist' } });
    }
    return route.fulfill({ json: limits === 'sin columna' ? [] : [limits] });
  }
  if (table) {
    const rows = TABLES[table] ?? [];
    const one = (req.headers()['accept'] ?? '').includes('pgrst.object');
    if (one && !rows.length) return route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
    return route.fulfill({ json: one ? rows[0] : rows });
  }
  return route.abort();
});
const page = await ctx.newPage();
const visit = async (name) => {
  await page.goto('http://localhost:4274/admin/reports');
  await page.getByText(/\d+ \/ \d+ este mes/).waitFor({ timeout: 25000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  return (await page.getByText(/\d+ \/ \d+ este mes/).innerText()).trim();
};
const createButton = () => page.locator('ui-button', { hasText: 'Crear reporte' }).first().locator('button');
try {
  limits = { extra_reports: 0, extra_team_members: 0 };
  let label = await visit('07-reportes-sin-adicionales');
  check(label === '30 / 30 este mes', `sin adicionales: "${label}"`);
  check(await createButton().isDisabled(), 'con el límite alcanzado no deja crear');

  limits = { extra_reports: 5, extra_team_members: 0 };
  label = await visit('08-reportes-con-5-adicionales');
  check(label === '30 / 35 este mes', `con 5 adicionales: "${label}"`);
  await createButton().click();
  await page.waitForURL('**/admin/reports/new');
  await page.waitForTimeout(1500);
  check(true, 'ahora sí deja crear otro reporte');

  limits = 'sin columna';
  label = await visit('09-reportes-sin-migracion');
  check(label === '30 / 30 este mes', `si la columna aún no existe queda el límite del plan: "${label}"`);
} catch (e) {
  await page.screenshot({ path: join(OUT, 'error.png') });
  check(false, `${e.message.split('\n')[0]} (${page.url()})`);
}
const video = page.video();
await ctx.close();
await video.saveAs(join(OUT, 'e2e.webm'));
await browser.close();
server.close();
console.log(fails.length ? `\n${fails.length} fallaron` : '\nTodo OK');
process.exit(fails.length ? 1 : 0);
