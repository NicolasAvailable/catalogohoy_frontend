import { Client, ClientTag } from './client.model';

/** Por qué se creó la copia. */
export type ClientBackupReason =
  | 'manual'
  | 'before_delete'
  | 'before_import'
  | 'before_restore';

/** Copia de los clientes (fila de `customer_backups`, sin el contenido). */
export interface ClientBackup {
  id: number;
  createdAt: string;
  reason: ClientBackupReason;
  customerCount: number;
}

/** Cliente crudo dentro de la copia: fila de `customers` + ids de etiquetas. */
export interface ClientBackupRow {
  id: number;
  name: string | null;
  nickname?: string | null;
  phone: string;
  email?: string | null;
  birthday?: string | null;
  address?: string | null;
  document?: string | null;
  notes?: string | null;
  referral_code?: string | null;
  tag_ids?: number[];
}

export const CLIENT_BACKUP_REASON_LABEL: Record<ClientBackupReason, string> = {
  manual: 'Creada a mano',
  before_delete: 'Antes de borrar todos',
  before_import: 'Antes de importar',
  before_restore: 'Antes de restaurar',
};

/** La copia no guarda totales de compra: quedan en 0 y no se exportan. */
export function backupRowsToClients(rows: ClientBackupRow[], tags: ClientTag[]): Client[] {
  const byId = new Map(tags.map((t) => [t.id, t]));
  return rows.map((r) => ({
    id: r.id,
    phone: r.phone,
    name: r.name ?? 'Cliente',
    nickname: r.nickname ?? null,
    email: r.email ?? null,
    birthday: r.birthday ?? null,
    address: r.address ?? null,
    document: r.document ?? null,
    notes: r.notes ?? null,
    referralCode: r.referral_code ?? null,
    tags: (r.tag_ids ?? []).flatMap((id) => byId.get(id) ?? []),
    totalOrders: 0,
    totalSpentUsd: 0,
    totalSpentBs: 0,
    avgOrderUsd: 0,
    firstOrderAt: null,
    lastOrderAt: null,
  }));
}
