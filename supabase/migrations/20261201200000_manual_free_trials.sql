-- Free trials manuales por N días desde el panel interno.
--
-- Hasta ahora un "trial" dado a mano se asignaba como plan mensual pagado
-- (assign_tenant_plan_admin): quedaba 1 mes completo, contaba como ingreso y al
-- vencer entraba en los 3 días de gracia. Ahora el interno puede dar una prueba
-- de N días que al terminar baja el catálogo a Gratis sin gracia, y el panel del
-- comerciante muestra "tu prueba terminó, elegí un plan".
--
-- Columnas en tenants:
--   manual_trial_ends_at  -> fin de la prueba manual EN CURSO (null si no hay).
--   manual_trial_ended_at -> cuándo terminó la última prueba manual (para el
--                            aviso "tu prueba terminó" mientras siga en Gratis).
-- tenant_subscriptions.is_trial marca la fila de historial de la prueba ($0).

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS manual_trial_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS manual_trial_ended_at timestamptz;

ALTER TABLE public.tenant_subscriptions
  ADD COLUMN IF NOT EXISTS is_trial boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- Bookkeeping automático: cualquier otro cambio de plan (pago manual, compra por
-- Stripe, quitar plan) cancela la marca de prueba, sin tener que tocar cada RPC
-- ni el stripe-webhook.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._manual_trial_bookkeeping()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  -- La prueba sigue en curso solo mientras el vencimiento del plan sea el de
  -- la prueba. Si alguien asignó/compró otro plan (cambia plan_expires_at) o lo
  -- bajó a gratis, deja de ser una prueba.
  IF NEW.manual_trial_ends_at IS NOT NULL
     AND (NEW.plan_id = 'gratis' OR NEW.plan_expires_at IS DISTINCT FROM NEW.manual_trial_ends_at) THEN
    NEW.manual_trial_ends_at := NULL;
  END IF;

  -- Si vuelve a tener un plan pago, ya no corresponde el aviso de "terminó".
  IF NEW.plan_id <> 'gratis' AND NEW.manual_trial_ended_at IS NOT NULL THEN
    NEW.manual_trial_ended_at := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_manual_trial_bookkeeping ON public.tenants;
CREATE TRIGGER trg_manual_trial_bookkeeping
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW
  WHEN (NEW.manual_trial_ends_at IS NOT NULL OR NEW.manual_trial_ended_at IS NOT NULL)
  EXECUTE FUNCTION public._manual_trial_bookkeeping();

