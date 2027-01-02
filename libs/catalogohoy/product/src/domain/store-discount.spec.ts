import {
  bestOrderValueDiscount,
  discountStatus,
  freeShippingDiscount,
  generateDiscountCode,
  nextDiscountHint,
  PublicAutoDiscount,
  toPublicAutoDiscount,
} from './store-discount';

const d = (p: Partial<PublicAutoDiscount>): PublicAutoDiscount => ({
  id: 1,
  name: 'Desc',
  type: 'order_value',
  valueType: 'percent',
  value: 10,
  minOrder: 0,
  minItems: 0,
  freeShipping: false,
  ...p,
});

describe('store-discount', () => {
  it('genera códigos legibles de 8 caracteres', () => {
    const code = generateDiscountCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
  });

  it('estado: pausado, programado, vencido, agotado, activo', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const base = { isActive: true, startsAt: null, endsAt: null, usageLimit: null, usageCount: 0 };
    expect(discountStatus({ ...base, isActive: false }, now)).toBe('paused');
    expect(discountStatus({ ...base, startsAt: '2026-12-20T00:00:00Z' }, now)).toBe('scheduled');
    expect(discountStatus({ ...base, endsAt: '2026-12-01T00:00:00Z' }, now)).toBe('expired');
    expect(discountStatus({ ...base, usageLimit: 3, usageCount: 3 }, now)).toBe('used_up');
    expect(discountStatus(base, now)).toBe('active');
  });

  it('valor del pedido: gana el que más descuenta entre los que cumple', () => {
    const list = [
      d({ id: 1, minOrder: 50, value: 10 }),
      d({ id: 2, minOrder: 100, valueType: 'fixed', value: 15 }),
      d({ id: 3, type: 'free_shipping', minOrder: 20 }),
    ];
    expect(bestOrderValueDiscount(list, { subtotal: 40, items: 2 })).toBeNull();
    expect(bestOrderValueDiscount(list, { subtotal: 60, items: 2 })).toEqual({ discount: list[0], amount: 6 });
    expect(bestOrderValueDiscount(list, { subtotal: 120, items: 2 })?.discount.id).toBe(2);
  });

  it('respeta el mínimo de artículos', () => {
    const list = [d({ minItems: 3 })];
    expect(bestOrderValueDiscount(list, { subtotal: 100, items: 2 })).toBeNull();
    expect(bestOrderValueDiscount(list, { subtotal: 100, items: 3 })?.amount).toBe(10);
  });

  it('entrega gratuita y aviso de lo que falta', () => {
    const list = [d({ id: 9, type: 'free_shipping', minOrder: 30, name: 'Envío gratis' })];
    expect(freeShippingDiscount(list, { subtotal: 25, items: 1 })).toBeNull();
    expect(nextDiscountHint(list, { subtotal: 25, items: 1 })).toEqual({ discount: list[0], missing: 5 });
    expect(freeShippingDiscount(list, { subtotal: 30, items: 1 })?.id).toBe(9);
    expect(nextDiscountHint(list, { subtotal: 30, items: 1 })).toBeNull();
  });

  it('mapea la fila de get_public_catalog', () => {
    expect(
      toPublicAutoDiscount({ id: '4', name: 'X', type: 'free_shipping', value_type: 'percent', value: '0', min_order: '25', min_items: null })
    ).toEqual(d({ id: 4, name: 'X', type: 'free_shipping', value: 0, minOrder: 25, freeShipping: true }));
  });
});
