import { matchesSearch, searchWords } from '@shared/domain';
import { Order, OrderItem } from './order';
import { OrderStatusDef, statusKeyOf } from './order-stage';

// Ventas por producto (pedido Motofox, 2026-12-04): a quién se le vendió cada
// producto, en qué orden y cuántas unidades. Lo usan Reportes → "Ventas por
// producto" y Órdenes → Métricas.
//
// Ojo con las líneas "escritas a mano" (orden manual con un producto que no se
// eligió del catálogo, productId `__custom__`): no tienen id, así que solo por
// id nunca aparecen. Si el nombre escrito calza con UN solo producto del
// catálogo ("Power Bank Joyfar" → "POWER BANK 10000 MAH JOYFAR*"), se cuentan
// en ese producto y se marcan como escritas a mano. Si no calza o calza con
// varios, quedan como un producto aparte con el nombre escrito.

/** Producto del catálogo, lo mínimo para nombrar y emparejar. */
export interface SalesCatalogProduct {
  id: string | number;
  name: string;
  sku?: string | null;
  photo?: string | null;
}

/** Una orden en la que se vendió el producto (sus líneas sumadas). */
export interface ProductSaleRow {
  orderId: number;
  orderNumber: number | null;
  date: string;
  customer: string;
  phone: string;
  /** Variantes / tallas vendidas en la orden, separadas por coma. */
  detail: string;
  quantity: number;
  total: number;
  statusKey: string;
  /** Alguna línea de esta orden se escribió a mano (sin elegir del catálogo). */
  handwritten: boolean;
  /** Nombre tal como quedó escrito en la orden, si difiere del producto. */
  lineName: string | null;
}

/** Lo comprado por un cliente (agrupado por teléfono, o nombre sin teléfono). */
export interface ProductSaleCustomer {
  customer: string;
  phone: string;
  orders: number;
  quantity: number;
  total: number;
  last: string;
}

/** Resumen de un producto vendido en el periodo. */
export interface ProductSalesSummary {
  key: string;
  name: string;
  sku: string;
  photo: string | null;
  /** Producto escrito a mano que no calzó con ninguno del catálogo. */
  isCustom: boolean;
  quantity: number;
  total: number;
  orders: number;
  customers: number;
  /** Unidades que vienen de líneas escritas a mano. */
  handwrittenQuantity: number;
  rows: ProductSaleRow[];
  byCustomer: ProductSaleCustomer[];
}

const CUSTOM_ID = '__custom__';

/** ¿La línea se escribió a mano (sin producto del catálogo)? */
export function isHandwrittenLine(item: Pick<OrderItem, 'productId' | 'isCustom'>): boolean {
  return item.isCustom === true || item.productId == null || String(item.productId) === CUSTOM_ID || String(item.productId) === '';
}

/** Clave de agrupación de un producto escrito a mano que no calzó. */
function customKey(name: string): string {
  return `custom:${searchWords(name).join(' ')}`;
}

/**
 * Empareja un nombre escrito a mano con el catálogo: todas sus palabras tienen
 * que estar en el nombre del producto (mismo criterio tolerante que el
 * buscador). Se necesita al menos una palabra de 3+ letras que no sea solo
 * número, y un único candidato. Devuelve el id o null.
 */
export function matchHandwrittenProduct(
  name: string,
  catalog: SalesCatalogProduct[]
): string | null {
  const words = searchWords(name);
  if (!words.some((w) => w.length >= 3 && !/^\d+$/.test(w))) return null;
  let found: string | null = null;
  for (const p of catalog) {
    if (!matchesSearch(p.name ?? '', name)) continue;
    if (found !== null) return null; // ambiguo: más de un producto calza
    found = String(p.id);
  }
  return found;
}

/**
 * Agrupa las líneas de las órdenes por producto. `orders` ya viene filtrado
 * por periodo y estados. `catalog` sirve para nombrar con el nombre actual y
 * para emparejar líneas escritas a mano (puede venir vacío).
 */
