-- Newsletter: lista de destinatarios más limpia (pedido de Nicolas, 7 dic 2026).
--  * Índices para que newsletter_audience no pase el statement_timeout (8 s).
--  * newsletter_internal_emails: buzones internos (los de Nicolas). Se excluyen
--    todas sus variantes con "+" (y con puntos en Gmail); solo queda la fila
--    con keep = true, una sola copia.
--  * Se excluyen cuentas cuyas tiendas son todas demo (tenants.is_demo).
--  * Se excluyen las direcciones privadas de Apple (@privaterelay.appleid.com).
--  * Una sola copia por correo normalizado aunque tenga varias tiendas.

create index if not exists ses_email_events_lower_recipient_idx on public.ses_email_events (lower(recipient));
create index if not exists marketing_sends_campaign_lower_recipient_idx on public.marketing_sends (campaign, lower(recipient));

create table if not exists public.newsletter_internal_emails (
  email text primary key,             -- buzón base, en minúsculas y sin "+"
  keep boolean not null default false -- true = este buzón sí recibe una copia
);
alter table public.newsletter_internal_emails enable row level security;

create or replace function public._newsletter_norm_email(p text)
returns text language sql immutable as $$
  select case when split_part(lower(trim(p)),'@',2) in ('gmail.com','googlemail.com')
    then replace(split_part(split_part(lower(trim(p)),'@',1),'+',1),'.','') || '@gmail.com'
    else split_part(split_part(lower(trim(p)),'@',1),'+',1) || '@' || split_part(lower(trim(p)),'@',2) end
$$;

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
    and not exists (
      select 1 from marketing_sends s
      where s.campaign = p_campaign and s.channel = 'email' and (s.user_id = b.id or lower(s.recipient) = b.email)
    )
  order by b.norm, (b.email = b.norm) desc, b.id;
$function$;

-- Los buzones internos se cargan aparte (no van en el repo).
