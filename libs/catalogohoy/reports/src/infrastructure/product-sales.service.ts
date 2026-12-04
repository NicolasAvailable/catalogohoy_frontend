import { inject, Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import {
  buildProductSales,
  defaultProfitStatusKeys,
  filterOrdersByStatusKeys,
  OrderStageStore,
  OrderStore,
  SalesCatalogProduct,
  statusKeyOf,
} from '@catalogohoy/order';
import { E } from '@shared/domain';
import { ReportProductSales } from '../domain';

type CatalogRow = { id: number; name: string | null; sku: string | null; photos: string[] | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Arma la sección "Ventas por producto" del snapshot de un reporte (pedido
 * Motofox, 2026-12-04). El RPC `build_report_snapshot` no la calcula: hace
 * falta emparejar las líneas escritas a mano con el catálogo y usar las etapas
 * propias de la tienda, que ya viven en el cliente (`buildProductSales`).
 * Queda guardada en el snapshot como el resto: el reporte no cambia después.
 */
@Injectable({ providedIn: 'root' })
export class ProductSalesSnapshotService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly orderStore = inject(OrderStore);
  private readonly stageStore = inject(OrderStageStore);

  /** Periodo inclusivo [start, end], igual que el resto del reporte. */
  public async build(
    tenantId: number,
    start: Date,
    end: Date
  ): Promise<E.Either<Error, ReportProductSales>> {
    const catalogResult = await this.getCatalog(tenantId);
    if (catalogResult.isLeft()) return E.left(catalogResult.value);

    await this.stageStore.load();
    const defs = this.stageStore.defs();
    const orders = await this.orderStore.fetchOrdersInRange(
      start.toISOString(),
      new Date(end.getTime() + 1).toISOString()
    );

    const counted = defaultProfitStatusKeys(defs);
    const countedSet = new Set(counted);
    const excludedByStatus = new Map<string, number>();
    for (const o of orders) {
      const key = statusKeyOf(o, defs);
      if (!countedSet.has(key)) excludedByStatus.set(key, (excludedByStatus.get(key) ?? 0) + 1);
    }
    const defOf = (key: string) => defs.find((d) => d.key === key);

    const products = buildProductSales(
      filterOrdersByStatusKeys(orders, counted, defs),
      catalogResult.value,
      defs
    );

    return E.right({
      excluded: {
        count: [...excludedByStatus.values()].reduce((a, b) => a + b, 0),
        labels: [...excludedByStatus.keys()].map((k) => defOf(k)?.label ?? k),
      },
      products: products.map((p) => ({
        key: p.key,
        name: p.name,
        sku: p.sku || null,
        photo: p.photo,
        isCustom: p.isCustom,
        quantity: p.quantity,
        total: round2(p.total),
        orders: p.orders,
        customers: p.customers,
        handwrittenQuantity: p.handwrittenQuantity,
        rows: p.rows.map((r) => ({
          orderId: r.orderId,
          orderNumber: r.orderNumber,
          date: r.date,
          customer: r.customer,
          phone: r.phone,
          detail: r.detail,
          quantity: r.quantity,
          total: round2(r.total),
          status: defOf(r.statusKey)?.label ?? r.statusKey,
          statusColor: defOf(r.statusKey)?.color ?? '#9ca3af',
          lineName: r.handwritten ? r.lineName : null,
        })),
        byCustomer: p.byCustomer.map((c) => ({
          customer: c.customer,
          phone: c.phone,
          orders: c.orders,
          quantity: c.quantity,
          total: round2(c.total),
        })),
      })),
    });
  }

  /** Catálogo mínimo: nombre actual de cada producto y emparejar lo escrito a mano. */
  private async getCatalog(tenantId: number): Promise<E.Either<Error, SalesCatalogProduct[]>> {
    const pageSize = 1000;
    const all: SalesCatalogProduct[] = [];
    for (let page = 0; page < 50; page++) {
      const { data, error } = await this.client
        .from('products')
        .select('id, name, sku, photos')
        .eq('tenant_id', tenantId)
        .order('id', { ascending: true })
        .range(page * pageSize, page * pageSize + pageSize - 1);
      if (error) return E.left(new Error(error.message));
      const rows = (data ?? []) as CatalogRow[];
      for (const r of rows) {
        all.push({ id: r.id, name: r.name ?? '', sku: r.sku, photo: r.photos?.[0] ?? null });
      }
      if (rows.length < pageSize) break;
    }
    return E.right(all);
  }
}
