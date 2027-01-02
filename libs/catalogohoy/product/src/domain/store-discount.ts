/**
 * Descuentos de la tienda (Productos → Descuentos), estilo TakeApp: una lista
 * de descuentos con un tipo cada uno. Viven en `tenant_discounts`.
 *
 *  - code          Código de descuento: el comprador escribe un cupón.
 *  - order_value   Descuento por valor del pedido: automático en el checkout
 *                  cuando el pedido llega a la compra mínima.
 *  - automatic     Descuento automático: pone en oferta (precio tachado) los
 *                  productos de su alcance mientras está vigente.
 *  - free_shipping Entrega gratuita: el envío sale gratis si se cumplen los
 *                  requisitos.
 *  - package / bogo  Paquete y "Compra X lleva Y" (fase 2).
 */
import { couponDiscountOf, CouponValueType } from './store-coupon';

export type DiscountType =
  | 'code'
  | 'order_value'
  | 'automatic'
  | 'package'
  | 'bogo'
  | 'free_shipping';

/** order = todo el pedido (cupón / valor del pedido), all = todos los
 *  productos (automático), products / categories = solo esos. */
export type DiscountAppliesTo = 'order' | 'all' | 'products' | 'categories';

export interface StoreDiscount {
  id: number;
  type: DiscountType;
  /** Título que ve el comprador (y que sale en la orden). */
  name: string;
  /** Solo en type='code' (MAYÚSCULAS). */
  code: string | null;
  valueType: CouponValueType;
  value: number;
  appliesTo: DiscountAppliesTo;
  /** Ids de productos o categorías según appliesTo. */
  targetIds: number[];
  /** Compra mínima (subtotal). 0 = sin mínimo. */
  minOrder: number;
  /** Mínimo de artículos en el pedido. 0 = sin mínimo. */
  minItems: number;
  freeShipping: boolean;
  /** Máximo de usos en total. null = ilimitado. */
  usageLimit: number | null;
  usageLimitPerCustomer: number | null;
  /** Tope del monto total descontado con este descuento. */
  maxDiscountTotal: number | null;
  usageCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  /** Descuento automático: cuántos productos puso en oferta (null = ninguno). */
  appliedCount: number | null;
}

export type StoreDiscountInput = Omit<StoreDiscount, 'id' | 'usageCount' | 'appliedCount'>;

export interface DiscountTypeInfo {
  type: DiscountType;
  title: string;
  description: string;
  icon: string;
  /** Emoji del selector y de la lista (como TakeApp). */
  emoji: string;
  /** false = "Próximamente" en el selector. */
  available: boolean;
}

/** Tipos del modal "Crear descuento", en el orden de TakeApp. Los textos son
 *  claves de i18n. */
export const DISCOUNT_TYPES: DiscountTypeInfo[] = [
  {
    type: 'code',
    title: 'Código de descuento',
    description: 'El cliente escribe un código en el checkout y se le descuenta.',
    icon: 'ticket',
    emoji: '🔑',
    available: true,
  },
  {
    type: 'order_value',
    title: 'Descuento por valor del pedido',
    description: 'Se aplica solo cuando el pedido llega a una compra mínima.',
    icon: 'receipt',
    emoji: '🛒',
    available: true,
  },
  {
    type: 'automatic',
    title: 'Descuento automático',
    description: 'Pone en oferta todos los productos, o los que elijas, mientras esté activo.',
    icon: 'zap',
    emoji: '🏷️',
    available: true,
  },
  {
    type: 'package',
    title: 'Descuento por paquete',
    description: 'Un precio especial al comprar varios productos juntos.',
    icon: 'package',
    emoji: '🛍️',
    available: false,
  },
  {
    type: 'bogo',
    title: 'Compra X y lleva Y',
    description: 'Al comprar unos productos, el cliente se lleva otros gratis o con descuento.',
    icon: 'gift',
    emoji: '🎁',
    available: false,
  },
  {
    type: 'free_shipping',
    title: 'Entrega gratuita',
    description: 'El envío sale gratis cuando el pedido cumple los requisitos.',
    icon: 'truck',
    emoji: '🚚',
    available: true,
  },
];

