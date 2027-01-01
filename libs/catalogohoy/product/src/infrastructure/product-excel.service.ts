import { inject, Injectable } from '@angular/core';
import { CategoryStore } from '@catalogohoy/category';
import { E } from '@shared/domain';
import * as XLSX from 'xlsx';
import {
  CreateProductInput,
  formatExcelAddons,
  formatExcelSizes,
  formatExcelVariants,
  formatExcelWholesale,
  mergeExcelSizes,
  mergeExcelVariants,
  parseExcelAddons,
  parseExcelImageUrls,
  parseExcelSizes,
  parseExcelVariants,
  parseExcelWholesale,
  Product,
  ProductBackupSnapshotRow,
  ProductExcelRow,
  totalStockOf,
} from '../domain';
import { ProductService } from './product.service';

/** Límites por producto del plan (los mismos que valida el editor). */
export interface ImportPlanLimits {
  maxVariants: number;
  maxAddons: number;
  /** Fotos por producto (0 = ilimitado). Las URLs de más se descartan. */
  maxPhotos?: number;
}

/** Encabezados que se aceptan para la columna de imágenes (el export escribe
 *  `imagenes`; el resto son sinónimos que la gente escribe a mano). */
const IMAGE_COLUMNS = ['imagenes', 'imágenes', 'imagen', 'fotos', 'foto', 'images', 'image', 'photos', 'photo'];

@Injectable({ providedIn: 'root' })
export class ProductExcelService {
  private readonly productService = inject(ProductService);
  private readonly categoryStore = inject(CategoryStore);

  /** Mismas columnas que entiende el import — compartidas por Excel y CSV. */
  private buildExportRows(products: Product[]): Record<string, unknown>[] {
    return products.map((p) => ({
      nombre: p.name,
      descripcion: this.stripHtml(p.description ?? ''),
      precio: p.price,
      precio_promocional: p.pricePromotional || '',
      stock: p.stock ?? '',
      // Solo lectura (el import la ignora): misma regla que el catálogo —
      // marcado como agotado a mano, o stock total ≤ 0 sumando tallas y
      // variantes. Sirve para filtrar los agotados en Excel.
      agotado: this.isOutOfStock(p) ? 'Sí' : 'No',
      sku: p.sku ?? '',
      costo_produccion: p.productionCost ?? '',
      categorias: p.categoryList.categories.map((c) => c.name).join(', '),
      tallas: p.isSized ? formatExcelSizes(p.sizes) : '',
      mayoreo: p.isWholesale ? formatExcelWholesale(p.wholesaleTiers) : '',
      variantes: p.isVariant ? formatExcelVariants(p.variants) : '',
      adicionales: formatExcelAddons(p.addons ?? []),
      // URLs de las fotos: el import las usa para crear el producto con sus
      // imágenes (ej. pasar productos de un catálogo a otro).
      imagenes: (p.photos ?? []).join(' | '),
    }));
  }

  public exportToExcel(products: Product[]): E.Either<Error, void> {
    try {
      const rows = this.buildExportRows(products);

      const worksheet = XLSX.utils.json_to_sheet(rows);

      // Cap the auto width so long values (image URLs, variants) don't blow the
      // column out to thousands of chars.
      const colWidths = Object.keys(rows[0] ?? {}).map((key) => ({
        wch: Math.min(
          60,
          Math.max(
            key.length,
            ...rows.map(
              (r) => String((r as Record<string, unknown>)[key] ?? '').length
            )
          ) + 2
        ),
      }));
      worksheet['!cols'] = colWidths;

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Productos');
      XLSX.writeFile(
        workbook,
        `productos_${new Date().toISOString().slice(0, 10)}.xlsx`
      );

      return E.right(undefined);
    } catch {
      return E.left(new Error('Error al exportar productos'));
    }
  }

