-- Precio real mensual por catálogo para las métricas del panel interno.
--
-- Por qué: el MRR de los pagos manuales salía del último monto registrado en
-- tenant_subscriptions o, si no había, del precio de lista. Eso contaba mal a
-- los clientes antiguos con precio viejo (Básico $9.99, Avanzado $20/$29.99) y
-- contaba como clientes separados a los catálogos adicionales que heredan el
-- plan de otro catálogo del mismo dueño (un solo pago contado dos veces).
--
-- tenants.internal_mrr_usd = lo que de verdad paga ese catálogo por mes (USD).
--   NULL  → se calcula como antes (ledger manual / precio de lista).
--   0     → catálogo que comparte el plan de otro: no suma ni cuenta como pago.
--   > 0   → monto mensual real (manda sobre ledger y lista).
-- Solo lo ve y lo cambia el admin interno (no es el badge "precio de cliente",
-- que sigue siendo locked_plan_price).

alter table public.tenants
  add column if not exists internal_mrr_usd numeric(10,2),
  add column if not exists internal_mrr_note text;

alter table public.tenants drop constraint if exists tenants_internal_mrr_usd_check;
alter table public.tenants
  add constraint tenants_internal_mrr_usd_check check (internal_mrr_usd is null or internal_mrr_usd >= 0);

comment on column public.tenants.internal_mrr_usd is
  'Precio real mensual (USD) para métricas internas. NULL = ledger/lista; 0 = comparte el plan de otro catálogo (no cuenta); >0 = monto real.';
comment on column public.tenants.internal_mrr_note is
  'Por qué se fijó internal_mrr_usd (evidencia: chat, fecha, etc.).';

-- El dueño no puede tocar estas columnas (tenants tiene UPDATE abierto por RLS).
create or replace function public._guard_tenant_internal_mrr()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_is_admin boolean;
begin
  if auth.uid() is null then
    return new;
  end if;
  select exists (
    select 1 from auth.users au
    where au.id = auth.uid() and au.email = 'nicaso3006@gmail.com'
  ) into v_is_admin;
  if v_is_admin then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.internal_mrr_usd := null;
    new.internal_mrr_note := null;
  else
    new.internal_mrr_usd := old.internal_mrr_usd;
    new.internal_mrr_note := old.internal_mrr_note;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_tenant_internal_mrr on public.tenants;
create trigger guard_tenant_internal_mrr
  before insert or update of internal_mrr_usd, internal_mrr_note on public.tenants
  for each row execute function public._guard_tenant_internal_mrr();

-- Editar desde el detalle del catálogo (panel interno).
create or replace function public.set_tenant_internal_mrr_admin(
  p_tenant_id bigint, p_amount numeric, p_note text default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  perform public._assert_internal_admin();
  if p_amount is not null and p_amount < 0 then
    raise exception 'invalid_amount';
  end if;
  update public.tenants
     set internal_mrr_usd = round(p_amount, 2),
         internal_mrr_note = case when p_amount is null then null
                                  else nullif(trim(coalesce(p_note, '')), '') end
   where id = p_tenant_id;
  if not found then
    raise exception 'tenant_not_found';
  end if;
end;
$$;
revoke all on function public.set_tenant_internal_mrr_admin(bigint, numeric, text) from anon;

-- Filas manuales del MRR (las consume la edge admin-revenue-metrics). Mismo
-- shape: el precio real sale como monto mensual y los catálogos en 0 no salen.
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
    and coalesce(t.internal_mrr_usd, 1) > 0
    and (
      exists (select 1 from public.tenant_subscriptions ts
                where ts.tenant_id = t.id and ts.status = 'active'
                  and ts.expires_at is not null and ts.expires_at > now())
      or (coalesce(t.plan_expired, false) = false
          and (t.plan_expires_at is null or t.plan_expires_at >= now()))
    );
$function$;

-- Foto mensual del MRR (churn / movimientos): precio real si existe; si no,
-- el ledger manual (sin Stripe) y por último el precio de lista. Los catálogos
-- en 0 no cuentan como pagos.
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
  from tenants t
  left join plans p on p.id = t.plan_id
  where t.plan_id is not null and t.plan_id <> 'gratis'
    and not t.is_demo
    and t.manual_trial_ends_at is null
    and coalesce(t.internal_mrr_usd, 1) > 0
    and (
      coalesce(t.stripe_subscription_status,'') in ('active','past_due')
      or (t.stripe_subscription_id is null and coalesce(t.plan_expired,false) = false)
    )
  on conflict (month_start, tenant_id) do update
    set plan_id = excluded.plan_id,
        mrr_usd = excluded.mrr_usd,
        captured_at = now();
  get diagnostics v_count = row_count;

  -- Un catálogo que pasó a 0 (comparte plan) sale de la foto del mes.
  delete from mrr_snapshots s
   using tenants t
   where s.month_start = v_month and t.id = s.tenant_id and t.internal_mrr_usd = 0;
  return v_count;
end;
$function$;

-- Cantidad de catálogos que pagan / mix de planes: los que comparten plan (0)
-- no cuentan como un pago aparte.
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
      and coalesce(internal_mrr_usd, 1) > 0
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
