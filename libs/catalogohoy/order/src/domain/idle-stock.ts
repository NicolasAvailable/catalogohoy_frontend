/** Producto del inventario para medir el stock parado. `stock` ya es el total
 *  (tallas y variantes sumadas, ver `totalStockOf`); null = sin control de stock. */
export interface IdleStockProduct {
  id: string;
  name: string;
  photo: string | null;
  stock: number | null;
  cost: number | null;
  price: number;
}

export interface IdleStockRow extends IdleStockProduct {
  stock: number;
  /** stock × costo; si el producto no tiene costo, stock × precio de venta. */
  value: number;
  valuedAtCost: boolean;
}

/** Stock parado: productos con unidades en stock que NO se vendieron en el
 *  periodo (`soldIds` = ids de producto con ventas). Ordenado por valor. */
export function idleStock(products: IdleStockProduct[], soldIds: Set<string>): IdleStockRow[] {
  const rows: IdleStockRow[] = [];
  for (const p of products) {
    if (p.stock == null || !(p.stock > 0) || soldIds.has(p.id)) continue;
    const valuedAtCost = p.cost != null && p.cost > 0;
    const unit = valuedAtCost ? (p.cost as number) : Number(p.price) || 0;
    rows.push({ ...p, stock: p.stock, value: Math.round(p.stock * unit * 100) / 100, valuedAtCost });
  }
  return rows.sort((a, b) => b.value - a.value || b.stock - a.stock);
}
