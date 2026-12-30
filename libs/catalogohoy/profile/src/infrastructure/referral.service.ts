import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { Either } from '@sweet-monads/either';

export type ReferralStatus = 'pending' | 'qualified' | 'rewarded' | 'expired';
export type PayoutMethod = 'pago_movil' | 'binance' | 'zelle' | 'credit';
export type PayoutStatus = 'requested' | 'paid' | 'rejected';

export interface ReferralItem {
  id: number;
  status: ReferralStatus;
  signupAt: string;
  /** Total ganado en efectivo con este referido (15% de cada pago). */
  earnedUsd: number;
  /** Parte de lo ganado que sigue retenida (30 días por pago). */
  onHoldUsd: number;
  /** Próxima fecha en que se libera una comisión retenida. */
  nextReleaseAt: string | null;
  /** Cantidad de pagos del referido que generaron comisión. */
  payments: number;
  /** Crédito del esquema viejo ($5 por referido, solo para planes). */
  legacyCreditUsd: number | null;
}

export interface ReferralWallet {
  earnedUsd: number;
  availableUsd: number;
  onHoldUsd: number;
  nextReleaseAt: string | null;
  requestedUsd: number;
  withdrawnUsd: number;
  movedToCreditUsd: number;
  commissionPct: number;
  commissionMinUsd: number;
  commissionHoldDays: number;
  payoutMinUsd: number;
  referredDiscountPct: number;
  /** Días mínimos de antelación para entrar en el pago de la semana. */
  payoutNoticeDays: number;
  /** Día (YYYY-MM-DD, Caracas) en que se pagaría un retiro pedido hoy. */
  nextPayoutDate: string | null;
}

export interface ReferralPayout {
  id: number;
  amountUsd: number;
  method: PayoutMethod;
  status: PayoutStatus;
  requestedAt: string;
  /** Día (YYYY-MM-DD) en que se paga. */
  scheduledFor: string | null;
  processedAt: string | null;
  reference: string | null;
  adminNotes: string | null;
}

export interface ReferralOverview {
  code: string | null;
  wallet: ReferralWallet;
  referrals: ReferralItem[];
  payouts: ReferralPayout[];
  /** Crédito para planes (esquema viejo + lo que el dueño pasó a crédito). */
  planCreditUsd: number;
  planCreditUsedUsd: number;
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

/** Mensaje legible para los errores con código de request_referral_payout. */
export function payoutErrorMessage(raw: string): string {
  if (raw.startsWith('min_amount')) return raw.replace(/^min_amount:\s*/, '');
  if (raw.startsWith('insufficient_balance')) return 'No tienes saldo suficiente para ese monto.';
  if (raw.startsWith('open_request')) return 'Ya tienes un retiro en proceso. Espera a que lo paguemos para pedir otro.';
  if (raw.startsWith('missing_details')) return 'Completa los datos para enviarte el pago.';
  if (raw.startsWith('invalid_method')) return 'Elige cómo quieres recibir el pago.';
  return 'No pudimos registrar el retiro. Intenta de nuevo.';
}

@Injectable({ providedIn: 'root' })
export class ReferralService {
  private readonly client = SupabaseClientProvider.getInstance();

