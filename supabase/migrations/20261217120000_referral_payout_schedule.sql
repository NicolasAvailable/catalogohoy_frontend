-- Programa de referidos (parte 3): pago semanal con antelación + avisos a Slack.
--
-- Regla (Nicolas, 2026-12-17): los retiros se pagan a mano UNA vez por semana,
-- los viernes. La solicitud tiene que llegar con al menos 4 días de antelación
-- (hasta el lunes, hora de Caracas, entra en el viernes de esa semana; desde el
-- martes pasa al viernes siguiente). Cada solicitud nueva avisa a #referidos en
-- Slack y el viernes a las 8:00 (Caracas) llega el resumen de lo que toca pagar.

ALTER TABLE public.referral_config
  ADD COLUMN IF NOT EXISTS payout_weekday     INTEGER NOT NULL DEFAULT 5 CHECK (payout_weekday BETWEEN 0 AND 6),
  ADD COLUMN IF NOT EXISTS payout_notice_days INTEGER NOT NULL DEFAULT 4 CHECK (payout_notice_days >= 0);
COMMENT ON COLUMN public.referral_config.payout_weekday IS 'Día de la semana en que se pagan los retiros (0=domingo … 5=viernes).';
COMMENT ON COLUMN public.referral_config.payout_notice_days IS 'Días mínimos entre la solicitud y el día de pago (4 = hasta el lunes para el viernes).';

ALTER TABLE public.referral_payouts
  ADD COLUMN IF NOT EXISTS scheduled_for DATE;
COMMENT ON COLUMN public.referral_payouts.scheduled_for IS 'Día (hora de Caracas) en que se paga este retiro.';

-- Próximo día de pago para una solicitud hecha en p_at.
CREATE OR REPLACE FUNCTION public._referral_next_payout_date(p_at TIMESTAMPTZ DEFAULT now())
RETURNS DATE
LANGUAGE plpgsql
STABLE
SET search_path TO public
AS $$
DECLARE
  v_cfg referral_config%ROWTYPE;
  v_d   DATE;
BEGIN
  SELECT * INTO v_cfg FROM referral_config WHERE id = 1;
  v_d := (p_at AT TIME ZONE 'America/Caracas')::date + v_cfg.payout_notice_days;
  WHILE EXTRACT(DOW FROM v_d)::int <> v_cfg.payout_weekday LOOP
    v_d := v_d + 1;
  END LOOP;
  RETURN v_d;
END $$;

UPDATE public.referral_payouts
   SET scheduled_for = public._referral_next_payout_date(requested_at)
 WHERE scheduled_for IS NULL AND method <> 'credit';

-- La fecha se fija al crear la solicitud.
CREATE OR REPLACE FUNCTION public._referral_payout_set_schedule()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO public
AS $$
BEGIN
  IF NEW.method <> 'credit' AND NEW.scheduled_for IS NULL THEN
    NEW.scheduled_for := public._referral_next_payout_date(COALESCE(NEW.requested_at, now()));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_referral_payout_schedule ON public.referral_payouts;
CREATE TRIGGER trg_referral_payout_schedule
  BEFORE INSERT ON public.referral_payouts
  FOR EACH ROW EXECUTE FUNCTION public._referral_payout_set_schedule();

-- Aviso a Slack (#referidos) por cada solicitud nueva. Solo manda el id: la
-- edge function lee el resto con service role.
CREATE OR REPLACE FUNCTION public._referral_payout_notify()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $$
BEGIN
  IF NEW.method <> 'credit' AND NEW.status = 'requested' THEN
    PERFORM net.http_post(
      url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/referral-payouts-slack',
      headers := '{"Content-Type": "application/json"}'::jsonb,
      body := jsonb_build_object('event', 'requested', 'payout_id', NEW.id)
    );
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_referral_payout_notify ON public.referral_payouts;
CREATE TRIGGER trg_referral_payout_notify
  AFTER INSERT ON public.referral_payouts
  FOR EACH ROW EXECUTE FUNCTION public._referral_payout_notify();

-- Resumen semanal: viernes 12:00 UTC = 8:00 Caracas.
SELECT cron.unschedule('referral-payouts-weekly')
 WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'referral-payouts-weekly');
SELECT cron.schedule(
  'referral-payouts-weekly',
  '0 12 * * 5',
  $$ SELECT net.http_post(
       url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/referral-payouts-slack',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{"event":"weekly"}'::jsonb
     ); $$
);

-- Billetera: agrega la fecha de pago de una solicitud hecha ahora.
CREATE OR REPLACE FUNCTION public.get_referral_wallet(p_tenant_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_cfg referral_config%ROWTYPE;
BEGIN
  IF NOT public._is_tenant_owner(p_tenant_id) THEN
    RAISE EXCEPTION 'unauthorized: caller is not owner of tenant %', p_tenant_id;
  END IF;
  SELECT * INTO v_cfg FROM referral_config WHERE id = 1;
  RETURN public._referral_balance(p_tenant_id) || jsonb_build_object(
    'commission_pct',        v_cfg.commission_pct,
    'commission_min_usd',    v_cfg.commission_min_usd,
    'commission_hold_days',  v_cfg.commission_hold_days,
    'payout_min_usd',        v_cfg.payout_min_usd,
    'referred_discount_pct', v_cfg.referred_discount_pct,
    'payout_notice_days',    v_cfg.payout_notice_days,
    'next_payout_date',      public._referral_next_payout_date(now())
  );
END $function$;
REVOKE EXECUTE ON FUNCTION public.get_referral_wallet(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_referral_wallet(BIGINT) TO authenticated;

-- Panel interno: incluye la fecha de pago y ordena por ella.
CREATE OR REPLACE FUNCTION public.admin_list_referral_payouts(p_status TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
  PERFORM public._assert_internal_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x) ORDER BY x.status = 'requested' DESC, x.scheduled_for, x.requested_at DESC)
    FROM (
      SELECT p.id, p.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
             o.email AS owner_email, o.phone AS owner_phone,
             p.amount_usd, p.method, p.details, p.status, p.requested_at, p.scheduled_for,
             p.processed_at, p.reference, p.admin_notes,
             (public._referral_balance(p.tenant_id) ->> 'available_usd')::NUMERIC AS available_usd
        FROM referral_payouts p
        JOIN tenants t ON t.id = p.tenant_id
        LEFT JOIN LATERAL (
          SELECT u.email, u.phone FROM users_tenants ut JOIN users u ON u.id = ut.user_id
           WHERE ut.tenant_id = p.tenant_id AND ut.role = 'owner' LIMIT 1
        ) o ON true
       WHERE p.method <> 'credit'
         AND (p_status IS NULL OR p.status = p_status)
       ORDER BY p.requested_at DESC
       LIMIT 500
    ) x
  ), '[]'::jsonb);
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_list_referral_payouts(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_referral_payouts(TEXT) TO authenticated;
