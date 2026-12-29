-- ═══════════════════════════════════════════════════════════════════════════
-- Panel interno: MRR sin catálogos duplicados + adicionales en "Editar plan".
--
-- 1. Un plan puede cubrir varios catálogos del mismo dueño (Avanzado incluye 2).
--    El MRR contaba el plan una vez por catálogo: si el segundo no tenía pago
--    registrado usaba el precio de lista, y si se asignó el plan a los dos a mano
--    sumaba el pago dos veces. `_shared_plan_tenants()` dice qué catálogos están
--    cubiertos por el plan de otro y todas las métricas los excluyen.
-- 2. Adicionales por tienda: catálogos, miembros, reportes y créditos de IA, desde
--    un solo RPC atómico (`admin_save_tenant_plan`).
-- ═══════════════════════════════════════════════════════════════════════════

-- En `tenant_limits` y no en `tenants`: la policy tenants_update deja a los
-- miembros editar cualquier columna de su tienda; esta tabla solo se lee.
alter table public.tenant_limits
  add column if not exists extra_reports integer not null default 0,
  add column if not exists extras_mrr_usd numeric(10,2) not null default 0;

alter table public.tenant_limits drop constraint if exists tenant_limits_extra_reports_check;
alter table public.tenant_limits
  add constraint tenant_limits_extra_reports_check check (extra_reports between 0 and 1000);
alter table public.tenant_limits drop constraint if exists tenant_limits_extras_mrr_check;
alter table public.tenant_limits
  add constraint tenant_limits_extras_mrr_check check (extras_mrr_usd >= 0);

comment on column public.tenant_limits.extra_reports is
  'Reportes por mes adicionales a los del plan. Se escribe solo con admin_save_tenant_plan.';
comment on column public.tenant_limits.extras_mrr_usd is
  'USD por mes que paga por adicionales APARTE del monto del plan. Suma al MRR. Vuelve a 0 al registrar un pago de plan, porque ese monto ya los incluye.';

-- ---------------------------------------------------------------------------
-- Catálogos cubiertos por el plan de otro catálogo del mismo dueño.
--   · internal_mrr_usd manda siempre: 0 = cubierto, > 0 = paga aparte.
--   · Con Stripe o tienda de apps propia = paga aparte.
--   · Sin pago propio registrado, y otro catálogo del dueño con el mismo plan = cubierto.
--   · Con pago registrado = cubierto solo dentro del cupo del plan
--     (plans.max_catalogs); del cupo en adelante cuenta su propio monto.
-- ---------------------------------------------------------------------------
create or replace function public._shared_plan_tenants()
returns table(tenant_id bigint, payer_id bigint)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with base as (
    select t.id, t.plan_id, t.internal_mrr_usd,
      case
        when coalesce(t.stripe_subscription_id, '') <> ''
             and coalesce(t.stripe_subscription_status, '') in ('active', 'past_due', 'trialing') then 4
        when t.iap_store in ('app_store', 'play_store') then 4
        when t.internal_mrr_usd > 0 then 3
        when exists (select 1 from tenant_subscriptions ts
                      where ts.tenant_id = t.id and ts.status = 'active'
                        and not ts.is_trial and ts.amount_usd > 0) then 2
        when t.is_demo or t.manual_trial_ends_at is not null then 1
        else 0
      end as strength
    from tenants t
    where t.plan_id in ('basico', 'pro', 'avanzado', 'enterprise')
      and (
        coalesce(t.stripe_subscription_status, '') in ('active', 'past_due', 'trialing')
        or (coalesce(t.plan_expired, false) = false
            and (t.plan_expires_at is null or t.plan_expires_at >= now()))
      )
  ),
  siblings as (
    select distinct b.id, p.id as payer_id, p.strength as payer_strength
    from base b
    join users_tenants u1 on u1.tenant_id = b.id and u1.role = 'owner'
    join users_tenants u2 on u2.user_id = u1.user_id and u2.role = 'owner'
    join base p on p.id = u2.tenant_id and p.id <> b.id and p.plan_id = b.plan_id
    where b.internal_mrr_usd is null
      and b.strength < 4
      -- Orden estable: paga el de pago más firme y, a igualdad, el más antiguo.
      and (p.strength > b.strength or (p.strength = b.strength and p.id < b.id))
  ),
  ranked as (
    select s.id,
           (array_agg(s.payer_id order by s.payer_strength desc, s.payer_id))[1] as payer_id,
           count(*) as ahead
    from siblings s group by s.id
  )
  select r.id, r.payer_id
  from ranked r
  join base b on b.id = r.id
  join plans pl on pl.id = b.plan_id
  where b.strength < 2 or r.ahead < pl.max_catalogs
  union all
  select t.id, null::bigint from tenants t where t.internal_mrr_usd = 0;
