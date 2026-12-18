// Pruebas de revenuecat-webhook con el caso real de may-store (2026-12-08):
// compra con id anónimo + TRANSFER posterior al usuario real.
// Correr: deno test -A --no-check --import-map=supabase/functions/revenuecat-webhook/test/import_map.json supabase/functions/revenuecat-webhook/test/
import { assertEquals } from 'jsr:@std/assert@1';
import { db, rpcCalls } from './fake-supabase.ts';

const SECRET = 'test-secret';
Deno.env.set('REVENUECAT_WEBHOOK_SECRET', SECRET);
Deno.env.set('SUPABASE_URL', 'http://fake');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'fake');
Deno.env.set('SLACK_PAYMENTS_WEBHOOK_URL', 'http://slack.fake/hook');

// Captura el handler de Deno.serve y los avisos a Slack.
let handler!: (req: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: typeof handler) => { handler = h; };
const slack: string[] = [];
globalThis.fetch = (_url: string | URL | Request, init?: RequestInit) => {
  slack.push(String(init?.body ?? ''));
  return Promise.resolve(new Response('{}'));
};
await import('../index.ts');

const AUTH = 'b3c01b10-d9ca-4839-a4c4-37b966925b99';
const ANON = '$RCAnonymousID:da9960e5aa42425bb12d1aa2fc4ce72b';
const DAY = 86_400_000;

function reset() {
  for (const k of Object.keys(db)) delete db[k];
  rpcCalls.length = 0;
  slack.length = 0;
  db['users'] = [{ id: 8225, auth_user_id: AUTH }];
  db['users_tenants'] = [{ user_id: 8225, tenant_id: 5161, role: 'owner' }];
  db['tenants'] = [{ id: 5161, slug: 'may-store', plan_id: 'gratis', stripe_subscription_status: null }];
  db['tenant_subscriptions'] = [];
  db['iap_webhook_events'] = [];
}

const send = async (event: Record<string, unknown>) => {
  const res = await handler(new Request('http://x', {
    method: 'POST',
    headers: { Authorization: SECRET },
    body: JSON.stringify({ event }),
  }));
  return { status: res.status, body: await res.json() };
};

const purchase = (over: Record<string, unknown> = {}) => ({
  id: '7FB61F44-ABE0-4062-9ABC-599EDD1C4029',
  type: 'INITIAL_PURCHASE',
  app_user_id: ANON,
  original_app_user_id: ANON,
  aliases: [ANON],
  product_id: 'ch_basico_monthly',
  entitlement_ids: ['basico'],
  store: 'APP_STORE',
  environment: 'PRODUCTION',
  period_type: 'NORMAL',
  price: 11.99,
  purchased_at_ms: Date.now() - 60_000,
  expiration_at_ms: Date.now() + 30 * DAY,
  event_timestamp_ms: Date.now() - 60_000,
  ...over,
});

const transfer = (over: Record<string, unknown> = {}) => ({
  id: '58735B33-EAB7-4C70-B20F-A5792BA7AD80',
  type: 'TRANSFER',
  transferred_from: [ANON],
  transferred_to: [AUTH],
  store: 'APP_STORE',
  environment: 'PRODUCTION',
  event_timestamp_ms: Date.now(),
  ...over,
});

Deno.test('compra anónima: queda pendiente (con payload) y avisa a Slack', async () => {
  reset();
  const r = await send(purchase());
  assertEquals(r.body.no_tenant, true);
  assertEquals(db['tenants'][0].plan_id, 'gratis');
  const row = db['iap_webhook_events'][0];
  assertEquals(row.app_user_id, ANON);
  assertEquals(row.tenant_id, null);
  assertEquals((row.payload as Record<string, unknown>).product_id, 'ch_basico_monthly');
  assertEquals(slack.length, 1);
});

Deno.test('TRANSFER al usuario real: activa el plan Básico de la compra pendiente', async () => {
  reset();
  await send(purchase());
  const r = await send(transfer());
  assertEquals(r.status, 200);
  assertEquals(r.body.tenantId, 5161);
  assertEquals((r.body.replayed as unknown[]).length, 1);
  const t = db['tenants'][0];
  assertEquals(t.plan_id, 'basico');
  assertEquals(t.iap_subscription_status, 'active');
  assertEquals(t.revenuecat_app_user_id, AUTH);
  assertEquals(t.plan_expired, false);
  // la pendiente queda asignada a la tienda y el TRANSFER registrado
  assertEquals(db['iap_webhook_events'].map((e) => [e.event_type, e.tenant_id]), [
    ['INITIAL_PURCHASE', 5161],
    ['TRANSFER', 5161],
  ]);
});

