import { NewSignup } from './new-signups.service';

export type QuickMessageId = 'pending' | 'no_products' | 'welcome' | 'free';

export interface QuickMessage {
  id: QuickMessageId;
  label: string;
  /** Texto con {nombre} y {catalogo}; se rellena y se puede editar antes de enviar. */
  text: string;
}

/** Mensajes predefinidos de Customer Success (mismo tono que las plantillas, sin emojis
 *  automáticas de cs-followups: informal, sin ¡¿ de apertura, una idea por
 *  párrafo). Se envían desde la app de WhatsApp Business del teléfono vía
 *  wa.me, así que no necesitan aprobación de Meta y se pueden editar. */
export const QUICK_MESSAGES: QuickMessage[] = [
  {
    id: 'pending',
    label: 'Registro sin terminar',
    text:
      'Hola, {nombre}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n' +
      'Vi que empezaste a crear tu catálogo pero no lo terminaste de configurar.\n\n' +
      'Todo bien? Si te trabaste en algo o la app te dio algún problema, cuéntame por aquí y lo resolvemos juntos.',
  },
  {
    id: 'no_products',
    label: 'Sin productos',
    text:
      'Hola, {nombre}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n' +
      'Vi que *{catalogo}* todavía no tiene productos.\n\n' +
      'Te ayudo a cargarlos? Mándame tu lista en Excel o PDF, o unas fotos, y te explico cómo subirlos en un momento.',
  },
  {
    id: 'welcome',
    label: 'Bienvenida',
    text:
      'Hola, {nombre}! Soy Nicolás de CatalogoHoy y voy a ser tu asesor.\n\n' +
      'Vi que ya creaste *{catalogo}*, felicidades!\n\n' +
      'Cualquier duda que tengas, escríbeme por aquí que yo te ayudo.\n\n' +
      'Y si quieres, agendamos una llamadita y te muestro todo lo que puedes hacer con tu catálogo.',
  },
  {
    id: 'free',
    label: 'Mensaje libre',
    text: 'Hola, {nombre}! Soy Nicolás de CatalogoHoy.\n\n',
  },
];

/** El mensaje que mejor encaja con el estado de la tienda. */
export function suggestedMessage(s: NewSignup): QuickMessageId {
  if (s.onboardingPending) return 'pending';
  if (s.productCount === 0) return 'no_products';
  return 'welcome';
}

/** Primer nombre con mayúscula inicial ("MARIA jose" → "Maria"). */
export function firstName(full: string | null): string {
  const first = (full ?? '').trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

export function fillMessage(text: string, s: NewSignup): string {
  const name = firstName(s.ownerName);
  const catalog = (s.catalogName ?? '').trim() || 'tu catálogo';
  return text
    .replace(/Hola, \{nombre\}!/g, name ? `Hola, ${name}!` : 'Hola!')
    .replace(/\{nombre\}/g, name)
    .replace(/\*\{catalogo\}\*/g, s.catalogName?.trim() ? `*${catalog}*` : catalog)
    .replace(/\{catalogo\}/g, catalog);
}

/** Link que abre el chat en la app de WhatsApp con el texto ya escrito. */
export function waLink(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}
