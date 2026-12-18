-- CAT-221 · Otto: compra que el asistente ofreció con botones de pago.
-- `offer_payment_buttons` la guarda ({plan, period, extra_catalogs, at}) y,
-- cuando el cliente toca Pago móvil / Transferencia, la edge manda los datos
-- con el monto de esa compra.
alter table public.wa_support_ai_chats add column if not exists pending_purchase jsonb;
