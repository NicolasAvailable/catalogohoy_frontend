import { orderCustomerExtras } from './order-customer-fields';

const on = { visible: true, required: true };
const optional = { visible: true, required: false };
const off = { visible: false, required: false };
const order = { email: ' ana@test.com ', shippingAddress: ' Av. Bolívar, local 3 ' };

describe('orderCustomerExtras', () => {
  it('devuelve los campos activos, sean obligatorios u opcionales', () => {
    expect(orderCustomerExtras(order, { address: on, email: optional })).toEqual({
      address: 'Av. Bolívar, local 3',
      email: 'ana@test.com',
    });
  });

  it('omite los campos apagados o nunca configurados', () => {
    const none = { address: null, email: null };
    expect(orderCustomerExtras(order, { address: off, email: off })).toEqual(none);
    expect(orderCustomerExtras(order, {})).toEqual(none);
    expect(orderCustomerExtras(order, null)).toEqual(none);
  });

  it('omite los campos activos que la orden no trae', () => {
    expect(
      orderCustomerExtras({ email: null, shippingAddress: '  ' }, { address: on, email: on })
    ).toEqual({ address: null, email: null });
  });
});
