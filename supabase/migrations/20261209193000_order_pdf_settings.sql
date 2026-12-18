-- Configuración del PDF de órdenes por tienda (menú ⋯ de una orden → "Configurar PDF").
-- jsonb parcial: {showPhotos, showSku, showLogo, showNotes}; null = todo visible.
-- La lee/escribe el panel con RLS de tenant_ecommerce_config (miembros de la tienda).
alter table public.tenant_ecommerce_config
  add column if not exists order_pdf_settings jsonb;

comment on column public.tenant_ecommerce_config.order_pdf_settings is
  'Qué muestra el PDF de órdenes: {showPhotos, showSku, showLogo, showNotes} (booleans). null = todo visible.';
