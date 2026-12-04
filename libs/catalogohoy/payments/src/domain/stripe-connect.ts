import { E } from '@shared/domain';

/** Países donde una tienda puede abrir su cuenta de Stripe y cobrar.
 *  Debe coincidir con STRIPE_CONNECT_COUNTRIES de la edge function. */
export const STRIPE_CONNECT_COUNTRIES: readonly string[] = ['US', 'MX', 'BR'];

export function isStripeConnectCountry(countryCode: string | null | undefined): boolean {
  return STRIPE_CONNECT_COUNTRIES.includes((countryCode ?? '').toUpperCase());
}

export type StripeConnectStatus =
  | 'pending'
  | 'in_review'
  | 'active'
  | 'restricted'
  | 'revoked';

export interface StripeConnectRequirements {
  currently_due: string[];
  past_due: string[];
  eventually_due: string[];
  disabled_reason: string | null;
  current_deadline: number | null;
}

/** Fila de tenant_payment_accounts_public para provider = 'stripe'. */
export interface StripeConnectAccount {
  externalAccountId: string | null;
  status: StripeConnectStatus;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
  requirements: StripeConnectRequirements | null;
  isEnabled: boolean;
  countryCode: string | null;
  defaultCurrency: string | null;
  livemode: boolean;
}

export abstract class BaseStripeConnectService {
  /** null = la tienda todavía no empezó a conectar Stripe. */
  abstract getAccount(tenantId: number): Promise<E.Either<Error, StripeConnectAccount | null>>;
  /** URL del onboarding hospedado por Stripe. */
  abstract startOnboarding(tenantId: number, returnUrl: string): Promise<E.Either<Error, string>>;
  /** Relee el estado en Stripe (al volver del onboarding). */
  abstract sync(tenantId: number): Promise<E.Either<Error, void>>;
  abstract setEnabled(tenantId: number, enabled: boolean): Promise<E.Either<Error, void>>;
}
