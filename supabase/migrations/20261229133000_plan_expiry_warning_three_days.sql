-- Aviso de renovación: uno solo, 3 días antes (pedido de Nicolas, 2026-12-29).
-- El CHECK solo admitía 0/2/4/6; se agrega el 3 y se conserva el historial.
ALTER TABLE public.tenant_expiry_warnings
  DROP CONSTRAINT IF EXISTS tenant_expiry_warnings_days_before_check;
ALTER TABLE public.tenant_expiry_warnings
  ADD CONSTRAINT tenant_expiry_warnings_days_before_check
  CHECK (days_before = ANY (ARRAY[0, 2, 3, 4, 6]));
