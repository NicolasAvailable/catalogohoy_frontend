-- Newsletter: no insistirle a buzones llenos (2027-01-01).
-- Cada número rebotaba en ~200 cuentas de Gmail sin espacio; cerca de la mitad
-- no recibe nada nuestro desde hace más de un mes. Se saltan las direcciones
-- con 3+ rebotes MailboxFull en 60 días y ninguna entrega en 30 días.
-- Se revierte solo: si otro correo les llega, o cuando los rebotes pasan de 60
-- días, vuelven a entrar. Solo afecta a la newsletter, no a los correos de
-- pedidos, cobros o cuenta.
-- Resto de la función idéntico a la versión en producción.
create or replace function public.newsletter_audience(p_campaign text)
returns table(user_id bigint, name text, email text, store text)
language sql
security definer
set search_path to 'public'
as $function$
  with base as (
    select u.id, u.name, lower(trim(u.email)) as email, u.created_at,
      public._newsletter_norm_email(u.email) as norm,
      (select t.name from users_tenants ut join tenants t on t.id = ut.tenant_id
        where ut.user_id = u.id order by ut.is_default desc nulls last, ut.id limit 1) as store,
      coalesce((select bool_and(coalesce(t.is_demo, false)) from users_tenants ut join tenants t on t.id = ut.tenant_id
        where ut.user_id = u.id), false) as only_demo,
      exists (select 1 from users_tenants ut join tenants t on t.id = ut.tenant_id
        where ut.user_id = u.id and coalesce(t.plan_id, 'gratis') <> 'gratis' and not coalesce(t.plan_expired, false)) as paid,
      greatest(
        au.last_sign_in_at,
        (select max(o.created_at) from users_tenants ut join orders o on o.tenant_id = ut.tenant_id where ut.user_id = u.id),
        (select max(p.created_at) from users_tenants ut join products p on p.tenant_id = ut.tenant_id where ut.user_id = u.id)
      ) as act
    from users u
    left join auth.users au on au.id = u.auth_user_id
    where u.email is not null and trim(u.email) <> ''
  ),
  keep as (select email from newsletter_internal_emails where keep)
  select distinct on (b.norm) b.id, b.name, b.email, b.store
  from base b
  where b.store is not null
    and b.email not like '%@privaterelay.appleid.com'
    and (
      b.email in (select email from keep)
      or (
        b.norm not in (select email from newsletter_internal_emails)
        and not b.only_demo
        and (b.paid or b.created_at > now() - interval '120 days' or b.act > now() - interval '60 days')
      )
    )
    and not exists (select 1 from newsletter_unsubscribes x where x.email = b.email)
    and not exists (
      select 1 from ses_email_events e
      where lower(e.recipient) = b.email
        and (e.complained_at is not null or (e.bounced_at is not null and e.bounce_type = 'Permanent'))
    )
    -- Buzón lleno de forma sostenida.
    and not (
      (select count(*) from ses_email_events e
        where lower(e.recipient) = b.email
          and e.bounce_subtype = 'MailboxFull'
          and e.bounced_at > now() - interval '60 days') >= 3
      and not exists (
        select 1 from ses_email_events e
        where lower(e.recipient) = b.email
          and e.delivered_at > now() - interval '30 days')
    )
    and not exists (
      select 1 from marketing_sends s
      where s.campaign = p_campaign and s.channel = 'email' and (s.user_id = b.id or lower(s.recipient) = b.email)
    )
  order by b.norm, (b.email = b.norm) desc, b.id;
$function$;

revoke all on function public.newsletter_audience(text) from public, anon, authenticated;
grant execute on function public.newsletter_audience(text) to service_role;
