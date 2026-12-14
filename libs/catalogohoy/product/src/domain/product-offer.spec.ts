import { offerPercentOf, offerPriceFrom } from './product-offer';

describe('offerPriceFrom', () => {
  it('descuenta un porcentaje con 2 decimales', () => {
    expect(offerPriceFrom(12, 'percent', 20)).toBe(9.6);
    expect(offerPriceFrom(9.99, 'percent', 15)).toBe(8.49);
  });
  it('descuenta un monto fijo', () => {
    expect(offerPriceFrom(10, 'amount', 2.5)).toBe(7.5);
  });
  it('no aplica si el precio quedaría en 0 o menos', () => {
    expect(offerPriceFrom(2, 'amount', 2)).toBeNull();
    expect(offerPriceFrom(2, 'amount', 5)).toBeNull();
  });
});

describe('offerPercentOf', () => {
  const variant = (price: number, originalPrice: number, isHidden = false) =>
    ({ id: 'v', name: 'v', price, originalPrice, photos: [], isHidden }) as never;

  it('usa el precio promocional del producto', () => {
    expect(offerPercentOf({ price: 10, pricePromotional: 8, variants: [] })).toBe(20);
  });
  it('sin oferta da 0', () => {
    expect(offerPercentOf({ price: 10, pricePromotional: 0, variants: [] })).toBe(0);
    expect(offerPercentOf({ price: 10, pricePromotional: 12, variants: [] })).toBe(0);
  });
  it('toma el mayor % entre las variantes visibles', () => {
    expect(
      offerPercentOf({
        price: 0,
        pricePromotional: 0,
        variants: [variant(16, 20), variant(10, 20, true), variant(14.4, 18)],
      })
    ).toBe(20);
  });
});
