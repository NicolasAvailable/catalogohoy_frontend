import * as E from '@sweet-monads/either';

/**
 * Cuenta del comprador en el catálogo público (CAT-239). No es una cuenta de
 * Supabase Auth: el acceso es con un código al correo (edge `buyer-auth`) y la
 * sesión es un token opaco guardado en localStorage por tienda.
 */
export interface BuyerProfile {
  id: number;
  tenantId: number;
  email: string;
  name: string | null;
  /** Mismo formato que el checkout: "+58 4121234567". */
  phone: string | null;
  address: string | null;
  document: string | null;
  createdAt: string;
}

export interface BuyerOrder {
  id: number;
  orderNumber: number | null;
  status: 'pending' | 'completed' | 'credit' | 'cancelled' | string;
  /** Etapa propia de la tienda (si la usa y no está oculta). */
  stageLabel: string | null;
  totalUsd: number;
  createdAt: string;
  items: number;
}

export interface BuyerAccountData {
  account: BuyerProfile;
  orders: BuyerOrder[];
}

export interface BuyerProfileInput {
  name: string;
  phone: string;
  address: string;
  document: string;
}

export interface BuyerVerifyResult {
  token: string;
  isNew: boolean;
  profileComplete: boolean;
}

/** Códigos de error de `buyer-auth` → texto para el comprador. */
export const BUYER_AUTH_ERRORS: Record<string, string> = {
  invalid_email: 'Revisa el correo, parece que tiene un error.',
  undeliverable_email: 'No podemos enviar correos a esa dirección. Usa otro correo.',
  accounts_disabled: 'Esta tienda no tiene cuentas de clientes activas.',
  too_many_codes: 'Pediste muchos códigos. Espera un rato e intenta de nuevo.',
  cooldown: 'Espera un minuto antes de pedir otro código.',
  send_failed: 'No pudimos enviar el correo. Intenta de nuevo.',
  invalid_code: 'El código tiene 6 números.',
  wrong_code: 'El código no es correcto.',
  code_expired: 'El código venció. Pide uno nuevo.',
  too_many_attempts: 'Demasiados intentos. Pide un código nuevo.',
  too_many_signups: 'Hay muchos registros en este momento. Intenta en unos minutos.',
  invalid_profile: 'Escribe tu nombre y tu WhatsApp.',
};

export const buyerAuthErrorText = (code: string): string =>
  BUYER_AUTH_ERRORS[code] ?? 'Algo salió mal. Intenta de nuevo.';

/** True when the profile has what the checkout needs to fill itself. */
export const isBuyerProfileComplete = (p: BuyerProfile | null): boolean =>
  !!p && !!p.name?.trim() && !!p.phone?.trim();

/**
 * Separa "+58 4121234567" en código de país y número, contra la lista de
 * códigos que ofrece el checkout. Si no reconoce el prefijo, todo es número.
 */
export function splitBuyerPhone(
  phone: string | null | undefined,
  dialCodes: string[]
): { code: string | null; number: string } {
  const raw = (phone ?? '').trim();
  if (!raw) return { code: null, number: '' };
  const [first, ...rest] = raw.split(/\s+/);
  if (first.startsWith('+') && dialCodes.includes(first) && rest.length) {
    return { code: first, number: rest.join('').replace(/\D/g, '') };
  }
  const sorted = [...dialCodes].sort((a, b) => b.length - a.length);
  const compact = raw.replace(/\s+/g, '');
  const match = sorted.find((c) => compact.startsWith(c));
  if (match) return { code: match, number: compact.slice(match.length).replace(/\D/g, '') };
  return { code: null, number: raw.replace(/\D/g, '') };
}

export abstract class BaseBuyerAccountService {
  abstract sendCode(tenantId: number, email: string): Promise<E.Either<Error, { hint: string }>>;
  abstract verifyCode(tenantId: number, email: string, code: string): Promise<E.Either<Error, BuyerVerifyResult>>;
  abstract getAccount(token: string): Promise<E.Either<Error, BuyerAccountData | null>>;
  abstract updateProfile(token: string, input: BuyerProfileInput): Promise<E.Either<Error, boolean>>;
  abstract claimOrder(token: string, orderId: number): Promise<E.Either<Error, boolean>>;
  abstract logout(token: string): Promise<E.Either<Error, true>>;
}
