-- CAT-226 · Prueba gratuita SIN tarjeta para todos los países (2026-12-05).
-- Nicolas decidió no pedir tarjeta fuera de Venezuela por ahora: get_my_trial_offer
-- devuelve requires_card = false para todos (interruptor v_card_outside_ve).
-- El frontend ya muestra la oferta a quien no requiere tarjeta.

CREATE OR REPLACE FUNCTION public.get_my_trial_offer(p_tenant_id bigint)
RETURNS TABLE(eligible boolean, requires_card boolean, country_code text,
              trial_days integer, tier text, reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  t record;
  v_wa text;
  v_is_ve boolean;
  v_reason text;
  -- Pedir tarjeta fuera de Venezuela: APAGADO (decisión de Nicolas 2026-12-05,
  -- prueba sin tarjeta para todos). Poner true para volver a pedirla.
  v_card_outside_ve constant boolean := false;
BEGIN
  IF auth.uid() IS NULL OR NOT public._is_tenant_owner(p_tenant_id) THEN
    RETURN QUERY SELECT false, true, NULL::text, 7, 'avanzado'::text, 'not_owner'::text;
    RETURN;
  END IF;

  SELECT tn.plan_id, tn.trial_used_at, tn.stripe_subscription_id, tn.iap_product_id,
         upper(coalesce(tn.country_code, '')) AS cc
    INTO t
  FROM public.tenants tn WHERE tn.id = p_tenant_id;

  SELECT regexp_replace(coalesce(c.whatsapp_buttons->0->>'number', ''), '\D', '', 'g')
    INTO v_wa
  FROM public.tenant_ecommerce_config c WHERE c.tenant_id = p_tenant_id
  LIMIT 1;

  v_is_ve := t.cc = 'VE' AND (coalesce(v_wa, '') = '' OR v_wa LIKE '58%');

  v_reason := CASE
    WHEN t.trial_used_at IS NOT NULL THEN 'trial_used'
    WHEN t.plan_id IS DISTINCT FROM 'gratis' THEN 'has_plan'
    WHEN t.stripe_subscription_id IS NOT NULL OR t.iap_product_id IS NOT NULL THEN 'paid_before'
    WHEN EXISTS (
      SELECT 1 FROM public.tenant_subscriptions s
      WHERE s.tenant_id = p_tenant_id AND NOT s.is_trial AND coalesce(s.amount_usd, 0) > 0
    ) THEN 'paid_before'
    ELSE NULL
  END;

  RETURN QUERY SELECT v_reason IS NULL, (v_card_outside_ve AND NOT v_is_ve), nullif(t.cc, ''), 7, 'avanzado'::text, v_reason;
END;
$function$;


CREATE OR REPLACE FUNCTION public.start_self_service_trial(p_tenant_id bigint)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_offer record;
  v_now timestamptz := now();
  v_expires timestamptz := now() + interval '7 days';
BEGIN
  SELECT * INTO v_offer FROM public.get_my_trial_offer(p_tenant_id);

  IF v_offer.reason = 'not_owner' THEN
    RAISE EXCEPTION 'not_owner' USING ERRCODE = '42501';
  END IF;
  IF NOT v_offer.eligible THEN
    RAISE EXCEPTION 'trial_not_available: %', v_offer.reason USING ERRCODE = 'P0001';
  END IF;
  IF v_offer.requires_card THEN
    RAISE EXCEPTION 'trial_requires_card' USING ERRCODE = 'P0001';
  END IF;

  -- Bloquea la fila: dos clics simultáneos no crean dos pruebas.
  PERFORM 1 FROM public.tenants WHERE id = p_tenant_id AND trial_used_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'trial_not_available: trial_used' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.tenants
  SET plan_id               = 'avanzado',
      plan_started_at       = v_now,
      plan_expires_at       = v_expires,
      plan_expired          = false,
      manual_trial_ends_at  = v_expires,
      manual_trial_ended_at = NULL,
      trial_used_at         = v_now,
      updated_at            = v_now
  WHERE id = p_tenant_id;

  UPDATE public.tenant_subscriptions
  SET status = 'expired', updated_at = v_now
  WHERE tenant_id = p_tenant_id AND status = 'active';

  INSERT INTO public.tenant_subscriptions
    (tenant_id, tier, cycle, amount_usd, payment_method, notes, status,
     started_at, expires_at, created_by, is_trial)
  VALUES
    (p_tenant_id, 'avanzado', 'monthly', 0, 'free_trial',
     'Free trial automático onboarding (7 días, sin tarjeta)', 'active',
     v_now, v_expires, auth.uid(), true);

  RETURN v_expires;
END;
$function$;

