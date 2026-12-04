import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import {
  BaseStripeConnectService,
  StripeConnectAccount,
  StripeConnectRequirements,
  StripeConnectStatus,
} from '../domain/stripe-connect';

interface AccountRow {
  external_account_id: string | null;
  status: StripeConnectStatus;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requirements: StripeConnectRequirements | null;
  is_enabled: boolean;
  country_code: string | null;
  default_currency: string | null;
  livemode: boolean;
}

/** Lee el cuerpo { error } de un FunctionsHttpError (mensaje en español). */
async function functionError(error: unknown, fallback: string): Promise<Error> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    try {
      const body = await ctx.json();
      if (body?.error) return new Error(body.error);
    } catch {
      // cae al genérico
    }
  }
  return new Error((error as Error)?.message || fallback);
}

@Injectable({ providedIn: 'root' })
export class StripeConnectService implements BaseStripeConnectService {
  private readonly client = SupabaseClientProvider.getInstance();

  public async getAccount(
    tenantId: number
  ): Promise<E.Either<Error, StripeConnectAccount | null>> {
    const { data, error } = await this.client
      .from('tenant_payment_accounts_public')
      .select(
        'external_account_id, status, charges_enabled, payouts_enabled, details_submitted, requirements, is_enabled, country_code, default_currency, livemode'
      )
      .eq('tenant_id', tenantId)
      .eq('provider', 'stripe')
      .maybeSingle();

    if (error) return E.left(new Error(error.message));
    if (!data) return E.right(null);
    const row = data as AccountRow;
    return E.right({
      externalAccountId: row.external_account_id,
      status: row.status,
      chargesEnabled: row.charges_enabled,
      payoutsEnabled: row.payouts_enabled,
      detailsSubmitted: row.details_submitted,
      requirements: row.requirements,
      isEnabled: row.is_enabled,
      countryCode: row.country_code,
      defaultCurrency: row.default_currency,
      livemode: row.livemode,
    });
  }

  public async startOnboarding(
    tenantId: number,
    returnUrl: string
  ): Promise<E.Either<Error, string>> {
    const { data, error } = await this.client.functions.invoke<{
      success: boolean;
      url?: string;
      error?: string;
    }>('stripe-connect-onboard', {
      body: { action: 'onboard', tenantId, returnUrl },
    });
    if (error) return E.left(await functionError(error, 'No se pudo abrir Stripe'));
    if (!data?.success || !data.url) {
      return E.left(new Error(data?.error ?? 'No se pudo abrir Stripe'));
    }
    return E.right(data.url);
  }

  public async sync(tenantId: number): Promise<E.Either<Error, void>> {
    const { data, error } = await this.client.functions.invoke<{
      success: boolean;
      error?: string;
    }>('stripe-connect-onboard', { body: { action: 'sync', tenantId } });
    if (error) return E.left(await functionError(error, 'No se pudo actualizar el estado'));
    if (!data?.success) {
      return E.left(new Error(data?.error ?? 'No se pudo actualizar el estado'));
    }
    return E.right(undefined);
  }

  public async setEnabled(
    tenantId: number,
    enabled: boolean
  ): Promise<E.Either<Error, void>> {
    const { data, error } = await this.client.functions.invoke<{
      success: boolean;
      error?: string;
    }>('stripe-connect-onboard', {
      body: { action: 'set_enabled', tenantId, enabled },
    });
    if (error) return E.left(await functionError(error, 'No se pudo guardar'));
    if (!data?.success) return E.left(new Error(data?.error ?? 'No se pudo guardar'));
    return E.right(undefined);
  }
}
