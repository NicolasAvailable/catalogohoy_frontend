import { defaultAmountUsd, PLAN_CYCLES } from '../plan-cycle.model';

describe('defaultAmountUsd', () => {
  it.each([
    ['basico', 32.37],
    ['pro', 53.97],
    ['avanzado', 80.97],
  ] as const)('sugiere el precio trimestral del checkout para %s', (tier, amount) => {
    expect(defaultAmountUsd(tier, 'quarterly')).toBe(amount);
  });

  it('no cambia los montos mensual y anual', () => {
    expect(defaultAmountUsd('pro', 'monthly')).toBe(19.99);
    expect(defaultAmountUsd('pro', 'annual')).toBe(119.94);
    expect(defaultAmountUsd('gratis', 'quarterly')).toBe(0);
  });

  it('muestra 10% OFF en trimestral', () => {
    expect(PLAN_CYCLES.find((c) => c.cycle === 'quarterly')?.badge).toBe('10% OFF');
  });
});