$function$;

revoke all on function public._shared_plan_tenants() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- MRR manual (lo lee la edge admin-revenue-metrics)
-- ---------------------------------------------------------------------------
create or replace function public.admin_manual_paying_rows()
returns table(tenant_id bigint, plan_id text, amount_usd numeric, cycle text)
language sql
security definer
set search_path to 'public'
as $function$
  select
    t.id as tenant_id,
    t.plan_id,
    coalesce(
      t.internal_mrr_usd,
      (select ts.amount_usd from public.tenant_subscriptions ts
         where ts.tenant_id = t.id and ts.status = 'active'
         order by ts.started_at desc limit 1)) as amount_usd,
    case when t.internal_mrr_usd is not null then 'monthly'
    else coalesce(
      (select ts.cycle from public.tenant_subscriptions ts
         where ts.tenant_id = t.id and ts.status = 'active'
         order by ts.started_at desc limit 1),
      'monthly') end as cycle
  from public.tenants t
  where t.plan_id in ('basico','pro','avanzado','enterprise')
    and t.stripe_subscription_id is null
    and not t.is_demo
    and t.manual_trial_ends_at is null
    and t.id not in (select s.tenant_id from public._shared_plan_tenants() s)
    and (
      exists (select 1 from public.tenant_subscriptions ts
                where ts.tenant_id = t.id and ts.status = 'active'
                  and ts.expires_at is not null and ts.expires_at > now())
      or (coalesce(t.plan_expired, false) = false
          and (t.plan_expires_at is null or t.plan_expires_at >= now()))
    );
$function$;

-- Lo que se paga por mes en adicionales aparte del plan (con o sin Stripe).
create or replace function public.admin_extras_mrr_rows()
returns table(tenant_id bigint, extras_mrr_usd numeric)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select t.id, tl.extras_mrr_usd
  from public.tenant_limits tl
  join public.tenants t on t.id = tl.tenant_id
  where tl.extras_mrr_usd > 0
    and t.plan_id in ('basico','pro','avanzado','enterprise')
    and not t.is_demo
    and t.manual_trial_ends_at is null
    and (coalesce(t.stripe_subscription_status, '') in ('active', 'past_due')
         or (coalesce(t.plan_expired, false) = false
             and (t.plan_expires_at is null or t.plan_expires_at >= now())));
$function$;

revoke all on function public.admin_extras_mrr_rows() from public, anon, authenticated;
grant execute on function public.admin_extras_mrr_rows() to service_role;

create or replace function public.admin_manual_month_totals()
returns table(collected_usd numeric, new_count integer)
language sql
security definer
set search_path to 'public'
as $function$
  select
    coalesce(sum(ts.amount_usd), 0)::numeric as collected_usd,
    count(*)::int as new_count
  from public.tenant_subscriptions ts
  join public.tenants t on t.id = ts.tenant_id
  where t.stripe_subscription_id is null
    and not t.is_demo
    and t.id not in (select s.tenant_id from public._shared_plan_tenants() s)
    and date_trunc('month', ts.started_at) = date_trunc('month', now());
$function$;

-- Mix de planes y cantidad de clientes que pagan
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
      and id not in (select s.tenant_id from public._shared_plan_tenants() s)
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

-- Foto mensual del MRR
create or replace function public.snapshot_mrr_monthly()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_month date := date_trunc('month', now())::date;
  v_count int;
begin
  insert into mrr_snapshots (month_start, tenant_id, plan_id, mrr_usd)
  select
    v_month, t.id, t.plan_id,
    case
      when t.internal_mrr_usd is not null then t.internal_mrr_usd
      else
        coalesce(
          case when t.stripe_subscription_id is null then
            (select nullif(ts.amount_usd, 0)
                    / case ts.cycle when 'quarterly' then 3 when 'annual' then 12 else 1 end
               from tenant_subscriptions ts
              where ts.tenant_id = t.id and ts.status = 'active'
              order by ts.started_at desc limit 1)
          end,
          case when t.plan_id = 'enterprise' then 99.99 else coalesce(p.price, 0) end
          + coalesce(t.extra_catalogs, 0) * 4.99)
    end
    + coalesce((select tl.extras_mrr_usd from tenant_limits tl where tl.tenant_id = t.id), 0)
  from tenants t
  left join plans p on p.id = t.plan_id
  where t.plan_id is not null and t.plan_id <> 'gratis'
    and not t.is_demo
    and t.manual_trial_ends_at is null
    and t.id not in (select s.tenant_id from public._shared_plan_tenants() s)
    and (
      coalesce(t.stripe_subscription_status,'') in ('active','past_due')
      or (t.stripe_subscription_id is null and coalesce(t.plan_expired,false) = false)
    )
  on conflict (month_start, tenant_id) do update
    set plan_id = excluded.plan_id,
        mrr_usd = excluded.mrr_usd,
        captured_at = now();
  get diagnostics v_count = row_count;

  -- Un catálogo cubierto por el plan de otro sale de la foto del mes.
  delete from mrr_snapshots s
   where s.month_start = v_month
     and s.tenant_id in (select x.tenant_id from public._shared_plan_tenants() x);
  return v_count;