-- ---------------------------------------------------------------------------
-- RPC interna: dar una prueba gratis de p_days días de un plan pago.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_tenant_trial_admin(
  p_tenant_id bigint,
  p_tier text,
  p_days integer,
  p_notes text DEFAULT NULL
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_now timestamptz := now();
  v_expires timestamptz;
  v_history_id bigint;
BEGIN
  PERFORM public._assert_internal_admin();

  IF p_tier NOT IN ('basico', 'avanzado', 'pro', 'enterprise') THEN
    RAISE EXCEPTION 'invalid tier: %', p_tier;
  END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 365 THEN
    RAISE EXCEPTION 'invalid trial days: % (must be 1-365)', p_days;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenants WHERE id = p_tenant_id) THEN
    RAISE EXCEPTION 'tenant not found: %', p_tenant_id;
  END IF;

  v_expires := v_now + make_interval(days => p_days);

  UPDATE public.tenants
  SET plan_id               = p_tier,
      plan_started_at       = v_now,
      plan_expires_at       = v_expires,
      plan_expired          = false,
      manual_trial_ends_at  = v_expires,
      manual_trial_ended_at = NULL,
      -- Una prueba por catálogo: el checkout deja de ofrecer el trial de Stripe.
      trial_used_at         = COALESCE(trial_used_at, v_now),
      updated_at            = v_now
  WHERE id = p_tenant_id;

  UPDATE public.tenant_subscriptions
  SET status = 'expired', updated_at = v_now
  WHERE tenant_id = p_tenant_id AND status = 'active';

  INSERT INTO public.tenant_subscriptions
    (tenant_id, tier, cycle, amount_usd, payment_method, notes, status,
     started_at, expires_at, created_by, is_trial)
  VALUES
    (p_tenant_id, p_tier, 'monthly', 0, 'free_trial',
     COALESCE(p_notes, format('Free trial de %s días', p_days)), 'active',
     v_now, v_expires, auth.uid(), true)
  RETURNING id INTO v_history_id;

  RETURN v_history_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.assign_tenant_trial_admin(bigint, text, integer, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.assign_tenant_trial_admin(bigint, text, integer, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Job: baja a Gratis las pruebas manuales vencidas (sin días de gracia).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_manual_trials()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_count integer;
  v_ids bigint[];
BEGIN
  WITH expired AS (
    UPDATE public.tenants t
    SET previous_plan_id      = t.plan_id,
        plan_id               = 'gratis',
        plan_started_at       = now(),
        plan_expires_at       = NULL,
        plan_expired          = false,
        manual_trial_ends_at  = NULL,
        manual_trial_ended_at = now(),
        updated_at            = now()
    WHERE t.manual_trial_ends_at IS NOT NULL
      AND t.manual_trial_ends_at <= now()
      AND t.plan_id <> 'gratis'
    RETURNING t.id
  )
  SELECT array_agg(id), count(*) INTO v_ids, v_count FROM expired;

  IF v_count > 0 THEN
    UPDATE public.tenant_subscriptions
    SET status = 'expired', updated_at = now()
    WHERE tenant_id = ANY (v_ids) AND status = 'active' AND is_trial;
  END IF;

  RETURN COALESCE(v_count, 0);
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_manual_trials() FROM public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Vista interna "Free trials": ahora incluye las pruebas manuales (source).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.list_trialing_tenants_admin(text, integer, integer);
CREATE FUNCTION public.list_trialing_tenants_admin(
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 1000,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(tenant_id bigint, tenant_name text, tenant_slug text, tenant_logo text,
              owner_name text, owner_email text, tier text, started_at timestamptz,
              expires_at timestamptz, days_until_expiry integer, country_code text,
              source text, total_count bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_like text := '%' || v_term || '%';
begin
  perform public._assert_internal_admin();

  return query
  with base as (
    select
      t.id                 as tenant_id,
      t.name               as tenant_name,
      t.slug               as tenant_slug,
      tec.logo             as tenant_logo,
      owner_data.name      as owner_name,
      owner_data.email     as owner_email,
      t.plan_id            as tier,
      t.plan_started_at    as started_at,
      t.plan_expires_at    as expires_at,
      case when t.plan_expires_at is null then null
           else ceil(extract(epoch from (t.plan_expires_at - now())) / 86400)::int
      end                  as days_until_expiry,
      t.country_code       as country_code,
      case when t.manual_trial_ends_at is not null then 'manual' else 'stripe' end as source
    from public.tenants t
    left join public.tenant_ecommerce_config tec on tec.tenant_id = t.id
    left join lateral (
      select
        trim(concat_ws(' ', u.name, u.last_name)) as name,
        u.email
      from public.users_tenants ut
      join public.users u on u.id = ut.user_id
      where ut.tenant_id = t.id
      order by ut.is_default desc nulls last, (ut.role = 'owner') desc, ut.id asc
      limit 1
    ) owner_data on true
    where t.stripe_subscription_status = 'trialing'
       or (t.manual_trial_ends_at is not null and t.plan_id <> 'gratis')
  )
  select b.tenant_id, b.tenant_name, b.tenant_slug, b.tenant_logo, b.owner_name,
         b.owner_email, b.tier, b.started_at, b.expires_at, b.days_until_expiry,
         b.country_code, b.source, count(*) over() as total_count
  from base b
  where v_term is null
     or b.tenant_name ilike v_like
     or b.tenant_slug ilike v_like
     or b.owner_name ilike v_like
     or b.owner_email ilike v_like
  order by b.expires_at asc nulls last
  limit  greatest(coalesce(p_limit, 1000), 0)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

GRANT EXECUTE ON FUNCTION public.list_trialing_tenants_admin(text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Cron: cada hora (minuto 5). check_expired_plans corre 1 vez al día; para las
-- pruebas queremos que se corten el mismo día que vencen.
-- ---------------------------------------------------------------------------
SELECT cron.unschedule('expire-manual-trials')
WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'expire-manual-trials');
SELECT cron.schedule('expire-manual-trials', '5 * * * *', 'SELECT public.expire_manual_trials()');

-- ===========================================================================
-- Métricas: los free trials (manuales y de Stripe 'trialing') NO cuentan como
-- clientes que pagan ni suman MRR/ARR — todavía no pagaron (pedido de Nicolas,
-- 2026-12-01). Solo cambia el filtro de cada función.
-- ===========================================================================

CREATE OR REPLACE FUNCTION public.admin_manual_paying_rows()
 RETURNS TABLE(tenant_id bigint, plan_id text, amount_usd numeric, cycle text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    t.id as tenant_id,
    t.plan_id,
    (select ts.amount_usd from public.tenant_subscriptions ts
       where ts.tenant_id = t.id and ts.status = 'active'
       order by ts.started_at desc limit 1) as amount_usd,
    coalesce(
      (select ts.cycle from public.tenant_subscriptions ts
         where ts.tenant_id = t.id and ts.status = 'active'
         order by ts.started_at desc limit 1),
      'monthly') as cycle
  from public.tenants t
  where t.plan_id in ('basico','pro','avanzado','enterprise')
    and t.stripe_subscription_id is null
    and not t.is_demo
    and t.manual_trial_ends_at is null
    and (
      exists (select 1 from public.tenant_subscriptions ts
                where ts.tenant_id = t.id and ts.status = 'active'
                  and ts.expires_at is not null and ts.expires_at > now())
      or (coalesce(t.plan_expired, false) = false
          and (t.plan_expires_at is null or t.plan_expires_at >= now()))
    );
$function$;

CREATE OR REPLACE FUNCTION public.business_metrics_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_now timestamptz := now();
  v_month_start date := date_trunc('month', v_now)::date;
  v_prev_start date := (date_trunc('month', v_now) - interval '1 month')::date;
  v_from timestamptz := date_trunc('month', v_now) - interval '11 months';
  v_elapsed interval := v_now - date_trunc('month', v_now);
  v_prev_cutoff timestamptz := (date_trunc('month', v_now) - interval '1 month') + v_elapsed;
  v_prev_start_ts timestamptz := date_trunc('month', v_now) - interval '1 month';
  result jsonb;
begin
  perform _assert_internal_admin();

  with months as (
    select generate_series(date_trunc('month', v_now) - interval '11 months',
                           date_trunc('month', v_now), interval '1 month')::date as m
  ),
  signups as (
    select date_trunc('month', created_at)::date as m, count(*)::int c
    from tenants where created_at >= v_from and not is_demo group by 1
  ),
  active as (
    select date_trunc('month', o.created_at)::date as m, count(distinct o.tenant_id)::int c
    from orders o join tenants t on t.id = o.tenant_id
    where o.created_at >= v_from and not t.is_demo group by 1
  ),
  signups_prev_td as (
    select count(*)::int c from tenants
    where created_at >= v_prev_start_ts and created_at < v_prev_cutoff and not is_demo
  ),
  active_prev_td as (
    select count(distinct o.tenant_id)::int c from orders o join tenants t on t.id = o.tenant_id
    where o.created_at >= v_prev_start_ts and o.created_at < v_prev_cutoff and not t.is_demo
  ),
  paid as (
    select plan_id from tenants
    where plan_id is not null and plan_id <> 'gratis' and plan_id <> 'enterprise'
      and not is_demo
      and manual_trial_ends_at is null
      and (
        coalesce(stripe_subscription_status,'') in ('active','past_due')
        or (stripe_subscription_id is null and coalesce(plan_expired,false) = false)
      )
  )
  select jsonb_build_object(
    'monthStart', v_month_start,
    'signups', jsonb_build_object(
      'thisMonth', coalesce((select c from signups where m = v_month_start),0),
      'prevMonth', coalesce((select c from signups where m = v_prev_start),0),
      'prevMonthToDate', coalesce((select c from signups_prev_td),0),
      'series', coalesce((select jsonb_agg(jsonb_build_object('month', mo.m, 'count', coalesce(s.c,0)) order by mo.m)
                          from months mo left join signups s on s.m = mo.m), '[]'::jsonb)
    ),
    'activeMerchants', jsonb_build_object(
      'thisMonth', coalesce((select c from active where m = v_month_start),0),
      'prevMonth', coalesce((select c from active where m = v_prev_start),0),
      'prevMonthToDate', coalesce((select c from active_prev_td),0),
      'series', coalesce((select jsonb_agg(jsonb_build_object('month', mo.m, 'count', coalesce(a.c,0)) order by mo.m)
                          from months mo left join active a on a.m = mo.m), '[]'::jsonb)
    ),
    'planMix', coalesce((select jsonb_agg(jsonb_build_object('planId', plan_id, 'count', c) order by c desc)
                         from (select plan_id, count(*)::int c from paid group by plan_id) pm), '[]'::jsonb),
    'payingCount', (select count(*)::int from paid),
    'demoCount', (select count(*)::int from tenants where is_demo)
  ) into result;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_revenue_metrics_admin(p_months integer DEFAULT 12)
 RETURNS TABLE(month_start timestamp with time zone, cash_received numeric, mrr_normalized numeric, arr_projected numeric, active_subs integer, new_subs integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public._assert_internal_admin();

  return query
  with months as (
    select generate_series(
      date_trunc('month', now()) - ((p_months - 1) || ' months')::interval,
      date_trunc('month', now()),
      interval '1 month'
    )::timestamptz as month_start
  ),
  subs as (
    select
      ts.started_at,
      coalesce(ts.expires_at, 'infinity'::timestamptz) as expires_at,
      coalesce(ts.amount_usd, 0) as amount_usd,
      coalesce(ts.amount_usd, 0)
        / case ts.cycle
            when 'monthly' then 1
            when 'quarterly' then 3
            when 'annual' then 12
            else 1
          end as monthly_amount
    from public.tenant_subscriptions ts
    join public.tenants t on t.id = ts.tenant_id
    where not t.is_demo
      and not ts.is_trial
  )
  select
    m.month_start,
    coalesce((select sum(s.amount_usd) from subs s
      where date_trunc('month', s.started_at) = m.month_start), 0)::numeric,
    coalesce((select sum(s.monthly_amount) from subs s
      where s.started_at <= (m.month_start + interval '1 month' - interval '1 second')
        and s.expires_at >= m.month_start), 0)::numeric,
    (coalesce((select sum(s.monthly_amount) from subs s
      where s.started_at <= (m.month_start + interval '1 month' - interval '1 second')
        and s.expires_at >= m.month_start), 0) * 12)::numeric,
    (select count(*)::int from subs s
      where s.started_at <= (m.month_start + interval '1 month' - interval '1 second')
        and s.expires_at >= m.month_start),
    (select count(*)::int from subs s
      where date_trunc('month', s.started_at) = m.month_start)
  from months m
  order by m.month_start asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_paying_clients_admin(p_search text DEFAULT NULL::text, p_limit integer DEFAULT 1000, p_offset integer DEFAULT 0)
 RETURNS TABLE(tenant_id bigint, tenant_name text, tenant_slug text, tenant_logo text, owner_name text, owner_email text, owner_avatar_url text, tier text, cycle text, started_at timestamp with time zone, expires_at timestamp with time zone, days_until_expiry integer, country_code text, stripe_subscription_status text, total_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_like text := '%' || v_term || '%';
begin
  perform public._assert_internal_admin();
  return query
  with base as (
    select t.id as tenant_id, t.name as tenant_name, t.slug as tenant_slug,
      tec.logo as tenant_logo, owner_data.name as owner_name, owner_data.email as owner_email,
      owner_data.avatar_url as owner_avatar_url, t.plan_id as tier,
      (select ts.cycle from public.tenant_subscriptions ts
        where ts.tenant_id = t.id and ts.status = 'active'
        order by ts.started_at desc limit 1) as cycle,
      t.plan_started_at as started_at, t.plan_expires_at as expires_at,
      case when t.plan_expires_at is null then null
           else extract(day from (t.plan_expires_at - now()))::int end as days_until_expiry,
      t.country_code as country_code, t.stripe_subscription_status as stripe_subscription_status
    from public.tenants t
    left join public.tenant_ecommerce_config tec on tec.tenant_id = t.id
    left join lateral (
      select trim(concat_ws(' ', u.name, u.last_name)) as name, u.email,
        coalesce(au.raw_user_meta_data->>'avatar_url', au.raw_user_meta_data->>'picture') as avatar_url
      from public.users_tenants ut
      join public.users u on u.id = ut.user_id
      left join auth.users au on au.id = u.auth_user_id
      where ut.tenant_id = t.id
      order by ut.is_default desc nulls last, (ut.role = 'owner') desc, ut.id asc
      limit 1) owner_data on true
    where t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise')
      and not t.is_demo
      -- Los free trials (manual o Stripe) viven en la vista "Free trials".
      and t.manual_trial_ends_at is null
      and coalesce(t.stripe_subscription_status, '') <> 'trialing'
      and (exists (select 1 from public.tenant_subscriptions ts
             where ts.tenant_id = t.id and ts.status = 'active'
               and ts.expires_at is not null and ts.expires_at > now())
           or (coalesce(t.stripe_subscription_status, '') <> 'canceled'
               and coalesce(t.plan_expired, false) = false
               and (t.plan_expires_at is null or t.plan_expires_at >= now()))))
  select b.tenant_id, b.tenant_name, b.tenant_slug, b.tenant_logo, b.owner_name,
         b.owner_email, b.owner_avatar_url, b.tier, b.cycle, b.started_at,
         b.expires_at, b.days_until_expiry, b.country_code, b.stripe_subscription_status,
         count(*) over() as total_count
  from base b
  where v_term is null or b.tenant_name ilike v_like or b.tenant_slug ilike v_like
     or b.owner_name ilike v_like or b.owner_email ilike v_like
  order by b.started_at desc nulls last
  limit greatest(coalesce(p_limit, 1000), 0) offset greatest(coalesce(p_offset, 0), 0);
end;
$function$;

CREATE OR REPLACE FUNCTION public.snapshot_mrr_monthly()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_month date := date_trunc('month', now())::date;
  v_count int;
begin
  insert into mrr_snapshots (month_start, tenant_id, plan_id, mrr_usd)
  select
    v_month, t.id, t.plan_id,
    (case when t.plan_id = 'enterprise' then 99.99
          else coalesce(p.price, 0) end)
    + coalesce(t.extra_catalogs, 0) * 4.99
  from tenants t
  left join plans p on p.id = t.plan_id
  where t.plan_id is not null and t.plan_id <> 'gratis'
    and not t.is_demo
    and t.manual_trial_ends_at is null
    and (
      coalesce(t.stripe_subscription_status,'') in ('active','past_due')
      or (t.stripe_subscription_id is null and coalesce(t.plan_expired,false) = false)
    )
  on conflict (month_start, tenant_id) do update
    set plan_id = excluded.plan_id,
        mrr_usd = excluded.mrr_usd,
        captured_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

-- El aviso "tu plan vence, renovalo" (email + WhatsApp) no aplica a una prueba
-- manual: al vencer baja a Gratis y el panel ya muestra el banner de la prueba.
CREATE OR REPLACE FUNCTION public.plan_expiry_candidates(p_days_before integer)
 RETURNS TABLE(tenant_id bigint, tenant_name text, slug text, custom_domain text, plan_id text, plan_expires_at timestamp with time zone, stripe_subscription_status text, logo text, theme_color text, owner_user_id bigint, owner_email text, owner_name text, notify_plan_expiry boolean)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    t.id              AS tenant_id,
    t.name            AS tenant_name,
    t.slug,
    t.custom_domain,
    t.plan_id,
    t.plan_expires_at,
    t.stripe_subscription_status,
    ec.logo,
    COALESCE(ec.theme_color, '#10b981') AS theme_color,
    u.id              AS owner_user_id,
    u.email           AS owner_email,
    u.name            AS owner_name,
    u.notify_plan_expiry
  FROM public.tenants t
  JOIN public.users_tenants ut ON ut.tenant_id = t.id AND ut.role = 'owner'
  JOIN public.users u ON u.id = ut.user_id
  LEFT JOIN public.tenant_ecommerce_config ec ON ec.tenant_id = t.id
  WHERE t.plan_id IS DISTINCT FROM 'gratis'
    AND t.plan_expires_at IS NOT NULL
    AND t.manual_trial_ends_at IS NULL
    AND DATE(t.plan_expires_at AT TIME ZONE 'UTC') - DATE(now() AT TIME ZONE 'UTC') = p_days_before
$function$;
