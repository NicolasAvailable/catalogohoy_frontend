import assert from 'node:assert/strict';
import test from 'node:test';
import { pickWhatsappAccount, pickSocialAccount, checkAccountLimit } from './inbox-accounts.ts';

// Varias cuentas por canal: la respuesta sale por la cuenta del chat; si no
// tiene (o es Avisos), por la principal. Tope por plan al conectar.
// Fake supabase query builder over in-memory rows.
function fake(tables, limitVal) {
  return {
    rpc: async () => ({ data: limitVal }),
    from(t) {
      let rows = [...tables[t]]; let ord = [];
      const q = {
        select() { return q; },
        eq(c, v) { rows = rows.filter((r) => r[c] === v); return q; },
        not(c, op, v) { rows = rows.filter((r) => r[c] != null); return q; },
        order(c, o) { ord.push([c, o.ascending]); return q; },
        limit(n) { for (const [c, a] of ord.reverse()) rows.sort((x, y) => (x[c] > y[c] ? 1 : -1) * (a ? 1 : -1)); rows = rows.slice(0, n); return Promise.resolve({ data: rows }); },
        maybeSingle() { return Promise.resolve({ data: rows[0] ?? null }); },
        then(res) { return Promise.resolve({ data: rows }).then(res); },
      };
      return q;
    },
  };
}
const wa = [
  { tenant_id: 6, phone_number_id: 'sup', access_token: 'T1', status: 'active', created_at: '2026-01-01', id: 4 },
  { tenant_id: 6, phone_number_id: 'cs', access_token: 'T2', status: 'active', created_at: '2026-12-07', id: 30 },
  { tenant_id: 7, phone_number_id: 'x', access_token: 'T3', status: 'active', created_at: '2026-02-01', id: 5 },
];
const soc = [
  { tenant_id: 6, channel: 'instagram', external_account_id: 'ig1', access_token: 'I1', status: 'active', created_at: '2026-01-01', id: 1 },
  { tenant_id: 6, channel: 'instagram', external_account_id: 'ig2', access_token: 'I2', status: 'active', created_at: '2026-06-01', id: 2 },
];
const checks = [];
const ok = (c, m) => checks.push([c, m]);
const A = fake({ whatsapp_accounts: wa, social_accounts: soc }, 3);
ok((await pickWhatsappAccount(A, 6, 'cs')).access_token === 'T2', 'chat de CS responde con el token de CS');
ok((await pickWhatsappAccount(A, 6, 'sup')).access_token === 'T1', 'chat de Soporte responde con Soporte');
ok((await pickWhatsappAccount(A, 6, null)).access_token === 'T1', 'chat sin cuenta → principal (más antigua)');
ok((await pickWhatsappAccount(A, 6, 'avisos')).access_token === 'T1', 'Avisos (sin fila) → principal');
ok((await pickWhatsappAccount(A, 6, 'x')).access_token === 'T1', 'no usa la cuenta de OTRA tienda');
ok((await pickSocialAccount(A, 6, 'instagram', 'ig2')).access_token === 'I2', 'IG 2 responde con IG 2');
ok((await pickSocialAccount(A, 6, 'instagram', null)).access_token === 'I1', 'IG sin cuenta → principal');
ok((await checkAccountLimit(A, 6, 'whatsapp', 'nuevo')) === 'ok', 'tope 3 con 2 → ok');
ok((await checkAccountLimit(fake({ whatsapp_accounts: wa, social_accounts: soc }, 2), 6, 'whatsapp', 'nuevo')).limit === 2, 'tope 2 lleno → rechaza');
ok((await checkAccountLimit(fake({ whatsapp_accounts: wa, social_accounts: soc }, 2), 6, 'whatsapp', 'cs')) === 'ok', 'reconectar uno existente con tope lleno → ok');
ok((await checkAccountLimit(fake({ whatsapp_accounts: wa, social_accounts: soc }, 1), 7, 'whatsapp', 'nuevo')) === 'replace', 'tope 1 → reemplaza al anterior (como antes)');
for (const [c, m] of checks) test(m, () => assert.ok(c));