end;
$function$;

-- Gráfico de MRR / ARR por mes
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
      and t.id not in (select s.tenant_id from public._shared_plan_tenants() s)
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

-- Movimiento de MRR
create or replace function public.mrr_movement_admin()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_months date[];
  v_skip bigint[];
  v_cur date;
  v_prev date;
  v_start numeric;
  v_new numeric;
  v_churned numeric;
  v_expansion numeric;
  v_contraction numeric;
  v_end numeric;
begin
  perform _assert_internal_admin();

  -- Demo + cubiertos por el plan de otro. Se filtran al leer, así las fotos viejas
  -- (que sí los contaban) no aparecen como churn.
  select coalesce(array_agg(x.id), '{}') into v_skip from (
    select t.id from tenants t where t.is_demo
    union select s.tenant_id from public._shared_plan_tenants() s) x;

  select array_agg(m order by m desc) into v_months
  from (select distinct month_start m from mrr_snapshots
        where tenant_id not in (select unnest(v_skip))) s;

  if v_months is null or array_length(v_months, 1) < 2 then
    return jsonb_build_object('ready', false,
      'snapshots', coalesce(array_length(v_months, 1), 0));
  end if;

  v_cur := v_months[1];
  v_prev := v_months[2];

  select
    coalesce(sum(p.mrr_usd), 0),
    coalesce(sum(case when c.tenant_id is null then p.mrr_usd else 0 end), 0)
  into v_start, v_churned
  from mrr_snapshots p
  left join mrr_snapshots c on c.tenant_id = p.tenant_id and c.month_start = v_cur
  where p.month_start = v_prev
    and p.tenant_id not in (select unnest(v_skip));

  select coalesce(sum(c.mrr_usd), 0)
  into v_new
  from mrr_snapshots c
  left join mrr_snapshots p on p.tenant_id = c.tenant_id and p.month_start = v_prev
  where c.month_start = v_cur and p.tenant_id is null
    and c.tenant_id not in (select unnest(v_skip));

  select
    coalesce(sum(case when c.mrr_usd > p.mrr_usd then c.mrr_usd - p.mrr_usd else 0 end), 0),
    coalesce(sum(case when c.mrr_usd < p.mrr_usd then p.mrr_usd - c.mrr_usd else 0 end), 0)
  into v_expansion, v_contraction
  from mrr_snapshots c
  join mrr_snapshots p on p.tenant_id = c.tenant_id and p.month_start = v_prev
  where c.month_start = v_cur
    and c.tenant_id not in (select unnest(v_skip));

  select coalesce(sum(mrr_usd), 0) into v_end from mrr_snapshots
  where month_start = v_cur and tenant_id not in (select unnest(v_skip));

  return jsonb_build_object(
    'ready', true,
    'curMonth', v_cur,
    'prevMonth', v_prev,
    'startMrr', round(v_start, 2),
    'newMrr', round(v_new, 2),
    'expansionMrr', round(v_expansion, 2),
    'contractionMrr', round(v_contraction, 2),
    'churnedMrr', round(v_churned, 2),
    'endMrr', round(v_end, 2),
    'nrrPct', case when v_start > 0
      then round(((v_start + v_expansion - v_contraction - v_churned) / v_start) * 100, 1)
      else 0 end
  );
end;
$function$;

-- Churn por catálogo
create or replace function public.churn_summary_admin()
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_cur date := date_trunc('month', now())::date;
  v_prev date := (date_trunc('month', now()) - interval '1 month')::date;
  result jsonb;
