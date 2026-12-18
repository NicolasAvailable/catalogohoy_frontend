/** Qué muestra el PDF de órdenes de la tienda (menú ⋯ → "Configurar PDF").
 *  Se guarda por tienda en `tenant_ecommerce_config.order_pdf_settings` y lo
 *  respetan todas las descargas del panel y la factura enviada por WhatsApp.
 *  Pedido de Universe Hair Color (2026-12-09): poder quitar las fotos. */
export interface OrderPdfSettings {
  /** Foto miniatura de cada producto. */
  showPhotos: boolean;
  /** Línea "SKU: …" bajo cada producto. */
  showSku: boolean;
  /** Logo de la tienda en el encabezado. */
  showLogo: boolean;
  /** Notas / comentarios de la orden. */
  showNotes: boolean;
}

export const DEFAULT_ORDER_PDF_SETTINGS: Readonly<OrderPdfSettings> = {
  showPhotos: true,
  showSku: true,
  showLogo: true,
  showNotes: true,
};

/** Normaliza lo guardado (jsonb parcial, null o basura) con los defaults:
 *  cualquier clave ausente o no booleana queda en su valor por defecto. */
export const normalizeOrderPdfSettings = (raw: unknown): OrderPdfSettings => {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const pick = (k: keyof OrderPdfSettings): boolean =>
    typeof src[k] === 'boolean' ? (src[k] as boolean) : DEFAULT_ORDER_PDF_SETTINGS[k];
  return {
    showPhotos: pick('showPhotos'),
    showSku: pick('showSku'),
    showLogo: pick('showLogo'),
    showNotes: pick('showNotes'),
  };
};
