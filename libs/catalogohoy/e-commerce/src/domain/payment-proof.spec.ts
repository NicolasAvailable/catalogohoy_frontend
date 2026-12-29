import {
  DEFAULT_PAYMENT_PROOF,
  parsePaymentProofConfig,
  paymentProofApplies,
  paymentProofMode,
  withPaymentProofMode,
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

  it('por método: cada método tiene su modo (obligatorio / opcional / no se pide)', () => {
    const cfg = parsePaymentProofConfig({
      enabled: true, required: true, methods: ['Pago móvil', 'Zelle'],
      byMethod: { 'Pago móvil': 'required', Zelle: 'optional', Efectivo: 'nope' },
    });
    expect(cfg.byMethod).toEqual({ 'Pago móvil': 'required', Zelle: 'optional' });
    expect(paymentProofMode(cfg, 'Pago móvil')).toBe('required');
    expect(paymentProofMode(cfg, 'Zelle')).toBe('optional');
    expect(paymentProofMode(cfg, 'Efectivo')).toBe('off');
    expect(paymentProofMode(cfg, 'Pago móvil', true)).toBe('off');
  });

  it('cambiar un método pasa la config vieja a por-método sin perder los demás', () => {
    const legacy = { enabled: true, required: true, methods: [] };
    const next = withPaymentProofMode(legacy, 'Zelle', 'optional', ['Pago móvil', 'Zelle', 'Efectivo']);
    expect(next.byMethod).toEqual({ 'Pago móvil': 'required', Zelle: 'optional', Efectivo: 'required' });
    const off = withPaymentProofMode(next, 'Efectivo', 'off', []);
    expect(off.byMethod).toEqual({ 'Pago móvil': 'required', Zelle: 'optional' });
    expect(off).toMatchObject({ enabled: true, required: true, methods: ['Pago móvil', 'Zelle'] });
    const none = withPaymentProofMode(withPaymentProofMode(off, 'Pago móvil', 'off', []), 'Zelle', 'off', []);
    expect(none).toMatchObject({ enabled: false, required: false, methods: [], byMethod: {} });
    expect(paymentProofApplies(none, 'Zelle')).toBe(false);
  });
});