Deno.test('TRANSFER repetido: no se procesa dos veces', async () => {
  reset();
  await send(purchase());
  await send(transfer());
  const r = await send(transfer());
  assertEquals(r.body.deduped, true);
});

Deno.test('compra anónima con alias real: se aplica directo sin esperar TRANSFER', async () => {
  reset();
  const r = await send(purchase({ aliases: [ANON, AUTH] }));
  assertEquals(r.body.planId, 'basico');
  assertEquals(db['tenants'][0].plan_id, 'basico');
  assertEquals(slack.length, 0);
});

Deno.test('compra identificada (caso normal): sigue funcionando igual', async () => {
  reset();
  const r = await send(purchase({ app_user_id: AUTH, original_app_user_id: AUTH, aliases: [AUTH] }));
  assertEquals(r.body.planId, 'basico');
  assertEquals(db['tenants'][0].plan_id, 'basico');
});

Deno.test('TRANSFER de una compra ya vencida: no reactiva el plan', async () => {
  reset();
  await send(purchase({ expiration_at_ms: Date.now() - DAY }));
  const r = await send(transfer());
  assertEquals((r.body.replayed as unknown[]).length, 0);
  assertEquals(db['tenants'][0].plan_id, 'gratis');
});

Deno.test('TRANSFER con plan manual vigente: respeta el plan manual', async () => {
  reset();
  db['tenant_subscriptions'] = [{ id: 332, tenant_id: 5161, status: 'active', is_trial: false, expires_at: '2099-01-01T00:00:00Z' }];
  await send(purchase());
  const r = await send(transfer());
  assertEquals((r.body.replayed as Record<string, unknown>[])[0].manual_plan_active, true);
  assertEquals(db['tenants'][0].plan_id, 'gratis');
});

Deno.test('créditos comprados en anónimo: se acreditan al llegar el TRANSFER', async () => {
  reset();
  await send(purchase({ id: 'C1', type: 'NON_RENEWING_PURCHASE', product_id: 'ch_credits_150', entitlement_ids: [], transaction_id: 'tx1' }));
  assertEquals(rpcCalls.length, 0);
  await send(transfer());
  assertEquals(rpcCalls.length, 1);
  assertEquals(rpcCalls[0].args.p_user_id, 8225);
  assertEquals(rpcCalls[0].args.p_credits, 150);
});

Deno.test('TRANSFER a un usuario que no existe: se registra sin tocar nada', async () => {
  reset();
  await send(purchase());
  const r = await send(transfer({ transferred_to: ['otro-uuid'] }));
  assertEquals(r.body.transfer, 'no_owner');
  assertEquals(db['tenants'][0].plan_id, 'gratis');
});

// Caso real 2026-12-17 (mr-jeaa-oficial): pagó Pro en Google Play durante la
// prueba gratis de 7 días; el webhook tomó la prueba como "plan manual" y no
// activó nada, y al vencer la prueba la tienda quedó en Gratis.
Deno.test('compra en la app durante la prueba gratis: activa el plan y cierra la prueba', async () => {
  reset();
  db['tenants'][0] = { ...db['tenants'][0], plan_id: 'avanzado', manual_trial_ends_at: new Date(Date.now() + DAY).toISOString() };
  db['tenant_subscriptions'] = [{ id: 815, tenant_id: 5161, status: 'active', is_trial: true, expires_at: new Date(Date.now() + DAY).toISOString() }];
  const r = await send(purchase({ app_user_id: AUTH, original_app_user_id: AUTH, aliases: [AUTH], product_id: 'ch_pro:monthly', entitlement_ids: ['pro'], store: 'PLAY_STORE' }));
  assertEquals(r.body.planId, 'pro');
  assertEquals(db['tenants'][0].plan_id, 'pro');
  assertEquals(db['tenants'][0].iap_subscription_status, 'active');
  assertEquals(db['tenants'][0].iap_store, 'play_store');
  assertEquals(db['tenant_subscriptions'][0].status, 'expired');
});

Deno.test('plan pagado asignado a mano: sigue mandando sobre la compra en la app', async () => {
  reset();
  db['tenants'][0] = { ...db['tenants'][0], plan_id: 'avanzado' };
  db['tenant_subscriptions'] = [{ id: 900, tenant_id: 5161, status: 'active', is_trial: false, expires_at: '2099-01-01T00:00:00Z' }];
  const r = await send(purchase({ app_user_id: AUTH, original_app_user_id: AUTH, aliases: [AUTH] }));
  assertEquals(r.body.manual_plan_active, true);
  assertEquals(db['tenants'][0].plan_id, 'avanzado');
  assertEquals(db['tenant_subscriptions'][0].status, 'active');
});
