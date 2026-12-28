/** Agente IA de la bandeja: responde a los clientes de la tienda en sus chats
 *  (WhatsApp, Instagram y TikTok). Solo Avanzado y
 *  Enterprise. Tablas `inbox_agents`, `inbox_agent_knowledge`,
 *  `inbox_agent_handoffs`, `inbox_agent_log` + `chats.agent_enabled`. */

export type AgentResponseLength = 'corto' | 'medio' | 'largo';
export type AgentChannel = 'whatsapp' | 'instagram' | 'tiktok';

/** Canales donde Otto (soporte, tenant 6) responde como agente. */
export const SUPPORT_CHANNELS: readonly AgentChannel[] = ['whatsapp', 'instagram', 'tiktok'];

export interface InboxAgent {
  tenantId: number;
  name: string;
  traits: string[];
  personality: string;
  useEmojis: boolean;
  responseLength: AgentResponseLength;
  imageReading: boolean;
  orderStatus: boolean;
  channels: AgentChannel[];
  enabled: boolean;
  onboardingStep: number;
  onboardedAt: string | null;
}

export type KnowledgeKind =
  | 'store_info'
  | 'custom_order'
  | 'wholesale'
  | 'order_change'
  | 'recommendations'
  | 'returns'
  | 'faq'
  | 'other';

export interface AgentKnowledge {
  id: number;
  kind: KnowledgeKind;
  title: string;
  content: string;
}

export interface AgentHandoff {
  id: number | null;
  builtin: string | null;
  name: string;
  description: string;
  askBefore: boolean;
  question: string;
  assignToUserId: number | null;
  enabled: boolean;
  position: number;
}

export interface AgentTestMessage {
  role: 'user' | 'assistant';
  text: string;
  /** Extras que mandó el agente (botones de pago, datos, transferencia). */
  extras?: string[];
  handoff?: string | null;
  logId?: number | null;
  feedback?: -1 | 1 | null;
}

export const AGENT_PLANS = ['avanzado', 'enterprise'];

export const AGENT_TRAITS = [
  'Amigable',
  'Animado',
  'Empático',
  'Cortés',
  'Formal',
  'Directo',
  'Divertido',
  'Paciente',
  'Persuasivo',
  'Profesional',
];

export const DEFAULT_AGENT: Omit<InboxAgent, 'tenantId'> = {
  name: 'Asistente',
  traits: ['Amigable', 'Empático', 'Cortés'],
  personality: '',
  useEmojis: true,
  responseLength: 'medio',
  imageReading: true,
  orderStatus: true,
  channels: [],
  enabled: false,
  onboardingStep: 1,
  onboardedAt: null,
};

export const KNOWLEDGE_KINDS: { kind: KnowledgeKind; label: string; hint: string; placeholder: string }[] = [
  {
    kind: 'store_info',
    label: 'Información de la tienda',
    hint: 'Horarios, dirección, retiro en tienda, redes y datos de contacto.',
    placeholder: 'Ej: Atendemos de lunes a sábado de 9 a 6. Tienda física en Av. Principal de Los Ruices…',
  },
  {
    kind: 'custom_order',
    label: 'Pedido personalizado',
    hint: 'Si haces productos a medida: qué se puede personalizar, tiempos y cómo se pide.',
    placeholder: 'Ej: Hacemos tortas personalizadas con 3 días de anticipación. Se pide un abono del 50%…',
  },
  {
    kind: 'wholesale',
    label: 'Pedido al por mayor',
    hint: 'Mínimos, descuentos por volumen y condiciones para mayoristas.',
    placeholder: 'Ej: Al mayor desde 12 unidades con 15% de descuento…',
  },
  {
    kind: 'order_change',
    label: 'Modificación de pedido en curso',
    hint: 'Hasta cuándo se puede cambiar o cancelar un pedido y cómo.',
    placeholder: 'Ej: Puedes cambiar tu pedido hasta que pase a "Despachado"…',
  },
  {
    kind: 'recommendations',
    label: 'Recomendación de productos',
    hint: 'Qué productos recomendar según lo que busca el cliente.',
    placeholder: 'Ej: Para regalos recomienda los combos. Para principiantes, el kit básico…',
  },
  {
    kind: 'returns',
    label: 'Cambios y devoluciones',
    hint: 'Plazos, condiciones y cómo se gestiona un cambio o devolución.',
    placeholder: 'Ej: Aceptamos cambios hasta 7 días después de la compra con la factura…',
  },
  {
    kind: 'faq',
    label: 'Preguntas frecuentes',
    hint: 'Preguntas que te hacen seguido y su respuesta.',
    placeholder: 'P: ¿Hacen envíos a todo el país?\nR: Sí, por MRW y Zoom…',
  },
  {
    kind: 'other',
    label: 'Otro tipo de información',
    hint: 'Cualquier otra cosa que el agente deba saber.',
    placeholder: 'Escribe la información…',
  },
];

