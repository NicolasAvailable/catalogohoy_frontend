import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import * as E from '@sweet-monads/either';
import * as XLSX from 'xlsx';
import { Client } from '../domain/client.model';
import { CLIENT_EXPORT_HEADERS, ClientImportPlan } from '../domain/client-excel';

/** Importar / exportar Clientes en Excel (CAT-239). */
@Injectable({ providedIn: 'root' })
export class ClientExcelService {
  private readonly client = SupabaseClientProvider.getInstance();

  /** Descarga la lista como `.xlsx`. Sirve también de plantilla para importar. */
  exportClients(
    clients: Client[],
    currencySymbol: string,
    // `includeStats: false` para copias de seguridad: no guardan totales de compra.
    { fileName = `clientes_${new Date().toISOString().slice(0, 10)}`, includeStats = true } = {}
  ): E.Either<Error, void> {
    try {
      const statHeaders = ['Pedidos', 'Total gastado', 'Último pedido', 'Con cuenta'];
      const headers = CLIENT_EXPORT_HEADERS.filter((h) => includeStats || !statHeaders.includes(h));
      const rows = clients.map((c) => {
        const r: Record<string, string | number> = {
          Nombre: c.name,
          Teléfono: c.phone,
          Correo: c.email ?? '',
          'Cédula / RIF': c.document ?? '',
          Dirección: c.address ?? '',
          Cumpleaños: c.birthday ?? '',
          Etiquetas: c.tags.map((t) => t.name).join(', '),
          Pedidos: c.totalOrders,
          'Total gastado': Number(c.totalSpentUsd.toFixed(2)),
          'Último pedido': c.totalOrders > 0 && c.lastOrderAt ? c.lastOrderAt.slice(0, 10) : '',
          'Con cuenta': c.hasAccount ? (c.accountEmailVerified ? 'Sí (correo confirmado)' : 'Sí (sin confirmar)') : 'No',
          Notas: c.notes ?? '',
        };
        if (!includeStats) statHeaders.forEach((h) => delete r[h]);
        return r;
      });
      const sheet = XLSX.utils.json_to_sheet(rows, { header: [...headers] });
      sheet['!cols'] = headers.map((h) => ({
        wch: Math.min(
          40,
          Math.max(h.length, ...rows.map((r) => String(r[h] ?? '').length)) + 2
        ),
      }));
      // La moneda va en el encabezado ("Total gastado ($)").
      const totalCol = headers.indexOf('Total gastado');
      const cell = XLSX.utils.encode_cell({ r: 0, c: Math.max(totalCol, 0) });
      if (totalCol >= 0 && sheet[cell]) sheet[cell].v = `Total gastado (${currencySymbol})`;
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Clientes');
      XLSX.writeFile(book, `${fileName}.xlsx`);
      return E.right(undefined);
    } catch (e) {
      return E.left(e instanceof Error ? e : new Error('No se pudo exportar'));
    }
  }

  /** Lee la primera hoja del archivo como filas {encabezado: valor}. */
  async readFile(file: File): Promise<E.Either<Error, Record<string, unknown>[]>> {
    try {
      const buf = await file.arrayBuffer();
      const book = XLSX.read(buf, { type: 'array', cellDates: true });
      const first = book.SheetNames[0];
      if (!first) return E.right([]);
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[first], {
        defval: '',
        raw: true,
      });
      return E.right(rows);
    } catch {
      return E.left(new Error('No pudimos leer el archivo. Usa un Excel (.xlsx) o CSV.'));
    }
  }

  /**
   * Aplica el plan: crea los clientes nuevos (en lotes) y, en los que ya
   * existían, solo llena los datos que estaban vacíos (no pisa lo que hay).
   */
  async applyImport(
    tenantId: number,
    plan: ClientImportPlan,
    current: Client[]
  ): Promise<E.Either<Error, { created: number; updated: number }>> {
    let created = 0;
    for (let i = 0; i < plan.toCreate.length; i += 200) {
      const batch = plan.toCreate.slice(i, i + 200).map((r) => ({
        tenant_id: tenantId,
        name: r.name,
        phone: r.phone,
        email: r.email,
        document: r.document,
        address: r.address,
        birthday: r.birthday,
        notes: r.notes,
      }));
      const { error } = await this.client
        .from('customers')
        .upsert(batch, { onConflict: 'tenant_id,phone', ignoreDuplicates: true });
      if (error) return E.left(new Error(error.message));
      created += batch.length;
    }

    const byId = new Map(current.filter((c) => c.id != null).map((c) => [c.id as number, c]));
    const updates = plan.toUpdate
      .map((r) => {
        const c = byId.get(r.customerId);
        if (!c) return null;
        const patch: Record<string, string> = {};
        if (r.email && !c.email) patch['email'] = r.email;
        if (r.document && !c.document) patch['document'] = r.document;
        if (r.address && !c.address) patch['address'] = r.address;
        if (r.birthday && !c.birthday) patch['birthday'] = r.birthday;
        if (r.notes && !c.notes) patch['notes'] = r.notes;
        if (r.name && r.name !== 'Cliente' && (!c.name || c.name === 'Cliente')) patch['name'] = r.name;
        return Object.keys(patch).length ? { id: r.customerId, patch } : null;
      })
      .filter((u): u is { id: number; patch: Record<string, string> } => !!u);

    let updated = 0;
    for (let i = 0; i < updates.length; i += 10) {
      const results = await Promise.all(
        updates.slice(i, i + 10).map((u) =>
          this.client
            .from('customers')
            .update({ ...u.patch, updated_at: new Date().toISOString() })
            .eq('id', u.id)
        )
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) return E.left(new Error(failed.error.message));
      updated += results.length;
    }
    return E.right({ created, updated });
  }
}
