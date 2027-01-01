-- Correo "volvió el plan trimestral" (2026-12-14). Audiencia de la edge
-- `quarterly-launch`. Dos segmentos, un correo por dirección:
--   mensual     → tienda con plan pago vigente que paga por mes. El ciclo sale de
--                 tenant_subscriptions (pagos manuales); en Stripe no lo guardamos,
--                 así que si no hay ciclo y al plan le quedan ≤ 32 días se toma como
--                 mensual (anual/trimestral de Stripe vencen más lejos).
--   ex_cliente  → "buen cliente viejo": tuvo plan pago, hoy no lo tiene, y o bien
--                 hizo ≥ 20 órdenes o pagó ≥ 55 días (2+ meses).
-- Excluye: demos, trials, correos internos, bajas del newsletter, rebotes
-- permanentes/quejas de SES, Apple private relay y a quien ya recibió la campaña.
-- Si el dueño tiene otra tienda con plan vigente, no entra como ex_cliente.

create or replace function public.quarterly_launch_audience(p_campaign text)
returns table(user_id bigint, name text, email text, store text, segment text, tier text)
language sql
security definer
set search_path to 'public'
as $function$
  with owners as (
    select t.id as tenant_id, o.user_id
    from tenants t
    join lateral (
      select ut.user_id from users_tenants ut
      where ut.tenant_id = t.id
      order by ut.is_default desc nulls last, (ut.role = 'owner') desc, ut.id asc
      limit 1
    ) o on true
    where not coalesce(t.is_demo, false)
  ),
  last_active_sub as (
    select distinct on (ts.tenant_id) ts.tenant_id, ts.cycle
    from tenant_subscriptions ts
    where ts.status = 'active'
    order by ts.tenant_id, ts.started_at desc
  ),
  paying as (
    select t.id, t.name, t.plan_id, t.plan_expires_at, las.cycle
    from tenants t
    left join last_active_sub las on las.tenant_id = t.id
    where t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise')
      and not coalesce(t.is_demo, false)
      and t.manual_trial_ends_at is null
      and coalesce(t.stripe_subscription_status, '') <> 'trialing'
      and (exists (select 1 from tenant_subscriptions ts
             where ts.tenant_id = t.id and ts.status = 'active'
               and ts.expires_at is not null and ts.expires_at > now())
           or (coalesce(t.stripe_subscription_status, '') <> 'canceled'
               and coalesce(t.plan_expired, false) = false
               and (t.plan_expires_at is null or t.plan_expires_at >= now())))
  ),
  monthly as (
    select p.id as tenant_id, p.name as store, p.plan_id as tier
    from paying p
    where p.cycle = 'monthly'
       or (p.cycle is null and p.plan_expires_at is not null
           and p.plan_expires_at <= now() + interval '32 days')
  ),
  last_sub as (
    select distinct on (ts.tenant_id) ts.tenant_id, ts.tier, ts.started_at, ts.expires_at
    from tenant_subscriptions ts
    where not coalesce(ts.is_trial, false)
      and not (ts.status = 'cancelled' and coalesce(ts.amount_usd, -1) = 0)
    order by ts.tenant_id, ts.started_at desc
  ),
  expired as (
    select t.id as tenant_id, t.name as store,
      coalesce(case when t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise') then t.plan_id end,
               t.previous_plan_id, ls.tier) as tier,
      coalesce(ls.started_at, t.plan_started_at) as st,
      coalesce(case when t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise') then t.plan_expires_at end,
               ls.expires_at, t.updated_at) as en
    from tenants t
    left join last_sub ls on ls.tenant_id = t.id
    where not coalesce(t.is_demo, false)
      and t.id not in (select id from paying)
      and (
        (t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise')
          and t.manual_trial_ends_at is null
          and coalesce(t.stripe_subscription_status, '') <> 'past_due'
          and (t.stripe_subscription_status = 'canceled'
               or coalesce(t.plan_expired, false)
               or (t.plan_expires_at is not null and t.plan_expires_at < now())))
        or (t.plan_id not in ('basico', 'pro', 'avanzado', 'enterprise')
          and (ls.tenant_id is not null
               or (t.previous_plan_id is not null and t.manual_trial_ended_at is null)))
      )
  ),
  good_expired as (
    select e.tenant_id, e.store, e.tier
    from expired e
    where (select count(*) from orders o where o.tenant_id = e.tenant_id) >= 20
       or (e.en - e.st) >= interval '55 days'
  ),
  candidates as (
    select o.user_id, m.store, 'mensual'::text as segment, m.tier, 1 as prio
    from monthly m join owners o on o.tenant_id = m.tenant_id
    union all
    select o.user_id, g.store, 'ex_cliente'::text, g.tier, 2
    from good_expired g join owners o on o.tenant_id = g.tenant_id
    where o.user_id not in (select o2.user_id from paying p join owners o2 on o2.tenant_id = p.id)
  )
  select distinct on (lower(trim(u.email)))
    u.id, u.name, lower(trim(u.email)), c.store, c.segment, c.tier
  from candidates c
  join users u on u.id = c.user_id
  where u.email is not null and trim(u.email) <> ''
    and lower(u.email) not like '%@privaterelay.appleid.com'
    and lower(u.email) not like 'nicaso3006%'
    and public._newsletter_norm_email(u.email) not in (select email from newsletter_internal_emails)
    and not exists (select 1 from newsletter_unsubscribes x where x.email = lower(trim(u.email)))
    and not exists (
      select 1 from ses_email_events e
      where lower(e.recipient) = lower(trim(u.email))
        and (e.complained_at is not null or (e.bounced_at is not null and e.bounce_type = 'Permanent'))
    )
    and not exists (
      select 1 from marketing_sends s
      where s.campaign = p_campaign and s.channel = 'email'
        and (s.user_id = u.id or lower(s.recipient) = lower(trim(u.email)))
    )
  order by lower(trim(u.email)), c.prio,
    case c.tier when 'enterprise' then 0 when 'avanzado' then 1 when 'pro' then 2 else 3 end;
$function$;

revoke all on function public.quarterly_launch_audience(text) from public, anon, authenticated;
grant execute on function public.quarterly_launch_audience(text) to service_role;
