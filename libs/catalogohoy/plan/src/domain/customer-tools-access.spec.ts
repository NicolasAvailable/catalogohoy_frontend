import { isCustomerToolsLocked } from './customer-tools-access';

describe('isCustomerToolsLocked', () => {
  it.each(['gratis', 'basico'])('bloquea %s', (id) => expect(isCustomerToolsLocked(id)).toBe(true));
  it.each(['pro', 'avanzado', 'enterprise'])('permite %s', (id) => expect(isCustomerToolsLocked(id)).toBe(false));
  it.each([undefined, null, ''])('no bloquea si el plan no cargó (%p)', (id) =>
    expect(isCustomerToolsLocked(id)).toBe(false));
});
