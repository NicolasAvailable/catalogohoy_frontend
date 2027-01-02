/**
 * Pestaña "Ofertas" del catálogo público (Productos → Descuentos, 2026-12-14).
 * Es una categoría sintética: no existe en la base; al elegirla el catálogo
 * pide solo los productos con `has_offer` (campo calculado de PostgREST:
 * precio promocional o alguna variante con precio tachado).
 */
export const OFFERS_CATEGORY_ID = '__offers__';
export const OFFERS_CATEGORY_NAME = 'Ofertas';

/** Inserta la pestaña Ofertas justo después de "Ver todos" (o al inicio). */
export function withOffersTab<T extends { id: string; name: string; isViewAll?: boolean }>(
  categories: T[],
  show: boolean
): (T | { id: string; name: string })[] {
  if (!show) return categories;
  const pill = { id: OFFERS_CATEGORY_ID, name: OFFERS_CATEGORY_NAME };
  const isViewAll = (c: T) => !!c.isViewAll || /^ver todos$/i.test(c.name.trim());
  const idx = categories.findIndex(isViewAll);
  if (idx < 0) return [pill, ...categories];
  return [...categories.slice(0, idx + 1), pill, ...categories.slice(idx + 1)];
}
