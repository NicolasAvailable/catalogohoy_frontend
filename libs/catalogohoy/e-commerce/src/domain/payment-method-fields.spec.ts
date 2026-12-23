// paymentMethodFields vive en @catalogohoy/ecommerce-config (sin jest propio):
// se prueba acá, como ecommerce-config-service.spec. Se mockea core para no
// arrastrar PrimeNG/Supabase al importar el barrel de la lib.
jest.mock('@catalogohoy/core', () => ({
  SupabaseClientProvider: { getInstance: () => ({}) },
}));

import {
  customPaymentFields,
  missingRequiredPaymentFields,
  paymentInfoRows,
  paymentMethodFields,
  withCustomPaymentFields,
} from '@catalogohoy/ecommerce-config';

const keys = (name: string, country: string | boolean | null) =>
  paymentMethodFields(name, country).map((f) => f.key);
const required = (name: string, country: string | null) =>
  paymentMethodFields(name, country)
    .filter((f) => f.required)
    .map((f) => f.key);

describe('paymentMethodFields — transferencia por país', () => {
  it('Venezuela mantiene banco, cuenta, tipo, titular y cédula/RIF', () => {
    expect(keys('Transferencia', 'VE')).toEqual([
      'banco',
      'numeroCuenta',
      'tipoCuenta',
      'titular',
      'documento',
    ]);
    // compat: el booleano viejo isVenezuela sigue funcionando
    expect(keys('Transferencia', true)).toEqual(keys('Transferencia', 'VE'));
  });

  it('Ecuador ofrece cédula/RUC y correo; solo cuenta y titular son obligatorios', () => {
    const fields = paymentMethodFields('Transferencia bancaria', 'EC');
    expect(fields.find((f) => f.key === 'documento')?.label).toBe('Cédula / RUC');
    expect(required('Transferencia', 'EC')).toEqual(['numeroCuenta', 'titular']);
    expect(fields.find((f) => f.key === 'email')?.required).toBeFalsy();
  });

  it('en todos los países solo número de cuenta y titular son obligatorios', () => {
    for (const cc of ['VE', 'EC', 'CO', 'MX', 'US', 'PE']) {
      expect(required('Transferencia', cc).sort()).toEqual(['numeroCuenta', 'titular']);
    }
    // el resto de métodos no tiene obligatorios
    for (const n of ['Pago móvil', 'Zelle', 'Binance', 'PayPal', 'Nequi', 'Efectivo']) {
      expect(required(n, 'VE')).toEqual([]);
    }
  });

  it('México usa CLABE y EE.UU. ofrece routing number', () => {
    const mx = paymentMethodFields('Transferencia', 'mx');
    expect(mx.find((f) => f.key === 'numeroCuenta')?.label).toBe('CLABE interbancaria');
    expect(keys('Transferencia', 'US')).toContain('routing');
  });

  it('Colombia ofrece llave Bre-B opcional', () => {
    expect(keys('Transferencia', 'CO')).toContain('llave');
    expect(required('Transferencia', 'CO')).not.toContain('llave');
  });

  it('países sin set propio (o sin país) usan el genérico internacional', () => {
    expect(keys('Transferencia', 'PE')).toEqual(keys('Transferencia', null));
    expect(required('Transferencia', 'PE')).toEqual(['titular', 'numeroCuenta']);
    expect(keys('Transferencia', false)).toEqual(keys('Transferencia', null));
  });

  it('otros métodos no cambian con el país', () => {
    expect(keys('Zelle', 'EC')).toEqual(keys('Zelle', 'VE'));
  });
});

describe('missingRequiredPaymentFields', () => {
  const ec = paymentMethodFields('Transferencia', 'EC');

  it('no exige nada si el método no tiene datos cargados', () => {
    expect(missingRequiredPaymentFields(ec, {})).toEqual([]);
    expect(missingRequiredPaymentFields(ec, { banco: '  ' })).toEqual([]);
  });

  it('lista los obligatorios vacíos cuando hay datos a medias', () => {
    const missing = missingRequiredPaymentFields(ec, {
      banco: 'Pichincha',
      numeroCuenta: '2201234567',
      __adjustType: 'discount',
    }).map((f) => f.key);
    expect(missing).toEqual(['titular']);
  });

  it('pasa cuando están todos los obligatorios', () => {
    expect(
      missingRequiredPaymentFields(ec, {
        numeroCuenta: '2201234567',
        titular: 'Generación Fit',
      })
    ).toEqual([]);
  });
});

describe('campos propios del método', () => {
  it('se guardan en details.__custom y se leen de vuelta', () => {
    const d = withCustomPaymentFields({ titular: 'Ana' }, [
      { label: ' Código SWIFT ', value: 'PICHECEQ' },
      { label: '', value: '' }, // fila vacía: se descarta
    ]);
    expect(customPaymentFields(d)).toEqual([{ label: 'Código SWIFT', value: 'PICHECEQ' }]);
    expect(withCustomPaymentFields(d, [])).toEqual({ titular: 'Ana' });
    expect(customPaymentFields({ __custom: 'no-json' })).toEqual([]);
  });

  it('el checkout muestra los campos del país y después los propios', () => {
    const d = withCustomPaymentFields(
      { titular: 'Ana', numeroCuenta: '123', __adjustType: 'discount' },
      [{ label: 'Código SWIFT', value: 'PICHECEQ' }]
    );
    expect(paymentInfoRows('Transferencia', d, 'EC')).toEqual([
      { label: 'Número de cuenta', value: '123' },
      { label: 'Titular', value: 'Ana' },
      { label: 'Código SWIFT', value: 'PICHECEQ' },
    ]);
    expect(paymentInfoRows('Efectivo', {}, 'EC')).toEqual([]);
  });
});
