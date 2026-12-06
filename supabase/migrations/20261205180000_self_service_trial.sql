-- CAT-226 · Free trial de 7 días del plan Avanzado al terminar el onboarding.
--
-- Al cerrar el onboarding el comerciante ve /bienvenida con "Activar mi prueba
-- gratuita" o "Hablar con soporte". Regla de Nicolas (2026-12-05):
--   * Venezuela → se activa con un botón, SIN tarjeta (este archivo).
--   * Resto de países → pide tarjeta: va al checkout de Stripe del plan
--     Avanzado, que ya da 7 días de trial en la 1ª suscripción
--     (create-checkout-session). En la app de iOS, a la compra por Apple.
--
-- Cómo se decide "Venezuela" (en el SERVIDOR, el cliente no lo puede forzar):
--   tenants.country_code = 'VE' (país elegido en el signup) Y el WhatsApp de
--   ventas del onboarding (tenant_ecommerce_config.whatsapp_buttons[0].number)
--   vacío o con prefijo +58. El segundo chequeo cubre a quien no eligió país:
--   handle_new_user siembra 'VE' por defecto.
--
-- Reutiliza el modelo de free trials manuales (20261201200000): mismas
-- columnas, mismo cron expire_manual_trials() que baja a Gratis sin gracia,
-- misma fila $0 is_trial en tenant_subscriptions (no cuenta como pago y sale en
-- la vista Free trials del interno).

-- ---------------------------------------------------------------------------
-- Helper: ¿el usuario actual es dueño del tenant?
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._is_tenant_owner(p_tenant_id bigint)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    JOIN public.users_tenants ut ON ut.user_id = u.id
    WHERE u.auth_user_id = auth.uid()
      AND ut.tenant_id = p_tenant_id
      AND ut.role = 'owner'
  );
$function$;

REVOKE ALL ON FUNCTION public._is_tenant_owner(bigint) FROM public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- ¿Qué prueba le corresponde a este catálogo?
--   eligible       → se le ofrece la prueba (Gratis, nunca usó trial, nunca pagó)
--   requires_card  → false solo para Venezuela
--   reason         → por qué no es elegible (para debug / PostHog)
-- ---------------------------------------------------------------------------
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

  RETURN QUERY SELECT v_reason IS NULL, NOT v_is_ve, nullif(t.cc, ''), 7, 'avanzado'::text, v_reason;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_trial_offer(bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_trial_offer(bigint) TO authenticated;

-- ---------------------------------------------------------------------------
-- Activar la prueba sin tarjeta (solo Venezuela). Plan y días fijos en el
-- servidor: Avanzado, 7 días. Devuelve el nuevo vencimiento.
-- ---------------------------------------------------------------------------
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
     'Free trial automático onboarding (7 días, Venezuela sin tarjeta)', 'active',
     v_now, v_expires, auth.uid(), true);

  RETURN v_expires;
END;
$function$;

REVOKE ALL ON FUNCTION public.start_self_service_trial(bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.start_self_service_trial(bigint) TO authenticated;