  /** Igual que exportToExcel pero en CSV plano (UTF-8 con BOM para que Excel
   *  y Google Sheets lean bien los acentos). Mismas columnas que el import. */
  public exportToCsv(products: Product[]): E.Either<Error, void> {
    try {
      const worksheet = XLSX.utils.json_to_sheet(this.buildExportRows(products));
      const csv = XLSX.utils.sheet_to_csv(worksheet);
      const blob = new Blob(['\ufeff' + csv], {
        type: 'text/csv;charset=utf-8;',
      });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `productos_${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);

      return E.right(undefined);
    } catch {
      return E.left(new Error('Error al exportar productos'));
    }
  }

  /** Agotado igual que en el catálogo (product-card): isSoldOut o stock total
   *  (tallas/variantes incluidas) ≤ 0. `null` = sin límite → no agotado. */
  public isOutOfStock(p: Product): boolean {
    if (p.isSoldOut) return true;
    const total = totalStockOf(p);
    return total !== null && total <= 0;
  }

  /** Strips HTML tags + decodes entities so the description is plain text. */
  private stripHtml(html: string): string {
    if (!html) return '';
    const el = document.createElement('div');
    el.innerHTML = html;
    return (el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  /** "S: 5, M: sin límite, L: 3" (omits stock when unlimited). */
  private formatSizes(
    sizes: { name: string; stock: number | null }[] | undefined
  ): string {
    if (!sizes?.length) return '';
    return sizes
      .map((s) => (s.stock != null ? `${s.name}: ${s.stock}` : s.name))
      .join(', ');
  }

  /** Convierte una fila del snapshot de un backup a una fila de Excel, para
   *  RESTAURAR reusando el mismo upsert que el import (importRow). Trae los
   *  campos del Excel; fotos/variantes de un producto que haya que RE-CREAR
   *  (borrado entre el backup y la restauración) no se recuperan — caso borde. */
  public snapshotRowToExcelRow(
    row: ProductBackupSnapshotRow
  ): ProductExcelRow {
    return {
      name: row.name ?? '',
      description: typeof row.description === 'string' ? row.description : '',
      price: Number(row.price) || 0,
      pricePromotional:
        row.price_promotional != null && row.price_promotional !== ''
          ? Number(row.price_promotional)
          : null,
      stock: row.stock != null ? String(row.stock) : null,
      sku: row.sku ?? null,
      productionCost:
        row.production_cost != null && row.production_cost !== ''
          ? Number(row.production_cost)
          : null,
      categories: (row.categories ?? []).join(', '),
    };
  }

  /** Descarga un backup (snapshot) a Excel, mismo formato que exportToExcel. */
  public exportSnapshotToExcel(
    snapshot: ProductBackupSnapshotRow[],
    dateLabel: string
  ): E.Either<Error, void> {
    try {
      const rows = snapshot.map((p) => ({
        nombre: p.name ?? '',
        descripcion: this.stripHtml(
          typeof p.description === 'string' ? p.description : ''
        ),
        precio: Number(p.price) || 0,
        precio_promocional: p.price_promotional ?? '',
        stock: p.stock ?? '',
        sku: p.sku ?? '',
        costo_produccion: p.production_cost ?? '',
        categorias: (p.categories ?? []).join(', '),
        // URLs de las imágenes del producto — el respaldo las guarda; acá se
        // exportan para poder re-vincularlas o auditarlas.
        fotos: (p.photos ?? []).join(' | '),
        tallas: p.is_sized ? this.formatSizes(p.sizes) : '',
        mayoreo: p.is_wholesale
          ? (p.wholesale_tiers ?? [])
              .map((t) => `${t.title}: ${t.price}`)
              .join(' | ')
          : '',
        variantes: p.is_variant
          ? (p.variants ?? [])
              .map((v) => {
                const tallas = v.sizes?.length
                  ? ` [tallas: ${this.formatSizes(v.sizes)}]`
                  : '';
                const original = v.originalPrice
                  ? ` (antes ${v.originalPrice})`
                  : '';
                return `${v.name}: ${v.price}${original}${tallas}`;
              })
              .join(' | ')
          : '',
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Productos');
      XLSX.writeFile(workbook, `backup_productos_${dateLabel}.xlsx`);
      return E.right(undefined);
    } catch {
      return E.left(new Error('Error al exportar el backup'));
    }
  }

  public parseExcelFile(
    file: File
  ): Promise<E.Either<Error, ProductExcelRow[]>> {
    return new Promise((resolve) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          // CSV: parsear en crudo — si no, SheetJS tipa los valores y corrompe
          // datos reales: SKU "00123" → 123 (rompe el upsert por SKU y duplica
          // el producto) y una celda que empieza con "=" se trata como fórmula
          // (el nombre se pierde). En .xlsx los tipos ya vienen de la celda.
          const isCsv = /\.csv$/i.test(file.name);
          const workbook = XLSX.read(
            data,
            isCsv
              ? { type: 'array', raw: true, cellFormula: false }
              : { type: 'array' }
          );
          // La hoja con las columnas del import puede no ser la primera (el
          // Excel de órdenes trae "Órdenes" primero y "Productos" después).
          const sheetRows = workbook.SheetNames.map((name) =>
            XLSX.utils.sheet_to_json<Record<string, unknown>>(
              workbook.Sheets[name]
            )
          );
          const jsonRows =
            sheetRows.find(
              (r) => r.length > 0 && 'nombre' in r[0] && 'precio' in r[0]
            ) ?? sheetRows[0];

          if (jsonRows.length === 0) {
            resolve(E.left(new Error('El archivo no contiene datos')));
            return;
          }

          const firstRow = jsonRows[0];
          if (!('nombre' in firstRow) || !('precio' in firstRow)) {
            resolve(
              E.left(
                new Error(
                  'El archivo no tiene las columnas requeridas (nombre, precio). Descarga la plantilla.'
                )
              )
            );
            return;
          }

          const rows: ProductExcelRow[] = jsonRows.map((row) => ({
            name: String(row['nombre'] ?? '').trim(),
            description: String(row['descripcion'] ?? '').trim(),
            price: Number(row['precio'] ?? 0),
            pricePromotional: row['precio_promocional']
              ? Number(row['precio_promocional'])
              : null,
            // Ojo: stock 0 es un valor VÁLIDO (agotado) — null/'' = sin límite.
            // Con `!row['stock']` el 0 se convertía en ilimitado al re-importar.
            stock:
              row['stock'] == null || String(row['stock']).trim() === ''
                ? null
                : String(row['stock']),
            sku: row['sku'] ? String(row['sku']).trim() : null,
            productionCost: row['costo_produccion']
              ? Number(row['costo_produccion'])
              : null,
            categories: String(row['categorias'] ?? '').trim(),
            // CAT-116: variantes/tallas/adicionales/mayoreo con el mismo
            // formato que escribe el export. Celda vacía = no tocar.
            ...this.parseRichColumns(row),
          }));

          resolve(E.right(rows));
        } catch {
          resolve(
            E.left(
              new Error(
                'Error al leer el archivo. Asegurate de que sea un .xlsx valido.'
              )
            )
          );
        }
      };

      reader.onerror = () =>
        resolve(E.left(new Error('Error al leer el archivo')));
      reader.readAsArrayBuffer(file);
    });
  }

  public extractRawData(
    file: File
  ): Promise<E.Either<Error, { headers: string[]; rows: Record<string, unknown>[] }>> {
    return new Promise((resolve) => {
      const reader = new FileReader();

      reader.onload = (e) => {
        try {
          const data = new Uint8Array(e.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const sheet = workbook.Sheets[workbook.SheetNames[0]];
          const table = this.extractTable(sheet);

          if (table.rows.length === 0) {
            resolve(E.left(new Error('El archivo no contiene datos')));
            return;
          }

          resolve(E.right(table));
        } catch {
          resolve(
            E.left(new Error('Error al leer el archivo. Asegurate de que sea un .xlsx valido.'))
          );
        }
      };

      reader.onerror = () => resolve(E.left(new Error('Error al leer el archivo')));
      reader.readAsArrayBuffer(file);
    });
  }

  /** Planillas "reales" (facturas, consolidados de distribuidor) traen un
   *  título o los datos de la empresa ANTES del encabezado. Con
   *  `sheet_to_json` a secas ese título quedaba como único header y las
   *  columnas llegaban a la IA como __EMPTY, __EMPTY_1… (caso Motofox). Acá
   *  se busca en las primeras filas el encabezado real: la fila con más
   *  celdas de texto (en las filas de datos, precio/cantidad son números).
   *  Con empate gana la primera. Filas vacías fuera. */
  private extractTable(sheet: XLSX.WorkSheet): {
    headers: string[];
    rows: Record<string, unknown>[];
  } {
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const isText = (c: unknown) =>
      typeof c === 'string' && c.trim() !== '' && isNaN(Number(c));
    let headerIdx = 0;
    let best = -1;
    matrix.slice(0, 20).forEach((row, i) => {
      const n = row.filter(isText).length;
      if (n > best) {
        best = n;
        headerIdx = i;
      }
    });

    const width = Math.max(0, ...matrix.map((r) => r.length));
    const seen = new Map<string, number>();
    const headers = Array.from({ length: width }, (_, j) => {
      const base = String(matrix[headerIdx]?.[j] ?? '').trim() || `Columna ${j + 1}`;
      const count = (seen.get(base) ?? 0) + 1;
      seen.set(base, count);
      return count > 1 ? `${base} ${count}` : base;
    });

    const rows = matrix
      .slice(headerIdx + 1)
      .filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
      .map((r) =>
        Object.fromEntries(headers.map((h, j) => [h, r[j] ?? '']))
      );
    return { headers, rows };
  }

  /** Importa una fila del Excel con semántica de UPSERT: si ya existe un
   *  producto del tenant con ese SKU (o nombre), lo ACTUALIZA (precio, stock,
   *  etc.) preservando fotos/variantes; si no existe, lo crea. Así re-subir la
   *  lista deja de fallar por SKU duplicado. Devuelve si creó o actualizó. */
  public async importRow(
    row: ProductExcelRow,
    limits?: ImportPlanLimits
  ): Promise<E.Either<Error, 'created' | 'updated'>> {
    const limitError = this.checkRichLimits(row, limits);
    if (limitError) return E.left(limitError);

    const categoryIds = this.resolveCategoryIds(row.categories);
    const maxPhotos = limits?.maxPhotos ?? 0;
    const photos =
      maxPhotos > 0 ? (row.photos ?? []).slice(0, maxPhotos) : row.photos ?? [];

    const existingId = await this.productService.findProductIdForImport(
      row.sku,
      row.name
    );

    if (existingId) {
      const result = await this.productService.updateFromImport(existingId, {
        name: row.name,
        description: row.description || null,
        price: String(row.price),
        pricePromotional:
          row.pricePromotional != null ? String(row.pricePromotional) : '',
        stock: row.stock,
        sku: row.sku,
        productionCost:
          row.productionCost != null ? String(row.productionCost) : null,
        categoryIds,
        sizes: row.sizes,
        variants: row.variants,
        addons: row.addons,
        wholesaleTiers: row.wholesaleTiers,
        photos,
      });
      return result.mapRight(() => 'updated' as const);
    }

    const hasVariants = !!row.variants?.length;
    const hasSizes = !!row.sizes?.length;
    // Mayoreo es excluyente con tallas y variantes (igual que en el editor).
    const hasWholesale =
      !hasVariants && !hasSizes && !!row.wholesaleTiers?.length;
    const variants = hasVariants
      ? mergeExcelVariants((row.variants ?? []), [], row.price)
      : [];

    const input: CreateProductInput = {
      name: row.name,
      description: row.description || null,
      price: String(row.price),
      pricePromotional:
        row.pricePromotional != null ? String(row.pricePromotional) : '',
      photos,
      // Con tallas el stock vive en cada talla (el editor deja el del
      // producto en "sin límite").
      stock: hasSizes ? null : row.stock,
      categoryIds,
      sku: row.sku,
      productionCost:
        row.productionCost != null ? String(row.productionCost) : null,
      isWholesale: hasWholesale,
      wholesaleTiers: hasWholesale
        ? (row.wholesaleTiers ?? []).map((t) => ({
            title: t.title,
            price: String(t.price),
          }))
        : [],
      isSoldOut: false,
      isHidden: false,
      isSized: hasSizes,
      sizes: hasSizes
        ? mergeExcelSizes(row.sizes ?? []).map((s) => ({
            name: s.name,
            stock: s.stock == null ? null : String(s.stock),
          }))
        : [],
      isVariant: hasVariants,
      variants: variants.map((v) => ({
        id: v.id,
        name: v.name,
        price: String(v.price),
        originalPrice: String(v.originalPrice ?? 0),
        sku: v.sku ?? null,
        photos: [],
        stock: v.stock == null ? null : String(v.stock),
        sizes: v.sizes.map((s) => ({
          name: s.name,
          stock: s.stock == null ? null : String(s.stock),
        })),
        isHidden: !!v.isHidden,
      })),
      addons: (row.addons ?? []).map((a) => ({
        id: null,
        name: a.name,
        price: a.price,
        photo: null,
        isDefault: a.isDefault,
      })),
    };

    const created = await this.productService.create(input);
    return created.mapRight(() => 'created' as const);
  }

  /** Mismo límite por producto que el editor: variantes (`maxVariants`) y
   *  adicionales (`maxAddons`, 0 = ilimitado). Sin `limits` no se valida. */
  private checkRichLimits(
    row: ProductExcelRow,
    limits?: ImportPlanLimits
  ): Error | null {
    if (!limits) return null;
    const nVariants = row.variants?.length ?? 0;
    if (nVariants > 0 && limits.maxVariants > 0 && nVariants > limits.maxVariants) {
      return new Error(
        `Trae ${nVariants} variantes y tu plan permite hasta ${limits.maxVariants} por producto. Mejora tu plan o quita algunas.`
      );
    }
    const nAddons = row.addons?.length ?? 0;
    if (nAddons > 0 && limits.maxAddons > 0 && nAddons > limits.maxAddons) {
      return new Error(
        `Trae ${nAddons} adicionales y tu plan permite hasta ${limits.maxAddons} por producto. Mejora tu plan o quita algunos.`
      );
    }
    return null;
  }

  /** Lee las columnas ricas de una fila cruda. Acepta los encabezados del
   *  export y algunos sinónimos que la gente escribe a mano. */
  private parseRichColumns(row: Record<string, unknown>): Pick<
    ProductExcelRow,
    'sizes' | 'variants' | 'addons' | 'wholesaleTiers' | 'photos'
  > {
    const cell = (...keys: string[]) => {
      for (const k of keys) {
        if (k in row && String(row[k] ?? '').trim()) return row[k];
      }
      return '';
    };
    const sizes = parseExcelSizes(cell('tallas', 'talla'));
    const variants = parseExcelVariants(cell('variantes', 'variante'));
    const addons = parseExcelAddons(cell('adicionales', 'adicional', 'extras'));
    const wholesaleTiers = parseExcelWholesale(cell('mayoreo', 'precios_mayoreo'));
    const photos = parseExcelImageUrls(cell(...IMAGE_COLUMNS));
    return {
      ...(photos.length ? { photos } : {}),
      ...(sizes.length ? { sizes } : {}),
      ...(variants.length ? { variants } : {}),
      ...(addons.length ? { addons } : {}),
      ...(wholesaleTiers.length ? { wholesaleTiers } : {}),
    };
  }

  /** Flag por fila: true = el producto YA existe (matchea por SKU o nombre) y
   *  el import lo ACTUALIZARÁ; false = es nuevo. Una consulta batcheada de
   *  claves, no un SELECT por fila. Alimenta los badges del preview y el
   *  chequeo del límite del plan (solo los nuevos consumen cupo). */
  public async markExistingRows(rows: ProductExcelRow[]): Promise<boolean[]> {
    const { skus, names } = await this.productService.listImportKeys();
    return rows.map((r) => {
      const sku = r.sku?.trim().toLowerCase();
      if (sku && skus.has(sku)) return true;
      const name = r.name?.trim().toLowerCase();
      if (name && names.has(name)) return true;
      return false;
    });
  }

  public downloadTemplate(): void {
    const rows = [
      {
        nombre: 'Producto Ejemplo',
        descripcion: 'Descripcion del producto',
        precio: 10.99,
        precio_promocional: 8.99,
        stock: '100',
        sku: 'PRD-001',
        costo_produccion: 5.0,
        categorias: 'Ropa, Accesorios',
        tallas: '',
        mayoreo: '',
        variantes: '',
        adicionales: '',
      },
      {
        nombre: 'Franela con variantes',
        descripcion: 'Cada color con su precio y sus tallas',
        precio: 15,
        precio_promocional: '',
        stock: '',
        sku: 'FRA-001',
        costo_produccion: '',
        categorias: 'Ropa',
        tallas: '',
        mayoreo: '',
        variantes:
          'Roja: 15 (antes 18) [tallas: S: 5, M: 3, L: 0] | Azul: 15 (stock 10) | Negra: 17 (sku FRA-NEG)',
        adicionales: 'Envoltorio de regalo: 2 | Tarjeta: 0 (por defecto)',
      },
      {
        nombre: 'Gorra',
        descripcion: '',
        precio: 8,
        precio_promocional: '',
        stock: '',
        sku: 'GOR-001',
        costo_produccion: '',
        categorias: 'Accesorios',
        tallas: 'Única: 20',
        mayoreo: '',
        variantes: '',
        adicionales: '',
      },
    ];

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet['!cols'] = Object.keys(rows[0]).map((k) => ({
      wch: k === 'variantes' ? 70 : k === 'adicionales' ? 45 : 16,
    }));

    // Hoja de ayuda: cómo escribir las columnas de variantes/tallas/etc.
    const help = XLSX.utils.aoa_to_sheet([
      ['Columna', 'Cómo se escribe', 'Ejemplo'],
      ['tallas', 'Talla: stock, separadas por coma. Sin número = sin límite.', 'S: 5, M: 3, L'],
      [
        'variantes',
        'Nombre: precio, separadas por |. Opcional: (antes X), (stock N), (sku X), (oculta) y [tallas: ...] para tallas propias de esa variante.',
        'Roja: 15 (antes 18) [tallas: S: 5, M: 3] | Azul: 15 (stock 10)',
      ],
      [
        'adicionales',
        'Extras que suman al precio. Nombre: precio, separados por |. (por defecto) = viene marcado.',
        'Envoltorio: 2 | Tarjeta: 0 (por defecto)',
      ],
      ['mayoreo', 'Nombre: precio, separados por |. No se combina con tallas ni variantes.', 'Docena: 8 | Caja: 6'],
      [
        'imagenes',
        'Links (URL) de las fotos, separados por |. Al crear el producto se cargan; si el producto ya existe, solo se agregan cuando no tiene fotos.',
        'https://cdn.catalogohoy.com/multimedia/foto1.webp | https://…/foto2.webp',
      ],
      [
        'Importante',
        'Si una columna va vacía, no se cambia lo que ya tiene el producto. Si trae algo, reemplaza la lista completa (las fotos de las variantes que ya existían se conservan).',
        '',
      ],
    ]);
    help['!cols'] = [{ wch: 14 }, { wch: 90 }, { wch: 60 }];

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Plantilla');
    XLSX.utils.book_append_sheet(workbook, help, 'Como llenar');
    XLSX.writeFile(workbook, 'plantilla_productos.xlsx');
  }

  private resolveCategoryIds(categoriesStr: string): string[] {
    if (!categoriesStr.trim()) return [];
    const names = categoriesStr.split(',').map((n) => n.trim().toLowerCase());
    const allCategories = this.categoryStore.categoryList().categories;
    return allCategories
      .filter((c) => names.includes(c.name.toLowerCase()))
      .map((c) => String(c.id));
  }
}
