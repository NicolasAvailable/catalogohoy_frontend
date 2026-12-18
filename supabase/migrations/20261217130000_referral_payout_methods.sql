-- Programa de referidos (parte 4): por ahora solo se retira por Pago Móvil.
--
-- Regla (Nicolas, 2026-12-17): los retiros son en bolívares, para Venezuela.
-- Binance y Zelle quedan como "Próximamente" en la app. Para habilitarlos luego
-- basta con agregarlos a referral_config.payout_methods. El paso a crédito del
-- plan ('credit') siempre está permitido.

ALTER TABLE public.referral_config
  ADD COLUMN IF NOT EXISTS payout_methods TEXT[] NOT NULL DEFAULT ARRAY['pago_movil'];
COMMENT ON COLUMN public.referral_config.payout_methods IS
  'Métodos de retiro en efectivo habilitados (pago_movil, binance, zelle). credit siempre se permite.';

CREATE OR REPLACE FUNCTION public._referral_payout_check_method()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path TO public
AS $$
DECLARE
  v_methods TEXT[];
BEGIN
  IF NEW.method = 'credit' THEN
    RETURN NEW;
  END IF;
  SELECT payout_methods INTO v_methods FROM referral_config WHERE id = 1;
  IF NOT (NEW.method = ANY (COALESCE(v_methods, ARRAY['pago_movil']))) THEN
    RAISE EXCEPTION 'invalid_method: % no está disponible por ahora', NEW.method;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_referral_payout_check_method ON public.referral_payouts;
CREATE TRIGGER trg_referral_payout_check_method
  BEFORE INSERT ON public.referral_payouts
  FOR EACH ROW EXECUTE FUNCTION public._referral_payout_check_method();
