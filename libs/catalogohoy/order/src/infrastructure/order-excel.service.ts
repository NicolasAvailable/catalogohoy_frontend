import { inject, Injectable } from '@angular/core';
import { E } from '@shared/domain';
import * as XLSX from 'xlsx';
import {
  Order,
  OrderExcelClient,
  OrderExcelLine,
  OrderExcelParseResult,
  OrderItem,
  OrderStatus,
} from '../domain';
import { OrderService } from './order.service';

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  completed: 'Completada',
  cancelled: 'Cancelada',
  credit: 'A crédito',
};

/** URL http(s) válida o null (snapshots viejos traen '' o rutas sueltas). */
const asUrl = (u: unknown): string | null =>
  typeof u === 'string' && /^https?:\/\//i.test(u.trim()) ? u.trim() : null;

const isCatalogLine = (item: OrderItem): boolean =>
  !item.isCustom && item.productId !== '__custom__' && item.productId != null;

/** Ancho de columna acotado para que un valor largo no explote la hoja. */
function fitColumns(
  rows: Record<string, unknown>[],
  max: number
): XLSX.ColInfo[] {
  return Object.keys(rows[0] ?? {}).map((key) => ({
    wch: Math.min(
      max,
      Math.max(key.length, ...rows.map((r) => String(r[key] ?? '').length)) + 2
    ),
  }));
}

/** Convierte en link clickeable cada celda con URL de la columna `header`. */
function linkColumn(
  sheet: XLSX.WorkSheet,
  rows: Record<string, unknown>[],
  header: string
): void {
  const col = Object.keys(rows[0] ?? {}).indexOf(header);
  if (col < 0) return;
  rows.forEach((r, i) => {
    const url = asUrl(r[header]);
    const cell = sheet[XLSX.utils.encode_cell({ r: i + 1, c: col })];
    if (url && cell) cell.l = { Target: url };
  });
}

@Injectable({ providedIn: 'root' })
export class OrderExcelService {
  private readonly orderService = inject(OrderService);