begin
  perform public._assert_internal_admin();

  with snap as (
    select s.* from mrr_snapshots s join tenants t on t.id = s.tenant_id where not t.is_demo
      and s.tenant_id not in (select x.tenant_id from public._shared_plan_tenants() x)
  ),
  live as (
    select t.id from tenants t
    where not t.is_demo
      and t.plan_id in ('basico','pro','avanzado','enterprise')
      and (coalesce(t.stripe_subscription_status,'') in ('active','trialing','past_due')
           or (t.stripe_subscription_id is null
               and coalesce(t.plan_expired,false) = false
               and (t.plan_expires_at is null or t.plan_expires_at >= now())))
  ),
  cur as (select * from snap where month_start = v_cur),
  prev as (select * from snap where month_start = v_prev),
  cur_churn as (
    select c.tenant_id, c.plan_id, c.mrr_usd, t.name, t.slug
    from cur c join tenants t on t.id = c.tenant_id
    where c.tenant_id not in (select id from live)
  ),
  prev_churn as (
    select p.tenant_id, p.mrr_usd from prev p
    where p.tenant_id not in (select tenant_id from cur)
  )
  select jsonb_build_object(
    'thisMonth', case when exists (select 1 from cur) then jsonb_build_object(
      'month', v_cur,
      'startCount', (select count(*) from cur),
      'startMrr', (select coalesce(round(sum(mrr_usd), 2), 0) from cur),
      'churnedCount', (select count(*) from cur_churn),
      'lostMrr', (select coalesce(round(sum(mrr_usd), 2), 0) from cur_churn),
      'churnRatePct', case when (select count(*) from cur) > 0
        then round(100.0 * (select count(*) from cur_churn) / (select count(*) from cur), 1) else 0 end,
      'churned', coalesce((select jsonb_agg(jsonb_build_object(
          'tenantId', tenant_id, 'name', name, 'slug', slug, 'planId', plan_id, 'mrrUsd', mrr_usd)
          order by mrr_usd desc, name) from cur_churn), '[]'::jsonb)
    ) else null end,
    'lastMonth', case when exists (select 1 from prev) and exists (select 1 from cur) then jsonb_build_object(
      'month', v_prev,
      'startCount', (select count(*) from prev),
      'churnedCount', (select count(*) from prev_churn),
      'lostMrr', (select coalesce(round(sum(mrr_usd), 2), 0) from prev_churn),
      'churnRatePct', case when (select count(*) from prev) > 0
        then round(100.0 * (select count(*) from prev_churn) / (select count(*) from prev), 1) else 0 end
    ) else null end
  ) into result;

  return result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Adicionales: estado para el diálogo "Editar plan"
