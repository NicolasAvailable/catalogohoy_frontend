-- Destinatarios de la despedida 2026 (solo lectura). Un dueño por fila, un envío por teléfono.
-- activo: alguna tienda con plan pago vigente (sin pruebas gratis ni demos).
-- ex: pagaba el 1 nov o el 1 dic (mrr_snapshots), o su pago manual venció hace menos de 35 días.
with s as (
  select t.*,
    (select max(x.expires_at) from tenant_subscriptions x where x.tenant_id = t.id and not x.is_trial and x.amount_usd > 0) last_exp,
    (t.plan_id <> 'gratis' and not coalesce(t.plan_expired, false) and (
      t.stripe_subscription_status in ('active', 'past_due')
      or ((t.plan_expires_at is null or t.plan_expires_at >= now())
        and (t.iap_store is not null or t.internal_mrr_usd > 0
          or exists (select 1 from tenant_subscriptions x where x.tenant_id = t.id and not x.is_trial and x.amount_usd > 0))))) as paying,
    exists (select 1 from mrr_snapshots m where m.tenant_id = t.id and m.month_start in ('2026-11-01', '2026-12-01') and m.mrr_usd > 0) paid_before
  from tenants t where not t.is_demo
), o as (
  select u.id uid, bool_or(paying) paying, bool_or(paid_before) paid_before, max(last_exp) last_exp,
    (array_agg(s.id order by s.paying desc, s.paid_before desc, s.id))[1] tid
  from s join users_tenants ut on ut.tenant_id = s.id and ut.role = 'owner' join users u on u.id = ut.user_id
  where u.email not ilike 'nicolas%@catalogohoy.com' and u.email not ilike 'nicaso3006%'
    and _newsletter_norm_email(u.email) not in (select email from newsletter_internal_emails)
  group by 1
), p as (
  select o.uid user_id, case when o.paying then 'activo' else 'ex' end segmento, u.name, t.name store,
    coalesce(
      (select x from (select regexp_replace(coalesce(resolve_billing_wa_recipient(o.tid, 'plan_expiring'), ''), '\D', '', 'g') x) a where length(x) between 10 and 15),
      (select x from (select regexp_replace(coalesce(au.raw_user_meta_data->>'store_whatsapp', ''), '\D', '', 'g') x) a where length(x) between 10 and 15),
      (select x from (select regexp_replace(coalesce(u.phone, ''), '\D', '', 'g') x) a where length(x) between 10 and 15)) phone
  from o join users u on u.id = o.uid join tenants t on t.id = o.tid left join auth.users au on au.id = u.auth_user_id
  where o.paying or o.paid_before or o.last_exp > now() - interval '35 days'
)
select distinct on (phone) user_id, segmento, name, store, phone from p
where phone is not null order by phone, segmento;
