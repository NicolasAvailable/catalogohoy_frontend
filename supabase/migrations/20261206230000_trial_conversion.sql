-- Prueba gratis sin tarjeta → plan pagado (2026-12-06).
--
-- 1) Si el catálogo paga DURANTE la prueba (Stripe, compra in-app o Pago Móvil
--    asignado desde el interno), la prueba deja de ser prueba: se limpia
--    manual_trial_ends_at. Sin esto, el cron expire_manual_trials() lo bajaba
--    a Gratis al llegar la fecha de fin de la prueba aunque ya hubiera pagado.
--    Se detecta en un trigger para cubrir todos los caminos de pago:
--      - Stripe: llega stripe_subscription_id (también con trial_end diferido).
--      - In-app (RevenueCat): iap_subscription_status pasa a 'active'.
--      - Pago Móvil / interno (assign_tenant_plan_admin): cambia plan_expires_at.
--    No aplica cuando la propia prueba cambia (start_self_service_trial y
--    assign_tenant_trial_admin tocan manual_trial_ends_at) ni al bajar a Gratis.
--
-- 2) assign_tenant_plan_admin: el primer pago real tras una prueba no contaba
--    como "primer pago" para el premio de referidos, porque la prueba ya había
--    dejado una fila en tenant_subscriptions. Ahora se cuentan solo las filas
--    que no son prueba (is_trial). El mismo plan que se probaba se extiende
--    desde el fin de la prueba (no pierde días), como ya hacía la renovación.

CREATE OR REPLACE FUNCTION public.tenants_convert_manual_trial()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF OLD.manual_trial_ends_at IS NOT NULL
     AND NEW.manual_trial_ends_at IS NOT DISTINCT FROM OLD.manual_trial_ends_at
     AND NEW.plan_id IS DISTINCT FROM 'gratis'
     AND (
       (NEW.stripe_subscription_id IS NOT NULL
         AND NEW.stripe_subscription_id IS DISTINCT FROM OLD.stripe_subscription_id)
       OR (NEW.iap_subscription_status = 'active'
         AND NEW.iap_subscription_status IS DISTINCT FROM OLD.iap_subscription_status)
       OR (NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at)
     )
  THEN
    NEW.manual_trial_ends_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS tenants_convert_manual_trial ON public.tenants;
CREATE TRIGGER tenants_convert_manual_trial
  BEFORE UPDATE OF stripe_subscription_id, iap_subscription_status, plan_expires_at
  ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION public.tenants_convert_manual_trial();

CREATE OR REPLACE FUNCTION public.assign_tenant_plan_admin(p_tenant_id bigint, p_tier text, p_cycle text, p_amount_usd numeric DEFAULT NULL::numeric, p_payment_method text DEFAULT NULL::text, p_payment_reference text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_consume_credit_usd numeric DEFAULT NULL::numeric)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_history_id bigint; v_months int; v_now timestamptz := now();
  v_cur_expires timestamptz; v_cur_started timestamptz; v_cur_tier text; v_started timestamptz; v_expires timestamptz;
  v_current_credit numeric; v_prior_subs_count int; v_referral_result jsonb;
BEGIN
  PERFORM public._assert_internal_admin();
  IF p_tier NOT IN ('basico', 'avanzado', 'pro', 'enterprise') THEN
    RAISE EXCEPTION 'invalid tier: %', p_tier;
  END IF;
  v_months := CASE p_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'annual' THEN 12 ELSE 1 END;
  SELECT plan_expires_at, plan_started_at, plan_id INTO v_cur_expires, v_cur_started, v_cur_tier FROM public.tenants WHERE id = p_tenant_id;
  IF v_cur_expires IS NOT NULL AND v_cur_expires > v_now AND v_cur_tier = p_tier THEN
    -- Renovación del MISMO plan (o pago del plan que está probando gratis):
    -- extiende desde el vencimiento actual (no pierde días pagados ni de prueba).
    v_started := COALESCE(v_cur_started, v_now); v_expires := v_cur_expires + (v_months || ' months')::interval;
  ELSE
    -- Alta, upgrade o downgrade (cambio de plan): arranca desde ahora.
    v_started := v_now; v_expires := v_now + (v_months || ' months')::interval;
  END IF;
  IF p_consume_credit_usd IS NOT NULL AND p_consume_credit_usd > 0 THEN
    SELECT referral_credit_usd INTO v_current_credit FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
    IF v_current_credit IS NULL OR v_current_credit < p_consume_credit_usd THEN
      RAISE EXCEPTION 'insufficient_credit: tenant has % USD, attempted to consume %', COALESCE(v_current_credit, 0), p_consume_credit_usd;
    END IF;
    UPDATE public.tenants SET referral_credit_usd = referral_credit_usd - p_consume_credit_usd, referral_credit_used_usd = referral_credit_used_usd + p_consume_credit_usd, updated_at = now() WHERE id = p_tenant_id;
  END IF;
  -- Las pruebas gratis (is_trial) no cuentan como pago previo.
  SELECT COUNT(*) INTO v_prior_subs_count FROM public.tenant_subscriptions WHERE tenant_id = p_tenant_id AND NOT COALESCE(is_trial, false);
  UPDATE public.tenants SET plan_id = p_tier, plan_started_at = v_started, plan_expires_at = v_expires, plan_expired = false, updated_at = now() WHERE id = p_tenant_id;
  UPDATE public.tenant_subscriptions SET status = 'expired', updated_at = now() WHERE tenant_id = p_tenant_id AND status = 'active';
  INSERT INTO public.tenant_subscriptions (tenant_id, tier, cycle, amount_usd, payment_method, payment_reference, notes, status, started_at, expires_at, created_by)
  VALUES (p_tenant_id, p_tier, p_cycle, p_amount_usd, p_payment_method, p_payment_reference, p_notes, 'active', v_started, v_expires, auth.uid())
  RETURNING id INTO v_history_id;
  IF v_prior_subs_count = 0 AND p_amount_usd IS NOT NULL AND p_amount_usd > 0 THEN
    v_referral_result := public.apply_referral_reward(p_tenant_id, p_amount_usd, COALESCE(p_payment_method, 'pago_movil'));
    INSERT INTO public._debug_logs (fn_name, message) VALUES ('assign_tenant_plan_admin', format('referral after first assign tenant=%s: %s', p_tenant_id, v_referral_result::text));
  END IF;
  RETURN v_history_id;
END;
$function$;
