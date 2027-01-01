/** CAT-192: comprobante de pago en el checkout público.
 *
 *  Vive dentro de `tenant_ecommerce_config.customer_fields.paymentProof`
 *  (sin columna propia, mismo truco que crédito/mostrar stock). Apagado por
 *  default: el checkout queda igual hasta que el comerciante lo activa. */
export interface PaymentProofConfig {
  /** Mostrar la pantalla "Subir comprobante de pago" después de "Realizar pedido". */
  enabled: boolean;
  /** true = el comprador no puede seguir sin subirlo; false = puede omitirlo. */
  required: boolean;
  /** Métodos de pago (por nombre) que piden comprobante. Vacío = todos. */
  methods: string[];
  /** Modo por método de pago (por nombre), elegido en cada método del editor.
   *  Cuando existe, manda sobre enabled/required/methods (que quedan como
   *  resumen y para configs viejas). Un método que no aparece = no se pide. */
  byMethod?: Record<string, PaymentProofMethodMode>;
}

export type PaymentProofMethodMode = 'optional' | 'required';
export type PaymentProofMode = 'off' | PaymentProofMethodMode;

export const DEFAULT_PAYMENT_PROOF: PaymentProofConfig = {
  enabled: false,
  required: false,
  methods: [],
};

/** Normaliza lo guardado en el jsonb (tolera ausente/legacy). */
export function parsePaymentProofConfig(raw: unknown): PaymentProofConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PAYMENT_PROOF };
  const r = raw as Record<string, unknown>;
  return {
    enabled: r['enabled'] === true,
    required: r['required'] === true,
    methods: Array.isArray(r['methods'])
      ? r['methods'].filter((m): m is string => typeof m === 'string' && !!m.trim())
      : [],
    ...(r['byMethod'] && typeof r['byMethod'] === 'object'
      ? { byMethod: parseByMethod(r['byMethod'] as Record<string, unknown>) }
      : {}),
  };
}

function parseByMethod(raw: Record<string, unknown>): Record<string, PaymentProofMethodMode> {
  const out: Record<string, PaymentProofMethodMode> = {};
  for (const [name, mode] of Object.entries(raw)) {
    if (name.trim() && (mode === 'optional' || mode === 'required')) out[name] = mode;
  }
  return out;
}

/** Qué pide este método: nada, opcional u obligatorio. A crédito nunca. */
export function paymentProofMode(
  config: PaymentProofConfig | null | undefined,
  paymentMethod: string | null | undefined,
  isCredit = false
): PaymentProofMode {
  if (!config || isCredit) return 'off';
  if (config.byMethod) {
    return (paymentMethod && config.byMethod[paymentMethod]) || 'off';
  }
  // Config anterior: un interruptor general + lista de métodos (vacía = todos).
  if (!config.enabled) return 'off';
  if (config.methods.length && (!paymentMethod || !config.methods.includes(paymentMethod))) {
    return 'off';
  }
  return config.required ? 'required' : 'optional';
}

/** Guarda el modo de un método y recalcula el resumen (enabled/required/methods).
 *  `allMethods` = métodos actuales, para pasar una config vieja a por-método. */
export function withPaymentProofMode(
  config: PaymentProofConfig,
  method: string,
  mode: PaymentProofMode,
  allMethods: string[]
): PaymentProofConfig {
  const byMethod: Record<string, PaymentProofMethodMode> = {};
  if (config.byMethod) {
    Object.assign(byMethod, config.byMethod);
  } else {
    for (const m of allMethods) {
      const current = paymentProofMode(config, m);
      if (current !== 'off') byMethod[m] = current;
    }
  }
  if (mode === 'off') delete byMethod[method];
  else byMethod[method] = mode;
  const modes = Object.values(byMethod);
  return {
    enabled: modes.length > 0,
    required: modes.includes('required'),
    methods: Object.keys(byMethod),
    byMethod,
  };
}

/** ¿Este pedido pide comprobante? A crédito nunca (no está pagando ahora). */
export function paymentProofApplies(
  config: PaymentProofConfig | null | undefined,
  paymentMethod: string | null | undefined,
  isCredit = false
): boolean {
  return paymentProofMode(config, paymentMethod, isCredit) !== 'off';
}
