import { metricsPageLock } from './metrics-access';

describe('metricsPageLock', () => {
  it('gratis bloquea todo', () => {
    expect(metricsPageLock('sales', { id: 'gratis', isFree: true })).toBe('paid');
  });
  it('básico ve Ventas y Visitas; Visión general y Productos piden Pro', () => {
    const basico = { id: 'basico', isFree: false };
    expect(metricsPageLock('sales', basico)).toBeNull();
    expect(metricsPageLock('visits', basico)).toBeNull();
    expect(metricsPageLock('overview', basico)).toBe('pro');
    expect(metricsPageLock('products', basico)).toBe('pro');
  });
  it('pro y avanzado ven todo', () => {
    for (const id of ['pro', 'avanzado', 'enterprise']) {
      expect(metricsPageLock('overview', { id, isFree: false })).toBeNull();
    }
  });
});
