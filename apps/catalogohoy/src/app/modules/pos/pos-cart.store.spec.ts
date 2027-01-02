import { TestBed } from '@angular/core/testing';
import { PosCartStore, linesOverStock } from './pos-cart.store';

/** Cubre el descuento global del POS: porcentaje, monto fijo y sus bordes
 *  (clamp, exclusión mutua, nunca dejar el total en negativo). */
describe('PosCartStore — descuento global', () => {
  let store: InstanceType<typeof PosCartStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(PosCartStore);
    store.clear();
    // Dos líneas: subtotal = 100.
    store.addLine({ productId: 1, name: 'A', price: 60 });
    store.addLine({ productId: 2, name: 'B', price: 40 });
  });

  it('cupón: aplica su % o monto y se quita al cambiar el descuento a mano', () => {
    const c = { code: 'VERANO20', label: 'Cupón VERANO20', minOrder: 0 };
    store.setCoupon(c, 'percent', 20);
    expect(store.coupon()).toEqual(c);
    expect(store.discountAmount()).toBe(20);
    store.setCoupon(c, 'fixed', 15);
    expect(store.discountMode()).toBe('amount');
    expect(store.discountAmount()).toBe(15);
    store.setDiscountPercent(5);
    expect(store.coupon()).toBeNull();
    store.setCoupon(c, 'percent', 10);
    store.clearDiscount();
    expect(store.coupon()).toBeNull();
    expect(store.discountAmount()).toBe(0);
  });

  it('parte sin descuento', () => {
    expect(store.subtotal()).toBe(100);
    expect(store.discountAmount()).toBe(0);
    expect(store.total()).toBe(100);
    expect(store.discountMode()).toBe('percent');
  });

  it('aplica un porcentaje', () => {
    store.setDiscountPercent(15);
    expect(store.discountMode()).toBe('percent');
    expect(store.discountAmount()).toBe(15);
    expect(store.total()).toBe(85);
  });

  it('aplica un monto fijo', () => {
    store.setDiscountFixed(25);
    expect(store.discountMode()).toBe('amount');
    expect(store.discountAmount()).toBe(25);
    expect(store.total()).toBe(75);
  });

  it('el monto fijo nunca supera el subtotal (total no queda negativo)', () => {
    store.setDiscountFixed(500);
    expect(store.discountAmount()).toBe(100);
    expect(store.total()).toBe(0);
  });

  it('el porcentaje se clampa a 0–100', () => {
    store.setDiscountPercent(150);
    expect(store.discountAmount()).toBe(100);
    store.setDiscountPercent(-10);
    expect(store.discountAmount()).toBe(0);
  });

  it('cambiar de monto fijo a porcentaje limpia el monto fijo (excluyentes)', () => {
    store.setDiscountFixed(25);
    store.setDiscountPercent(10);
    expect(store.discountMode()).toBe('percent');
    expect(store.discountFixed()).toBe(0);
    expect(store.discountAmount()).toBe(10);
  });

  it('cambiar de porcentaje a monto fijo limpia el porcentaje (excluyentes)', () => {
    store.setDiscountPercent(10);
    store.setDiscountFixed(25);
    expect(store.discountMode()).toBe('amount');
    expect(store.discountPercent()).toBe(0);
    expect(store.discountAmount()).toBe(25);
  });

  it('clearDiscount quita cualquier descuento', () => {
    store.setDiscountFixed(25);
    store.clearDiscount();
    expect(store.discountMode()).toBe('percent');
    expect(store.discountAmount()).toBe(0);
    expect(store.total()).toBe(100);
  });
});

/** Variantes con tallas (color → talla): cada combinación es su propia línea,
 *  y la línea guarda variantId + size para que el RPC descuente esa talla. */
describe('PosCartStore — talla dentro de variante', () => {
  let store: InstanceType<typeof PosCartStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(PosCartStore);
    store.clear();
  });

  it('misma variante con distinta talla = líneas separadas', () => {
    store.addLine({ productId: 7, name: 'Franela', price: 10, variantId: 'negro', variantName: 'Negro', size: 'S' });
    store.addLine({ productId: 7, name: 'Franela', price: 10, variantId: 'negro', variantName: 'Negro', size: 'M' });
    store.addLine({ productId: 7, name: 'Franela', price: 10, variantId: 'negro', variantName: 'Negro', size: 'S' });
    const lines = store.lines();
    expect(lines.length).toBe(2);
    const s = lines.find((l) => l.size === 'S');
    expect(s?.quantity).toBe(2);
    expect(s?.variantId).toBe('negro');
  });
});

/** CAT-164: con stock limitado, el carrito no deja superar las unidades. */
describe('PosCartStore — tope de stock', () => {
  let store: InstanceType<typeof PosCartStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(PosCartStore);
    store.clear();
  });

  it('no deja sumar por encima del stock con +1', () => {
    expect(store.addLine({ productId: 1, name: 'A', price: 10, available: 1 })).toBe(true);
    expect(store.increment(store.lines()[0].key)).toBe(false);
    expect(store.lines()[0].quantity).toBe(1);
  });

  it('agregar de nuevo el mismo producto agotado avisa y no suma', () => {
    store.addLine({ productId: 1, name: 'A', price: 10, available: 1 });
    expect(store.addLine({ productId: 1, name: 'A', price: 10, available: 1 })).toBe(false);
    expect(store.count()).toBe(1);
  });

  it('setQuantity recorta al stock disponible', () => {
    store.addLine({ productId: 1, name: 'A', price: 10, available: 3 });
    expect(store.setQuantity(store.lines()[0].key, 5)).toBe(false);
    expect(store.lines()[0].quantity).toBe(3);
    expect(store.lines()[0].total).toBe(30);
  });

  it('líneas del mismo producto con distintos adicionales comparten el stock', () => {
    store.addLine({ productId: 1, name: 'A', price: 10, available: 2 });
    store.addLine({
      productId: 1,
      name: 'A',
      price: 12,
      available: 2,
      addons: [{ id: 'x', name: 'Extra', price: 2, quantity: 1 }],
    });
    expect(store.count()).toBe(2);
    expect(
      store.addLine({
        productId: 1,
        name: 'A',
        price: 12,
        available: 2,
        addons: [{ id: 'x', name: 'Extra', price: 2, quantity: 1 }],
      })
    ).toBe(false);
    expect(store.count()).toBe(2);
  });

  it('stock 0 no deja agregar', () => {
    expect(store.addLine({ productId: 1, name: 'A', price: 10, available: 0 })).toBe(false);
    expect(store.isEmpty()).toBe(true);
  });

  it('sin stock limitado (null) suma libremente', () => {
    store.addLine({ productId: 1, name: 'A', price: 10, available: null });
    store.addLine({ productId: 1, name: 'A', price: 10, available: null });
    expect(store.increment(store.lines()[0].key)).toBe(true);
    expect(store.count()).toBe(3);
  });

  it('linesOverStock detecta un carrito que quedó por encima', () => {
    store.addLine({ productId: 1, name: 'A', price: 10, available: 2, quantity: 2 });
    expect(linesOverStock(store.lines())).toEqual([]);
    const line = { ...store.lines()[0], available: 1 };
    expect(linesOverStock([line]).length).toBe(1);
  });
});
