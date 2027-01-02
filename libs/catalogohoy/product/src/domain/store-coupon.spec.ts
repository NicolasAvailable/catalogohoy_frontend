import {
  couponDiscountOf,
  couponStatus,
  normalizeCouponCode,
  StoreCoupon,
} from './store-coupon';

const base: StoreCoupon = {
  id: 1,
  code: 'VERANO20',
  name: 'Cupón VERANO20',
  valueType: 'percent',
  value: 20,
  minOrder: 0,
  usageLimit: null,
  usageCount: 0,
  startsAt: null,
  endsAt: null,
  isActive: true,
};

describe('store-coupon', () => {
  it('calcula el descuento en % y en monto fijo', () => {
    expect(couponDiscountOf('percent', 20, 50)).toBe(10);
    expect(couponDiscountOf('percent', 15, 33.33)).toBe(5);
    expect(couponDiscountOf('fixed', 5, 50)).toBe(5);
  });

  it('nunca descuenta más que el subtotal', () => {
    expect(couponDiscountOf('fixed', 80, 50)).toBe(50);
    expect(couponDiscountOf('percent', 150, 40)).toBe(40);
    expect(couponDiscountOf('percent', 20, 0)).toBe(0);
  });

  it('estado del cupón', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    expect(couponStatus(base, now)).toBe('active');
    expect(couponStatus({ ...base, isActive: false }, now)).toBe('paused');
    expect(couponStatus({ ...base, endsAt: '2026-12-01T00:00:00Z' }, now)).toBe('expired');
    expect(couponStatus({ ...base, startsAt: '2027-01-01T00:00:00Z' }, now)).toBe('scheduled');
    expect(couponStatus({ ...base, usageLimit: 3, usageCount: 3 }, now)).toBe('used_up');
  });

  it('normaliza el código', () => {
    expect(normalizeCouponCode(' verano 20 ')).toBe('VERANO20');
    expect(normalizeCouponCode('')).toBe('');
  });
});
