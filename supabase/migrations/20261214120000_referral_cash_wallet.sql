-- Programa de referidos con retiro en efectivo (parte 1: billetera y retiros).
--
-- Regla (Nicolas, 2026-12-14): quien trae un cliente gana el 20% de su PRIMER
-- pago real (mínimo $5), en efectivo. La comisión queda retenida 30 días (por
-- reembolsos) y después se puede retirar desde $10 por Pago Móvil, Binance
-- (USDT) o Zelle, o pasar a crédito para pagar el plan. Los retiros los paga el
-- equipo a mano desde el panel interno.
--
-- Esta parte es aditiva: columnas nuevas, tabla de retiros y RPCs. El cálculo
-- de la comisión en apply_referral_reward está en la parte 2
-- (20261214120100_referral_cash_commission.sql).

-- ─── Parámetros (referral_config, singleton) ───────────────────────────
ALTER TABLE public.referral_config
  ADD COLUMN IF NOT EXISTS commission_pct        NUMERIC NOT NULL DEFAULT 20,
  ADD COLUMN IF NOT EXISTS commission_min_usd    NUMERIC NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS commission_hold_days  INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS payout_min_usd        NUMERIC NOT NULL DEFAULT 10;

COMMENT ON COLUMN public.referral_config.commission_pct IS '% del primer pago real del referido que gana el referente, en efectivo.';
COMMENT ON COLUMN public.referral_config.commission_min_usd IS 'Comisión mínima por referido (USD), aunque el 20% dé menos.';
COMMENT ON COLUMN public.referral_config.commission_hold_days IS 'Días que la comisión queda retenida antes de poder retirarse (reembolsos).';
COMMENT ON COLUMN public.referral_config.payout_min_usd IS 'Monto mínimo de un retiro en efectivo. Pasar a crédito no tiene mínimo.';

-- ─── Comisión por referido (una por referido: solo el primer pago) ────
ALTER TABLE public.referrals
  ADD COLUMN IF NOT EXISTS first_payment_usd        NUMERIC,
  ADD COLUMN IF NOT EXISTS commission_usd           NUMERIC,
  ADD COLUMN IF NOT EXISTS commission_available_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS commission_cancelled_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS commission_cancel_reason TEXT;

COMMENT ON COLUMN public.referrals.commission_usd IS 'Comisión en efectivo (USD) ganada por el referente. NULL en referidos del esquema viejo ($5 de crédito).';
COMMENT ON COLUMN public.referrals.commission_available_at IS 'Desde cuándo la comisión se puede retirar (pago + hold_days).';
COMMENT ON COLUMN public.referrals.commission_cancelled_at IS 'Comisión anulada por el equipo (reembolso, fraude). No suma al saldo.';

-- ─── Retiros ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.referral_payouts (
  id            BIGSERIAL PRIMARY KEY,
  tenant_id     BIGINT NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  amount_usd    NUMERIC NOT NULL CHECK (amount_usd > 0),
  method        TEXT NOT NULL CHECK (method IN ('pago_movil', 'binance', 'zelle', 'credit')),
  details       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status        TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'paid', 'rejected')),
  requested_by  UUID DEFAULT auth.uid(),
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at  TIMESTAMPTZ,
  processed_by  UUID,
  reference     TEXT,
  admin_notes   TEXT
);

CREATE INDEX IF NOT EXISTS referral_payouts_tenant_idx ON public.referral_payouts(tenant_id);
CREATE INDEX IF NOT EXISTS referral_payouts_status_idx ON public.referral_payouts(status);
-- Una sola solicitud abierta por tenant (evita doble retiro por doble click).
CREATE UNIQUE INDEX IF NOT EXISTS referral_payouts_one_open_idx
  ON public.referral_payouts(tenant_id) WHERE status = 'requested';

COMMENT ON TABLE public.referral_payouts IS 'Retiros del saldo de referidos. requested → paid / rejected. method=credit se paga al instante como crédito del plan.';

ALTER TABLE public.referral_payouts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners leen sus retiros" ON public.referral_payouts;
CREATE POLICY "Owners leen sus retiros" ON public.referral_payouts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users_tenants ut
      JOIN public.users u ON u.id = ut.user_id
      WHERE ut.tenant_id = referral_payouts.tenant_id
        AND ut.role = 'owner'
        AND u.auth_user_id = auth.uid()
    )
  );
-- Sin políticas de escritura: solo vía RPCs SECURITY DEFINER.

-- ─── Helpers ──────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public._is_tenant_owner(p_tenant_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM users_tenants ut
    JOIN users u ON u.id = ut.user_id
    WHERE ut.tenant_id = p_tenant_id
      AND ut.role = 'owner'
      AND u.auth_user_id = auth.uid()
  );