export function discountTypeInfo(type: DiscountType): DiscountTypeInfo {
  return DISCOUNT_TYPES.find((t) => t.type === type) ?? DISCOUNT_TYPES[0];
}

export type DiscountStatus = 'active' | 'paused' | 'expired' | 'scheduled' | 'used_up';

export function discountStatus(
  d: Pick<StoreDiscount, 'isActive' | 'startsAt' | 'endsAt' | 'usageLimit' | 'usageCount'>,
  now = new Date()
): DiscountStatus {
  if (!d.isActive) return 'paused';
  if (d.endsAt && new Date(d.endsAt) < now) return 'expired';
  if (d.startsAt && new Date(d.startsAt) > now) return 'scheduled';
  if (d.usageLimit !== null && d.usageCount >= d.usageLimit) return 'used_up';
  return 'active';
}

/** Código aleatorio legible (sin 0/O ni 1/I), ej. "K7PX2M9A". */
export function generateDiscountCode(length = 8, rand: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[Math.floor(rand() * alphabet.length)];
  return out;
}

/** Descuento automático del checkout (los que trae get_public_catalog). */
export interface PublicAutoDiscount {
  id: number;
  name: string;
  /** DiscountType (string: viene tal cual del catálogo público). */
  type: string;
  valueType: CouponValueType;
  value: number;
  minOrder: number;
  minItems: number;
  freeShipping: boolean;
}

export interface CartTotals {
  subtotal: number;
  items: number;
}

export function meetsRequirements(d: Pick<PublicAutoDiscount, 'minOrder' | 'minItems'>, cart: CartTotals): boolean {
  return cart.subtotal > 0 && cart.subtotal >= (d.minOrder || 0) && cart.items >= (d.minItems || 0);
}

/**
 * El mejor descuento por valor del pedido que cumple el carrito (no se
 * acumulan: gana el que más descuenta). null si ninguno aplica.
 */
export function bestOrderValueDiscount(
  discounts: PublicAutoDiscount[],
  cart: CartTotals
): { discount: PublicAutoDiscount; amount: number } | null {
  let best: { discount: PublicAutoDiscount; amount: number } | null = null;
  for (const d of discounts) {
    if (d.type !== 'order_value' || !meetsRequirements(d, cart)) continue;
    const amount = couponDiscountOf(d.valueType, d.value, cart.subtotal);
    if (amount > 0 && (!best || amount > best.amount)) best = { discount: d, amount };
  }
  return best;
}

/** El descuento de entrega gratuita que cumple el carrito, si hay. */
export function freeShippingDiscount(
  discounts: PublicAutoDiscount[],
  cart: CartTotals
): PublicAutoDiscount | null {
  return discounts.find((d) => d.type === 'free_shipping' && meetsRequirements(d, cart)) ?? null;
}

/** Lo que falta para el próximo descuento (para el aviso "Te faltan $5 para…"). */
export function nextDiscountHint(
  discounts: PublicAutoDiscount[],
  cart: CartTotals
): { discount: PublicAutoDiscount; missing: number } | null {
  let next: { discount: PublicAutoDiscount; missing: number } | null = null;
  for (const d of discounts) {
    if (d.type !== 'order_value' && d.type !== 'free_shipping') continue;
    if (meetsRequirements(d, cart) || !(d.minOrder > 0) || cart.items < (d.minItems || 0)) continue;
    const missing = Math.round((d.minOrder - cart.subtotal) * 100) / 100;
    if (missing > 0 && (!next || missing < next.missing)) next = { discount: d, missing };
  }
  return next;
}

/** Mapea una fila de get_public_catalog → discounts. */
export function toPublicAutoDiscount(r: Record<string, unknown>): PublicAutoDiscount {
  return {
    id: Number(r['id']),
    name: String(r['name'] ?? ''),
    type: String(r['type'] ?? ''),
    valueType: r['value_type'] === 'fixed' ? 'fixed' : 'percent',
    value: Number(r['value']) || 0,
    minOrder: Number(r['min_order']) || 0,
    minItems: Number(r['min_items']) || 0,
    freeShipping: !!r['free_shipping'] || r['type'] === 'free_shipping',
  };
}
