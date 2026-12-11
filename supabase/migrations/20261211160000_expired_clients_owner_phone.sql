-- list_expired_clients_admin: agrega owner_phone (WhatsApp del registro, teléfono del usuario o
-- el primer botón de WhatsApp del catálogo) para el botón "Escribir" del tab Vencidos
-- (pedido de Nicolas 2026-12-11).
drop function if exists public.list_expired_clients_admin();
create function public.list_expired_clients_admin()
 returns table(tenant_id bigint, tenant_name text, tenant_slug text, tenant_logo text, owner_name text, owner_email text, owner_avatar_url text, tier text, cycle text, started_at timestamp with time zone, expires_at timestamp with time zone, days_until_expiry integer, country_code text, stripe_subscription_status text, owner_phone text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public._assert_internal_admin();

  return query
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
  order by 11 desc nulls last;
end;
$function$;

revoke all on function public.list_expired_clients_admin() from public, anon;
grant execute on function public.list_expired_clients_admin() to authenticated, service_role;