$$;
REVOKE EXECUTE ON FUNCTION public._is_tenant_owner(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._is_tenant_owner(BIGINT) TO authenticated, service_role;

-- Saldo de referidos de un tenant (sin chequeo de permisos; lo usan las RPCs).
CREATE OR REPLACE FUNCTION public._referral_balance(p_tenant_id BIGINT)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $$
  WITH c AS (
    SELECT
      COALESCE(SUM(commission_usd) FILTER (WHERE commission_available_at <= now()), 0) AS released,
      COALESCE(SUM(commission_usd) FILTER (WHERE commission_available_at >  now()), 0) AS on_hold,
      MIN(commission_available_at) FILTER (WHERE commission_available_at > now())     AS next_release_at,
      COALESCE(SUM(commission_usd), 0) AS earned
    FROM referrals
    WHERE referrer_tenant_id = p_tenant_id
      AND status = 'rewarded'
      AND commission_usd IS NOT NULL
      AND commission_cancelled_at IS NULL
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

-- ─── RPC owner: billetera ─────────────────────────────────────────────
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
    'commission_pct',       v_cfg.commission_pct,
    'commission_min_usd',   v_cfg.commission_min_usd,
    'commission_hold_days', v_cfg.commission_hold_days,
    'payout_min_usd',       v_cfg.payout_min_usd,
    'referred_discount_pct', v_cfg.referred_discount_pct
  );
END $function$;
REVOKE EXECUTE ON FUNCTION public.get_referral_wallet(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_referral_wallet(BIGINT) TO authenticated;

-- ─── RPC owner: pedir retiro ──────────────────────────────────────────
-- Devuelve {status:'requested'|'paid', payout_id}. Errores como excepción con
-- un código legible al inicio del mensaje (min_amount, insufficient_balance,
-- open_request, missing_details, invalid_method).
CREATE OR REPLACE FUNCTION public.request_referral_payout(
  p_tenant_id  BIGINT,
  p_amount_usd NUMERIC,
  p_method     TEXT,
  p_details    JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_cfg       referral_config%ROWTYPE;
  v_available NUMERIC;
  v_amount    NUMERIC := round(COALESCE(p_amount_usd, 0), 2);
  v_details   JSONB := COALESCE(p_details, '{}'::jsonb);
  v_required  TEXT[];
  v_key       TEXT;
  v_id        BIGINT;
BEGIN
  IF NOT public._is_tenant_owner(p_tenant_id) THEN
    RAISE EXCEPTION 'unauthorized: caller is not owner of tenant %', p_tenant_id;
  END IF;

  -- Serializa pedidos simultáneos del mismo tenant.
  PERFORM 1 FROM tenants WHERE id = p_tenant_id FOR UPDATE;

  SELECT * INTO v_cfg FROM referral_config WHERE id = 1;

  v_required := CASE p_method
    WHEN 'pago_movil' THEN ARRAY['bank', 'id_number', 'phone']
    WHEN 'binance'    THEN ARRAY['binance_id']
    WHEN 'zelle'      THEN ARRAY['zelle_account', 'holder_name']
    WHEN 'credit'     THEN ARRAY[]::TEXT[]
    ELSE NULL
  END;
  IF v_required IS NULL THEN
    RAISE EXCEPTION 'invalid_method: %', p_method;
  END IF;
  FOREACH v_key IN ARRAY v_required LOOP
    IF length(trim(COALESCE(v_details ->> v_key, ''))) = 0 THEN
      RAISE EXCEPTION 'missing_details: %', v_key;
    END IF;
  END LOOP;

  IF v_amount <= 0 THEN
    RAISE EXCEPTION 'min_amount: el monto debe ser mayor a 0';
  END IF;
  IF p_method <> 'credit' AND v_amount < v_cfg.payout_min_usd THEN
    RAISE EXCEPTION 'min_amount: el retiro mínimo es % USD', v_cfg.payout_min_usd;
  END IF;

  IF p_method <> 'credit' AND EXISTS (
    SELECT 1 FROM referral_payouts WHERE tenant_id = p_tenant_id AND status = 'requested'
  ) THEN
    RAISE EXCEPTION 'open_request: ya tenés un retiro en proceso';
  END IF;

  v_available := (public._referral_balance(p_tenant_id) ->> 'available_usd')::NUMERIC;
  IF v_amount > v_available THEN
    RAISE EXCEPTION 'insufficient_balance: disponible % USD', v_available;
  END IF;

  IF p_method = 'credit' THEN
    INSERT INTO referral_payouts (tenant_id, amount_usd, method, details, status, processed_at, admin_notes)
    VALUES (p_tenant_id, v_amount, 'credit', '{}'::jsonb, 'paid', now(), 'Pasado a crédito del plan por el dueño')
    RETURNING id INTO v_id;
    UPDATE tenants SET referral_credit_usd = referral_credit_usd + v_amount WHERE id = p_tenant_id;
    RETURN jsonb_build_object('status', 'paid', 'payout_id', v_id);
  END IF;

  INSERT INTO referral_payouts (tenant_id, amount_usd, method, details)
  VALUES (p_tenant_id, v_amount, p_method, v_details)
  RETURNING id INTO v_id;

  INSERT INTO _debug_logs (fn_name, message)
  VALUES ('request_referral_payout', format('payout_id=%s tenant=%s amount=%s method=%s', v_id, p_tenant_id, v_amount, p_method));

  RETURN jsonb_build_object('status', 'requested', 'payout_id', v_id);
END $function$;
REVOKE EXECUTE ON FUNCTION public.request_referral_payout(BIGINT, NUMERIC, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_referral_payout(BIGINT, NUMERIC, TEXT, JSONB) TO authenticated;

-- ─── RPCs del panel interno ───────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.admin_list_referral_payouts(p_status TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
  PERFORM public._assert_internal_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x) ORDER BY x.status = 'requested' DESC, x.requested_at DESC)
    FROM (
      SELECT p.id, p.tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
             o.email AS owner_email, o.phone AS owner_phone,
             p.amount_usd, p.method, p.details, p.status, p.requested_at,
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

CREATE OR REPLACE FUNCTION public.admin_process_referral_payout(
  p_payout_id BIGINT,
  p_action    TEXT,
  p_reference TEXT DEFAULT NULL,
  p_notes     TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
  v_row referral_payouts%ROWTYPE;
BEGIN
  PERFORM public._assert_internal_admin();
  IF p_action NOT IN ('paid', 'rejected') THEN
    RAISE EXCEPTION 'invalid_action: %', p_action;
  END IF;
  IF p_action = 'paid' AND length(trim(COALESCE(p_reference, ''))) = 0 THEN
    RAISE EXCEPTION 'missing_reference: poné la referencia del pago';
  END IF;

  UPDATE referral_payouts
     SET status = p_action,
         processed_at = now(),
         processed_by = auth.uid(),
         reference = NULLIF(trim(p_reference), ''),
         admin_notes = NULLIF(trim(p_notes), '')
   WHERE id = p_payout_id AND status = 'requested'
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_open: el retiro % no está pendiente', p_payout_id;
  END IF;
  RETURN to_jsonb(v_row);
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_process_referral_payout(BIGINT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_process_referral_payout(BIGINT, TEXT, TEXT, TEXT) TO authenticated;

-- Referentes con su saldo (para ver de un vistazo quién está trayendo clientes).
CREATE OR REPLACE FUNCTION public.admin_list_referrers()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
  PERFORM public._assert_internal_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(row_to_json(x) ORDER BY x.rewarded DESC, x.total DESC)
    FROM (
      SELECT r.referrer_tenant_id AS tenant_id, t.name AS tenant_name, t.slug AS tenant_slug,
             COUNT(*) AS total,
             COUNT(*) FILTER (WHERE r.status = 'pending')  AS pending,
             COUNT(*) FILTER (WHERE r.status = 'rewarded') AS rewarded,
             COUNT(*) FILTER (WHERE r.status = 'expired')  AS expired,
             public._referral_balance(r.referrer_tenant_id) AS balance
        FROM referrals r
        JOIN tenants t ON t.id = r.referrer_tenant_id
       GROUP BY r.referrer_tenant_id, t.name, t.slug
    ) x
  ), '[]'::jsonb);
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_list_referrers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_referrers() TO authenticated;

-- Anular la comisión de un referido (reembolso o fraude detectado tarde).
CREATE OR REPLACE FUNCTION public.admin_cancel_referral_commission(p_referral_id BIGINT, p_reason TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
  PERFORM public._assert_internal_admin();
  UPDATE referrals
     SET commission_cancelled_at = now(),
         commission_cancel_reason = NULLIF(trim(p_reason), '')
   WHERE id = p_referral_id AND commission_usd IS NOT NULL AND commission_cancelled_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found: el referido % no tiene comisión activa', p_referral_id;
  END IF;
END $function$;
REVOKE EXECUTE ON FUNCTION public.admin_cancel_referral_commission(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cancel_referral_commission(BIGINT, TEXT) TO authenticated;
