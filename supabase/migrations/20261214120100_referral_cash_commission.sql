-- Programa de referidos con retiro en efectivo (parte 2: la comisión).
--
-- 2026-12-15: Nicolas baja la comisión a 15% del primer pago (antes 20%).
--
-- apply_referral_reward ya no suma $5 de crédito al referente. Ahora:
--   · Solo califica con un pago REAL (> $0). El arranque de una prueba gratis
--     en Stripe llega con $0 y antes calificaba el referido sin que pagara;
--     ahora se ignora y califica en el primer cobro (ver stripe-webhook,
--     invoice.payment_succeeded subscription_cycle).
--   · Calcula la comisión en efectivo: commission_pct % del primer pago, con
--     mínimo commission_min_usd. Queda retenida commission_hold_days días.
--   · Antifraude extra: mismo teléfono entre dueños de ambos tenants.
--   · Devuelve referrer_credit_usd_awarded = 0 (ya no hay balance en Stripe)
--     y commission_usd para el aviso a Discord.
--
-- Los referidos que ya se acreditaron con el esquema viejo conservan su
-- crédito en tenants.referral_credit_usd (no se convierten a efectivo).

UPDATE public.referral_config SET commission_pct = 15, updated_at = now() WHERE id = 1;
ALTER TABLE public.referral_config ALTER COLUMN commission_pct SET DEFAULT 15;

CREATE OR REPLACE FUNCTION public._normalize_phone(p TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  -- Últimos 10 dígitos: compara igual +58 414..., 0414... y 414...
  SELECT NULLIF(right(regexp_replace(COALESCE(p, ''), '\D', '', 'g'), 10), '');
$$;

CREATE OR REPLACE FUNCTION public.apply_referral_reward(p_referred_tenant_id bigint, p_paid_amount_usd numeric, p_payment_method text)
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
  v_commission           NUMERIC := 0;
BEGIN
  -- Una prueba gratis ($0) no es un cliente que paga: no califica todavía.
  IF p_paid_amount_usd IS NULL OR p_paid_amount_usd <= 0 THEN
    RETURN jsonb_build_object('status', 'not_paid', 'referred_tenant_id', p_referred_tenant_id);
  END IF;

  SELECT * INTO v_referral FROM referrals
   WHERE referred_tenant_id = p_referred_tenant_id AND status = 'pending'
   LIMIT 1
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'no_pending_referral', 'referred_tenant_id', p_referred_tenant_id);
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

  -- Self-referral por email (multi-owner robust)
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

  -- Self-referral por teléfono (mismo dueño con otro correo)
  IF v_fraud_flag IS NULL AND EXISTS (
    SELECT 1
      FROM users_tenants ut_a JOIN users u_a ON u_a.id = ut_a.user_id
      JOIN users_tenants ut_b ON ut_b.tenant_id = v_referred.id AND ut_b.role = 'owner'
      JOIN users u_b ON u_b.id = ut_b.user_id
     WHERE ut_a.tenant_id = v_referrer.id AND ut_a.role = 'owner'
       AND public._normalize_phone(u_a.phone) IS NOT NULL
       AND length(public._normalize_phone(u_a.phone)) >= 7
       AND public._normalize_phone(u_a.phone) = public._normalize_phone(u_b.phone)
  ) THEN
    v_fraud_flag := 'self_referral_phone';
  END IF;

  -- Dominio desechable
  IF v_fraud_flag IS NULL AND v_referred_owner.email IS NOT NULL
     AND public.is_disposable_email(v_referred_owner.email) THEN
    v_fraud_flag := 'disposable_email';
  END IF;

  -- Tope mensual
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
    v_commission := round(GREATEST(
      p_paid_amount_usd * v_config.commission_pct / 100.0,
      v_config.commission_min_usd
    ), 2);

    UPDATE referrals
       SET status = 'rewarded',
           qualified_at = now(),
           rewarded_at = now(),
           referrer_credit_usd = v_commission,
           referred_discount_pct = v_config.referred_discount_pct,
           referred_payment_method = p_payment_method,
           first_payment_usd = p_paid_amount_usd,
           commission_usd = v_commission,
           commission_available_at = now() + make_interval(days => v_config.commission_hold_days)
     WHERE id = v_referral.id
     RETURNING * INTO v_referral;
  END IF;

  INSERT INTO _debug_logs (fn_name, message)
  VALUES ('apply_referral_reward', format(
    'referral_id=%s status=%s fraud_flag=%s referrer=%s referred=%s amount=%s method=%s commission=%s',
    v_referral.id, v_referral.status, COALESCE(v_fraud_flag, '-'),
    v_referrer.slug, v_referred.slug, p_paid_amount_usd, p_payment_method, v_commission
  ));

  RETURN jsonb_build_object(
    'status', v_referral.status,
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
    'commission_available_at', v_referral.commission_available_at,
    'referred_tenant_id', v_referred.id,
    'referred_slug', v_referred.slug,
    'referred_name', v_referred.name,
    'referred_email', v_referred_owner.email,
    'paid_amount_usd', p_paid_amount_usd,
    'payment_method', p_payment_method
  );
END $function$;

REVOKE EXECUTE ON FUNCTION public.apply_referral_reward(BIGINT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_referral_reward(BIGINT, NUMERIC, TEXT) TO service_role;
