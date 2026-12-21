import { idleStock } from './idle-stock';

const p = (id: string, stock: number | null, cost: number | null, price = 10) => ({ id, name: id, photo: null, stock, cost, price });

describe('idleStock', () => {
  it('deja solo productos con stock que no se vendieron, valorados a costo o precio', () => {
    const rows = idleStock([p('a', 5, 2), p('b', 3, null, 20), p('c', 0, 1), p('d', null, 1), p('e', 4, 1)], new Set(['e']));
    expect(rows.map((r) => r.id)).toEqual(['b', 'a']);
    expect(rows[0]).toMatchObject({ value: 60, valuedAtCost: false });
    expect(rows[1]).toMatchObject({ value: 10, valuedAtCost: true });
  });
});
