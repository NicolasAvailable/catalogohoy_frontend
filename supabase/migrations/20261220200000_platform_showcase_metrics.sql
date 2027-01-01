-- Panel "Resumen" del interno (vista bonita para capturas/LinkedIn).
--
-- Junta en un solo RPC las cifras de toda la plataforma: ventas de todos los
-- catálogos llevadas a USD, pedidos, tiendas vendiendo, países, suscriptores
-- activos por plan/canal y la serie diaria/semanal para el gráfico.
--
-- Moneda: orders.total_usd guarda el monto EN LA MONEDA DEL CATÁLOGO
-- (ver 20260826_platform_orders_currency.sql). Para sumar entre monedas se usa
-- `fx_reference_rates` (unidades por 1 USD, aproximadas, editables). Excepción:
-- catálogos VES guardan total_usd en USD de verdad (total_bs = total_usd × BCV),
-- así que se toman tal cual. Monedas sin tasa quedan fuera del total USD
-- (se cuentan en `unconvertedOrders`).
--
-- "Ventas" = SOLO órdenes completed (cobradas). Las ventas a crédito (status
-- 'credit') van aparte en creditUsd/creditOrders.
-- "Pedidos recibidos" = todo lo no cancelado, salvo pendientes > 5.000 USD
-- equivalentes (en prod hay pendientes de prueba de 40k–440k que deforman todo).
-- Excluye catálogos demo (regla: toda métrica nueva filtra `not is_demo`).

