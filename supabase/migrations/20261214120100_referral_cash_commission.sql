-- Programa de referidos con retiro en efectivo (parte 2: la comisión).
--
-- Regla final (Nicolas, 2026-12-15): quien trae un cliente gana el 15% de CADA
-- pago real de ese cliente mientras siga pagando (Stripe o pago manual). Cada
-- comisión queda retenida 30 días (reembolsos) y después se puede retirar.
-- Sin monto mínimo por comisión (commission_min_usd = 0).
--
-- · referral_commissions: una fila por pago del referido, idempotente por
--   source_ref (id de la factura / checkout de Stripe, o manual:<id historial>).
-- · apply_referral_reward(…, p_source_ref): en el primer pago califica el
--   referido (antifraude + tope mensual) y en todos registra la comisión.
--   Solo cuenta un pago > $0: el arranque de una prueba gratis no califica.
-- · _referral_balance pasa a sumar referral_commissions.
-- · assign_tenant_plan_admin registra comisión en cada pago manual (no solo el
--   primero), sobre lo cobrado en efectivo (monto − crédito consumido).
-- · Antifraude extra: mismo teléfono entre dueños de ambos tenants.
-- · Ya no se suma $5 a tenants.referral_credit_usd ni se crea balance en
--   Stripe. Los referidos viejos conservan el crédito que ya ganaron, y sus
--   pagos futuros también generan el 15%.

-- ─── Parámetros ───────────────────────────────────────────────────────
UPDATE public.referral_config
   SET commission_pct = 15, commission_min_usd = 0, updated_at = now()
 WHERE id = 1;
ALTER TABLE public.referral_config ALTER COLUMN commission_pct SET DEFAULT 15;
ALTER TABLE public.referral_config ALTER COLUMN commission_min_usd SET DEFAULT 0;
COMMENT ON COLUMN public.referral_config.commission_pct IS '% de CADA pago real del referido que gana el referente, en efectivo, mientras siga pagando.';
COMMENT ON COLUMN public.referral_config.commission_min_usd IS 'Comisión mínima por pago (USD). 0 = sin mínimo.';

COMMENT ON COLUMN public.referrals.commission_usd IS 'Total de comisiones en efectivo ganadas con este referido (suma de referral_commissions no anuladas).';

-- ─── Comisiones (una por pago) ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.referral_commissions (
  id                  BIGSERIAL PRIMARY KEY,
  referral_id         BIGINT NOT NULL REFERENCES public.referrals(id) ON DELETE CASCADE,
  referrer_tenant_id  BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  referred_tenant_id  BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  payment_method      TEXT,
  source_ref          TEXT UNIQUE,
  paid_amount_usd     NUMERIC NOT NULL CHECK (paid_amount_usd > 0),
  commission_usd      NUMERIC NOT NULL CHECK (commission_usd >= 0),
  available_at        TIMESTAMPTZ NOT NULL,
  cancelled_at        TIMESTAMPTZ,
  cancel_reason       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS referral_commissions_referrer_idx ON public.referral_commissions(referrer_tenant_id);
CREATE INDEX IF NOT EXISTS referral_commissions_referral_idx ON public.referral_commissions(referral_id);

COMMENT ON TABLE public.referral_commissions IS 'Comisión del referente por cada pago real del referido (15%). Retenida hasta available_at. cancelled_at = anulada (reembolso/fraude).';

ALTER TABLE public.referral_commissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Referentes leen sus comisiones" ON public.referral_commissions;
CREATE POLICY "Referentes leen sus comisiones" ON public.referral_commissions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users_tenants ut
      JOIN public.users u ON u.id = ut.user_id
      WHERE ut.tenant_id = referral_commissions.referrer_tenant_id
        AND ut.role = 'owner'
        AND u.auth_user_id = auth.uid()
    )
  );

