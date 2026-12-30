-- Registro (CompleteRegistration) del píxel propio de CatalogoHoy: desde el
-- 2026-12-30 cuenta al TERMINAR EL ONBOARDING (tenants.onboarding_step pasa a
-- NULL), no al crear el primer catálogo. Ahí ya tenemos todos los datos del dueño
-- y del catálogo (mejor calidad de coincidencia en Meta) y solo cuenta quien
-- realmente armó su tienda. El navegador manda el mismo evento (mismo event_id
-- CompleteRegistration-<auth uuid>) desde el cierre del onboarding.
-- La edge fn platform-capi (modo signup) valida el secreto, descarta cuentas de
-- más de 7 días y no repite si ya salió. Nunca rompe el update: errores se ignoran.

CREATE OR REPLACE FUNCTION public.notify_meta_platform_registration()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_secret TEXT;
  v_user_id BIGINT;
BEGIN
  SELECT ut.user_id INTO v_user_id
  FROM public.users_tenants ut
  WHERE ut.tenant_id = NEW.id AND ut.role = 'owner'
  ORDER BY ut.id
  LIMIT 1;
  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'meta_capi_webhook_secret';
  IF v_secret IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url     := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/platform-capi',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    ),
    body := jsonb_build_object('mode', 'signup', 'userId', v_user_id)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_meta_platform_registration() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_meta_platform_registration ON public.tenants;
CREATE TRIGGER trg_meta_platform_registration
  AFTER UPDATE OF onboarding_step ON public.tenants
  FOR EACH ROW
  WHEN (OLD.onboarding_step IS NOT NULL AND NEW.onboarding_step IS NULL)
  EXECUTE FUNCTION public.notify_meta_platform_registration();

-- El registro ya no sale al crear el primer catálogo.
DROP TRIGGER IF EXISTS trg_meta_platform_signup ON public.users_tenants;
