import { Product } from './product.model';

/** Descuento masivo (Productos → Descuentos). `clear` quita las ofertas. */
export type ProductOfferMode = 'percent' | 'amount' | 'clear';

export interface ProductOfferResult {
  /** Productos dentro del alcance (todo el catálogo o las categorías). */
  total: number;
  /** Productos que cambian (o cambiarían, en la simulación). */
  changed: number;
  /** Productos que no cambian: el descuento dejaría el precio en 0 o ya lo tenían. */
  skipped: number;
  /** Hasta 3 ejemplos "precio normal → oferta" para la confirmación. */
  sample: { name: string; price: number; offer: number }[];
}

/** Producto en oferta, como lo lista la pestaña Descuentos. */
export interface ProductOfferRow {
  id: number;
  name: string;
  photo: string | null;
  /** Precio normal (tachado). Con variantes: el de la variante en oferta. */
  price: number;
  /** Precio de oferta. */
  offer: number;
  /** % de descuento redondeado (para la etiqueta "-20%"). */
  percent: number;
  /** Cuántas variantes están en oferta (0 = la oferta es del producto). */
  variantsOnOffer: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Precio de oferta desde un precio normal. `null` = no aplica (quedaría en 0
 *  o no baja). Misma regla que el RPC `apply_product_offer` y el Asistente. */
export function offerPriceFrom(
  base: number,
  mode: Exclude<ProductOfferMode, 'clear'>,
  value: number
): number | null {
  const v = mode === 'percent' ? round2(base * (1 - value / 100)) : round2(base - value);
  return v > 0 && v < base ? v : null;
}

type OfferSource = Pick<Product, 'price' | 'pricePromotional' | 'variants'>;

/** Mayor % de descuento del producto (producto o variantes visibles).
 *  `0` = no está en oferta. Alimenta la etiqueta "-20%" del catálogo. */
export function offerPercentOf(p: OfferSource): number {
  let best = 0;
  const price = Number(p.price) || 0;
  const promo = Number(p.pricePromotional) || 0;
  if (promo > 0 && promo < price) best = 1 - promo / price;
  for (const v of p.variants ?? []) {
    if (v.isHidden) continue;
    const cur = Number(v.price) || 0;
    const orig = Number(v.originalPrice) || 0;
    if (cur > 0 && orig > cur) best = Math.max(best, 1 - cur / orig);
  }
  return Math.round(best * 100);
}
