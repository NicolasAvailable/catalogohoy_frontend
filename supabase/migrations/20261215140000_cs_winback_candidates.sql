-- cs_winback_candidates: catálogos con el plan pagado vencido (mismo criterio que
-- el tab "Vencidos" de Catálogos activos, list_expired_clients_admin) con su WhatsApp,
-- para la plantilla de Customer Success `cs_winback_invitar_v1` (cs-followups
-- `winback`). Pedido de Nicolas 2026-12-15. Solo service role.
create or replace function public.cs_winback_candidates(p_cs_account text)
 returns table(tenant_id bigint, slug text, catalog_name text, owner_name text, phone text,
               country_code text, tier text, expires_at timestamptz, lead_recent boolean)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  return query
  with expired as (
  with last_sub as (
    select distinct on (ts.tenant_id)
      ts.tenant_id, ts.tier, ts.cycle, ts.started_at, ts.expires_at
    from public.tenant_subscriptions ts
    where not coalesce(ts.is_trial, false)
      -- asignaciones anuladas (canceladas en $0) no cuentan como plan pagado
      and not (ts.status = 'cancelled' and coalesce(ts.amount_usd, -1) = 0)
    order by ts.tenant_id, ts.started_at desc
  )
  select
    t.id as tenant_id,
    t.name as tenant_name,
    t.slug as tenant_slug,
    tec.logo as tenant_logo,
    owner_data.name as owner_name,
    owner_data.email as owner_email,
    owner_data.avatar_url as owner_avatar_url,
    case
      when t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise') then t.plan_id
      else coalesce(t.previous_plan_id, ls.tier)
    end as tier,
    ls.cycle as cycle,
    case
      when t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise') then t.plan_started_at
      else coalesce(ls.started_at, t.plan_started_at)
    end as started_at,
    case
      when t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise') then t.plan_expires_at
      else ls.expires_at
    end as expires_at,
    case
      when t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise') then
        extract(day from (t.plan_expires_at - now()))::int
      when ls.expires_at is null then null
      else extract(day from (ls.expires_at - now()))::int
    end as days_until_expiry,
    t.country_code as country_code,
    t.stripe_subscription_status as stripe_subscription_status,
    nullif(regexp_replace(coalesce(
      nullif(owner_data.store_whatsapp, ''),
      nullif(owner_data.phone, ''),
      nullif(tec.whatsapp_buttons -> 0 ->> 'number', ''),
      ''), '\D', '', 'g'), '') as owner_phone
  from public.tenants t
  left join last_sub ls on ls.tenant_id = t.id
  left join public.tenant_ecommerce_config tec on tec.tenant_id = t.id
  left join lateral (
    select
      trim(concat_ws(' ', u.name, u.last_name)) as name,
      u.email,
      u.phone,
      au.raw_user_meta_data->>'store_whatsapp' as store_whatsapp,
      coalesce(au.raw_user_meta_data->>'avatar_url', au.raw_user_meta_data->>'picture') as avatar_url
    from public.users_tenants ut
    join public.users u on u.id = ut.user_id
    left join auth.users au on au.id = u.auth_user_id
    where ut.tenant_id = t.id
    order by
      ut.is_default desc nulls last,
      (ut.role = 'owner') desc,
      ut.id asc
    limit 1
  ) owner_data on true
  where not t.is_demo
    and (
    (
      t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise')
      -- un free trial manual vencido (antes de que corra el job horario) no es un pago vencido
      and t.manual_trial_ends_at is null
      and coalesce(t.stripe_subscription_status, '') <> 'past_due'
      and not exists (
        select 1 from public.tenant_subscriptions ts
        where ts.tenant_id = t.id and ts.status = 'active'
          and ts.expires_at is not null and ts.expires_at > now()
      )
      and (
        t.stripe_subscription_status = 'canceled'
        or coalesce(t.plan_expired, false) = true
        or (t.plan_expires_at is not null and t.plan_expires_at < now())
      )
    )
    or
    (
      t.plan_id not in ('basico', 'pro', 'avanzado', 'enterprise')
      and (
        ls.tenant_id is not null
        -- previous_plan_id lo pone también el fin de un free trial manual: ahí no cuenta
        or (t.previous_plan_id is not null and t.manual_trial_ended_at is null)
      )
    )
  )
  ),
  norm as (
    select e.*,
      case
        -- número local venezolano (04xx…) → 58…
        when e.owner_phone ~ '^0\d{10}$' and coalesce(e.country_code, 'VE') = 'VE' then '58' || substr(e.owner_phone, 2)
        when e.owner_phone ~ '^4\d{9}$' and coalesce(e.country_code, 'VE') = 'VE' then '58' || e.owner_phone
        else e.owner_phone
      end as phone_e164
    from expired e
  )
  select n.tenant_id, n.tenant_slug, n.tenant_name, n.owner_name, n.phone_e164, n.country_code, n.tier, n.expires_at,
    exists (
      select 1 from public.chats c join public.chat_messages m on m.chat_id = c.id and m.is_mine = false
      where c.tenant_id = 6 and c.channel_account_id = p_cs_account
        and right(c.customer_phone, 10) = right(n.phone_e164, 10)
        and m.created_at > now() - interval '7 days'
    ) as lead_recent
  from norm n
  where n.phone_e164 is not null and length(n.phone_e164) >= 10;
end;
$function$;

revoke all on function public.cs_winback_candidates(text) from public, anon, authenticated;