  /** Exporta órdenes a un `.xlsx` con tres hojas:
   *  - "Órdenes": una fila por orden (productos como "2x Nombre | 1x Otro").
   *  - "Detalle": una fila por producto de cada orden, con el link de su imagen.
   *  - "Productos": un producto por fila con las columnas del importador de
   *    productos (nombre, precio, sku, imagenes) → se puede subir tal cual en
   *    otro catálogo y los productos se crean con sus fotos.
   *  La imagen es la foto guardada en la orden; si la línea no la tiene, se usa
   *  la foto actual del producto en el catálogo. Sin foto → celda vacía.
   *  `currencySymbol` es la moneda de referencia (encabezado de los totales). */
  async exportOrders(
    orders: Order[],
    currencySymbol: string
  ): Promise<E.Either<Error, void>> {
    try {
      const photoOf = await this.resolvePhotos(orders);

      const rows = orders.map((o) => ({
        'N°': o.orderNumber ?? o.id,
        Fecha: o.createdAt
          ? new Date(o.createdAt).toLocaleDateString('es-VE')
          : '',
        Cliente: o.name,
        Teléfono: o.phone ?? '',
        Estado: STATUS_LABELS[o.status] ?? o.status,
        Productos: o.products
          .map((p) => `${p.quantity}x ${p.name}`)
          .join(' | '),
        'Método de pago': o.paymentMethod ?? '',
        Envío: o.shippingMethod?.name ?? '',
        [`Total (${currencySymbol})`]: o.totalUsd,
        'Total Bs': o.totalBs ?? '',
      }));

      const detail: Record<string, unknown>[] = orders.flatMap((o) =>
        o.products.map((p) => ({
          'N° orden': o.orderNumber ?? o.id,
          Fecha: o.createdAt
            ? new Date(o.createdAt).toLocaleDateString('es-VE')
            : '',
          Cliente: o.name,
          Producto: p.name,
          Variante: p.variantName ?? '',
          Talla: p.size ?? '',
          SKU: p.sku ?? '',
          Cantidad: p.quantity,
          [`Precio (${currencySymbol})`]: p.price,
          [`Total (${currencySymbol})`]: p.total,
          Imagen: photoOf(p) ?? '',
        }))
      );

      // Un producto por fila (la primera aparición manda el precio).
      const unique = new Map<string, Record<string, unknown>>();
      for (const o of orders) {
        for (const p of o.products) {
          const key = isCatalogLine(p)
            ? `p:${p.productId}`
            : `c:${String(p.name ?? '')
                .trim()
                .toLowerCase()}`;
          const photo = photoOf(p);
          const prev = unique.get(key);
          if (prev) {
            if (!prev['imagenes'] && photo) prev['imagenes'] = photo;
            continue;
          }
          unique.set(key, {
            nombre: p.name,
            precio: p.price,
            sku: p.sku ?? '',
            imagenes: photo ?? '',
          });
        }
      }
      const products = [...unique.values()];

      const ordersSheet = XLSX.utils.json_to_sheet(rows);
      ordersSheet['!cols'] = fitColumns(rows, 50);
      const detailSheet = XLSX.utils.json_to_sheet(detail);
      detailSheet['!cols'] = fitColumns(detail, 50);
      linkColumn(detailSheet, detail, 'Imagen');
      const productsSheet = XLSX.utils.json_to_sheet(products);
      productsSheet['!cols'] = fitColumns(products, 60);
      linkColumn(productsSheet, products, 'imagenes');

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, ordersSheet, 'Órdenes');
      XLSX.utils.book_append_sheet(workbook, detailSheet, 'Detalle');
      XLSX.utils.book_append_sheet(workbook, productsSheet, 'Productos');
      XLSX.writeFile(
        workbook,
        `ordenes_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      return E.right(undefined);
    } catch {
      return E.left(new Error('Error al exportar las órdenes'));
    }
  }

  /** Foto de cada línea: la del snapshot de la orden o, si falta, la primera
   *  foto actual del producto (si la consulta falla, solo snapshot). */
  private async resolvePhotos(
    orders: Order[]
  ): Promise<(item: OrderItem) => string | null> {
    const missing = orders.flatMap((o) =>
      o.products
        .filter((p) => isCatalogLine(p) && !asUrl(p.photo))
        .map((p) => String(p.productId))
    );
    const catalog = missing.length
      ? (await this.orderService.getProductPhotos(missing)).fold(
          () => new Map<string, string>(),
          (m) => m
        )
      : new Map<string, string>();
    return (item) =>
      asUrl(item.photo) ??
      (isCatalogLine(item)
        ? catalog.get(String(item.productId)) ?? null
        : null);
  }

  // ── Import de pedido desde Excel ─────────────────────────────────────────
  private static readonly HEADER_KEYWORDS = [
    'cod', 'codigo', 'sku', 'ref', 'referencia', 'descripcion', 'description',
    'producto', 'articulo', 'nombre', 'detalle', 'precio', 'price', 'valor',
    'pedido', 'cantidad', 'cant', 'qty', 'stock', 'total',
  ];

  /** Lee un Excel de pedido de formato libre (preámbulo + encabezado + filas):
   *  detecta la fila de columnas saltando el preámbulo, mapea COD/SKU,
   *  DESCRIPCION/nombre, PRECIO y PEDIDO/cantidad por heurística, y devuelve las
   *  líneas con cantidad > 0 + los datos del cliente si el encabezado los trae. */
  parseOrderExcel(file: File): Promise<E.Either<Error, OrderExcelParseResult>> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: 'array' });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json(sheet, {
            header: 1,
            defval: '',
          }) as unknown[][];

          const headerRow = this.detectHeaderRow(rows);
          if (headerRow < 0) {
            resolve(E.left(new Error('No pude identificar las columnas. Necesito al menos una de producto/descripción y una de cantidad/pedido.')));
            return;
          }
          const headers = (rows[headerRow] || []).map((h) => String(h ?? ''));
          const cols = this.mapColumns(headers);
          if (cols.name < 0 || cols.quantity < 0) {
            resolve(E.left(new Error('El archivo necesita una columna de producto y una de cantidad/pedido.')));
            return;
          }

          const client = this.parseClient(rows, headerRow);
          const lines: OrderExcelLine[] = [];
          let totalRows = 0;
          for (let i = headerRow + 1; i < rows.length; i++) {
            const row = rows[i] || [];
            const name = String(row[cols.name] ?? '').trim();
            if (name) totalRows++;
            const qty = this.toNumber(row[cols.quantity]);
            if (!qty || qty <= 0 || !name) continue;
            lines.push({
              sku: cols.sku >= 0 ? String(row[cols.sku] ?? '').trim() : '',
              name,
              price: cols.price >= 0 ? this.toNumber(row[cols.price]) : 0,
              quantity: qty,
            });
          }
          if (lines.length === 0) {
            resolve(E.left(new Error('No encontré ninguna línea con cantidad (PEDIDO) mayor a 0.')));
            return;
          }
          resolve(E.right({ client, lines, totalRows }));
        } catch {
          resolve(E.left(new Error('Error al leer el archivo. Asegurate de que sea un .xlsx válido.')));
        }
      };
      reader.onerror = () => resolve(E.left(new Error('Error al leer el archivo')));
      reader.readAsArrayBuffer(file);
    });
  }

  private norm(s: unknown): string {
    return String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .trim();
  }

  private detectHeaderRow(rows: unknown[][]): number {
    let best = -1;
    let bestScore = 0;
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
      const cells = (rows[i] || []).map((c) => this.norm(c));
      let score = 0;
      for (const c of cells) {
        if (c && OrderExcelService.HEADER_KEYWORDS.some((k) => c === k || c.includes(k))) {
          score++;
        }
      }
      const hasName = cells.some((c) => /descripcion|nombre|producto|articulo|detalle/.test(c));
      const hasPriceOrQty = cells.some((c) => /precio|valor|price|pedido|cantidad|cant|qty/.test(c));
      if (score >= 2 && hasName && hasPriceOrQty && score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    return best;
  }

  private mapColumns(headers: string[]): {
    sku: number;
    name: number;
    price: number;
    quantity: number;
  } {
    const h = headers.map((raw, idx) => ({ idx, n: this.norm(raw) }));
    const find = (re: RegExp, avoid?: RegExp): number =>
      h.find((c) => c.n && re.test(c.n) && !(avoid && avoid.test(c.n)))?.idx ?? -1;
    // "PEDIDO" (lo que el cliente pide) manda por sobre "CANTIDAD" (que en
    // muchas listas es el stock disponible). Solo si no hay una columna de
    // pedido explícita, cae a cantidad/qty (evitando stock/disponible/total).
    const pedido = find(/pedido|solicitad|a pedir/);
    return {
      sku: find(/\b(cod|codigo|sku|ref|referencia)\b|^cod/),
      name: find(/descripcion|nombre|producto|articulo|detalle/),
      price: find(/precio|valor|price/, /contado|descuento|dcto|dcsto|total|promo/),
      quantity:
        pedido >= 0
          ? pedido
          : find(/cantidad|\bcant\b|qty|unidades/, /stock|disponible|existencia|total/),
    };
  }

  /** Parsea un número tolerando separadores de miles y decimales de cualquier
   *  locale ("1.234,56" VE/ES · "1,234.56" US · "45.000" COP miles · "1,5").
   *  Heurística: el ÚLTIMO separador es decimal solo si le siguen 1-2 dígitos;
   *  si le siguen 3 (o hay más de uno) son todos de miles y se descartan. */
  private toNumber(v: unknown): number {
    let s = String(v ?? '').replace(/[^0-9.,\-]/g, '');
    if (!s) return 0;
    const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    if (lastSep >= 0) {
      const decimals = s.length - lastSep - 1;
      if (decimals === 1 || decimals === 2) {
        // Último separador = decimal; el resto (miles) se quita.
        s = s.slice(0, lastSep).replace(/[.,]/g, '') + '.' + s.slice(lastSep + 1);
      } else {
        // Todos son separadores de miles (ej. "45.000") → se descartan.
        s = s.replace(/[.,]/g, '');
      }
    }
    const n = parseFloat(s);
    return isNaN(n) ? 0 : n;
  }

  private parseClient(rows: unknown[][], headerRow: number): OrderExcelClient {
    const info: OrderExcelClient = {};
    const labels: [keyof OrderExcelClient, RegExp][] = [
      ['name', /cliente|nombre/],
      ['doc', /ci|rif|cedula|documento/],
      ['address', /direccion|domicilio/],
      ['phone', /telf|telefono|\btel\b|celular/],
    ];
    const clean = (s: string) =>
      s
        .replace(/por favor,?\s*rellene/i, '')
        .replace(/rellene/i, '')
        .trim();
    for (let i = 0; i < headerRow; i++) {
      const row = rows[i] || [];
      for (let c = 0; c < row.length; c++) {
        const raw = String(row[c] ?? '');
        const n = this.norm(raw);
        for (const [key, re] of labels) {
          if (!re.test(n) || info[key]) continue;
          // Valor en la MISMA celda ("Etiqueta: valor")…
          let val = raw.includes(':') ? clean(raw.split(':').slice(1).join(':')) : '';
          // …o en la(s) celda(s) siguiente(s) de la fila (etiqueta y valor
          // separados), salteando celdas que son OTRA etiqueta.
          for (let k = c + 1; k < row.length && !val; k++) {
            const cellRaw = String(row[k] ?? '');
            const cellNorm = this.norm(cellRaw);
            if (
              !cellNorm ||
              cellRaw.includes(':') ||
              labels.some(([, r]) => r.test(cellNorm))
            ) {
              continue;
            }
            val = clean(cellRaw);
          }
          if (val) info[key] = val;
        }
      }
    }
    return info;
  }
}
