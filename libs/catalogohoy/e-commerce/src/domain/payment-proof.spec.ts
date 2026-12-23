import {
  DEFAULT_PAYMENT_PROOF,
  parsePaymentProofConfig,
  paymentProofApplies,
} from '@catalogohoy/ecommerce-config';

describe('payment proof config (CAT-192)', () => {
  it('parsea ausente/legacy como apagado', () => {
    expect(parsePaymentProofConfig(undefined)).toEqual(DEFAULT_PAYMENT_PROOF);
    expect(parsePaymentProofConfig('x')).toEqual(DEFAULT_PAYMENT_PROOF);
    expect(
      parsePaymentProofConfig({ enabled: true, required: 'yes', methods: ['Pago móvil', 3, ' '] })
    ).toEqual({ enabled: true, required: false, methods: ['Pago móvil'] });
  });

  it('aplica solo si está activo, no es a crédito y el método coincide', () => {
    const all = { enabled: true, required: true, methods: [] };
    const pm = { enabled: true, required: false, methods: ['Pago móvil'] };
    expect(paymentProofApplies(DEFAULT_PAYMENT_PROOF, 'Pago móvil')).toBe(false);
    expect(paymentProofApplies(all, '')).toBe(true);
    expect(paymentProofApplies(all, 'Efectivo', true)).toBe(false);
    expect(paymentProofApplies(pm, 'Pago móvil')).toBe(true);
    expect(paymentProofApplies(pm, 'Efectivo')).toBe(false);
    expect(paymentProofApplies(pm, '')).toBe(false);
  });
});
