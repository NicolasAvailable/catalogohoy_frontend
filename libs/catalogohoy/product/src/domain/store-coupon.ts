/**
 * Cupón de la tienda (Productos → Descuentos → Cupones). Vive en la tabla
 * `tenant_discounts` con `type = 'code'`. El comprador lo escribe en el
 * checkout (o el vendedor en el POS) y la orden guarda `discount_code`,
 * `discount_amount` y `discount_label`.
 */
export type CouponValueType = 'percent' | 'fixed';

export interface StoreCoupon {
  id: number;
  /** Código que escribe el comprador (se guarda en MAYÚSCULAS). */
  code: string;
  /** Nombre interno / etiqueta que sale en la orden. */
  name: string;
  valueType: CouponValueType;
  value: number;
  /** Compra mínima (subtotal de productos). 0 = sin mínimo. */
  minOrder: number;
  /** Máximo de usos. null = ilimitado. */
  usageLimit: number | null;
  usageCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
}

export type StoreCouponInput = Omit<StoreCoupon, 'id' | 'usageCount'>;

/** Estado visible del cupón en la lista. */
export function couponStatus(c: StoreCoupon, now = new Date()): 'active' | 'paused' | 'expired' | 'scheduled' | 'used_up' {
  if (!c.isActive) return 'paused';
  if (c.endsAt && new Date(c.endsAt) < now) return 'expired';
  if (c.startsAt && new Date(c.startsAt) > now) return 'scheduled';
  if (c.usageLimit !== null && c.usageCount >= c.usageLimit) return 'used_up';
  return 'active';
}

/** Monto que descuenta el cupón sobre un subtotal (espejo de
 *  `coupon_discount_amount` en SQL): nunca más que el subtotal. */
export function couponDiscountOf(
  valueType: CouponValueType,
  value: number,
  subtotal: number
): number {
  const base = Math.max(0, subtotal || 0);
  const raw =
    valueType === 'percent'
      ? Math.round(base * Math.min(Math.max(value, 0), 100)) / 100
      : Math.round(Math.max(value, 0) * 100) / 100;
  return Math.min(base, raw);
}

/** Normaliza lo que escribe el usuario: sin espacios y en mayúsculas. */
export function normalizeCouponCode(code: string): string {
  return (code ?? '').replace(/\s+/g, '').toUpperCase();
}
