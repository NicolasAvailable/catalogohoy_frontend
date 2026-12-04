import { Order, OrderItem } from './order';
import { buildStatusDefs } from './order-stage';
import { buildProductSales, matchHandwrittenProduct, SalesCatalogProduct } from './product-sales';

const defs = buildStatusDefs([]);

const catalog: SalesCatalogProduct[] = [
  { id: 98896, name: 'POWER BANK 10000 MAH JOYFAR*', sku: null, photo: 'joyfar.webp' },
  { id: 98898, name: 'POWER BANK 10000 MAH VE 10 VEX V03*' },
  { id: 98897, name: 'POWER BANK 10000 MAH VE 10 VEX V15*' },
];

function line(partial: Partial<OrderItem>): OrderItem {
  return { productId: 98896, name: 'POWER BANK 10000 MAH JOYFAR*', price: 10, quantity: 1, total: 10, ...partial };
}

function order(id: number, partial: Partial<Order>, products: OrderItem[]): Order {
  return {
    id,
    orderNumber: id,
    name: `Cliente ${id}`,
    phone: '',
    status: 'credit',
    createdAt: `2026-11-${String(id % 28 + 1).padStart(2, '0')}T12:00:00Z`,
    products,
    ...partial,
  } as Order;
}

describe('matchHandwrittenProduct', () => {
  it('empareja un nombre escrito a mano con el único producto que calza', () => {
    expect(matchHandwrittenProduct('Power Bank Joyfar ', catalog)).toBe('98896');
  });

  it('no empareja si calzan varios productos', () => {
    expect(matchHandwrittenProduct('power bank', catalog)).toBeNull();
  });

  it('no empareja si no calza ninguno o el nombre es muy corto', () => {
    expect(matchHandwrittenProduct('caucho timsun', catalog)).toBeNull();
    expect(matchHandwrittenProduct('10', catalog)).toBeNull();
  });
});

describe('buildProductSales', () => {
  it('suma las líneas del catálogo y las escritas a mano en el mismo producto', () => {
    const orders = [
      order(651, { name: 'Zarell Miranda', phone: '+58 412 1234567' }, [
        line({ quantity: 1, total: 10 }),
        line({ productId: 98898, name: 'POWER BANK 10000 MAH VE 10 VEX V03*', quantity: 1, total: 16 }),
      ]),
      order(702, { name: 'soalex', phone: '' }, [
        line({ productId: '__custom__', name: 'Power Bank Joyfar ', quantity: 5, total: 50 }),
        line({ productId: 98898, name: 'POWER BANK 10000 MAH VE 10 VEX V03*', quantity: 8, total: 128 }),
      ]),
    ];

    const result = buildProductSales(orders, catalog, defs);
    const joyfar = result.find((p) => p.key === '98896')!;

    expect(joyfar.name).toBe('POWER BANK 10000 MAH JOYFAR*');
    expect(joyfar.quantity).toBe(6);
    expect(joyfar.handwrittenQuantity).toBe(5);
    expect(joyfar.orders).toBe(2);
    expect(joyfar.customers).toBe(2);
    expect(joyfar.rows.map((r) => r.orderNumber).sort()).toEqual([651, 702]);
    const handwritten = joyfar.rows.find((r) => r.orderNumber === 702)!;
    expect(handwritten.handwritten).toBe(true);
    expect(handwritten.lineName).toBe('Power Bank Joyfar');

    expect(result.find((p) => p.key === '98898')!.quantity).toBe(9);
  });

  it('deja aparte lo escrito a mano que no calza con el catálogo', () => {
    const result = buildProductSales(
      [order(1, {}, [line({ productId: '__custom__', name: 'Servicio de instalación', quantity: 2, total: 20 })])],
      catalog,
      defs
    );
    expect(result).toHaveLength(1);
    expect(result[0].isCustom).toBe(true);
    expect(result[0].name).toBe('Servicio de instalación');
  });

  it('agrupa por cliente con los últimos 7 dígitos del teléfono', () => {
    const result = buildProductSales(
      [
        order(1, { name: 'Ana', phone: '+58 412-555-1234' }, [line({ quantity: 2, total: 20 })]),
        order(2, { name: 'Ana P.', phone: '04125551234' }, [line({ quantity: 3, total: 30 })]),
      ],
      catalog,
      defs
    );
    expect(result[0].byCustomer).toHaveLength(1);
    expect(result[0].byCustomer[0].quantity).toBe(5);
    expect(result[0].byCustomer[0].orders).toBe(2);
  });

  it('una orden con el mismo producto en dos líneas cuenta como una fila', () => {
    const result = buildProductSales(
      [order(1, {}, [line({ quantity: 1, variantName: 'Negro' }), line({ quantity: 2, variantName: 'Blanco' })])],
      catalog,
      defs
    );
    expect(result[0].rows).toHaveLength(1);
    expect(result[0].rows[0].quantity).toBe(3);
    expect(result[0].rows[0].detail).toBe('Negro, Blanco');
  });
});
