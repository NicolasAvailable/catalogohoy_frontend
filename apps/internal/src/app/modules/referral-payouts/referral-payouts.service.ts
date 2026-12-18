import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { Either } from '@sweet-monads/either';

export type PayoutStatus = 'requested' | 'paid' | 'rejected';

export interface AdminPayout {
  id: number;
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  ownerEmail: string | null;
  ownerPhone: string | null;
  amountUsd: number;
  method: 'pago_movil' | 'binance' | 'zelle';
  details: Record<string, string>;
  status: PayoutStatus;
  requestedAt: string;
  /** Día (YYYY-MM-DD, Caracas) en que toca pagarlo. */
  scheduledFor: string | null;
  processedAt: string | null;
  reference: string | null;
  adminNotes: string | null;
  availableUsd: number;
}

export interface AdminReferrer {
  tenantId: number;
  tenantName: string;
  tenantSlug: string;
  total: number;
  pending: number;
  rewarded: number;
  expired: number;
  earnedUsd: number;
  availableUsd: number;
  onHoldUsd: number;
  withdrawnUsd: number;
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

@Injectable({ providedIn: 'root' })
export class ReferralPayoutsService {
  private readonly client = SupabaseClientProvider.getInstance();

  async listPayouts(): Promise<Either<Error, AdminPayout[]>> {
    const { data, error } = await this.client.rpc('admin_list_referral_payouts', { p_status: null });
    if (error) return E.left(new Error(error.message));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return E.right(((data ?? []) as any[]).map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantSlug: r.tenant_slug,
      ownerEmail: r.owner_email ?? null,
      ownerPhone: r.owner_phone ?? null,
      amountUsd: num(r.amount_usd),
      method: r.method,
      details: r.details ?? {},
      status: r.status,
      requestedAt: r.requested_at,
      scheduledFor: r.scheduled_for ?? null,
      processedAt: r.processed_at ?? null,
      reference: r.reference ?? null,
      adminNotes: r.admin_notes ?? null,
      availableUsd: num(r.available_usd),
    })));
  }

  async listReferrers(): Promise<Either<Error, AdminReferrer[]>> {
    const { data, error } = await this.client.rpc('admin_list_referrers');
    if (error) return E.left(new Error(error.message));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return E.right(((data ?? []) as any[]).map((r) => ({
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      tenantSlug: r.tenant_slug,
      total: num(r.total),
      pending: num(r.pending),
      rewarded: num(r.rewarded),
      expired: num(r.expired),
      earnedUsd: num(r.balance?.earned_usd),
      availableUsd: num(r.balance?.available_usd),
      onHoldUsd: num(r.balance?.on_hold_usd),
      withdrawnUsd: num(r.balance?.withdrawn_usd),
    })));
  }

  async process(
    payoutId: number,
    action: 'paid' | 'rejected',
    reference: string | null,
    notes: string | null
  ): Promise<Either<Error, void>> {
    const { error } = await this.client.rpc('admin_process_referral_payout', {
      p_payout_id: payoutId,
      p_action: action,
      p_reference: reference,
      p_notes: notes,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }
}
