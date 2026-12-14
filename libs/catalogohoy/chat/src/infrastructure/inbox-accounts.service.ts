import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import { ChatChannel, InboxAccount, InboxAccountMapper } from '../domain';

/** Cuentas conectadas a la bandeja (varios números / cuentas por canal). */
@Injectable({ providedIn: 'root' })
export class InboxAccountsService {
  private readonly client = SupabaseClientProvider.getInstance();

  /** Todas las cuentas de la tienda (activas e inactivas, para etiquetar los
   *  chats viejos), en orden de conexión. Sin tokens (vista `inbox_accounts`). */
  async list(tenantId: number): Promise<E.Either<Error, InboxAccount[]>> {
    const { data, error } = await this.client
      .from('inbox_accounts')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: true });
    if (error) return E.left(new Error(error.message));
    return E.right((data ?? []).map(InboxAccountMapper.toDomain));
  }

  /** Guarda el nombre y el color de una cuenta. */
  async saveSettings(
    tenantId: number,
    channel: ChatChannel,
    accountKey: string,
    label: string | null,
    color: string | null
  ): Promise<E.Either<Error, void>> {
    const { error } = await this.client.from('inbox_account_settings').upsert(
      {
        tenant_id: tenantId,
        channel,
        account_key: accountKey,
        label: label?.trim() || null,
        color,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id,channel,account_key' }
    );
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  /** Tope de cuentas por canal según el plan de la tienda. */
  async limit(tenantId: number): Promise<E.Either<Error, number>> {
    const { data, error } = await this.client.rpc('inbox_accounts_limit', {
      p_tenant: tenantId,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(Number(data) > 0 ? Number(data) : 1);
  }
}
