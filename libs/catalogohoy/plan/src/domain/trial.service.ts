import { E } from '@shared/domain';

/** Por qué un catálogo no puede tomar la prueba gratuita (lo decide el RPC). */
export type TrialOfferBlockReason =
  | 'not_owner'
  | 'trial_used'
  | 'has_plan'
  | 'paid_before';

/**
 * Prueba gratuita que le corresponde al catálogo al terminar el onboarding
 * (CAT-226). Lo calcula el servidor (`get_my_trial_offer`): siempre 7 días del
 * plan Avanzado. `requiresCard` es false solo para Venezuela, que la activa con
 * un botón; el resto de países pasa por el checkout de Stripe con tarjeta.
 */
export interface TrialOffer {
  eligible: boolean;
  requiresCard: boolean;
  countryCode: string | null;
  trialDays: number;
  tier: 'avanzado';
  reason: TrialOfferBlockReason | null;
}

export abstract class BaseTrialService {
  abstract getOffer(tenantId: number): Promise<E.Either<Error, TrialOffer>>;

  /** Activa la prueba sin tarjeta (solo Venezuela). Devuelve el vencimiento. */
  abstract startWithoutCard(tenantId: number): Promise<E.Either<Error, Date>>;
}
