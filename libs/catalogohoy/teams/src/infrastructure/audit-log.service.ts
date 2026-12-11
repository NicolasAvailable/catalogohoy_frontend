import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { E } from '@shared/domain';
import {
  AuditActorKind,
  AuditEvent,
  AuditFieldChange,
  AuditLogEntry,
  AuditLogFilters,
  AuditLogPage,
} from '../domain';

interface AuditLogRow {
  id: number;
  entity_type: string;
  entity_id: string | null;
  entity_name: string | null;
  event: AuditEvent;
  changes: AuditFieldChange[] | Record<string, unknown> | string | null;
  stock_before: number | string | null;
  stock_after: number | string | null;
  actor_kind: AuditActorKind;
  actor_email: string | null;
  source: string | null;
  order_id: number | null;
  reason: string | null;
  created_at: string;
  total_count: number | string;
}

/** Bitácora del catálogo (Equipo → Bitácora). Lee `tenant_audit_log` con la
 *  RPC `get_tenant_audit_log`, que filtra y junta en una sola entrada los
 *  pares devolver/descontar que deja una orden al volver a guardarse. */
@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private readonly client = SupabaseClientProvider.getInstance();

  async getPage(
    tenantId: number,
    filters: AuditLogFilters,
    page = 1,
    pageSize = 20
  ): Promise<E.Either<Error, AuditLogPage>> {
    const { data, error } = await this.client.rpc('get_tenant_audit_log', {
      p_tenant_id: tenantId,
      p_search: filters.search?.trim() || null,
      p_actor: filters.actor || null,
      p_entity: filters.entity || null,
      p_entity_type: filters.entityType || null,
      p_entity_id: filters.entityId || null,
      p_since: filters.since || null,
      p_stock_only: !!filters.stockOnly,
      p_limit: pageSize,
      p_offset: (page - 1) * pageSize,
    });

    if (error) return E.left(new Error(error.message));

    const rows = (data ?? []) as AuditLogRow[];
    return E.right({
      entries: rows.map((row) => this.toEntry(row)),
      totalCount: Number(rows[0]?.total_count ?? 0),
    });
  }

  /** Emails de los miembros que aparecen en la bitácora (filtro "Persona"). */
  async getActors(tenantId: number): Promise<E.Either<Error, string[]>> {
    const { data, error } = await this.client.rpc('get_tenant_audit_actors', {
      p_tenant_id: tenantId,
    });
    if (error) return E.left(new Error(error.message));
    return E.right(
      ((data ?? []) as { actor_email: string }[]).map((r) => r.actor_email)
    );
  }

  /** users.id → nombre de las personas del equipo, para mostrar el
   *  responsable de una orden ("Responsable: — → Ana"). */
  async getPeopleNames(tenantId: number): Promise<Record<string, string>> {
    const { data, error } = await this.client.rpc('get_order_assignees', {
      p_tenant_id: tenantId,
    });
    if (error || !Array.isArray(data)) return {};
    return Object.fromEntries(
      (data as { user_id: number; name: string | null; email: string | null }[]).map((r) => [
        String(r.user_id),
        r.name || (r.email ?? '').split('@')[0] || String(r.user_id),
      ])
    );
  }

  private toEntry(row: AuditLogRow): AuditLogEntry {
    let changes = row.changes ?? [];
    if (typeof changes === 'string') {
      try {
        changes = JSON.parse(changes);
      } catch {
        changes = [];
      }
    }
    const num = (v: number | string | null) =>
      v === null || v === undefined || v === '' ? null : Number(v);

    return {
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      entityName: row.entity_name,
      event: row.event,
      changes: changes as AuditLogEntry['changes'],
      stockBefore: num(row.stock_before),
      stockAfter: num(row.stock_after),
      actorKind: row.actor_kind,
      actorEmail: row.actor_email,
      source: row.source,
      orderId: row.order_id,
      reason: row.reason,
      createdAt: row.created_at,
    };
  }
}
