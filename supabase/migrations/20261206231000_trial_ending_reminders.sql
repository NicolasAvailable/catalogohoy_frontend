-- Avisos de fin de la prueba gratis (email + WhatsApp + push), 2026-12-06.
-- Edge function: send-trial-ending-reminders. Cron diario 13:00 UTC (9 a.m. VE).

CREATE TABLE IF NOT EXISTS public.trial_reminders (
  id               bigserial PRIMARY KEY,
  tenant_id        bigint NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  stage            text   NOT NULL CHECK (stage IN ('d3', 'd1', 'd0', 'ended')),
  trial_ends_at    timestamptz NOT NULL,
  email_sent_at    timestamptz,
  whatsapp_sent_at timestamptz,
  push_sent_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, stage, trial_ends_at)
);
ALTER TABLE public.trial_reminders ENABLE ROW LEVEL SECURITY;
-- Sin políticas: solo service_role (la edge function) lee y escribe.

-- Catálogos que hoy tienen que recibir un aviso. Días en hora de Venezuela.
--   d3 / d1 / d0: prueba sin tarjeta en curso (manual_trial_ends_at) a 3, 1 y 0 días.
--   ended: la prueba terminó (expire_manual_trials) en las últimas 36 h y sigue en Gratis.
-- p_tenant_id + p_force_stage: prueba manual con un catálogo puntual (cuenta demo).
CREATE OR REPLACE FUNCTION public.trial_reminder_candidates(
  p_tenant_id bigint DEFAULT NULL,
  p_force_stage text DEFAULT NULL
)
RETURNS TABLE(tenant_id bigint, tenant_name text, slug text, custom_domain text, plan_id text,
              trial_ends_at timestamptz, stage text, owner_user_id bigint, owner_auth_user_id uuid,
              owner_email text, owner_name text, notify_plan_expiry boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT
      t.id, t.name, t.slug, t.custom_domain,
      -- En "ended" el catálogo ya está en Gratis: el plan probado es el anterior.
      CASE WHEN t.plan_id = 'gratis' THEN COALESCE(t.previous_plan_id, 'avanzado') ELSE t.plan_id END AS plan_id,
      COALESCE(t.manual_trial_ends_at, t.manual_trial_ended_at, now()) AS trial_ends_at,
      CASE
        WHEN t.manual_trial_ends_at IS NOT NULL AND t.plan_id IS DISTINCT FROM 'gratis' THEN
          CASE ((t.manual_trial_ends_at AT TIME ZONE 'America/Caracas')::date
                - (now() AT TIME ZONE 'America/Caracas')::date)
            WHEN 3 THEN 'd3' WHEN 1 THEN 'd1' WHEN 0 THEN 'd0'
          END
        WHEN t.plan_id = 'gratis' AND t.manual_trial_ended_at > now() - interval '36 hours' THEN 'ended'
      END AS stage
    FROM public.tenants t
    WHERE (p_tenant_id IS NULL OR t.id = p_tenant_id)
  )
  SELECT DISTINCT ON (b.id)
    b.id, b.name, b.slug, b.custom_domain, b.plan_id, b.trial_ends_at,
    COALESCE(p_force_stage, b.stage) AS stage,
    u.id, u.auth_user_id, u.email, u.name, u.notify_plan_expiry
  FROM base b
  JOIN public.users_tenants ut ON ut.tenant_id = b.id AND ut.role = 'owner'
  JOIN public.users u ON u.id = ut.user_id
  WHERE COALESCE(p_force_stage, b.stage) IS NOT NULL
    AND (p_force_stage IS NULL OR p_tenant_id IS NOT NULL)
  ORDER BY b.id, u.id;
$function$;

REVOKE ALL ON FUNCTION public.trial_reminder_candidates(bigint, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trial_reminder_candidates(bigint, text) TO service_role;

SELECT cron.schedule(
  'send-trial-ending-reminders-daily',
  '0 13 * * *',
  $cron$
  SELECT net.http_post(
    url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/send-trial-ending-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', public.internal_get_secret('plan_expiry_webhook_secret')
    ),
    body := '{}'::jsonb
  ) AS request_id;
  $cron$
);