-- ─── Saldo: ahora desde referral_commissions ──────────────────────────
CREATE OR REPLACE FUNCTION public._referral_balance(p_tenant_id BIGINT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  WITH c AS (
    SELECT
      COALESCE(SUM(commission_usd) FILTER (WHERE available_at <= now()), 0) AS released,
      COALESCE(SUM(commission_usd) FILTER (WHERE available_at >  now()), 0) AS on_hold,
      MIN(available_at) FILTER (WHERE available_at > now())                AS next_release_at,
      COALESCE(SUM(commission_usd), 0) AS earned
    FROM referral_commissions
    WHERE referrer_tenant_id = p_tenant_id
      AND cancelled_at IS NULL
  ), p AS (
    SELECT
      COALESCE(SUM(amount_usd) FILTER (WHERE status = 'paid' AND method <> 'credit'), 0) AS withdrawn_cash,
      COALESCE(SUM(amount_usd) FILTER (WHERE status = 'paid' AND method = 'credit'), 0)  AS moved_to_credit,
      COALESCE(SUM(amount_usd) FILTER (WHERE status = 'requested'), 0)                   AS requested
    FROM referral_payouts
    WHERE tenant_id = p_tenant_id
  )
  SELECT jsonb_build_object(
    'earned_usd',       round(c.earned, 2),
    'on_hold_usd',      round(c.on_hold, 2),
    'next_release_at',  c.next_release_at,
    'available_usd',    round(GREATEST(c.released - p.withdrawn_cash - p.moved_to_credit - p.requested, 0), 2),
    'requested_usd',    round(p.requested, 2),
    'withdrawn_usd',    round(p.withdrawn_cash, 2),
    'moved_to_credit_usd', round(p.moved_to_credit, 2)
  )
  FROM c, p;
$$;
REVOKE EXECUTE ON FUNCTION public._referral_balance(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._referral_balance(BIGINT) TO service_role;

-- Anular una comisión (reembolso o fraude detectado tarde). Antes recibía el
-- id del referido; ahora el de la comisión.
DROP FUNCTION IF EXISTS public.admin_cancel_referral_commission(BIGINT, TEXT);
CREATE FUNCTION public.admin_cancel_referral_commission(p_commission_id BIGINT, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_referral_id BIGINT;
BEGIN
  PERFORM public._assert_internal_admin();
  UPDATE referral_commissions
     SET cancelled_at = now(), cancel_reason = NULLIF(trim(p_reason), '')
   WHERE id = p_commission_id AND cancelled_at IS NULL
   RETURNING referral_id INTO v_referral_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: la comisión % no existe o ya está anulada', p_commission_id;
  END IF;
  UPDATE referrals
     SET commission_usd = (SELECT COALESCE(SUM(commission_usd), 0) FROM referral_commissions
                            WHERE referral_id = v_referral_id AND cancelled_at IS NULL)
   WHERE id = v_referral_id;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_cancel_referral_commission(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cancel_referral_commission(BIGINT, TEXT) TO authenticated;

-- ─── Helpers ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._normalize_phone(p TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  -- Últimos 10 dígitos: compara igual +58 414..., 0414... y 414...
  SELECT NULLIF(right(regexp_replace(COALESCE(p, ''), '\D', '', 'g'), 10), '');
$$;

-- ─── apply_referral_reward (con source_ref) ───────────────────────────
CREATE OR REPLACE FUNCTION public.apply_referral_reward(
  p_referred_tenant_id bigint,
  p_paid_amount_usd    numeric,
  p_payment_method     text,
  p_source_ref         text
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_referral             referrals%ROWTYPE;
  v_referrer             tenants%ROWTYPE;
  v_referred             tenants%ROWTYPE;
  v_referrer_owner       RECORD;
  v_referred_owner       RECORD;
  v_config               referral_config%ROWTYPE;
  v_qualified_this_month INT;
  v_fraud_flag           TEXT := NULL;
  v_is_first             BOOLEAN := false;
  v_commission           NUMERIC := 0;
  v_commission_id        BIGINT;
  v_available_at         TIMESTAMPTZ;
BEGIN
  -- Una prueba gratis ($0) no es un pago: no califica ni genera comisión.
  IF p_paid_amount_usd IS NULL OR p_paid_amount_usd <= 0 THEN
    RETURN jsonb_build_object('status', 'not_paid', 'referred_tenant_id', p_referred_tenant_id);
  END IF;

  SELECT * INTO v_referral FROM referrals
   WHERE referred_tenant_id = p_referred_tenant_id
     AND status IN ('pending', 'rewarded')
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'no_referral', 'referred_tenant_id', p_referred_tenant_id);
  END IF;

  -- Idempotencia: el mismo pago (reintento del webhook) no cuenta dos veces.
  IF p_source_ref IS NOT NULL AND EXISTS (SELECT 1 FROM referral_commissions WHERE source_ref = p_source_ref) THEN
    RETURN jsonb_build_object('status', 'already_recorded', 'referral_id', v_referral.id);
  END IF;

  SELECT * INTO v_config FROM referral_config WHERE id = 1;
  SELECT * INTO v_referrer FROM tenants WHERE id = v_referral.referrer_tenant_id;
  SELECT * INTO v_referred FROM tenants WHERE id = v_referral.referred_tenant_id;

  SELECT u.email, u.name, u.last_name INTO v_referrer_owner
    FROM users_tenants ut JOIN users u ON u.id = ut.user_id
   WHERE ut.tenant_id = v_referrer.id AND ut.role = 'owner' LIMIT 1;

  SELECT u.email, u.name, u.last_name INTO v_referred_owner
    FROM users_tenants ut JOIN users u ON u.id = ut.user_id
   WHERE ut.tenant_id = v_referred.id AND ut.role = 'owner' LIMIT 1;

  -- ① Primer pago: calificar (antifraude + tope mensual).
  IF v_referral.status = 'pending' THEN
    v_is_first := true;

    IF EXISTS (
      SELECT 1
        FROM users_tenants ut_a JOIN users u_a ON u_a.id = ut_a.user_id
        JOIN users_tenants ut_b ON ut_b.tenant_id = v_referred.id AND ut_b.role = 'owner'
        JOIN users u_b ON u_b.id = ut_b.user_id
       WHERE ut_a.tenant_id = v_referrer.id AND ut_a.role = 'owner'
         AND u_a.email IS NOT NULL AND u_b.email IS NOT NULL
         AND lower(u_a.email) = lower(u_b.email)
    ) THEN
      v_fraud_flag := 'self_referral_email';
    END IF;

    IF v_fraud_flag IS NULL AND EXISTS (
      SELECT 1
        FROM users_tenants ut_a JOIN users u_a ON u_a.id = ut_a.user_id
        JOIN users_tenants ut_b ON ut_b.tenant_id = v_referred.id AND ut_b.role = 'owner'
        JOIN users u_b ON u_b.id = ut_b.user_id
       WHERE ut_a.tenant_id = v_referrer.id AND ut_a.role = 'owner'
         AND length(COALESCE(public._normalize_phone(u_a.phone), '')) >= 7
         AND public._normalize_phone(u_a.phone) = public._normalize_phone(u_b.phone)
    ) THEN
      v_fraud_flag := 'self_referral_phone';
    END IF;

    IF v_fraud_flag IS NULL AND v_referred_owner.email IS NOT NULL
       AND public.is_disposable_email(v_referred_owner.email) THEN
      v_fraud_flag := 'disposable_email';
    END IF;

    IF v_fraud_flag IS NULL THEN
      SELECT COUNT(*) INTO v_qualified_this_month
        FROM referrals
       WHERE referrer_tenant_id = v_referral.referrer_tenant_id
         AND status IN ('qualified', 'rewarded')
         AND qualified_at >= date_trunc('month', now());
      IF v_qualified_this_month >= v_config.monthly_qualified_cap THEN
        v_fraud_flag := 'over_monthly_cap';
      END IF;
    END IF;

    IF v_fraud_flag IS NOT NULL THEN
      UPDATE referrals
         SET status = 'expired',
             fraud_flag = v_fraud_flag,
             referred_payment_method = p_payment_method,
             first_payment_usd = p_paid_amount_usd,
             notes = format('Auto-flagged %s at %s', v_fraud_flag, now()::text)
       WHERE id = v_referral.id
       RETURNING * INTO v_referral;
    ELSE
      UPDATE referrals
         SET status = 'rewarded',
             qualified_at = now(),
             rewarded_at = now(),
             referred_discount_pct = v_config.referred_discount_pct,
             referred_payment_method = p_payment_method,
             first_payment_usd = p_paid_amount_usd
       WHERE id = v_referral.id
       RETURNING * INTO v_referral;
    END IF;
  END IF;

  -- ② Comisión de este pago (si el referido está calificado).
  IF v_referral.status = 'rewarded' THEN
    v_commission := round(GREATEST(
      p_paid_amount_usd * v_config.commission_pct / 100.0,
      v_config.commission_min_usd
    ), 2);
    v_available_at := now() + make_interval(days => v_config.commission_hold_days);

    INSERT INTO referral_commissions (
      referral_id, referrer_tenant_id, referred_tenant_id, payment_method,
      source_ref, paid_amount_usd, commission_usd, available_at
    ) VALUES (
      v_referral.id, v_referral.referrer_tenant_id, v_referral.referred_tenant_id, p_payment_method,
      p_source_ref, p_paid_amount_usd, v_commission, v_available_at
    )
    ON CONFLICT (source_ref) DO NOTHING
    RETURNING id INTO v_commission_id;

    IF v_commission_id IS NULL THEN
      v_commission := 0;
    ELSE
      UPDATE referrals
         SET commission_usd = (SELECT COALESCE(SUM(commission_usd), 0) FROM referral_commissions
                                WHERE referral_id = v_referral.id AND cancelled_at IS NULL),
             commission_available_at = v_available_at
       WHERE id = v_referral.id;
    END IF;
  END IF;

  INSERT INTO _debug_logs (fn_name, message)
  VALUES ('apply_referral_reward', format(
    'referral_id=%s status=%s first=%s fraud_flag=%s referrer=%s referred=%s amount=%s method=%s ref=%s commission=%s',
    v_referral.id, v_referral.status, v_is_first, COALESCE(v_fraud_flag, '-'),
    v_referrer.slug, v_referred.slug, p_paid_amount_usd, p_payment_method, COALESCE(p_source_ref, '-'), v_commission
  ));

  RETURN jsonb_build_object(
    'status', v_referral.status,
    'is_first_payment', v_is_first,
    'fraud_flag', v_fraud_flag,
    'referral_id', v_referral.id,
    'referrer_tenant_id', v_referrer.id,
    'referrer_slug', v_referrer.slug,
    'referrer_name', v_referrer.name,
    'referrer_email', v_referrer_owner.email,
    'referrer_stripe_customer_id', v_referrer.stripe_customer_id,
    -- Ya no se acredita balance en Stripe: la comisión es efectivo retirable.
    'referrer_credit_usd_awarded', 0,
    'commission_usd', v_commission,
    'referred_tenant_id', v_referred.id,
    'referred_slug', v_referred.slug,
    'referred_name', v_referred.name,
    'referred_email', v_referred_owner.email,
    'paid_amount_usd', p_paid_amount_usd,
    'payment_method', p_payment_method
  );
END $function$;

REVOKE EXECUTE ON FUNCTION public.apply_referral_reward(BIGINT, NUMERIC, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_referral_reward(BIGINT, NUMERIC, TEXT, TEXT) TO service_role;

-- Firma vieja (3 args) por compatibilidad: sin referencia de pago.
DROP FUNCTION IF EXISTS public.apply_referral_reward(BIGINT, NUMERIC, TEXT);
CREATE FUNCTION public.apply_referral_reward(p_referred_tenant_id bigint, p_paid_amount_usd numeric, p_payment_method text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
  SELECT public.apply_referral_reward(p_referred_tenant_id, p_paid_amount_usd, p_payment_method, NULL::text);
$$;
REVOKE EXECUTE ON FUNCTION public.apply_referral_reward(BIGINT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_referral_reward(BIGINT, NUMERIC, TEXT) TO service_role;

-- ─── Pagos manuales: comisión en cada pago ────────────────────────────
-- Igual que la versión en prod; solo cambia el bloque de referidos al final.
CREATE OR REPLACE FUNCTION public.assign_tenant_plan_admin(p_tenant_id bigint, p_tier text, p_cycle text, p_amount_usd numeric DEFAULT NULL::numeric, p_payment_method text DEFAULT NULL::text, p_payment_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_consume_credit_usd numeric DEFAULT NULL::numeric)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_history_id bigint; v_months int; v_now timestamptz := now();
  v_cur_expires timestamptz; v_cur_started timestamptz; v_cur_tier text; v_started timestamptz; v_expires timestamptz;
  v_current_credit numeric; v_cash_paid numeric; v_referral_result jsonb;
BEGIN
  PERFORM public._assert_internal_admin();
  IF p_tier NOT IN ('basico', 'avanzado', 'pro', 'enterprise') THEN
    RAISE EXCEPTION 'invalid tier: %', p_tier;
  END IF;
  v_months := CASE p_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'annual' THEN 12 ELSE 1 END;
  SELECT plan_expires_at, plan_started_at, plan_id INTO v_cur_expires, v_cur_started, v_cur_tier FROM public.tenants WHERE id = p_tenant_id;
  IF v_cur_expires IS NOT NULL AND v_cur_expires > v_now AND v_cur_tier = p_tier THEN
    v_started := COALESCE(v_cur_started, v_now); v_expires := v_cur_expires + (v_months || ' months')::interval;
  ELSE
    v_started := v_now; v_expires := v_now + (v_months || ' months')::interval;
  END IF;
  IF p_consume_credit_usd IS NOT NULL AND p_consume_credit_usd > 0 THEN
    SELECT referral_credit_usd INTO v_current_credit FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
    IF v_current_credit IS NULL OR v_current_credit < p_consume_credit_usd THEN
      RAISE EXCEPTION 'insufficient_credit: tenant has % USD, attempted to consume %', COALESCE(v_current_credit, 0), p_consume_credit_usd;
    END IF;
    UPDATE public.tenants SET referral_credit_usd = referral_credit_usd - p_consume_credit_usd, referral_credit_used_usd = referral_credit_used_usd + p_consume_credit_usd, updated_at = now() WHERE id = p_tenant_id;
  END IF;
  UPDATE public.tenants SET plan_id = p_tier, plan_started_at = v_started, plan_expires_at = v_expires, plan_expired = false, updated_at = now() WHERE id = p_tenant_id;
  UPDATE public.tenant_subscriptions SET status = 'expired', updated_at = now() WHERE tenant_id = p_tenant_id AND status = 'active';
  INSERT INTO public.tenant_subscriptions (tenant_id, tier, cycle, amount_usd, payment_method, payment_reference, notes, status, started_at, expires_at, created_by)
  VALUES (p_tenant_id, p_tier, p_cycle, p_amount_usd, p_payment_method, p_payment_reference, p_notes, 'active', v_started, v_expires, auth.uid())
  RETURNING id INTO v_history_id;
  -- Referidos: 15% de cada pago, sobre lo cobrado en efectivo (sin el crédito).
  v_cash_paid := GREATEST(COALESCE(p_amount_usd, 0) - COALESCE(p_consume_credit_usd, 0), 0);
  IF v_cash_paid > 0 THEN
    v_referral_result := public.apply_referral_reward(p_tenant_id, v_cash_paid, COALESCE(p_payment_method, 'pago_movil'), 'manual:' || v_history_id);
    INSERT INTO public._debug_logs (fn_name, message) VALUES ('assign_tenant_plan_admin', format('referral tenant=%s history=%s: %s', p_tenant_id, v_history_id, v_referral_result::text));
  END IF;
  RETURN v_history_id;
END;
$function$;