CREATE TABLE IF NOT EXISTS public.fx_reference_rates (
  currency      text PRIMARY KEY,
  units_per_usd numeric NOT NULL CHECK (units_per_usd > 0),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.fx_reference_rates ENABLE ROW LEVEL SECURITY;
-- Sin policies: solo la leen RPCs SECURITY DEFINER.

-- Tasas de referencia aproximadas a dic-2026. Actualizar con un UPDATE cuando haga falta.
INSERT INTO public.fx_reference_rates (currency, units_per_usd) VALUES
  ('USD', 1), ('BSD', 1), ('PAB', 1),
  ('EUR', 0.86),
  ('ARS', 1450),
  ('BOB', 6.96),
  ('BRL', 5.40),
  ('CLP', 930),
  ('COP', 3750),
  ('CRC', 500),
  ('DOP', 63),
  ('GTQ', 7.66),
  ('GYD', 209),
  ('HNL', 26.3),
  ('HTG', 131),
  ('MXN', 18.3),
  ('NIO', 36.7),
  ('PEN', 3.40),
  ('PYG', 7100),
  ('UYU', 39.5)
ON CONFLICT (currency) DO NOTHING;

CREATE OR REPLACE FUNCTION public.platform_showcase_metrics_admin(p_days integer DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $fn$
DECLARE
  v_launch  date;
  v_from    date;
  v_to      date := (now() AT TIME ZONE 'UTC')::date;
  v_bucket  text;
  v_result  jsonb;
BEGIN
  PERFORM public._assert_internal_admin();

  SELECT min(o.created_at)::date INTO v_launch
  FROM orders o JOIN tenants t ON t.id = o.tenant_id AND NOT t.is_demo;
  v_launch := COALESCE(v_launch, v_to);

  v_from := CASE WHEN p_days IS NULL THEN v_launch
                 ELSE GREATEST(v_launch, v_to - (GREATEST(1, p_days) - 1)) END;
  v_bucket := CASE WHEN v_to - v_from > 62 THEN 'week' ELSE 'day' END;

  WITH base AS (
    SELECT o.id, o.tenant_id, o.status, o.created_at,
           (o.created_at AT TIME ZONE 'UTC')::date AS d,
           COALESCE(tcc.display_currency, tec.currency, 'USD') AS currency,
           o.total_usd AS amount,
           COALESCE(NULLIF(t.country_code, ''), NULLIF(t.country, '')) AS country
    FROM orders o
    JOIN tenants t ON t.id = o.tenant_id AND NOT t.is_demo
    LEFT JOIN tenant_currency_config tcc ON tcc.tenant_id = o.tenant_id
    LEFT JOIN tenant_ecommerce_config tec ON tec.tenant_id = o.tenant_id
    WHERE o.status IN ('completed', 'credit', 'pending', 'cancelled')
  ),
  conv AS (
    SELECT b.*,
           CASE WHEN b.currency = 'VES' THEN b.amount
                ELSE b.amount / fx.units_per_usd END AS usd,
           b.status = 'completed' AS is_sale
    FROM base b
    LEFT JOIN fx_reference_rates fx ON fx.currency = b.currency
  ),
  ranged AS (
    SELECT c.*,
           (c.status <> 'cancelled'
             AND NOT (c.status = 'pending' AND COALESCE(c.usd, 0) > 5000)) AS is_received
    FROM conv c
    WHERE c.d BETWEEN v_from AND v_to
  ),
  buckets AS (
    SELECT gs::date AS b
    FROM generate_series(
      date_trunc(v_bucket, v_from::timestamp),
      date_trunc(v_bucket, v_to::timestamp),
      ('1 ' || v_bucket)::interval
    ) gs
  ),
  series AS (
    SELECT bk.b,
           COALESCE(sum(r.usd) FILTER (WHERE r.is_sale), 0)     AS sales_usd,
           COALESCE(sum(r.usd) FILTER (WHERE r.is_received), 0) AS received_usd,
           count(r.id) FILTER (WHERE r.is_sale)                 AS sales,
           count(r.id) FILTER (WHERE r.is_received)             AS received
    FROM buckets bk
    LEFT JOIN ranged r ON date_trunc(v_bucket, r.d::timestamp)::date = bk.b
    GROUP BY bk.b
  ),
  subs AS (
    SELECT t.plan_id,
           CASE WHEN t.iap_subscription_status = 'active' THEN
                  CASE WHEN t.iap_store ILIKE '%play%' THEN 'play_store' ELSE 'app_store' END
                WHEN t.stripe_subscription_status IN ('active', 'past_due') THEN 'stripe'
                ELSE 'manual' END AS channel
    FROM tenants t
    WHERE NOT t.is_demo
      AND t.plan_id <> 'gratis'
      AND NOT COALESCE(t.plan_expired, false)
      AND t.manual_trial_ends_at IS NULL
      AND COALESCE(t.stripe_subscription_status, '') <> 'trialing'
  )
  SELECT jsonb_build_object(
    'from',       v_from,
    'to',         v_to,
    'launchDate', v_launch,
    'bucket',     v_bucket,
    'salesUsd',          (SELECT COALESCE(round(sum(usd), 2), 0) FROM ranged WHERE is_sale),
    'salesOrders',       (SELECT count(*) FROM ranged WHERE is_sale),
    'receivedUsd',       (SELECT COALESCE(round(sum(usd), 2), 0) FROM ranged WHERE is_received),
    'receivedOrders',    (SELECT count(*) FROM ranged WHERE is_received),
    'creditUsd',         (SELECT COALESCE(round(sum(usd), 2), 0) FROM ranged WHERE status = 'credit'),
    'creditOrders',      (SELECT count(*) FROM ranged WHERE status = 'credit'),
    -- Crecimiento: ventas de los últimos 30 días vs los 30 anteriores (no depende del rango).
    'last30SalesUsd',    (SELECT COALESCE(round(sum(usd), 2), 0) FROM conv
                            WHERE is_sale AND d BETWEEN v_to - 29 AND v_to),
    'prev30SalesUsd',    (SELECT COALESCE(round(sum(usd), 2), 0) FROM conv
                            WHERE is_sale AND d BETWEEN v_to - 59 AND v_to - 30),
    'unconvertedOrders', (SELECT count(*) FROM ranged WHERE is_sale AND usd IS NULL),
    'avgTicketUsd',      (SELECT COALESCE(round(avg(usd), 2), 0) FROM ranged WHERE is_sale AND usd IS NOT NULL),
    'sellingStores',     (SELECT count(DISTINCT tenant_id) FROM ranged WHERE is_sale),
    'countries',         (SELECT count(DISTINCT country) FROM ranged WHERE is_sale AND country IS NOT NULL),
    'currencies',        (SELECT count(DISTINCT currency) FROM ranged WHERE is_sale),
    'totalStores',       (SELECT count(*) FROM tenants WHERE NOT is_demo),
    'newStores',         (SELECT count(*) FROM tenants WHERE NOT is_demo
                            AND (created_at AT TIME ZONE 'UTC')::date BETWEEN v_from AND v_to),
    'subscribers',       (SELECT count(*) FROM subs),
    'subscribersByPlan', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('plan', plan_id, 'count', n) ORDER BY n DESC), '[]'::jsonb)
      FROM (SELECT plan_id, count(*) n FROM subs GROUP BY 1) x
    ),
    'subscribersByChannel', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('channel', channel, 'count', n) ORDER BY n DESC), '[]'::jsonb)
      FROM (SELECT channel, count(*) n FROM subs GROUP BY 1) x
    ),
    'byCurrency', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'currency', currency, 'orders', n, 'stores', st,
        'total', round(tot, 2), 'totalUsd', round(tusd, 2)
      ) ORDER BY tusd DESC NULLS LAST), '[]'::jsonb)
      FROM (
        SELECT currency, count(*) n, count(DISTINCT tenant_id) st,
               sum(amount) tot, sum(usd) tusd
        FROM ranged WHERE is_sale GROUP BY 1
      ) x
    ),
    'byCountry', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'country', country, 'orders', n, 'stores', st, 'totalUsd', round(tusd, 2)
      ) ORDER BY tusd DESC NULLS LAST), '[]'::jsonb)
      FROM (
        SELECT COALESCE(country, '—') AS country, count(*) n,
               count(DISTINCT tenant_id) st, sum(usd) tusd
        FROM ranged WHERE is_sale GROUP BY 1
      ) x
    ),
    'series', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'date', b, 'salesUsd', round(sales_usd, 2), 'receivedUsd', round(received_usd, 2),
        'sales', sales, 'received', received
      ) ORDER BY b), '[]'::jsonb)
      FROM series
    ),
    'lastDay', (
      SELECT jsonb_build_object(
        'date', v_to - 1,
        'salesUsd', COALESCE(round(sum(usd) FILTER (WHERE is_sale), 2), 0),
        'sales', count(*) FILTER (WHERE is_sale),
        'received', count(*) FILTER (WHERE status <> 'cancelled'),
        'stores', count(DISTINCT tenant_id) FILTER (WHERE is_sale),
        'newStores', (SELECT count(*) FROM tenants WHERE NOT is_demo
                        AND (created_at AT TIME ZONE 'UTC')::date = v_to - 1)
      )
      FROM conv WHERE d = v_to - 1
    ),
    'fxUpdatedAt', (SELECT max(updated_at) FROM fx_reference_rates)
  ) INTO v_result;

  RETURN v_result;
END
$fn$;

REVOKE ALL ON FUNCTION public.platform_showcase_metrics_admin(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.platform_showcase_metrics_admin(integer) TO authenticated;
