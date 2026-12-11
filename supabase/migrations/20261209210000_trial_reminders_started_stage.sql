-- Aviso "Te activamos tu prueba gratis" (etapa 'started' de send-trial-ending-reminders).
-- Solo se manda a pedido ({ action: "trial_activated", tenantIds }), nunca por el cron.
-- Primer uso: trial retroactivo de 7 días de Avanzado a las tiendas en Gratis creadas
-- del 27 nov al 5 dic de 2026 (antes del trial automático del onboarding).
ALTER TABLE public.trial_reminders DROP CONSTRAINT IF EXISTS trial_reminders_stage_check;
ALTER TABLE public.trial_reminders
  ADD CONSTRAINT trial_reminders_stage_check
  CHECK (stage = ANY (ARRAY['started'::text, 'd3'::text, 'd1'::text, 'd0'::text, 'ended'::text]));
