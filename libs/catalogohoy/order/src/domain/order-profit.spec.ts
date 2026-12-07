import { orderLineNetFactor, orderPriceAdjustment } from './order-profit';
import type { OrderItem } from './order';

const line = (total: number, quantity = 1): OrderItem =>
  ({ productId: 1, name: 'Producto', quantity, price: total / quantity, total } as unknown as OrderItem);

describe('orderPriceAdjustment (CAT-228)', () => {
  it('sin descuento → 0', () => {
    expect(orderPriceAdjustment({ products: [line(10)], totalUsd: 10 })).toBe(0);
  });

  it('descuento global del POS (10%) → −1', () => {
    // Las líneas guardan $10; el total cobrado quedó en $9.
    expect(orderPriceAdjustment({ products: [line(10)], totalUsd: 9 })).toBe(-1);
  });

  it('el envío no cuenta como recargo', () => {
    expect(orderPriceAdjustment({ products: [line(10)], totalUsd: 13, shippingFee: 3 })).toBe(0);
    expect(
      orderPriceAdjustment({ products: [line(10)], totalUsd: 12, shippingMethod: { name: 'Delivery', type: 'delivery', fee: 3 } })
    ).toBe(-1);
  });

  it('la comisión del vendedor no se confunde con un descuento', () => {
    // total neto = 10 − 2 de comisión
    expect(orderPriceAdjustment({ products: [line(10)], totalUsd: 8, commission: 2 })).toBe(0);
  });

  it('recargo del método de pago → positivo', () => {
    expect(orderPriceAdjustment({ products: [line(10)], totalUsd: 10.5 })).toBe(0.5);
  });

  it('ignora centavos de redondeo', () => {
    expect(orderPriceAdjustment({ products: [line(3.333), line(3.333), line(3.334)], totalUsd: 10.004 })).toBe(0);
  });
});

describe('orderLineNetFactor', () => {
  it('prorratea el descuento en las líneas', () => {
    expect(orderLineNetFactor({ products: [line(10), line(10)], totalUsd: 18 })).toBeCloseTo(0.9);
  });

  it('sin líneas o devoluciones → 1', () => {
    expect(orderLineNetFactor({ products: [], totalUsd: 0 })).toBe(1);
    expect(orderLineNetFactor({ products: [line(-10)], totalUsd: -10 })).toBe(1);
  });
});
