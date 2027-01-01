export interface WhatsappButton {
  name: string;
  number: string;
}

export type PaymentMethod =
  | 'efectivo'
  | 'transferencia'
  | 'tarjeta_credito'
  | 'pago_movil'
  | 'binance'
  | 'zelle'
  | 'paypal';

export const THEME_COLORS: { name: string; value: string }[] = [
  { name: 'Azul', value: '#3b82f6' },
  { name: 'Indigo', value: '#6366f1' },
  { name: 'Violeta', value: '#8b5cf6' },
  { name: 'Verde', value: '#10b981' },
  { name: 'Menta', value: '#14b8a6' },
  { name: 'Naranja', value: '#f97316' },
  { name: 'Amarillo', value: '#eab308' },
  { name: 'Salmon', value: '#fb7185' },
  { name: 'Rosa', value: '#ec4899' },
  { name: 'Magenta', value: '#d946ef' },
  { name: 'Lila', value: '#a78bfa' },
  { name: 'Lavanda', value: '#c4b5fd' },
  { name: 'Negro', value: '#171717' },
  { name: 'Gris', value: '#6b7280' },
];

export const PAYMENT_METHOD_OPTIONS: { label: string; value: PaymentMethod }[] =
  [
    { label: 'Efectivo', value: 'efectivo' },
    { label: 'Transferencia', value: 'transferencia' },
    { label: 'Tarjeta de crédito', value: 'tarjeta_credito' },
    { label: 'Pago móvil', value: 'pago_movil' },
    { label: 'Binance', value: 'binance' },
    { label: 'Zelle', value: 'zelle' },
    { label: 'PayPal', value: 'paypal' },
  ];

export const DEFAULT_PAYMENT_METHODS: { name: string; icon: string }[] = [
  { name: 'Efectivo', icon: 'banknote' },
  { name: 'Pago movil', icon: 'smartphone' },
  { name: 'PayPal', icon: 'globe' },
  { name: 'Transferencia', icon: 'building' },
  { name: 'Zelle', icon: 'dollar-sign' },
  { name: 'Binance', icon: 'coins' },
  { name: 'Tarjeta de credito', icon: 'credit-card' },
];

export const VENEZUELAN_STATES: string[] = [
  'Amazonas',
  'Anzoátegui',
  'Apure',
  'Aragua',
  'Barinas',
  'Bolívar',
  'Carabobo',
  'Cojedes',
  'Delta Amacuro',
  'Distrito Capital',
  'Falcón',
  'Guárico',
  'Lara',
  'Mérida',
  'Miranda',
  'Monagas',
  'Nueva Esparta',
  'Portuguesa',
  'Sucre',
  'Táchira',
  'Trujillo',
  'Vargas',
  'Yaracuy',
  'Zulia',
];

export interface PaymentMethodEntity {
  id: number;
  tenantId: number;
  name: string;
  icon: string;
  isActive: boolean;
  createdAt: string;
  /** Datos del método (banco, cuenta, titular…) keyed por campo. Se muestran
   *  en el checkout cuando el cliente elige ese método. */
  details: Record<string, string>;
}

/** Un campo configurable de un método de pago. */
export interface PaymentFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  /** Obligatorio: si el comerciante carga datos del método, este campo no
   *  puede quedar vacío (el panel bloquea el guardado y lo marca con *). */
  required?: boolean;
}

/**
 * Campos por "tipo" de método de pago. Los métodos se crean con nombre libre,
 * así que el tipo se infiere del nombre (ver detectPaymentMethodType). Los
 * métodos que no matchean ningún tipo conocido usan 'otro' (texto libre).
 */
