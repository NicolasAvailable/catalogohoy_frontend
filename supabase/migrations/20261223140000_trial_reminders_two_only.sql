-- Fin de la prueba gratis: de 4 avisos a 2 (pedido de Nicolas, 2026-12-23).
-- Quedan "termina mañana" (d1) y "ya terminó" (ended). Se dejan de mandar el de
-- 3 días antes (d3) y el del último día (d0), en los tres canales (email,
-- WhatsApp y push), porque salen todos de esta lista de candidatos.
-- p_force_stage sigue aceptando d3/d0 para pruebas manuales con un catálogo puntual.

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
            WHEN 1 THEN 'd1'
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
