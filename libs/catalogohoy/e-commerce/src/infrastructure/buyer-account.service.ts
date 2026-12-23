import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import * as E from '@sweet-monads/either';
import {
  BaseBuyerAccountService,
  BuyerAccountData,
  BuyerProfileInput,
  BuyerVerifyResult,
} from '../domain/buyer-account';

/** Cuentas de compradores (CAT-239): edge `buyer-auth` + RPCs `buyer_*`. */
@Injectable({ providedIn: 'root' })
export class BuyerAccountService implements BaseBuyerAccountService {
  private readonly client = SupabaseClientProvider.getInstance();

  /** Invoca `buyer-auth`; los errores vuelven como `Error(<código>)`. */
  private async invoke<T>(body: Record<string, unknown>): Promise<E.Either<Error, T>> {
    const { data, error } = await this.client.functions.invoke('buyer-auth', { body });
    if (error) {
      // FunctionsHttpError trae el body real en `context`.
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.json === 'function') {
        try {
          const parsed = await ctx.json();
          if (parsed?.error) return E.left(new Error(String(parsed.error)));
        } catch {
          // cae al error genérico
        }
      }
      return E.left(new Error('server_error'));
    }
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    if (parsed?.error) return E.left(new Error(String(parsed.error)));
    return E.right(parsed as T);
  }

  public async sendCode(tenantId: number, email: string) {
    const res = await this.invoke<{ ok: boolean; hint: string }>({
      action: 'send_code',
      tenantId,
      email,
    });
    return res.mapRight((r) => ({ hint: r.hint }));
  }

  public verifyCode(tenantId: number, email: string, code: string) {
    return this.invoke<BuyerVerifyResult>({ action: 'verify', tenantId, email, code });
  }

  /** Alta sin código (tiendas que apagaron la verificación). `needs_code` si el correo ya tiene cuenta. */
  public register(tenantId: number, email: string, name: string, phone: string) {
    return this.invoke<BuyerVerifyResult>({ action: 'register', tenantId, email, name, phone });
  }

  public async getAccount(token: string): Promise<E.Either<Error, BuyerAccountData | null>> {
    const { data, error } = await this.client.rpc('buyer_account_me', { p_token: token });
    if (error) return E.left(new Error(error.message));
    if (!data) return E.right(null);
    const d = data as BuyerAccountData;
    return E.right({
      account: d.account,
      orders: (d.orders ?? []).map((o) => ({
        ...o,
        totalUsd: Number(o.totalUsd) || 0,
        items: Number(o.items) || 0,
      })),
    });
  }

  public async updateProfile(token: string, input: BuyerProfileInput) {
    const { data, error } = await this.client.rpc('buyer_account_update', {
      p_token: token,
      p_name: input.name,
      p_phone: input.phone,
      p_address: input.address,
      p_document: input.document,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(data === true);
  }

  public async claimOrder(token: string, orderId: number) {
    const { data, error } = await this.client.rpc('buyer_claim_order', {
      p_token: token,
      p_order_id: orderId,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(data === true);
  }

  public async logout(token: string): Promise<E.Either<Error, true>> {
    const { error } = await this.client.rpc('buyer_logout', { p_token: token });
    if (error) return E.left(new Error(error.message));
    return E.right(true);
  }
}