export const PAYMENT_METHOD_FIELDS: Record<string, PaymentFieldDef[]> = {
  // Set de Venezuela (el resto de países: TRANSFER_FIELDS_BY_COUNTRY).
  transferencia: [
    { key: 'banco', label: 'Banco', placeholder: 'Ej: Mercantil' },
    { key: 'numeroCuenta', label: 'Número de cuenta', placeholder: 'Ej: 0105-1234-56-7890123456', required: true },
    { key: 'tipoCuenta', label: 'Tipo de cuenta', placeholder: 'Corriente / Ahorro' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular', required: true },
    { key: 'documento', label: 'Cédula / RIF', placeholder: 'Ej: V-12.345.678' },
  ],
  // Transferencia en países sin set propio (ver TRANSFER_FIELDS_BY_COUNTRY):
  // titular y cuenta obligatorios, el resto opcional.
  transferencia_intl: [
    { key: 'banco', label: 'Banco', placeholder: 'Nombre del banco' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular', required: true },
    { key: 'numeroCuenta', label: 'Número de cuenta', placeholder: 'Ej: IBAN / número de cuenta', required: true },
    { key: 'tipoCuenta', label: 'Tipo de cuenta', placeholder: 'Ahorros / Corriente' },
    { key: 'documento', label: 'Documento del titular', placeholder: 'DNI / RUT / cédula' },
    { key: 'email', label: 'Correo para el comprobante', placeholder: 'Ej: pagos@tienda.com' },
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Datos adicionales para la transferencia', multiline: true },
  ],
  pago_movil: [
    { key: 'telefono', label: 'Teléfono', placeholder: 'Ej: 0414-1234567' },
    { key: 'banco', label: 'Banco', placeholder: 'Ej: Banesco' },
    { key: 'documento', label: 'Cédula', placeholder: 'Ej: V-12.345.678' },
  ],
  zelle: [
    { key: 'email', label: 'Correo (email)', placeholder: 'Ej: pagos@tienda.com' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular' },
  ],
  // Billeteras móviles de LATAM (Nequi, Daviplata, Yape, Plin, SINPE Móvil,
  // Yappy, Tigo Money, DeUna, tPago…): el cliente paga a un número/@alias.
  billetera: [
    { key: 'telefono', label: 'Teléfono / @usuario', placeholder: 'Ej: 0412-1234567 o @usuario' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular' },
    { key: 'documento', label: 'Documento (opcional)', placeholder: 'Cédula / DNI / RUT' },
  ],
  // Mercado Pago: alias/CVU o link de cobro.
  mercadopago: [
    { key: 'numeroCuenta', label: 'Alias / CVU', placeholder: 'Ej: mi.tienda.mp o CVU' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular' },
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'O pega tu link de cobro', multiline: true },
  ],
  binance: [
    { key: 'email', label: 'Correo / Pay ID', placeholder: 'Email o ID de Binance Pay' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre (opcional)' },
  ],
  paypal: [
    { key: 'email', label: 'Correo / Enlace', placeholder: 'Email o paypal.me/tutienda' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre (opcional)' },
  ],
  efectivo: [
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Ej: Pagás al recibir el pedido', multiline: true },
  ],
  tarjeta_credito: [
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Cómo pagar con tarjeta', multiline: true },
  ],
  // Método libre: mismos campos que una transferencia (titular, cuenta e
  // instrucciones). Todos opcionales — en el checkout solo se muestran los que
  // el comerciante completa, así "otro" sirve tanto para un pago adelantado /
  // transferencia como para métodos con una sola instrucción.
  otro: [
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular (opcional)' },
    { key: 'numeroCuenta', label: 'Número de cuenta', placeholder: 'N° de cuenta / celular (opcional)' },
    { key: 'instrucciones', label: 'Datos / instrucciones', placeholder: 'Datos que el cliente necesita para pagar', multiline: true },
  ],
};

/** Marcas de billeteras móviles de LATAM → tipo 'billetera' (campos: teléfono
 *  o @usuario + titular). Se matchean por nombre normalizado (sin acentos). */
const WALLET_BRANDS = [
  'nequi',
  'daviplata',
  'yape',
  'plin',
  'sinpe', // SINPE Móvil (Costa Rica)
  'yappy', // Panamá
  'tigo money',
  'tigomoney',
  'deuna', // DeUna (Ecuador)
  'tpago',
  't-pago', // tPago (Rep. Dominicana)
  'billetera',
  'bancamovil',
  'banca movil',
];

/** Infiere el "tipo" de un método a partir de su nombre (nombres libres). */
export function detectPaymentMethodType(name: string): string {
  const n = (name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (n.includes('transferencia')) return 'transferencia';
  if (n.includes('pago movil') || n.includes('pagomovil')) return 'pago_movil';
  if (n.includes('zelle')) return 'zelle';
  if (n.includes('binance')) return 'binance';
  if (n.includes('paypal')) return 'paypal';
  if (n.includes('mercado pago') || n.includes('mercadopago')) return 'mercadopago';
  if (WALLET_BRANDS.some((w) => n.includes(w))) return 'billetera';
  if (n.includes('efectivo')) return 'efectivo';
  if (n.includes('tarjeta')) return 'tarjeta_credito';
  return 'otro';
}

/**
 * Transferencia bancaria por país (CAT: campos según el país). Cada país pide
 * datos distintos para transferir: en Ecuador hace falta cédula/RUC y correo
 * para el comprobante, en México la CLABE, en EE.UU. el routing number, etc.
 *
 * Las claves se reusan entre países (banco, numeroCuenta, titular, documento…)
 * para que los datos ya guardados sigan apareciendo si la tienda cambia de país
 * o si el catálogo venía con el set genérico. Solo cambian etiqueta, ayuda y si
 * es obligatorio. Países sin entrada usan `transferencia_intl`.
 */
export const TRANSFER_FIELDS_BY_COUNTRY: Record<string, PaymentFieldDef[]> = {
  VE: PAYMENT_METHOD_FIELDS['transferencia'],
  EC: [
    { key: 'banco', label: 'Banco', placeholder: 'Ej: Banco Pichincha' },
    { key: 'tipoCuenta', label: 'Tipo de cuenta', placeholder: 'Ahorros / Corriente' },
    { key: 'numeroCuenta', label: 'Número de cuenta', placeholder: 'Ej: 2201234567', required: true },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular', required: true },
    { key: 'documento', label: 'Cédula / RUC', placeholder: 'Ej: 1712345678' },
    { key: 'email', label: 'Correo para el comprobante', placeholder: 'Ej: pagos@tienda.com' },
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Ej: Envía el comprobante por WhatsApp', multiline: true },
  ],
  CO: [
    { key: 'banco', label: 'Banco', placeholder: 'Ej: Bancolombia' },
    { key: 'tipoCuenta', label: 'Tipo de cuenta', placeholder: 'Ahorros / Corriente' },
    { key: 'numeroCuenta', label: 'Número de cuenta', placeholder: 'Ej: 123-456789-01', required: true },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular', required: true },
    { key: 'documento', label: 'Cédula / NIT', placeholder: 'Ej: 1.020.304.050' },
    { key: 'llave', label: 'Llave Bre-B', placeholder: 'Celular, correo o @llave' },
    { key: 'email', label: 'Correo para el comprobante', placeholder: 'Ej: pagos@tienda.com' },
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Datos adicionales para la transferencia', multiline: true },
  ],
  MX: [
    { key: 'banco', label: 'Banco', placeholder: 'Ej: BBVA' },
    { key: 'numeroCuenta', label: 'CLABE interbancaria', placeholder: '18 dígitos', required: true },
    { key: 'titular', label: 'Beneficiario', placeholder: 'Nombre del beneficiario', required: true },
    { key: 'numeroTarjeta', label: 'Número de tarjeta', placeholder: 'Para depósitos en OXXO / ventanilla' },
    { key: 'documento', label: 'RFC', placeholder: 'Ej: XAXX010101000' },
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Ej: Pon tu número de pedido en el concepto', multiline: true },
  ],
  US: [
    { key: 'banco', label: 'Banco', placeholder: 'Ej: Bank of America' },
    { key: 'titular', label: 'Titular', placeholder: 'Nombre del titular', required: true },
    { key: 'numeroCuenta', label: 'Número de cuenta', placeholder: 'Account number', required: true },
    { key: 'routing', label: 'Routing number (ABA)', placeholder: '9 dígitos' },
    { key: 'tipoCuenta', label: 'Tipo de cuenta', placeholder: 'Checking / Savings' },
    { key: 'instrucciones', label: 'Instrucciones', placeholder: 'Datos adicionales para la transferencia', multiline: true },
  ],
};

/** País → código ISO normalizado. Acepta el booleano viejo (`isVenezuela`)
 *  para no romper a quien todavía lo pase. */
function normalizeCountry(country: string | boolean | null | undefined): string | null {
  if (typeof country === 'boolean') return country ? 'VE' : null;
  const cc = (country ?? '').trim().toUpperCase();
  return cc || null;
}

/**
 * Campos configurables de un método según su nombre y el país de la tienda.
 * Transferencia cambia por país (ver TRANSFER_FIELDS_BY_COUNTRY); el resto de
 * tipos usa el mismo set en todos lados. `country` es el código ISO
 * (`countryCode` del catálogo); también acepta el booleano viejo isVenezuela.
 */
export function paymentMethodFields(
  name: string,
  country: string | boolean | null = 'VE'
): PaymentFieldDef[] {
  const type = detectPaymentMethodType(name);
  if (type === 'transferencia') {
    const cc = normalizeCountry(country);
    return (
      (cc ? TRANSFER_FIELDS_BY_COUNTRY[cc] : undefined) ??
      PAYMENT_METHOD_FIELDS['transferencia_intl']
    );
  }
  return PAYMENT_METHOD_FIELDS[type] ?? PAYMENT_METHOD_FIELDS['otro'];
}

/**
 * Campos obligatorios sin completar. Solo aplica cuando el comerciante cargó
 * algún dato del método: si deja todo vacío (método sin datos, p. ej. efectivo
 * o "te paso los datos por WhatsApp") no se le exige nada.
 */
export function missingRequiredPaymentFields(
  fields: PaymentFieldDef[],
  details: Record<string, string> | null | undefined
): PaymentFieldDef[] {
  const d = details ?? {};
  const filled = (k: string) => (d[k] ?? '').trim().length > 0;
  if (!fields.some((f) => filled(f.key))) return [];
  return fields.filter((f) => f.required && !filled(f.key));
}

/** Campo propio que el comerciante agrega a un método (p. ej. "Código SWIFT").
 *  Se guarda dentro de `details` bajo la clave reservada `__custom` (JSON), así
 *  que no hace falta migración. Las claves `__*` nunca se muestran como campo. */
export interface CustomPaymentField {
  label: string;
  value: string;
}

export const CUSTOM_PAYMENT_FIELDS_KEY = '__custom';

/** Lee los campos propios de un método (tolera JSON roto o ausente). */
export function customPaymentFields(
  details: Record<string, string> | null | undefined
): CustomPaymentField[] {
  const raw = details?.[CUSTOM_PAYMENT_FIELDS_KEY];
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((f) => f && typeof f === 'object')
      .map((f) => ({ label: String(f.label ?? ''), value: String(f.value ?? '') }));
  } catch {
    return [];
  }
}

/** Devuelve `details` con los campos propios serializados. Descarta filas sin
 *  nombre ni valor; sin filas, quita la clave. */
export function withCustomPaymentFields(
  details: Record<string, string>,
  fields: CustomPaymentField[]
): Record<string, string> {
  const clean = fields
    .map((f) => ({ label: f.label.trim(), value: f.value.trim() }))
    .filter((f) => f.label || f.value);
  const next = { ...details };
  if (clean.length) next[CUSTOM_PAYMENT_FIELDS_KEY] = JSON.stringify(clean);
  else delete next[CUSTOM_PAYMENT_FIELDS_KEY];
  return next;
}

/** Filas (etiqueta, valor) de un método para mostrar al comprador: los campos
 *  del tipo/país con valor y, después, los campos propios con valor. */
export function paymentInfoRows(
  name: string,
  details: Record<string, string> | null | undefined,
  country: string | boolean | null
): { label: string; value: string }[] {
  const d = details ?? {};
  const base = paymentMethodFields(name, country)
    .map((f) => ({ label: f.label, value: (d[f.key] ?? '').trim() }))
    .filter((f) => f.value.length > 0);
  const custom = customPaymentFields(d)
    .filter((f) => f.value.trim().length > 0)
    .map((f) => ({ label: f.label.trim() || 'Dato', value: f.value.trim() }));
  return [...base, ...custom];
}

export interface SocialLink {
  url: string;
  visible: boolean;
}

export interface SocialLinks {
  instagram: SocialLink;
  facebook: SocialLink;
  tiktok: SocialLink;
}

export const DEFAULT_SOCIAL_LINKS: SocialLinks = {
  instagram: { url: '', visible: false },
  facebook: { url: '', visible: false },
  tiktok: { url: '', visible: false },
};

/** A shipping/delivery option the merchant offers at checkout. Stored as a
 *  JSON array on `tenant_ecommerce_config.shipping_methods`. `id` is a
 *  client-generated uuid (jsonb rows have no DB id). */
export type ShippingMethodType = 'pickup' | 'delivery' | 'shipping';

export interface ShippingMethod {
  id: string;
  name: string;
  type: ShippingMethodType;
  /** Flat fee added to the order total. 0 = free. */
  fee: number;
  /** Precio variable / "A consultar": el checkout muestra "A consultar" en vez
   *  de un precio y no suma nada al total (el vendedor cotiza el envío luego).
   *  `fee` se mantiene en 0. Ausente/false = precio normal. */
  priceOnRequest?: boolean;
  instructions: string;
  /** delivery/shipping: ask the customer to type their address at checkout. */
  requestCustomerAddress: boolean;
  /** pickup-only: store address + coordinates for the embedded map. */
  address: string | null;
  lat: number | null;
  lng: number | null;
  isActive: boolean;
  isDefault: boolean;
  position: number;
}

export const SHIPPING_METHOD_TYPE_OPTIONS: {
  label: string;
  value: ShippingMethodType;
}[] = [
  { label: 'Retiro en local', value: 'pickup' },
  { label: 'Entrega personal', value: 'delivery' },
  { label: 'Envío', value: 'shipping' },
];

export function createDefaultShippingMethod(position: number): ShippingMethod {
  return {
    id:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `sm_${position}_${Date.now()}`,
    name: '',
    type: 'pickup',
    fee: 0,
    instructions: '',
    requestCustomerAddress: false,
    address: null,
    lat: null,
    lng: null,
    isActive: true,
    isDefault: position === 0,
    position,
  };
}

/** Seeded so a fresh catalog never shows an empty shipping list: a local
 *  pickup and a national shipping option. Stable ids keep draft/config JSON
 *  comparisons consistent across renders (no random UUIDs). */
export function createDefaultShippingMethods(): ShippingMethod[] {
  return [
    {
      id: 'seed-pickup',
      name: 'Recoger en el local',
      type: 'pickup',
      fee: 0,
      instructions: '',
      requestCustomerAddress: false,
      address: null,
      lat: null,
      lng: null,
      isActive: true,
      isDefault: true,
      position: 0,
    },
    {
      id: 'seed-shipping',
      name: 'Envío nacional',
      type: 'shipping',
      fee: 0,
      instructions: '',
      requestCustomerAddress: true,
      address: null,
      lat: null,
      lng: null,
      isActive: true,
      isDefault: false,
      position: 1,
    },
  ];
}

/** Per-field config for the checkout customer form. `name` is always visible;
 *  only its `required` flag is editable. */
export interface CustomerFieldConfig {
  visible: boolean;
  required: boolean;
}

export interface CustomerFieldsConfig {
  name: CustomerFieldConfig;
  phone: CustomerFieldConfig;
  email: CustomerFieldConfig;
  /** Cédula/RIF del cliente. Solo se ofrece en catálogos de Venezuela; se
   *  guarda en `orders.nit` y el trigger lo copia a `customers.document`, que
   *  es lo que usa el buscador de clientes de la orden manual. Opcional: los
   *  catálogos que nunca lo configuraron no lo traen (= oculto). */
  document?: CustomerFieldConfig;
  /** Dirección del cliente, pedida en "Datos del cliente" sin importar el
   *  método de envío (p. ej. tiendas de retiro que igual necesitan la
   *  dirección para la factura). Se guarda en `orders.shipping_address`.
   *  Opcional: los catálogos que nunca lo configuraron no lo traen (= oculto). */
  address?: CustomerFieldConfig;
}

export const DEFAULT_CUSTOMER_FIELDS: CustomerFieldsConfig = {
  name: { visible: true, required: true },
  phone: { visible: true, required: true },
  email: { visible: false, required: false },
};

/** Default weekdays with no delivery. Empty = deliveries every day. Values
 *  follow JS convention (0 = Sunday … 6 = Saturday). */
export const DEFAULT_DELIVERY_BLOCKED_WEEKDAYS: number[] = [];

/** Default minimum previous purchases required for credit at checkout. */
export const DEFAULT_CREDIT_MIN_PURCHASES = 3;

/** Weekday options for the "días bloqueados" selector in the editor. Ordered
 *  Monday → Sunday for display but keyed with the JS day number. */
export const DELIVERY_WEEKDAY_OPTIONS: { day: number; label: string }[] = [
  { day: 1, label: 'Lunes' },
  { day: 2, label: 'Martes' },
  { day: 3, label: 'Miércoles' },
  { day: 4, label: 'Jueves' },
  { day: 5, label: 'Viernes' },
  { day: 6, label: 'Sábado' },
  { day: 0, label: 'Domingo' },
];

export type CatalogTemplate = 'classic' | 'banner-centered' | 'minimal';

export const CATALOG_TEMPLATES: {
  id: CatalogTemplate;
  name: string;
  description: string;
}[] = [
  { id: 'classic', name: 'Clásico', description: 'Logo en el navbar, sin banner' },
  { id: 'banner-centered', name: 'Centrado', description: 'Banner con logo superpuesto' },
  { id: 'minimal', name: 'Moderno', description: 'Banner con logo centrado debajo' },
];

export interface EcommerceConfig {
  tenantId: string;
  name: string;
  logo: string | null;
  banner: string | null;
  whatsappButtons: WhatsappButton[];
  description: string | null;
  isAcceptingOrders: boolean;
  isVisible: boolean;
  currency: string;
  currencySymbol: string;
  showReferencePrice: boolean;
  showLocalCurrencyPrice: boolean;
  themeColor: string;
  paymentMethods: PaymentMethod[];
  country: string | null;
  countryCode: string | null;
  state: string | null;
  city: string | null;
  /** Zona horaria IANA del negocio (ej. "America/Mexico_City"). Define contra
   *  qué hora se calcula el estado "abierto/cerrado" del catálogo público. */
  timezone: string | null;
  showDesignSection: boolean;
  showPaymentMethodsSection: boolean;
  showLocationSection: boolean;
  showCategoriesSection: boolean;
  socialLinks: SocialLinks;
  template: CatalogTemplate;
  /** Idioma default del catálogo público (es/en/fr/pt). El visitante puede
   *  cambiarlo con el switcher del catálogo; esto define el inicial. */
  defaultLanguage: string;
  whatsappOrderMessage: string | null;
  /** When true, new orders trigger an email to the owner + team members
   *  with the `ordenes:view` permission. Toggled from the catalog editor
   *  on the "Notificaciones" tab. */
  notifyNewOrders: boolean;
  /** When true, sends a weekly summary email (Sunday) with the week's sales,
   *  orders, top products and traffic to the owner + team members with
   *  `ordenes:view`. Paid plans only. Editor "Notificaciones" tab. */
  notifyWeeklyReport: boolean;
  /** Shipping/delivery options offered at checkout (editor "Envío" tab). */
  shippingMethods: ShippingMethod[];
  /** Master toggle for the Envío section in the public checkout. */
  showShippingSection: boolean;
  /** Which customer fields to request at checkout and whether each is required. */
  customerFields: CustomerFieldsConfig;
  /** When true, the public checkout shows a delivery-date picker so the
   *  customer chooses the desired delivery date (persisted as `delivery_date`
   *  on the order). Otherwise the server default (CURRENT_DATE) is used.
   *  NOTE: persisted inside the `customer_fields` jsonb column (no dedicated
   *  DB column), see EcommerceConfigService. */
  deliveryDateEnabled: boolean;
  /** Weekdays with no delivery (JS convention 0 = Sunday … 6 = Saturday). The
   *  checkout date picker skips/blocks these days. Persisted inside the
   *  `customer_fields` jsonb column alongside `deliveryDateEnabled`. */
  deliveryBlockedWeekdays: number[];
  /** When true, the PUBLIC checkout applies the per-method adjustment
   *  (`__adjust*` keys in payment_methods.details) of the method the customer
   *  picks: discount/surcharge line in the summary + `payment_adjustment`
   *  snapshot on the order. Default false = current behavior (adjustments
   *  only apply on admin manual orders). Persisted inside the
   *  `customer_fields` jsonb column (no dedicated DB column). */
  applyAdjustmentsInCheckout: boolean;
  /** When true, the public checkout offers "Pago a crédito" besides paying
   *  now. Credit orders are created as `pending` with
   *  `payment_condition='credit'` so the merchant confirms them (moving to
   *  status `credit` deducts stock, so it must stay a merchant decision).
   *  Persisted inside `customer_fields` jsonb. */
  creditEnabled: boolean;
  /** Previous purchases (completed or credit orders, matched by phone) the
   *  customer needs before the credit option unlocks. 0 = no minimum.
   *  Persisted inside `customer_fields` jsonb. */
  creditMinPurchases: number;
  /** Custom note shown under the credit option at checkout. Null/'' = the
   *  checkout renders its default text. Persisted inside `customer_fields`. */
  creditNote: string | null;
  /** When true, the public catalog shows the units left ("Quedan N") on
   *  product cards, the product modal and the cart. Purchase limits apply
   *  either way. Persisted inside `customer_fields` jsonb. Default false. */
  showStock: boolean;
  /** When true, products with no units left (stock 0 or marked "Agotado")
   *  don't show in the public catalog. Inventory is untouched: they show up
   *  again once they get stock. Persisted inside `customer_fields` jsonb.
   *  Default false. */
  hideSoldOut: boolean;
  /** "Cuentas de clientes" (CAT-239): los compradores pueden entrar al catálogo
   *  con un código al correo, guardar sus datos y ver sus pedidos. Persisted
   *  inside `customer_fields` jsonb. Default false. */
  customerAccounts: boolean;
  /** Pedir el código del correo para registrarse (`customer_fields.emailVerification`).
   *  Default true; en false el cliente se registra sin código (entrar a una
   *  cuenta que ya existe siempre pide código). */
  customerEmailVerification: boolean;
  /** Registro de clientes: cédula / dirección obligatorias al crear la cuenta
   *  (`customer_fields.signupRequireDocument` / `signupRequireAddress`, default false). */
  customerSignupRequireDocument: boolean;
  customerSignupRequireAddress: boolean;
  /** When true, the public catalog lists products A→Z by name instead of the
   *  manual (drag & drop) order. Persisted inside `customer_fields` jsonb.
   *  Default false. */
  sortAlphabetically: boolean;
  /** Meta (Facebook) Pixel ID del dueño para medir su catálogo público en sus
   *  campañas de Meta Ads. Es un dato PÚBLICO: viaja por el RPC público y se
   *  inyecta en el storefront (dispara ViewContent/AddToCart/InitiateCheckout/
   *  Lead con `trackSingle` a ESTE pixel). Null = sin pixel. El token secreto de
   *  la Conversions API vive aparte (MetaCapiSettings), nunca en esta config. */
  metaPixelId: string | null;
  /** CAT-84: % de impuesto INCLUIDO en los precios (ej. 16 = IVA 16%). Es un
   *  desglose informativo en recibo POS/factura/checkout — NO altera totales.
   *  Null/0 = no mostrar. */
  taxRate: number | null;
  /** Etiqueta del impuesto según el país (IVA, ITBIS, IGV…). Null → "IVA". */
  taxLabel: string | null;
}

/** Business hours for a single day. `dayOfWeek` follows JS convention:
 *  0 = Sunday … 6 = Saturday. */
export interface BusinessHoursDay {
  dayOfWeek: number;
  openTime: string;   // "HH:MM" or "HH:MM:SS"
  closeTime: string;
  isOpen: boolean;
}

/** A full week: always 7 entries (Sunday → Saturday) so the editor has a stable
 *  shape regardless of which days the tenant has saved. Days the tenant marked
 *  as closed still keep their open/close hours so the user can flip them on
 *  again without re-typing. */
export type BusinessHoursWeek = BusinessHoursDay[];

export const DAY_LABELS_ES: { day: number; label: string }[] = [
  { day: 1, label: 'Lunes' },
  { day: 2, label: 'Martes' },
  { day: 3, label: 'Miércoles' },
  { day: 4, label: 'Jueves' },
  { day: 5, label: 'Viernes' },
  { day: 6, label: 'Sábado' },
  { day: 0, label: 'Domingo' },
];

export const DEFAULT_BUSINESS_HOURS_WEEK: BusinessHoursWeek = [
  { dayOfWeek: 0, openTime: '08:00', closeTime: '20:00', isOpen: true },
  { dayOfWeek: 1, openTime: '08:00', closeTime: '20:00', isOpen: true },
  { dayOfWeek: 2, openTime: '08:00', closeTime: '20:00', isOpen: true },
  { dayOfWeek: 3, openTime: '08:00', closeTime: '20:00', isOpen: true },
  { dayOfWeek: 4, openTime: '08:00', closeTime: '20:00', isOpen: true },
  { dayOfWeek: 5, openTime: '08:00', closeTime: '20:00', isOpen: true },
  { dayOfWeek: 6, openTime: '08:00', closeTime: '20:00', isOpen: true },
];

/**
 * Centinela guardado en `currency_symbol` (en `tenant_currency_config` y en
 * `tenant_ecommerce_config`) que significa "mostrar los precios SIN símbolo de
 * moneda" (ej: `700.000` en vez de `$700.000`).
 *
 * Reusa la columna de texto existente a propósito: así el RPC público
 * `get_public_catalog` no necesita cambios ni columnas nuevas. Es un espacio de
 * ancho cero (U+200B): es a prueba de fallos (invisible si algún camino lo
 * renderiza sin interceptar) y NO lo elimina `String.trim()` (a diferencia de
 * `''` o `' '`), por lo que la cadena de fallback del símbolo puede detectarlo
 * en vez de caer al símbolo default del país (`$`). El servicio del catálogo
 * público lo mapea a `''` antes de renderizar.
 */
export const NO_CURRENCY_SYMBOL = '\u200B';

export type ExchangeRateType = 'none' | 'bcv_usd' | 'bcv_eur' | 'custom';

export interface TenantCurrencyConfig {
  productCurrency: string;
  displayCurrency: string;
  exchangeRateType: ExchangeRateType;
  customRate: number | null;
  showDualCurrency: boolean;
  currencySymbol: string;
  decimalSeparator: string;
  thousandSeparator: string;
}

export const DEFAULT_CURRENCY_CONFIG: TenantCurrencyConfig = {
  productCurrency: 'USD',
  displayCurrency: 'USD',
  exchangeRateType: 'none',
  customRate: null,
  showDualCurrency: false,
  currencySymbol: '$',
  decimalSeparator: ',',
  thousandSeparator: '.',
};

/**
 * Default WhatsApp message template.
 * Variables: {nombre}, {telefono}, {productos}, {total}, {totalBs},
 *            {comentarios}, {metodoPago}, {envio}, {direccion}
 */
export const DEFAULT_WHATSAPP_ORDER_MESSAGE =
  `¡Hola! Me gustaría hacer un pedido:\n\n` +
  `*Nombre:* {nombre}\n` +
  `*Teléfono:* {telefono}\n\n` +
  `*Productos:*\n{productos}\n\n` +
  `*Total:* {total}{totalBs}\n\n` +
  `{envio}{direccion}{comentarios}{metodoPago}`;

export const WHATSAPP_MESSAGE_VARIABLES = [
  { key: '{nombre}', label: 'Nombre del cliente' },
  { key: '{telefono}', label: 'Teléfono del cliente' },
  { key: '{productos}', label: 'Lista de productos' },
  { key: '{total}', label: 'Total del pedido' },
  { key: '{totalBs}', label: 'Total en bolívares' },
  { key: '{envio}', label: 'Método de envío' },
  { key: '{direccion}', label: 'Dirección del cliente' },
  { key: '{comentarios}', label: 'Comentarios del cliente' },
  { key: '{metodoPago}', label: 'Método de pago' },
];

/**
 * Practical character limit for the raw message template.
 * wa.me URLs URL-encode the message — mobile browsers may truncate
 * URLs beyond ~2000-3000 encoded chars, so ~1000 raw chars is safe.
 */
export const WHATSAPP_MESSAGE_MAX_LENGTH = 1000;
