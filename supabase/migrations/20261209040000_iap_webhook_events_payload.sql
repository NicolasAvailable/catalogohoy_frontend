-- revenuecat-webhook: guardar el evento completo para poder reaplicar una compra
-- que llegó sin dueño (app_user_id anónimo) cuando RevenueCat manda el TRANSFER
-- al usuario real. Caso may-store 2026-12-08.
alter table public.iap_webhook_events
  add column if not exists payload jsonb;

-- Búsqueda de compras pendientes por id de origen del TRANSFER.
create index if not exists iap_webhook_events_pending_idx
  on public.iap_webhook_events (app_user_id)
  where tenant_id is null;
