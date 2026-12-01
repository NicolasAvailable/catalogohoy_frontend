// CAT-209: con una categoría elegida y orden manual, el catálogo sale en el
// orden propio de la categoría (`product_categories.category_position`), con
// el orden global como desempate. Con otro orden (nombre/precio) se mantiene la
// consulta normal sobre `products`.

jest.mock('@catalogohoy/core', () => {
  const fakeClient = { from: jest.fn(), rpc: jest.fn() };
  return {
    SupabaseClientProvider: {
      getInstance: () => fakeClient,
      create: () => fakeClient,
    },
    __fakeClient: fakeClient,
  };
});

import { EcommerceService } from './ecommerce.service';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { __fakeClient } = jest.requireMock('@catalogohoy/core') as {
  __fakeClient: { from: jest.Mock };
};

const product = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  name: `P${id}`,
  price: 1,
  stock: 5,
  photos: [],
  product_categories: [{ categories: { id: 7, name: 'Cat' } }],
  is_sold_out: false,
  is_hidden: false,
  is_sized: false,
  sizes: [],
  is_variant: false,
  variants: [],
  ...extra,
});

function buildChain(result: { data: unknown[]; count: number }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chain: any = {};
  for (const m of ['select', 'eq', 'or', 'order', 'range', 'filter']) {
    chain[m] = jest.fn(() => chain);
  }
  chain.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ ...result, error: null }).then(resolve);
  return chain;
}

describe('EcommerceService.getProducts — orden por categoría', () => {
  beforeEach(() => __fakeClient.from.mockReset());

  it('reads from product_categories ordered by category_position, then global position', async () => {
    const chain = buildChain({
      data: [
        { product_id: 3, products: product(3) },
        { product_id: 1, products: product(1) },
      ],
      count: 2,
    });
    __fakeClient.from.mockReturnValue(chain);

    const res = await new EcommerceService().getProducts(
      's', undefined, '7', undefined, 1, 20, '10'
    );

    expect(__fakeClient.from).toHaveBeenCalledWith('product_categories');
    expect(chain.eq).toHaveBeenCalledWith('category_id', '7');
    expect(chain.eq).toHaveBeenCalledWith('products.tenant_id', '10');
    expect(chain.eq).toHaveBeenCalledWith('products.is_hidden', false);
    expect(chain.order.mock.calls).toEqual([
      ['category_position', { ascending: true, nullsFirst: false }],
      ['products(position)', { ascending: true }],
      ['product_id', { ascending: true }],
    ]);
    expect(chain.range).toHaveBeenCalledWith(0, 19);
    expect(res.isRight()).toBe(true);
    if (res.isRight()) {
      expect(res.value.productList.products.map((p) => String(p.id))).toEqual([
        '3', '1',
      ]);
      expect(res.value.productList.products[0].categoryList.ids.map(String)).toEqual(['7']);
      expect(res.value.totalCount).toBe(2);
    }
  });

  it('applies search and hide-sold-out on the embedded product', async () => {
    const chain = buildChain({ data: [], count: 0 });
    __fakeClient.from.mockReturnValue(chain);

    await new EcommerceService().getProducts(
      's', 'negro', '7', undefined, 1, 20, '10', undefined, true
    );

    expect(chain.eq).toHaveBeenCalledWith('products.is_sold_out', false);
    expect(chain.or).toHaveBeenCalledWith(
      'stock.is.null,stock.gt.0,and(is_variant.eq.true,sell_base.eq.false)',
      { referencedTable: 'products' }
    );
    expect(chain.filter).toHaveBeenCalledWith(
      'products.search_blob', 'imatch', expect.any(String)
    );
  });

  it('keeps the products query when sorting by name/price', async () => {
    const chain = buildChain({ data: [], count: 0 });
    __fakeClient.from.mockReturnValue(chain);

    await new EcommerceService().getProducts(
      's', undefined, '7', 'price_asc', 1, 20, '10'
    );

    expect(__fakeClient.from).toHaveBeenCalledWith('products');
    expect(chain.eq).toHaveBeenCalledWith('product_categories.category_id', '7');
  });
});
