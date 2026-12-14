import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { Either } from '@sweet-monads/either';

/** Tienda recién creada, con lo que Customer Success necesita para escribirle. */
export interface NewSignup {
  tenantId: number;
  slug: string | null;
  catalogName: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  /** WhatsApp del registro, solo dígitos y con código de país ('' si no dejó). */
  phone: string;
  countryCode: string | null;
  createdAt: string;
  onboardingPending: boolean;
  onboardingCompletedAt: string | null;
  productCount: number;
  planId: string | null;
  /** Seguimientos automáticos ya enviados (cs-followups): welcome_advisor, … */
  autoSteps: string[];
  /** Último mensaje nuestro / del lead en la bandeja de soporte (tenant 6). */
  lastOutboundAt: string | null;
  lastInboundAt: string | null;
}

interface Row {
  tenant_id: number;
  slug: string | null;
  catalog_name: string | null;
  owner_name: string | null;
  owner_email: string | null;
  phone: string | null;
  country_code: string | null;
  created_at: string;
  onboarding_pending: boolean;
  onboarding_completed_at: string | null;
  product_count: number | string;
  plan_id: string | null;
  auto_steps: string[] | null;
  last_outbound_at: string | null;
  last_inbound_at: string | null;
}

@Injectable({ providedIn: 'root' })
export class NewSignupsService {
  private readonly client = SupabaseClientProvider.getInstance();

  /** Registros de los últimos `days` días (sin demos), más recientes primero.
   *  RPC `cs_recent_signups_admin` (gateado por _assert_internal_admin). */
  async list(days: number): Promise<Either<Error, NewSignup[]>> {
    const { data, error } = await this.client.rpc('cs_recent_signups_admin', {
      p_days: days,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(
      ((data as Row[]) ?? []).map((r) => ({
        tenantId: r.tenant_id,
        slug: r.slug,
        catalogName: r.catalog_name,
        ownerName: r.owner_name,
        ownerEmail: r.owner_email,
        phone: r.phone ?? '',
        countryCode: r.country_code,
        createdAt: r.created_at,
        onboardingPending: r.onboarding_pending,
        onboardingCompletedAt: r.onboarding_completed_at,
        productCount: Number(r.product_count) || 0,
        planId: r.plan_id,
        autoSteps: r.auto_steps ?? [],
        lastOutboundAt: r.last_outbound_at,
        lastInboundAt: r.last_inbound_at,
      }))
    );
  }
}