  async getOverview(tenantId: number): Promise<Either<Error, ReferralOverview>> {
    const [codeRes, walletRes, tenantRes, referralsRes, commissionsRes, payoutsRes] = await Promise.all([
      this.client.rpc('get_or_create_referral_code', { p_tenant_id: tenantId }),
      this.client.rpc('get_referral_wallet', { p_tenant_id: tenantId }),
      this.client
        .from('tenants')
        .select('referral_credit_usd, referral_credit_used_usd')
        .eq('id', tenantId)
        .maybeSingle(),
      this.client
        .from('referrals')
        .select('id, status, signup_at, referrer_credit_usd')
        .eq('referrer_tenant_id', tenantId)
        .order('signup_at', { ascending: false }),
      this.client
        .from('referral_commissions')
        .select('referral_id, commission_usd, available_at')
        .eq('referrer_tenant_id', tenantId)
        .is('cancelled_at', null),
      this.client
        .from('referral_payouts')
        .select('id, amount_usd, method, status, requested_at, scheduled_for, processed_at, reference, admin_notes')
        .eq('tenant_id', tenantId)
        .order('requested_at', { ascending: false }),
    ]);

    const error = walletRes.error ?? referralsRes.error ?? commissionsRes.error ?? payoutsRes.error;
    if (error) return E.left(new Error(error.message));

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = (walletRes.data ?? {}) as any;
    const wallet: ReferralWallet = {
      earnedUsd: num(w.earned_usd),
      availableUsd: num(w.available_usd),
      onHoldUsd: num(w.on_hold_usd),
      nextReleaseAt: w.next_release_at ?? null,
      requestedUsd: num(w.requested_usd),
      withdrawnUsd: num(w.withdrawn_usd),
      movedToCreditUsd: num(w.moved_to_credit_usd),
      commissionPct: num(w.commission_pct ?? 15),
      commissionMinUsd: num(w.commission_min_usd ?? 0),
      commissionHoldDays: num(w.commission_hold_days ?? 30),
      payoutMinUsd: num(w.payout_min_usd ?? 10),
      referredDiscountPct: num(w.referred_discount_pct ?? 20),
      payoutNoticeDays: num(w.payout_notice_days ?? 4),
      nextPayoutDate: w.next_payout_date ?? null,
    };

    // Agrega las comisiones (una por pago) por referido.
    const now = Date.now();
    const byReferral = new Map<number, { earned: number; onHold: number; next: string | null; payments: number }>();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const c of (commissionsRes.data ?? []) as any[]) {
      const acc = byReferral.get(c.referral_id) ?? { earned: 0, onHold: 0, next: null, payments: 0 };
      const amount = num(c.commission_usd);
      acc.earned += amount;
      acc.payments += 1;
      if (new Date(c.available_at).getTime() > now) {
        acc.onHold += amount;
        if (!acc.next || c.available_at < acc.next) acc.next = c.available_at;
      }
      byReferral.set(c.referral_id, acc);
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const referrals: ReferralItem[] = ((referralsRes.data ?? []) as any[]).map((r) => {
      const acc = byReferral.get(r.id);
      return {
        id: r.id,
        status: r.status,
        signupAt: r.signup_at,
        earnedUsd: Math.round((acc?.earned ?? 0) * 100) / 100,
        onHoldUsd: Math.round((acc?.onHold ?? 0) * 100) / 100,
        nextReleaseAt: acc?.next ?? null,
        payments: acc?.payments ?? 0,
        // Referidos del esquema viejo: $5 de crédito para planes.
        legacyCreditUsd: r.status === 'rewarded' && r.referrer_credit_usd != null ? num(r.referrer_credit_usd) : null,
      };
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payouts: ReferralPayout[] = ((payoutsRes.data ?? []) as any[]).map((p) => ({
      id: p.id,
      amountUsd: num(p.amount_usd),
      method: p.method,
      status: p.status,
      requestedAt: p.requested_at,
      scheduledFor: p.scheduled_for ?? null,
      processedAt: p.processed_at ?? null,
      reference: p.reference ?? null,
      adminNotes: p.admin_notes ?? null,
    }));

    return E.right({
      code: typeof codeRes.data === 'string' ? codeRes.data : null,
      wallet,
      referrals,
      payouts,
      planCreditUsd: num(tenantRes.data?.referral_credit_usd),
      planCreditUsedUsd: num(tenantRes.data?.referral_credit_used_usd),
    });
  }

  async requestPayout(
    tenantId: number,
    amountUsd: number,
    method: PayoutMethod,
    details: Record<string, string>
  ): Promise<Either<Error, { status: 'requested' | 'paid'; payoutId: number }>> {
    const { data, error } = await this.client.rpc('request_referral_payout', {
      p_tenant_id: tenantId,
      p_amount_usd: amountUsd,
      p_method: method,
      p_details: details,
    });
    if (error) return E.left(new Error(payoutErrorMessage(error.message)));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const d = data as any;
    return E.right({ status: d?.status, payoutId: d?.payout_id });
  }
}