export function buildProductSales(
  orders: Order[],
  catalog: SalesCatalogProduct[],
  defs: OrderStatusDef[]
): ProductSalesSummary[] {
  const catalogById = new Map(catalog.map((p) => [String(p.id), p]));
  const matchCache = new Map<string, string | null>();
  const matchFor = (name: string): string | null => {
    const k = searchWords(name).join(' ');
    if (!matchCache.has(k)) matchCache.set(k, matchHandwrittenProduct(name, catalog));
    return matchCache.get(k) ?? null;
  };

  type Acc = {
    summary: Omit<ProductSalesSummary, 'customers' | 'byCustomer'>;
    rowsByOrder: Map<number, ProductSaleRow>;
    detailsByOrder: Map<number, Set<string>>;
    nameDate: string;
  };
  const byKey = new Map<string, Acc>();

  for (const order of orders) {
    for (const item of order.products ?? []) {
      const quantity = Number(item.quantity) || 0;
      if (quantity <= 0) continue;
      const handwritten = isHandwrittenLine(item);
      let key: string;
      let isCustom = false;
      if (!handwritten) {
        key = String(item.productId);
      } else {
        const match = matchFor(item.name ?? '');
        if (match) key = match;
        else {
          key = customKey(item.name ?? '');
          isCustom = true;
        }
      }

      let acc = byKey.get(key);
      if (!acc) {
        const product = catalogById.get(key);
        acc = {
          summary: {
            key,
            name: (product?.name ?? item.name ?? '').trim(),
            sku: product?.sku ?? item.sku ?? '',
            photo: product?.photo ?? item.photo ?? null,
            isCustom,
            quantity: 0,
            total: 0,
            orders: 0,
            handwrittenQuantity: 0,
            rows: [],
          },
          rowsByOrder: new Map(),
          detailsByOrder: new Map(),
          nameDate: '',
        };
        byKey.set(key, acc);
      }
      const s = acc.summary;
      // Sin producto en el catálogo (borrado), nombre y foto de la venta más reciente.
      if (!catalogById.has(key) && !handwritten && order.createdAt > acc.nameDate) {
        acc.nameDate = order.createdAt;
        s.name = (item.name ?? s.name).trim();
        if (item.photo) s.photo = item.photo;
      }

      const total = Number(item.total) || 0;
      s.quantity += quantity;
      s.total += total;
      if (handwritten) s.handwrittenQuantity += quantity;

      let row = acc.rowsByOrder.get(order.id);
      if (!row) {
        row = {
          orderId: order.id,
          orderNumber: order.orderNumber ?? null,
          date: order.createdAt,
          customer: (order.name ?? '').trim() || '—',
          phone: order.phone ?? '',
          detail: '',
          quantity: 0,
          total: 0,
          statusKey: statusKeyOf(order, defs),
          handwritten: false,
          lineName: null,
        };
        acc.rowsByOrder.set(order.id, row);
        acc.detailsByOrder.set(order.id, new Set());
        s.rows.push(row);
      }
      row.quantity += quantity;
      row.total += total;
      if (handwritten) {
        row.handwritten = true;
        if (!isCustom) row.lineName = (item.name ?? '').trim() || null;
      }
      const detail = [item.variantName, item.size].filter(Boolean).join(' · ');
      if (detail) acc.detailsByOrder.get(order.id)!.add(detail);
    }
  }

  const result: ProductSalesSummary[] = [];
  for (const acc of byKey.values()) {
    const s = acc.summary;
    for (const row of s.rows) {
      row.detail = [...(acc.detailsByOrder.get(row.orderId) ?? [])].join(', ');
      row.total = round2(row.total);
    }
    s.rows.sort((a, b) => b.date.localeCompare(a.date));
    s.orders = s.rows.length;
    s.total = round2(s.total);
    const byCustomer = groupByCustomer(s.rows);
    result.push({ ...s, customers: byCustomer.length, byCustomer });
  }
  return result.sort((a, b) => b.quantity - a.quantity || b.total - a.total || a.name.localeCompare(b.name, 'es'));
}

function groupByCustomer(rows: ProductSaleRow[]): ProductSaleCustomer[] {
  const customers = new Map<string, ProductSaleCustomer>();
  for (const r of rows) {
    const digits = r.phone.replace(/\D/g, '');
    // Últimos 7 dígitos: +58 412… y 0412… son el mismo cliente.
    const ck = digits.length >= 7 ? digits.slice(-7) : r.customer.toLowerCase();
    const c = customers.get(ck) ?? { customer: r.customer, phone: r.phone, orders: 0, quantity: 0, total: 0, last: r.date };
    c.orders += 1;
    c.quantity += r.quantity;
    c.total = round2(c.total + r.total);
    if (r.date > c.last) c.last = r.date;
    customers.set(ck, c);
  }
  return [...customers.values()].sort((a, b) => b.quantity - a.quantity || b.total - a.total);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
