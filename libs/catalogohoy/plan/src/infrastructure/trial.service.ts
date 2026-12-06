import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { BaseTrialService, TrialOffer, TrialOfferBlockReason } from '../domain';

interface TrialOfferRow {
  eligible: boolean;
  requires_card: boolean;
  country_code: string | null;
  trial_days: number;
  tier: string;
  reason: string | null;
}

@Injectable({ providedIn: 'root' })
export class TrialService implements BaseTrialService {
  private readonly client = SupabaseClientProvider.getInstance();

  public async getOffer(tenantId: number): Promise<E.Either<Error, TrialOffer>> {
    const { data, error } = await this.client.rpc('get_my_trial_offer', {
      p_tenant_id: tenantId,
    });
    if (error) return E.left(new Error(error.message));
    const row = (data as TrialOfferRow[] | null)?.[0];
    if (!row) return E.left(new Error('No se pudo leer la prueba gratuita'));
    return E.right({
      eligible: row.eligible,
      requiresCard: row.requires_card,
      countryCode: row.country_code,
      trialDays: row.trial_days,
      tier: 'avanzado',
      reason: (row.reason as TrialOfferBlockReason | null) ?? null,
    });
  }

  public async startWithoutCard(tenantId: number): Promise<E.Either<Error, Date>> {
    const { data, error } = await this.client.rpc('start_self_service_trial', {
      p_tenant_id: tenantId,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(new Date(data as string));
  }
}
