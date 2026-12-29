import { inject, Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { TenantStore } from '@catalogohoy/tenant';
import { E } from '@shared/domain';
import { ClientBackup, ClientBackupReason, ClientBackupRow } from '../domain/client-backup';

/** Copias de los clientes (tabla `customer_backups`). El navegador solo lee;
 *  crear, borrar todos y restaurar son RPC (migración 20261228170000). */
@Injectable({ providedIn: 'root' })
export class ClientBackupService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly tenantStore = inject(TenantStore);

  /** Id de la copia, o null si no hay clientes que copiar. */
  async create(reason: ClientBackupReason): Promise<E.Either<Error, number | null>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No tenant'));
    const { data, error } = await this.client.rpc('create_customer_backup', {
      p_tenant_id: tenantId,
      p_reason: reason,
    });
    return error ? E.left(new Error(error.message)) : E.right(data as number | null);
  }

  async list(): Promise<E.Either<Error, ClientBackup[]>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No tenant'));
    const { data, error } = await this.client
      .from('customer_backups')
      .select('id, created_at, reason, customer_count')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });
    if (error) return E.left(new Error(error.message));
    return E.right(
      (data ?? []).map((r) => ({
        id: r.id as number,
        createdAt: r.created_at as string,
        reason: r.reason as ClientBackupReason,
        customerCount: r.customer_count as number,
      }))
    );
  }

  async getRows(backupId: number): Promise<E.Either<Error, ClientBackupRow[]>> {
    const { data, error } = await this.client
      .from('customer_backups')
      .select('snapshot')
      .eq('id', backupId)
      .single();
    if (error) return E.left(new Error(error.message));
    return E.right((data?.snapshot ?? []) as ClientBackupRow[]);
  }

  /** Copia y borra en la misma transacción (solo el dueño). Devuelve cuántos borró. */
  async deleteAll(): Promise<E.Either<Error, number>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No tenant'));
    const { data, error } = await this.client.rpc('delete_all_customers', { p_tenant_id: tenantId });
    return error ? E.left(new Error(error.message)) : E.right(Number(data) || 0);
  }

  /** Repone los que falten, sin pisar los actuales. Devuelve cuántos repuso. */
  async restore(backupId: number): Promise<E.Either<Error, number>> {
    const { data, error } = await this.client.rpc('restore_customer_backup', { p_backup_id: backupId });
    return error ? E.left(new Error(error.message)) : E.right(Number(data) || 0);
  }
}