/** Escenarios de transferencia por defecto. `locked` = no se pueden apagar. */
export const BUILTIN_HANDOFFS: (Omit<AgentHandoff, 'id'> & { locked: boolean; suggested: boolean })[] = [
  {
    builtin: 'payment_proof',
    name: 'Imágenes con información bancaria',
    description:
      'El cliente envía una imagen con cualquier tipo de información bancaria, como datos bancarios, comprobantes de pago, capturas de transferencias, facturas, recibos y similares.',
    askBefore: false,
    question: '',
    assignToUserId: null,
    enabled: true,
    position: 0,
    locked: false,
    suggested: false,
  },
  {
    builtin: 'asks_human',
    name: 'Solicitud de atención humana',
    description: 'Cuando el cliente pide directamente hablar con una persona del equipo.',
    askBefore: false,
    question: '',
    assignToUserId: null,
    enabled: true,
    position: 1,
    locked: true,
    suggested: false,
  },
  {
    builtin: 'frustrated',
    name: 'Usuario frustrado',
    description:
      'El historial del chat muestra señales claras de frustración del cliente, como quejas repetidas sobre el mismo problema, enojo, tono negativo creciente o declaraciones de que el agente no puede ayudar.',
    askBefore: false,
    question: '',
    assignToUserId: null,
    enabled: true,
    position: 2,
    locked: true,
    suggested: false,
  },
  {
    builtin: 'order_in_progress',
    name: 'Pedido en curso',
    description: 'El cliente pide modificar o cancelar un pedido que ya está en preparación o despachado.',
    askBefore: true,
    question: '¿Cuál es el número de tu pedido?',
    assignToUserId: null,
    enabled: false,
    position: 3,
    locked: false,
    suggested: true,
  },
  {
    builtin: 'refund',
    name: 'Reembolso',
    description: 'El cliente quiere saber cuándo le devuelven su dinero o pide un reembolso.',
    askBefore: false,
    question: '',
    assignToUserId: null,
    enabled: false,
    position: 4,
    locked: false,
    suggested: true,
  },
];

export const SUGGESTED_TEST_QUESTIONS = [
  '¿Qué formas de pago aceptan?',
  '¿Hacen envíos?',
  '¿Qué productos tienen?',
  '¿Tienen tienda física?',
];

/** Tienda de soporte de CatalogoHoy: su agente es Otto (wa-support-agent). */
export const SUPPORT_TENANT_ID = 6;

/** Beta: por ahora la interfaz del agente (menú ⋮, onboarding, interruptor por
 *  chat) solo se ve en estas tiendas. Para abrirla a todos, quitar el filtro en
 *  `isAgentBetaTenant`. */
export const AGENT_BETA_TENANT_IDS: readonly number[] = [SUPPORT_TENANT_ID];
export const isAgentBetaTenant = (tenantId: number | null | undefined): boolean =>
  !!tenantId && AGENT_BETA_TENANT_IDS.includes(tenantId);

/** Países para simular el número del cliente en el paso Probar del soporte:
 *  Otto cotiza en la moneda del país del número. */
export const TEST_PHONE_COUNTRIES: { flag: string; name: string; phone: string }[] = [
  { flag: '🇻🇪', name: 'Venezuela', phone: '584120000000' },
  { flag: '🇨🇴', name: 'Colombia', phone: '573000000000' },
  { flag: '🇦🇷', name: 'Argentina', phone: '5491100000000' },
  { flag: '🇲🇽', name: 'México', phone: '5215500000000' },
  { flag: '🇨🇱', name: 'Chile', phone: '56900000000' },
  { flag: '🇵🇪', name: 'Perú', phone: '51900000000' },
  { flag: '🇪🇨', name: 'Ecuador', phone: '593900000000' },
  { flag: '🇩🇴', name: 'República Dominicana', phone: '18090000000' },
  { flag: '🇵🇦', name: 'Panamá', phone: '50760000000' },
  { flag: '🇨🇷', name: 'Costa Rica', phone: '50680000000' },
  { flag: '🇺🇾', name: 'Uruguay', phone: '59890000000' },
  { flag: '🇪🇸', name: 'España', phone: '34600000000' },
  { flag: '🇺🇸', name: 'Estados Unidos', phone: '13050000000' },
];
