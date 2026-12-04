import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { SalesCatalogProduct } from '@catalogohoy/order';
import { E } from '@shared/domain';

type CatalogRow = { id: number; name: string | null; sku: string | null; photos: string[] | null };

/**
 * Catálogo mínimo (id, nombre, sku, foto) para "Ventas por producto": nombra
 * los productos con su nombre actual y empareja las líneas escritas a mano.
 */
@Injectable({ providedIn: 'root' })
export class ProductSalesService {
  private readonly client = SupabaseClientProvider.getInstance();

  public async getCatalog(tenantId: number): Promise<E.Either<Error, SalesCatalogProduct[]>> {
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
