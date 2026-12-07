import { ChatChannel } from './chat';

/**
 * Cuenta conectada a la bandeja (vista `inbox_accounts`): un número de
 * WhatsApp, una cuenta de Instagram/TikTok o una página de Facebook. Una tienda
 * puede tener varias por canal; cada chat guarda por cuál llegó
 * (`Chat.channelAccountId`) y la respuesta sale siempre por esa.
 */
export interface InboxAccount {
  tenantId: number;
  channel: ChatChannel;
  /** phone_number_id (WhatsApp) o id externo de la cuenta (redes). */
  accountKey: string;
  /** Nombre que puso la tienda ("Soporte", "Customer Success"). */
  label: string | null;
  /** Color #rrggbb elegido por la tienda. */
  color: string | null;
  /** Número (+58 …) o @usuario. */
  handle: string | null;
  /** Nombre verificado / nombre de la página. */
  name: string | null;
  status: 'active' | 'inactive' | string;
  /** false = cuenta "solo recepción" (número de Avisos de la plataforma). */
  canSend: boolean;
  createdAt: string;
}

/** Paleta para cuentas sin color propio (en orden de conexión). */
export const INBOX_ACCOUNT_COLORS = [
  '#3b6ef6',
  '#0d9488',
  '#f97316',
  '#db2777',
  '#7c3aed',
  '#475569',
] as const;

export const CHANNEL_LABELS: Record<ChatChannel, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  messenger: 'Messenger',
};

/** Clave única de una cuenta dentro de la tienda. */
export function inboxAccountId(channel: string, accountKey: string | null | undefined): string {
  return `${channel}:${accountKey ?? ''}`;
}

/** Nombre visible: el que puso la tienda, o el número / @usuario / nombre. */
export function inboxAccountName(a: InboxAccount): string {
  return (
    a.label?.trim() ||
    a.handle?.trim() ||
    a.name?.trim() ||
    CHANNEL_LABELS[a.channel] ||
    a.channel
  );
}

export class InboxAccountMapper {
  static toDomain(raw: Record<string, unknown>): InboxAccount {
    return {
      tenantId: raw['tenant_id'] as number,
      channel: raw['channel'] as ChatChannel,
      accountKey: String(raw['account_key'] ?? ''),
      label: (raw['label'] as string | null) ?? null,
      color: (raw['color'] as string | null) ?? null,
      handle: (raw['handle'] as string | null) ?? null,
      name: (raw['name'] as string | null) ?? null,
      status: (raw['status'] as string) ?? 'active',
      canSend: (raw['can_send'] as boolean | undefined) ?? true,
      createdAt: (raw['created_at'] as string) ?? '',
    };
  }
}

/** Beta cerrada de varias cuentas por red: "+ Conectar otra cuenta" y el panel
 *  "Personalizar canales" solo se ven en estas tiendas (demo de Nicolas y la
 *  tienda de soporte). Quitar el gate cuando se abra para todos. */
export const MULTI_ACCOUNT_BETA_SLUGS: readonly string[] = ['catalogohoy-demo', 'catalogohoy'];
export const isMultiAccountBetaSlug = (slug: string | null | undefined): boolean =>
  !!slug && MULTI_ACCOUNT_BETA_SLUGS.includes(slug);
