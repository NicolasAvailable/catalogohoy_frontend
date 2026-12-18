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
}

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
  };
}

/** ¿Este pedido pide comprobante? A crédito nunca (no está pagando ahora). */
export function paymentProofApplies(
  config: PaymentProofConfig | null | undefined,
  paymentMethod: string | null | undefined,
  isCredit = false
): boolean {
  if (!config?.enabled || isCredit) return false;
  if (!config.methods.length) return true;
  return !!paymentMethod && config.methods.includes(paymentMethod);
}
