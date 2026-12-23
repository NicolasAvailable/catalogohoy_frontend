-- Datos ficticios y RPCs de lectura para scripts/e2e-internal-plan-extras.mjs.
-- Se cargan en un Postgres LOCAL, después del esquema mínimo y la migración
-- 20261221210000. Nunca en producción.
\set e 'date_trunc(\'day\', now()) + interval \'200 days\''
insert into users select g, 'Dueño ' || g from generate_series(1, 9) g;
insert into tenants(id, name, slug, plan_id, plan_expires_at) values
  (10, 'Distribuidora Andina', 'andina', 'avanzado', :e),
  (11, 'Andina Repuestos', 'andina-repuestos', 'avanzado', :e),
  (20, 'Tienda Stripe', 'tienda-stripe', 'avanzado', :e),
  (30, 'Panadería Sol', 'panaderia-sol', 'basico', :e),
  (40, 'Boutique Luna', 'boutique-luna', 'gratis', null);
insert into users_tenants(user_id, tenant_id, role) values
  (1, 10, 'owner'), (1, 11, 'owner'), (2, 20, 'owner'), (3, 30, 'owner'), (4, 40, 'owner');
update tenants set stripe_subscription_id = 'sub_test', stripe_subscription_status = 'active',
  stripe_customer_id = 'cus_test', extra_catalogs = 1 where id = 20;
-- Los dos catálogos de Andina: el operador registró el mismo pago anual en ambos.
insert into tenant_subscriptions(tenant_id, tier, cycle, amount_usd, expires_at) values
  (10, 'avanzado', 'annual', 209.94, :e), (11, 'avanzado', 'annual', 209.94, :e),
  (30, 'basico', 'monthly', 11.99, :e);
select sync_tenant_limits(id) from tenants;

create function list_all_tenants_admin(p_search text, p_limit int, p_offset int) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'slug', t.slug, 'country_code', 'VE',
    'logo', null, 'owner_name', u.name, 'owner_email', null, 'created_at', t.created_at, 'plan_id', t.plan_id,
    'plan_started_at', t.plan_started_at, 'plan_expires_at', t.plan_expires_at, 'plan_expired', t.plan_expired,
    'plan_cycle', (select cycle from tenant_subscriptions s where s.tenant_id = t.id order by s.id desc limit 1),
    'total_count', (select count(*) from tenants)) order by t.id), '[]')
  from tenants t join users_tenants ut on ut.tenant_id = t.id join users u on u.id = ut.user_id $$;

create function list_paying_clients_admin(p_search text, p_limit int, p_offset int) returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object('tenant_id', t.id, 'tenant_name', t.name, 'tenant_slug', t.slug,
    'owner_name', u.name, 'owner_email', 'dueno' || u.id || '@example.com', 'tier', t.plan_id, 'cycle', 'monthly',
    'started_at', t.plan_started_at, 'expires_at', t.plan_expires_at, 'days_until_expiry', 200, 'country_code', 'VE',
    'stripe_subscription_status', t.stripe_subscription_status) order by t.id), '[]')
  from tenants t join users_tenants ut on ut.tenant_id = t.id join users u on u.id = ut.user_id
  where t.plan_id <> 'gratis' $$;
