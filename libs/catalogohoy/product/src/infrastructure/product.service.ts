import { inject, Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { ActivityLogService } from '@catalogohoy/teams';
import { TenantStore } from '@catalogohoy/tenant';
import { E, searchPatterns } from '@shared/domain';
import { HtmlSanitizerService } from '@shared/infrastructure';
import {
  applyBulkJsonPatch,
  BaseProductService,
  BulkProductPatch,
  CreateProductInput,
  ExcelAddon,
  ExcelSize,
  ExcelVariant,
  mergeExcelAddons,
  mergeExcelSizes,
  mergeExcelVariants,
  offerPercentOf,
  Product,
  ProductAddon,
  ProductList,
  ProductOfferMode,
  ProductOfferResult,
  ProductOfferRow,
  ProductSize,
  ProductVariant,
  ReplaceCategoriesInput,
  UpdateProductInput,
  WholesaleTier,
} from '../domain';
import { ProductEntity } from './entities';
import { ProductListMapper, ProductMapper } from './mappers';

/** Normalises a form size (string stock) to the persisted shape. */
const mapSize = (s: { name: string; stock: string | null; sku?: string | null }) => ({
  name: s.name,
  stock: s.stock === null || s.stock === '' ? null : Number(s.stock),
  sku: s.sku?.trim() ? s.sku.trim() : null,
});

/**
 * Traduce los errores crudos de Postgres/Supabase al guardar un producto a un
 * mensaje entendible para el comerciante. Sin esto el toaster mostraba textos
 * como `duplicate key value violates unique constraint "products_sku_unique_per_tenant"`.
 */
const friendlyProductError = (
  error: { code?: string; message?: string } | null | undefined
): string => {
  const raw = error?.message?.trim() || 'No se pudo guardar el producto.';
  const isUniqueViolation =
    error?.code === '23505' ||
    /duplicate key value violates unique constraint/i.test(raw);
  if (isUniqueViolation) {
    if (/sku/i.test(raw)) {
      return 'Ya existe otro producto con ese SKU en tu catálogo. Usá un SKU distinto o dejá el campo vacío.';
    }
    return 'Ese dato ya está registrado en tu catálogo (valor duplicado).';
  }
  return raw;
};

@Injectable({
  providedIn: 'root',
})
export class ProductService implements BaseProductService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly tenantStore = inject(TenantStore);
  private readonly activityLog = inject(ActivityLogService);
  private readonly htmlSanitizer = inject(HtmlSanitizerService);

  /** True when a product falls outside the free-plan visible window — i.e. its
   *  rank among non-hidden products (ordered by `position`, same as the catalog)
   *  is >= the free-plan cap. Used to block editing a locked product reached via
   *  a direct URL. `cap <= 0` means unlimited → never locked. */
  public async isLockedByFreePlan(
    productId: string,
    cap: number
  ): Promise<boolean> {
    if (cap <= 0) return false;
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return false;

    const { data: target } = await this.client
      .from('products')
      .select('position, is_hidden')
      .eq('id', productId)
      .single();
    // Hidden products aren't part of the visible window, so they're never the
    // ones the cap locks (the owner can still manage them normally).
    if (!target || target.is_hidden) return false;

    const { count } = await this.client
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('is_hidden', false)
      .lt('position', target.position);

    return (count ?? 0) >= cap;
  }

  public async getAll(
    page?: number,
    pageSize?: number,
    search?: string
  ): Promise<E.Either<Error, ProductList>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) {
      return E.left(new Error('No tenant found'));
    }

    // Query base (select + tenant + orden + búsqueda). Se reconstruye por
    // bloque: el builder de Supabase no se puede reusar tras ejecutarse.
    const buildQuery = () => {
      let query = this.client
        .from('products')
        .select(
          `
      *,
      product_categories (
        categories (
          *
        )
      )
      `
        )
        .eq('tenant_id', tenantId)
        .order('position', { ascending: true })
        // Desempate estable: si dos productos comparten `position`, el
        // paginado por rangos podría repetir uno y saltarse otro.
        .order('id', { ascending: true });

      if (search && search.trim().length > 0) {
        // Busca contra search_blob (columna generada en la DB): nombre +
        // descripción + SKU top-level + nombre/SKU de cada talla y variante. Un
        // solo input del listado cubre todo, sin que el usuario elija el campo.
        // Palabra por palabra, tolerante a acentos, orden y s/z/c.
        for (const pattern of searchPatterns(search)) {
          query = query.filter('search_blob', 'imatch', pattern);
        }
      }
      return query;
    };

    let rows: ProductEntity[];
    if (page !== undefined && pageSize !== undefined) {
      // Una página puntual (paginado server-side explícito).
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await buildQuery().range(from, to);
      if (error) return E.left(error);
      rows = (data ?? []) as ProductEntity[];
    } else {
      // "Todos": PostgREST/Supabase capea cada SELECT a 1000 filas. Hay que
      // paginar en bloques y concatenar, si no un catálogo con >1000 productos
      // se corta en 1000 (el listado pagina del lado del cliente sobre este
      // total). Sin esto, un tenant con 1056 productos solo veía 1000.
      rows = [];
      const CHUNK = 1000;
      for (let from = 0; ; from += CHUNK) {
        const { data, error } = await buildQuery().range(from, from + CHUNK - 1);
        if (error) return E.left(error);
        const batch = (data ?? []) as ProductEntity[];
        rows.push(...batch);
        if (batch.length < CHUNK) break;
      }
    }

    const entities = rows.map((item) => ({
      ...item,
      product_categories:
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (item as any).product_categories?.map(
          (pc: { categories: unknown }) => pc.categories
        ) ?? [],
    })) as ProductEntity[];

    return E.right(ProductListMapper.toDomain(entities));
  }

  public async getById(id: string): Promise<E.Either<Error, Product>> {
    const { data, error } = await this.client
      .from('products')
      .select(
        `
    *,
    product_categories (
      categories (
        *
      )
    )
  `
      )
      .eq('id', id)
      .single();

    if (error) {
      return E.left(error);
    }

    const transformedData = {
      ...data,
      product_categories:
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (data as any).product_categories?.map(
          (pc: { categories: unknown }) => pc.categories
        ) ?? [],
    };

    const entity = transformedData as ProductEntity;

    return E.right(ProductMapper.toDomain(entity));
  }

  public async create(
    input: CreateProductInput
  ): Promise<E.Either<Error, void>> {
    const {
      data: { user },
    } = await this.client.auth.getUser();

    if (!user) {
      return E.left(new Error('User not authenticated'));
    }

    const tenantId = await this.tenantStore.getTenantIdAsync();

    // Get next position for this tenant
    const { data: maxData } = await this.client
      .from('products')
      .select('position')
      .eq('tenant_id', tenantId)
      .order('position', { ascending: false })
      .limit(1)
      .single();

    const nextPosition = (maxData?.position ?? -1) + 1;

    const { data, error } = await this.client
      .from('products')
      .insert({
        name: input.name,
        description: this.htmlSanitizer.sanitizeRichText(input.description),
        price: input.price === '' ? 0 : input.price,
        price_promotional:
          !input.pricePromotional || input.pricePromotional.length === 0 ? null : input.pricePromotional,
        photos: input.photos,
        auth_user_id: user.id,
        stock: input.stock,
        tenant_id: tenantId,
        sku: input.sku || null,
        production_cost: input.productionCost ? Number(input.productionCost) : null,
        position: nextPosition,
        is_wholesale:
          input.isSized || input.isVariant ? false : input.isWholesale ?? false,
        wholesale_tiers:
          !input.isSized && !input.isVariant && input.isWholesale
            ? input.wholesaleTiers.map((t) => ({
                title: t.title,
                price: Number(t.price),
              }))
            : [],
        is_sold_out: input.isSoldOut ?? false,
        is_hidden: input.isHidden ?? false,
        is_sized: input.isSized ?? false,
        sizes: input.isSized ? input.sizes.map(mapSize) : [],
        ...(input.sellBase !== undefined && { sell_base: input.sellBase }),
        is_variant: input.isVariant ?? false,
        variants: input.isVariant
          ? input.variants.map((v) => ({
              id: v.id || crypto.randomUUID(),
              name: v.name,
              price: v.price === '' ? 0 : Number(v.price),
              originalPrice:
                v.originalPrice === '' ? 0 : Number(v.originalPrice),
              sku: v.sku?.trim() ? v.sku.trim() : null,
              photos: v.photos ?? [],
              // Stock propio del variante SOLO cuando no maneja tallas (con
              // tallas el stock vive en cada talla). '' / null = ilimitado.
              stock:
                v.sizes && v.sizes.length
                  ? null
                  : v.stock == null || v.stock === ''
                    ? null
                    : Number(v.stock),
              sizes: (v.sizes ?? []).map(mapSize),
              isHidden: !!v.isHidden,
            }))
          : [],
        addons: (input.addons ?? []).map((a) => ({
          id: a.id || crypto.randomUUID(),
          name: a.name,
          price: a.price === '' ? 0 : Number(a.price),
          photo: a.photo ?? null,
          isDefault: !!a.isDefault,
        })),
      })
      .select('*');

    if (error) {
      return E.left(new Error(friendlyProductError(error)));
    }

    input.categoryIds.forEach(async (categoryId) => {
      await this.client.from('product_categories').insert([
        {
          product_id: data[0].id,
          category_id: categoryId,
        },
      ]);
    });

    this.activityLog.log({
      action: 'product.create',
      entityType: 'product',
      entityId: data[0].id,
      entityName: input.name,
    });

    return E.right(undefined);
  }

  public async update(
    input: UpdateProductInput
  ): Promise<E.Either<Error, void>> {
    // Snapshot the current state BEFORE update for diff.
    const { data: before } = await this.client
      .from('products')
      .select('name, description, price, price_promotional, stock, sku, production_cost, is_wholesale, is_sold_out, is_hidden, position')
      .eq('id', input.id)
      .single();

    const updatePayload: Record<string, unknown> = {
      name: input.name,
      description: this.htmlSanitizer.sanitizeRichText(input.description),
      price: input.price === '' ? 0 : input.price,
      price_promotional:
        !input.pricePromotional || input.pricePromotional.length === 0 ? null : input.pricePromotional,
      photos: input.photos,
      stock: input.stock,
      sku: input.sku || null,
      production_cost: input.productionCost ? Number(input.productionCost) : null,
      is_wholesale:
        input.isSized || input.isVariant ? false : input.isWholesale ?? false,
      wholesale_tiers:
        !input.isSized && !input.isVariant && input.isWholesale
          ? input.wholesaleTiers.map((t) => ({
              title: t.title,
              price: Number(t.price),
            }))
          : [],
      is_sold_out: input.isSoldOut ?? false,
      is_hidden: input.isHidden ?? false,
      is_sized: input.isSized ?? false,
      sizes: input.isSized ? input.sizes.map(mapSize) : [],
      ...(input.sellBase !== undefined && { sell_base: input.sellBase }),
      is_variant: input.isVariant ?? false,
      variants: input.isVariant
        ? input.variants.map((v) => ({
            id: v.id || crypto.randomUUID(),
            name: v.name,
            price: v.price === '' ? 0 : Number(v.price),
            originalPrice: v.originalPrice === '' ? 0 : Number(v.originalPrice),
            sku: v.sku?.trim() ? v.sku.trim() : null,
            photos: v.photos ?? [],
            // Stock propio del variante SOLO cuando no maneja tallas.
            stock:
              v.sizes && v.sizes.length
                ? null
                : v.stock == null || v.stock === ''
                  ? null
                  : Number(v.stock),
            sizes: (v.sizes ?? []).map(mapSize),
            isHidden: !!v.isHidden,
          }))
        : [],
      addons: (input.addons ?? []).map((a) => ({
        id: a.id || crypto.randomUUID(),
        name: a.name,
        price: a.price === '' ? 0 : Number(a.price),
        photo: a.photo ?? null,
        isDefault: !!a.isDefault,
      })),
    };

    if (input.position !== undefined) {
      updatePayload['position'] = input.position;
    }

    const { data, error } = await this.client
      .from('products')
      .update(updatePayload)
      .eq('id', input.id)
      .select('*');

    if (error) {
      return E.left(new Error(friendlyProductError(error)));
    }

    const syncError = await this.syncCategories(data[0].id, input.categoryIds);
    if (syncError) {
      return E.left(syncError);
    }

    // Log the diff (fire-and-forget)
    if (before) {
      const changes = this.activityLog.diff(
        {
          name: before.name,
          price: before.price,
          pricePromotional: before.price_promotional,
          stock: before.stock,
          sku: before.sku,
          isSoldOut: before.is_sold_out,
          isHidden: before.is_hidden,
          position: before.position,
        },
        {
          name: input.name,
          price: input.price === '' ? 0 : Number(input.price),
          pricePromotional: !input.pricePromotional || input.pricePromotional.length === 0 ? null : Number(input.pricePromotional),
          stock: input.stock,
          sku: input.sku || null,
          isSoldOut: input.isSoldOut ?? false,
          isHidden: input.isHidden ?? false,
          position: input.position,
        }
      );
      if (changes.length > 0) {
        this.activityLog.log({
          action: 'product.update',
          entityType: 'product',
          entityId: Number(input.id),
          entityName: input.name,
          changes,
        });
      }
    }

    return E.right(undefined);
  }

  /** Busca un producto EXISTENTE del tenant para el import (upsert). Primero por
   *  SKU (si viene), si no por nombre exacto. Devuelve el id o null. Permite que
   *  re-importar la lista ACTUALICE en vez de fallar por SKU duplicado. */
  public async findProductIdForImport(
    sku: string | null,
    name: string
  ): Promise<string | null> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return null;

    const trimmedSku = sku?.trim();
    if (trimmedSku) {
      const { data } = await this.client
        .from('products')
        .select('id')
        .eq('tenant_id', tenantId)
        .eq('sku', trimmedSku)
        .limit(1)
        .maybeSingle();
      if (data?.id) return String(data.id);
    }

    const trimmedName = name?.trim();
    if (trimmedName) {
      // Case-insensitive y tolerante a espacios al final (los nombres
      // importados de Excel suelen traer trailing spaces en la DB). Se traen
      // candidatos por prefijo y se verifica igualdad exacta tras trim.
      const pattern = trimmedName.replace(/[\\%_]/g, (m) => `\\${m}`);
      const { data } = await this.client
        .from('products')
        .select('id, name')
        .eq('tenant_id', tenantId)
        .ilike('name', `${pattern}%`)
        .limit(10);
      const match = (data ?? []).find(
        (p) =>
          String(p.name ?? '')
            .trim()
            .toLowerCase() === trimmedName.toLowerCase()
      );
      if (match?.id) return String(match.id);
    }

    return null;
  }

  /** Agrega fotos a un producto (append, sin reemplazar) respetando el cap de
   *  fotos por plan (`maxPhotos <= 0` = ilimitado). Dedupe por URL. Devuelve
   *  cuántas se agregaron y cuántas se omitieron por el límite. */
  public async appendPhotos(
    productId: string,
    urls: string[],
    maxPhotos: number
  ): Promise<E.Either<Error, { added: number; skipped: number }>> {
    const { data, error } = await this.client
      .from('products')
      .select('photos, name')
      .eq('id', productId)
      .single();
    if (error) return E.left(new Error(error.message));

    const next: string[] = [...((data?.photos as string[]) ?? [])];
    let added = 0;
    let skipped = 0;
    for (const url of urls) {
      if (!url || next.includes(url)) continue;
      if (maxPhotos > 0 && next.length >= maxPhotos) {
        skipped++;
        continue;
      }
      next.push(url);
      added++;
    }

    if (added > 0) {
      const { error: updateError } = await this.client
        .from('products')
        .update({ photos: next })
        .eq('id', productId);
      if (updateError) return E.left(new Error(updateError.message));

      this.activityLog.log({
        action: 'product.update',
        entityType: 'product',
        entityId: Number(productId),
        entityName: (data?.name as string) ?? '',
      });
    }

    return E.right({ added, skipped });
  }

  /** Claves de matching del import (SKUs y nombres del tenant, normalizados)
   *  en una consulta paginada — permite pre-contar los productos NUEVOS de un
   *  Excel sin hacer un SELECT por fila. */
  public async listImportKeys(): Promise<{
    skus: Set<string>;
    names: Set<string>;
  }> {
    const skus = new Set<string>();
    const names = new Set<string>();
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return { skus, names };

    // Paginado: Supabase capea cada SELECT a 1000 filas.
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await this.client
        .from('products')
        .select('sku, name')
        .eq('tenant_id', tenantId)
        .range(from, from + pageSize - 1);
      if (error || !data?.length) break;
      for (const r of data) {
        if (r.sku) skus.add(String(r.sku).trim().toLowerCase());
        if (r.name) names.add(String(r.name).trim().toLowerCase());
      }
      if (data.length < pageSize) break;
    }
    return { skus, names };
  }

  /** Actualización PARCIAL desde el import: solo toca los campos del Excel
   *  (nombre/descripción/precio/promo/stock/sku/costo) + categorías. Preserva a
   *  propósito fotos, variantes, tallas, mayoreo y adicionales — que el Excel no
   *  trae y no queremos borrar al re-importar. */
  public async updateFromImport(
    id: string,
    input: {
      name: string;
      description: string | null;
      price: string;
      pricePromotional: string;
      stock: string | null;
      sku: string | null;
      productionCost: string | null;
      categoryIds: string[];
      /** CAT-116: undefined/vacío = la celda venía vacía → no se tocan. */
      sizes?: ExcelSize[];
      variants?: ExcelVariant[];
      addons?: ExcelAddon[];
      wholesaleTiers?: WholesaleTier[];
    }
  ): Promise<E.Either<Error, void>> {
    const payload: Record<string, unknown> = {
      name: input.name,
      price: input.price === '' ? 0 : input.price,
      price_promotional:
        !input.pricePromotional || input.pricePromotional.length === 0
          ? null
          : input.pricePromotional,
      stock: input.stock,
      sku: input.sku || null,
      production_cost: input.productionCost
        ? Number(input.productionCost)
        : null,
    };
    // La descripción solo se pisa si el Excel trae una: una columna vacía no
    // debe borrar la descripción enriquecida en la app.
    if (input.description && input.description.trim()) {
      payload['description'] = this.htmlSanitizer.sanitizeRichText(
        input.description
      );
    }

    const rich = await this.richImportPayload(id, input);
    if (rich.isLeft()) return E.left(rich.value);
    Object.assign(payload, rich.value);

    const { error } = await this.client
      .from('products')
      .update(payload)
      .eq('id', id);

    if (error) {
      return E.left(new Error(error.message));
    }

    // Categorías: solo se reemplazan si el Excel trae alguna — una columna
    // vacía no debe quitar las categorías ya asignadas.
    if (input.categoryIds.length > 0) {
      await this.syncCategories(id, input.categoryIds);
    }

    this.activityLog.log({
      action: 'product.update',
      entityType: 'product',
      entityId: Number(id),
      entityName: input.name,
    });

    return E.right(undefined);
  }

  /** Campos de variantes/tallas/adicionales/mayoreo para el re-import. Solo
   *  lee el producto si la fila trae alguna de esas columnas. Mezcla por
   *  nombre con lo existente: conserva ids y fotos de variantes, foto de
   *  adicionales y SKU de tallas. */
  private async richImportPayload(
    id: string,
    input: {
      price: string;
      sizes?: ExcelSize[];
      variants?: ExcelVariant[];
      addons?: ExcelAddon[];
      wholesaleTiers?: WholesaleTier[];
    }
  ): Promise<E.Either<Error, Record<string, unknown>>> {
    const hasVariants = !!input.variants?.length;
    const hasSizes = !!input.sizes?.length;
    const hasAddons = !!input.addons?.length;
    const hasWholesale =
      !hasVariants && !hasSizes && !!input.wholesaleTiers?.length;
    if (!hasVariants && !hasSizes && !hasAddons && !hasWholesale) {
      return E.right({});
    }

    const { data, error } = await this.client
      .from('products')
      .select('sizes, variants, addons')
      .eq('id', id)
      .single();
    if (error) return E.left(new Error(error.message));

    const out: Record<string, unknown> = {};
    if (hasVariants) {
      out['is_variant'] = true;
      if (!data?.variants?.length) out['sell_base'] = false;
      out['variants'] = mergeExcelVariants(
        (input.variants ?? []),
        (data?.variants as ProductVariant[]) ?? [],
        Number(input.price) || 0
      );
    }
    if (hasSizes) {
      out['is_sized'] = true;
      out['sizes'] = mergeExcelSizes(
        (input.sizes ?? []),
        (data?.sizes as ProductSize[]) ?? []
      );
      // Con tallas el stock vive en cada talla (igual que el editor).
      out['stock'] = null;
    }
    if (hasVariants || hasSizes) {
      // Mayoreo es excluyente con tallas y variantes.
      out['is_wholesale'] = false;
      out['wholesale_tiers'] = [];
    }
    if (hasWholesale) {
      out['is_wholesale'] = true;
      out['wholesale_tiers'] = (input.wholesaleTiers ?? []).map((t) => ({
        title: t.title,
        price: Number(t.price),
      }));
      out['is_sized'] = false;
      out['sizes'] = [];
      out['is_variant'] = false;
      out['variants'] = [];
    }
    if (hasAddons) {
      out['addons'] = mergeExcelAddons(
        (input.addons ?? []),
        (data?.addons as ProductAddon[]) ?? []
      );
    }
    return E.right(out);
  }

  /** Oculta o muestra el producto en el catálogo público. Toque quirúrgico:
   *  solo `is_hidden`, sin pasar por el payload completo del editor. */
  public async setHidden(
    id: string,
    hidden: boolean
  ): Promise<E.Either<Error, void>> {
    const { error } = await this.client
      .from('products')
      .update({ is_hidden: hidden })
      .eq('id', id);
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  /** Duplica un producto: inserta una nueva fila con los mismos campos +
   *  sufijo "(copia)" en el nombre, posición al final, y re-linkea las
   *  categorías al nuevo id. Todo lo que vive en la fila (sizes, wholesale
   *  tiers, photos, flags) se copia tal cual — son columnas JSON, no FK. */
  public async duplicate(id: string): Promise<E.Either<Error, string>> {
    const {
      data: { user },
    } = await this.client.auth.getUser();
    if (!user) {
      return E.left(new Error('User not authenticated'));
    }

    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) {
      return E.left(new Error('No tenant found'));
    }

    const { data: src, error: srcErr } = await this.client
      .from('products')
      .select('*')
      .eq('id', id)
      .single();
    if (srcErr || !src) {
      return E.left(new Error(srcErr?.message ?? 'Producto no encontrado'));
    }

    const { data: maxData } = await this.client
      .from('products')
      .select('position')
      .eq('tenant_id', tenantId)
      .order('position', { ascending: false })
      .limit(1)
      .single();
    const nextPosition = (maxData?.position ?? -1) + 1;

    // OJO: `search_blob` es columna GENERADA — si viaja en el insert Postgres
    // rechaza la fila entera (428C9). Se omite junto con id/timestamps.
    const {
      id: _omitId,
      created_at: _omitCreated,
      updated_at: _omitUpdated,
      search_blob: _omitSearch,
      ...rest
    } = src;
    void _omitId; void _omitCreated; void _omitUpdated; void _omitSearch;

    const { data: inserted, error: insErr } = await this.client
      .from('products')
      .insert({
        ...rest,
        name: `${src.name} (copia)`,
        // El SKU es único por catálogo (products_sku_unique_per_tenant): la copia
        // NO puede reusar el del original o el insert rompe con duplicate key
        // dentro del mismo tenant. La copia nace sin SKU; el comerciante le pone
        // uno nuevo si lo necesita.
        sku: null,
        auth_user_id: user.id,
        tenant_id: tenantId,
        position: nextPosition,
        is_hidden: true,
      })
      .select('id, name')
      .single();
    if (insErr || !inserted) {
      return E.left(
        new Error(insErr ? friendlyProductError(insErr) : 'No se pudo duplicar')
      );
    }

    const { data: cats } = await this.client
      .from('product_categories')
      .select('category_id')
      .eq('product_id', id);
    if (cats && cats.length > 0) {
      await this.client.from('product_categories').insert(
        cats.map((c) => ({
          product_id: inserted.id,
          category_id: c.category_id,
        }))
      );
    }

    this.activityLog.log({
      action: 'product.create',
      entityType: 'product',
      entityId: inserted.id,
      entityName: inserted.name,
    });

    return E.right(String(inserted.id));
  }

  public async delete(id: string): Promise<E.Either<Error, void>> {
    // Snapshot the name for the log before we lose the row.
    const { data: snap } = await this.client
      .from('products')
      .select('name')
      .eq('id', id)
      .single();

    // `.select('id')` devuelve las filas borradas: si RLS no deja borrar,
    // PostgREST responde OK con 0 filas y antes lo dábamos por borrado.
    const { data: deleted, error } = await this.client
      .from('products')
      .delete()
      .eq('id', id)
      .select('id');

    if (error) {
      return E.left(new Error(error.message));
    }
    if (!deleted?.length) {
      return E.left(new Error('No se pudo eliminar el producto. Recarga la página e intenta de nuevo.'));
    }

    this.activityLog.log({
      action: 'product.delete',
      entityType: 'product',
      entityId: Number(id),
      entityName: snap?.name ?? null,
    });

    return E.right(undefined);
  }

  public async deleteMany(ids: string[]): Promise<E.Either<Error, void>> {
    const { data: deleted, error } = await this.client
      .from('products')
      .delete()
      .in('id', ids)
      .select('id, name');

    if (error) {
      return E.left(new Error(error.message));
    }
    // Igual que el borrado individual: queda en el registro de actividad, así
    // se puede rastrear un "lo borré y volvió a aparecer" (caso Motofox).
    for (const row of (deleted ?? []) as { id: number; name: string | null }[]) {
      this.activityLog.log({
        action: 'product.delete',
        entityType: 'product',
        entityId: Number(row.id),
        entityName: row.name ?? null,
      });
    }
    if ((deleted?.length ?? 0) < ids.length) {
      return E.left(
        new Error(`Se eliminaron ${deleted?.length ?? 0} de ${ids.length} productos. Recarga la página e intenta de nuevo.`)
      );
    }
    return E.right(undefined);
  }

  public async replaceCategories(
    input: ReplaceCategoriesInput
  ): Promise<E.Either<Error, void>> {
    // El multiselect puede emitir el mismo id de categoría (o producto) más de
    // una vez; sin deduplicar, insertar el par (producto, categoría) repetido
    // rompe la constraint única `product_categories_unique` (duplicate key).
    const productIds = Array.from(new Set(input.productIds));
    const categoryIds = Array.from(new Set(input.categoryIds));
    if (productIds.length === 0) return E.right(undefined);

    // Reemplazo: borramos de los productos seleccionados solo las categorías
    // que ya NO van (un query) y luego insertamos las elegidas. Las que se
    // mantienen no se tocan, así conservan su posición dentro de la categoría
    // (`category_position`, CAT-209).
    let deleteQuery = this.client
      .from('product_categories')
      .delete()
      .in('product_id', productIds);
    if (categoryIds.length > 0) {
      deleteQuery = deleteQuery.not(
        'category_id',
        'in',
        `(${categoryIds.map(Number).join(',')})`
      );
    }
    const { error: deleteError } = await deleteQuery;
    if (deleteError) {
      return E.left(new Error(deleteError.message));
    }

    if (categoryIds.length === 0) return E.right(undefined);

    const rows = productIds.flatMap((productId) =>
      categoryIds.map((categoryId) => ({
        product_id: productId,
        category_id: categoryId,
      }))
    );

    // upsert idempotente: aunque quedara un par residual (p.ej. otra pestaña
    // escribiendo a la vez), no revienta con duplicate key.
    const { error: insertError } = await this.client
      .from('product_categories')
      .upsert(rows, {
        onConflict: 'product_id,category_id',
        ignoreDuplicates: true,
      });
    if (insertError) {
      return E.left(new Error(insertError.message));
    }
    return E.right(undefined);
  }

  /** Edición masiva (grilla tipo Excel): guarda solo las columnas que
   *  cambiaron de cada producto. Las variantes/tallas se aplican sobre el JSON
   *  recién leído de la base (ver applyBulkJsonPatch) para no pisar stock
   *  descontado por ventas mientras se editaba. Nunca falla entero: devuelve
   *  qué productos no se pudieron guardar y por qué, así la grilla deja esas
   *  filas marcadas y el resto queda guardado. */
  public async bulkUpdate(
    patches: BulkProductPatch[]
  ): Promise<E.Either<Error, { failed: { productId: string; message: string }[] }>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No tenant found'));

    const failed: { productId: string; message: string }[] = [];

    const saveOne = async (patch: BulkProductPatch): Promise<void> => {
      const payload: Record<string, unknown> = { ...patch.fields };

      if (patch.variants.length || patch.sizes.length) {
        const { data: current, error: readError } = await this.client
          .from('products')
          .select('sizes, variants')
          .eq('id', patch.productId)
          .eq('tenant_id', tenantId)
          .single();
        if (readError || !current) {
          failed.push({
            productId: patch.productId,
            message: readError?.message ?? 'Producto no encontrado',
          });
          return;
        }
        const applied = applyBulkJsonPatch(current, patch);
        if ('error' in applied) {
          failed.push({ productId: patch.productId, message: applied.error });
          return;
        }
        if (patch.sizes.some((s) => s.variantId === null)) payload['sizes'] = applied.sizes;
        if (patch.variants.length || patch.sizes.some((s) => s.variantId !== null)) {
          payload['variants'] = applied.variants;
        }
      }

      if (!Object.keys(payload).length) return;

      const { error } = await this.client
        .from('products')
        .update(payload)
        .eq('id', patch.productId)
        .eq('tenant_id', tenantId);
      if (error) {
        failed.push({ productId: patch.productId, message: friendlyProductError(error) });
        return;
      }

      if (patch.changes.length) {
        this.activityLog.log({
          action: 'product.update',
          entityType: 'product',
          entityId: Number(patch.productId),
          entityName: patch.fields.name ?? patch.productName,
          changes: patch.changes,
        });
      }
    };

    // Pocas peticiones en paralelo: rápido sin saturar a Supabase.
    const CONCURRENCY = 6;
    let next = 0;
    const worker = async () => {
      while (next < patches.length) {
        const patch = patches[next++];
        try {
          await saveOne(patch);
        } catch (e) {
          failed.push({
            productId: patch.productId,
            message: e instanceof Error ? e.message : 'Error al guardar',
          });
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, patches.length) }, worker)
    );

    return E.right({ failed });
  }

  public async updatePositions(
    products: Product[]
  ): Promise<E.Either<Error, void>> {
    const updates = products.map((product, index) =>
      this.client
        .from('products')
        .update({ position: index })
        .eq('id', product.id)
    );

    await Promise.all(updates);
    return E.right(undefined);
  }

  /** Deja al producto exactamente en `categoryIds` SIN borrar los vínculos que
   *  se mantienen: borrar y reinsertar perdería su posición dentro de cada
   *  categoría (`category_position`, CAT-209). Solo quita los que sobran e
   *  inserta los nuevos (estos quedan al final de su categoría). */
  private async syncCategories(
    productId: number | string,
    categoryIds: (string | number)[]
  ): Promise<Error | null> {
    const wanted = new Set(categoryIds.map(String));
    const { data: current, error: readError } = await this.client
      .from('product_categories')
      .select('category_id')
      .eq('product_id', productId);
    if (readError) return new Error(readError.message);

    const have = new Set(
      ((current ?? []) as { category_id: number }[]).map((r) =>
        String(r.category_id)
      )
    );
    const toRemove = [...have].filter((id) => !wanted.has(id));
    const toAdd = [...wanted].filter((id) => !have.has(id));

    if (toRemove.length > 0) {
      const { error } = await this.client
        .from('product_categories')
        .delete()
        .eq('product_id', productId)
        .in('category_id', toRemove);
      if (error) return new Error(error.message);
    }
    if (toAdd.length > 0) {
      const { error } = await this.client.from('product_categories').insert(
        toAdd.map((categoryId) => ({
          product_id: productId,
          category_id: categoryId,
        }))
      );
      if (error) return new Error(error.message);
    }
    return null;
  }

  /** Orden propio de una categoría (CAT-209): `productId → category_position`
   *  de los productos que ya se ordenaron dentro de ella. Los que no aparecen
   *  (posición NULL) van al final, en el orden global — igual que el catálogo
   *  público. */
  public async getCategoryPositions(
    categoryId: string
  ): Promise<E.Either<Error, Map<string, number>>> {
    const positions = new Map<string, number>();
    const CHUNK = 1000;
    for (let from = 0; ; from += CHUNK) {
      const { data, error } = await this.client
        .from('product_categories')
        .select('product_id, category_position')
        .eq('category_id', categoryId)
        .not('category_position', 'is', null)
        .order('product_id', { ascending: true })
        .range(from, from + CHUNK - 1);
      if (error) return E.left(new Error(error.message));
      const batch = (data ?? []) as {
        product_id: number;
        category_position: number;
      }[];
      for (const row of batch) {
        positions.set(String(row.product_id), row.category_position);
      }
      if (batch.length < CHUNK) break;
    }
    return E.right(positions);
  }

  /** Guarda el orden de los productos DENTRO de una categoría (no toca el
   *  orden global `products.position`). `productIds` es la lista completa de
   *  la categoría en el orden nuevo; en una sola llamada (RPC). */
  public async updateCategoryPositions(
    categoryId: string,
    productIds: string[]
  ): Promise<E.Either<Error, void>> {
    const { error } = await this.client.rpc('reorder_category_products', {
      p_category_id: Number(categoryId),
      p_product_ids: productIds.map(Number),
    });
    if (error) return E.left(new Error(error.message));
    return E.right(undefined);
  }

  /**
   * Descuento masivo (pantalla Productos → Descuentos, pedido de Gaby
   * 2026-12-14). Pone o quita ofertas con el precio normal tachado en todos los
   * productos del catálogo o en los de unas categorías. RPC
   * `apply_product_offer` (SECURITY DEFINER, valida dueño o permiso
   * productos:edit). Mismas reglas que el Asistente de WhatsApp: el descuento
   * se calcula desde el precio normal y también aplica a las variantes.
   * `dryRun` no guarda nada: devuelve el conteo y ejemplos para confirmar.
   */
  public async applyOffer(params: {
    categoryIds: (string | number)[] | null;
    /** Limita a estos productos (ej. quitar la oferta de uno solo). */
    productIds?: (string | number)[];
    mode: ProductOfferMode;
    value: number;
    dryRun: boolean;
  }): Promise<E.Either<Error, ProductOfferResult>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No se encontró el catálogo.'));

    const { data, error } = await this.client.rpc('apply_product_offer', {
      p_tenant_id: Number(tenantId),
      p_category_ids: params.categoryIds?.length
        ? params.categoryIds.map(Number)
        : null,
      p_mode: params.mode,
      p_value: params.mode === 'clear' ? 0 : params.value,
      p_dry_run: params.dryRun,
      p_product_ids: params.productIds?.length
        ? params.productIds.map(Number)
        : null,
    });
    if (error) return E.left(new Error(error.message));

    const result: ProductOfferResult = {
      total: Number(data?.total) || 0,
      changed: Number(data?.changed) || 0,
      skipped: Number(data?.skipped) || 0,
      sample: Array.isArray(data?.sample)
        ? data.sample.map((s: { name: string; price: number; offer: number }) => ({
            name: String(s.name ?? ''),
            price: Number(s.price) || 0,
            offer: Number(s.offer) || 0,
          }))
        : [],
    };

    if (!params.dryRun && result.changed > 0) {
      this.activityLog.log({
        action: 'product.update',
        entityType: 'product',
        entityName:
          params.mode === 'clear'
            ? `Quitar descuentos (${result.changed} productos)`
            : `Descuento ${params.mode === 'percent' ? `${params.value}%` : params.value} (${result.changed} productos)`,
      });
    }
    return E.right(result);
  }

  /** Productos en oferta hoy (producto o variante), en el orden del
   *  catálogo. Máx. 500: la lista es para revisar y quitar, no para paginar. */
  public async listOffers(): Promise<E.Either<Error, ProductOfferRow[]>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.right([]);
    const { data, error } = await this.client
      .from('products')
      .select('id, name, photos, price, price_promotional, variants')
      .eq('tenant_id', tenantId)
      .eq('has_offer', true)
      .order('position', { ascending: true })
      .order('id', { ascending: true })
      .limit(500);
    if (error) return E.left(new Error(error.message));

    const rows = (data ?? []).map((r) => {
      const price = Number(r.price) || 0;
      const promo = Number(r.price_promotional) || 0;
      const variants = (Array.isArray(r.variants) ? r.variants : []) as {
        price?: number;
        originalPrice?: number;
        isHidden?: boolean;
      }[];
      const onOffer = variants.filter(
        (v) =>
          !v.isHidden &&
          (Number(v.price) || 0) > 0 &&
          (Number(v.originalPrice) || 0) > (Number(v.price) || 0)
      );
      const productOffer = promo > 0 && promo < price;
      const first = onOffer[0];
      const shownPrice = productOffer ? price : Number(first?.originalPrice) || 0;
      const shownOffer = productOffer ? promo : Number(first?.price) || 0;
      const photos = Array.isArray(r.photos) ? (r.photos as string[]) : [];
      return {
        id: Number(r.id),
        name: String(r.name ?? ''),
        photo: photos[0] ?? null,
        price: shownPrice,
        offer: shownOffer,
        percent: offerPercentOf({
          price,
          pricePromotional: promo,
          variants: variants as never,
        }),
        variantsOnOffer: onOffer.length,
      } satisfies ProductOfferRow;
    });
    return E.right(rows);
  }

  /** Cuántos productos del catálogo tienen hoy una oferta (producto o
   *  variante). Usa el campo calculado `has_offer` de PostgREST. */
  public async countOffers(): Promise<E.Either<Error, number>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.right(0);
    const { count, error } = await this.client
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('has_offer', true);
    if (error) return E.left(new Error(error.message));
    return E.right(count ?? 0);
  }
}