-- ---------------------------------------------------------------------------
create or replace function public.admin_get_tenant_plan_extras(p_tenant_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_t      public.tenants%rowtype;
  v_lim    public.tenant_limits%rowtype;
  v_owner  bigint;
  v_payer  bigint;
  v_shared boolean;
begin
  perform public._assert_internal_admin();
  select * into v_t from tenants where id = p_tenant_id;
  if not found then raise exception 'tenant_not_found'; end if;
  select * into v_lim from tenant_limits where tenant_id = p_tenant_id;
  select min(user_id) into v_owner from users_tenants
   where tenant_id = p_tenant_id and role = 'owner';
  select s.payer_id into v_payer from public._shared_plan_tenants() s where s.tenant_id = p_tenant_id;
  v_shared := found;

  return jsonb_build_object(
    'extra_catalogs', coalesce(v_t.extra_catalogs, 0),
    -- Los cupos de catálogos son de la cuenta: suman los de todos sus catálogos.
    'account_extra_catalogs', coalesce((select sum(coalesce(t.extra_catalogs, 0))
        from users_tenants ut join tenants t on t.id = ut.tenant_id
       where ut.user_id = v_owner and ut.role = 'owner'), 0),
    'owned_catalogs', (select count(*) from users_tenants ut
       where ut.user_id = v_owner and ut.role = 'owner'),
    'stripe_managed', coalesce(v_t.stripe_subscription_id, '') <> ''
       and coalesce(v_t.stripe_subscription_status, '') in ('active', 'past_due', 'trialing'),
    'extra_team_members', coalesce(v_lim.extra_team_members, 0),
    'extra_reports', coalesce(v_lim.extra_reports, 0),
    'extras_mrr_usd', coalesce(v_lim.extras_mrr_usd, 0),
    'credits_balance', coalesce((select monthly_balance + purchased_balance
       from ai_credits where user_id = v_owner), 0),
    'internal_mrr_usd', v_t.internal_mrr_usd,
    'shares_plan', v_shared,
    'shares_plan_with', (select name from tenants where id = v_payer),
    'plan_limits', (select jsonb_object_agg(p.id, jsonb_build_object(
        'catalogs', p.max_catalogs, 'team_members', p.max_team_members)) from plans p)
  );
end;
$function$;

revoke all on function public.admin_get_tenant_plan_extras(bigint) from public, anon;
grant execute on function public.admin_get_tenant_plan_extras(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Guardar plan + adicionales en una sola transacción.
--   p_mode 'paid'   → registra el pago (assign_tenant_plan_admin) y los adicionales.
--                     El monto ya incluye los adicionales → extras_mrr_usd = 0.
--   p_mode 'extras' → solo adicionales: no toca plan, vencimiento ni historial.
-- Las cantidades son el total final, no un incremento. p_add_credits sí suma.
-- ---------------------------------------------------------------------------
create or replace function public.admin_save_tenant_plan(
  p_tenant_id bigint,
  p_mode text,
  p_extra_catalogs integer,
  p_extra_team_members integer,
  p_extra_reports integer,
  p_add_credits integer default 0,
  p_extras_mrr_usd numeric default 0,
  p_tier text default null,
  p_cycle text default null,
  p_amount_usd numeric default null,
  p_consume_credit_usd numeric default null
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_t     public.tenants%rowtype;
  v_owner bigint;
begin
  perform public._assert_internal_admin();

  if p_mode is null or p_mode not in ('paid', 'extras') then
    raise exception 'invalid mode: %', p_mode;
  end if;
  if p_extra_catalogs is null or p_extra_catalogs not between 0 and 100
     or p_extra_team_members is null or p_extra_team_members not between 0 and 100
     or p_extra_reports is null or p_extra_reports not between 0 and 1000
     or coalesce(p_add_credits, 0) not between 0 and 50000
     or coalesce(p_extras_mrr_usd, 0) < 0 then
    raise exception 'Cantidad de adicionales fuera de rango';
  end if;

  select * into v_t from tenants where id = p_tenant_id for update;
  if not found then raise exception 'tenant_not_found'; end if;
  if p_mode = 'extras' and v_t.plan_id = 'gratis' then
    raise exception 'El catálogo está en Gratis: asigna un plan antes de sumar adicionales';
  end if;

  if p_extra_catalogs <> coalesce(v_t.extra_catalogs, 0) then
    -- El webhook de Stripe reescribe extra_catalogs con lo que diga la suscripción.
    if coalesce(v_t.stripe_subscription_id, '') <> ''
       and coalesce(v_t.stripe_subscription_status, '') in ('active', 'past_due', 'trialing') then
      raise exception 'Este catálogo paga con Stripe: los catálogos adicionales se compran desde su panel';
    end if;
    update tenants set extra_catalogs = p_extra_catalogs, updated_at = now() where id = p_tenant_id;
  end if;

  if p_mode = 'paid' then
    perform public.assign_tenant_plan_admin(
      p_tenant_id => p_tenant_id, p_tier => p_tier, p_cycle => p_cycle,
      p_amount_usd => p_amount_usd, p_consume_credit_usd => p_consume_credit_usd);
  end if;

  if not exists (select 1 from tenant_limits where tenant_id = p_tenant_id) then
    perform public.sync_tenant_limits(p_tenant_id);
  end if;
  update tenant_limits set
    extra_team_members = p_extra_team_members,
    extra_reports      = p_extra_reports,
    extras_mrr_usd     = case when p_mode = 'paid' then 0 else round(coalesce(p_extras_mrr_usd, 0), 2) end,
    updated_at         = now()
  where tenant_id = p_tenant_id;

  if coalesce(p_add_credits, 0) > 0 then
    -- Los créditos son del dueño, no del catálogo, y no vencen.
    select min(user_id) into v_owner from users_tenants
     where tenant_id = p_tenant_id and role = 'owner';
    if v_owner is null then raise exception 'El catálogo no tiene dueño'; end if;
    perform public.add_purchased_credits(v_owner, p_add_credits);
    insert into ai_credit_purchases (stripe_session_id, user_id, credits)
    values ('manual:' || gen_random_uuid(), v_owner, p_add_credits);
  end if;
end;
$function$;

revoke all on function public.admin_save_tenant_plan(bigint, text, integer, integer, integer, integer, numeric, text, text, numeric, numeric) from public, anon;
grant execute on function public.admin_save_tenant_plan(bigint, text, integer, integer, integer, integer, numeric, text, text, numeric, numeric) to authenticated;
