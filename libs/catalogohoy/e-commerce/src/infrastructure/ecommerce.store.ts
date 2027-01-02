import { computed, inject } from '@angular/core';
import { NO_CURRENCY_SYMBOL } from '@catalogohoy/ecommerce-config';
import { Product, ProductList } from '@catalogohoy/product';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import {
  CatalogInfo,
  OFFERS_CATEGORY_ID,
  PublicOrderAdjustment,
  PublicSeller,
  CouponCheck,
  CouponQuoteItem,
  PublicAutoDiscount,
} from '../domain';
import { EcommerceService } from './ecommerce.service';

const PAGE_SIZE = 20;

type EcommerceState = {
  catalogInfo: CatalogInfo | null;
  productList: ProductList;
  selectedProduct: Product | null;
  categories: { id: string; name: string }[];
  /** El tenant ocultó su categoría "Ver todos" (no renderizar ningún all-tab). */
  viewAllHidden: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  /** La portada no se pudo traer (sin señal, servidor caído). Se avisa con un
   *  botón de reintentar: seguir sin la config mostraba los precios en otra
   *  moneda y saltaba la primera página de productos. */
  loadFailed: boolean;
  searchTerm: string;
  selectedCategoryId: string | null;
  orderBy: 'name' | 'price_asc' | 'price_desc' | null;
  currentPage: number;
  totalCount: number;
  hasMore: boolean;
  previewOverrides: Partial<CatalogInfo> | null;
  isPreviewMode: boolean;
  exchangeRate: number;
  heroLogoVisible: boolean;
  isInfoModalOpen: boolean;
  // Public-catalog product ceiling for free (downgraded) tenants. null = no cap.
  productCap: number | null;
  /** Vendedor atribuido (CAT-87): el visitante entró por /v/<slug>. Las
   *  órdenes quedan a su nombre y el pedido por WhatsApp le llega a él. */
  seller: PublicSeller | null;
  /** Hay productos en oferta → se muestra la pestaña "Ofertas". */
  hasOffers: boolean;
  /** Slug con el que se cargó el catálogo (lo usa la validación de cupones). */
  catalogSlug: string | null;
  /** Descuentos automáticos del checkout (valor del pedido, envío gratis). */
  autoDiscounts: PublicAutoDiscount[];
};

const initialState: EcommerceState = {
  catalogInfo: null,
  productList: ProductList.empty(),
  selectedProduct: null,
  categories: [],
  viewAllHidden: false,
  isLoading: true,
  isLoadingMore: false,
  loadFailed: false,
  searchTerm: '',
  selectedCategoryId: null,
  orderBy: null,
  currentPage: 1,
  totalCount: 0,
  hasMore: true,
  previewOverrides: null,
  isPreviewMode: false,
  exchangeRate: 0,
  heroLogoVisible: true,
  isInfoModalOpen: false,
  productCap: null,
  seller: null,
  hasOffers: false,
  catalogSlug: null,
  autoDiscounts: [],
};

export const EcommerceStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    effectiveCatalogInfo: computed(() => {
      const base = store.catalogInfo();
      const overrides = store.previewOverrides();
      if (!base) return null;
      if (!overrides || !store.isPreviewMode()) {
        // Link de vendedor: el pedido y el botón de WhatsApp van a SU número
        // (si lo tiene); si no, se quedan los de la tienda.
        const seller = store.seller();
        if (seller?.whatsapp?.trim()) {
          return { ...base, whatsappButtons: [{ name: seller.name, number: seller.whatsapp }] };
        }
        return base;
      }
      return { ...base, ...overrides };
    }),
    currencySymbol: computed(() => {
      const overrides = store.previewOverrides();
      // En preview el editor manda el símbolo en cada update; con `!== undefined`
      // un símbolo vacío (o el centinela "sin símbolo") también se aplica, para
      // reflejar en vivo el toggle "mostrar precios sin símbolo de moneda".
      if (store.isPreviewMode() && overrides?.currencySymbol !== undefined) {
        return overrides.currencySymbol === NO_CURRENCY_SYMBOL
          ? ''
          : overrides.currencySymbol;
      }
      return store.catalogInfo()?.currencySymbol ?? '$';
    }),
    showReferencePrice: computed(() => {
      const overrides = store.previewOverrides();
      if (store.isPreviewMode() && overrides?.showReferencePrice !== undefined) {
        return overrides.showReferencePrice;
      }
      return store.catalogInfo()?.showReferencePrice ?? true;
    }),
    showLocalCurrencyPrice: computed(() => {
      const overrides = store.previewOverrides();
      if (store.isPreviewMode() && overrides?.showLocalCurrencyPrice !== undefined) {
        return overrides.showLocalCurrencyPrice;
      }
      return store.catalogInfo()?.showLocalCurrencyPrice ?? true;
    }),
    /** "Mostrar stock" (Editar catálogo → General): muestra "Quedan N". */
    showStock: computed(() => {
      const overrides = store.previewOverrides();
      if (store.isPreviewMode() && overrides?.showStock !== undefined) {
        return overrides.showStock;
      }
      return store.catalogInfo()?.showStock ?? false;
    }),
    // Separadores de miles/decimales del tenant (de tenant_currency_config).
    // Los usa el pipe `tenantPrice` para formatear precios según el país:
    // "1.234,50" (VE/AR) vs "1,234.50" (GT/MX/US). Default ',' decimal / '.'
    // miles (mismo default que el mapeo del service).
    numberFormat: computed(() => {
      const cfg = store.catalogInfo()?.currencyConfig;
      return {
        decimalSeparator: cfg?.decimalSeparator || ',',
        thousandSeparator: cfg?.thousandSeparator || '.',
      };
    }),
    // Dual-currency display (Bs. prices alongside USD/EUR) is a
    // Venezuela-specific concept tied to the BCV exchange rate. For every
    // other country, the public catalog must only show the single price.
    isVenezuela: computed(() => {
      const overrides = store.previewOverrides();
      if (store.isPreviewMode() && overrides?.countryCode !== undefined) {
        return overrides.countryCode === 'VE';
      }
      return store.catalogInfo()?.countryCode === 'VE';
    }),
  })),
  withMethods((store, ecommerceService = inject(EcommerceService)) => {
  /** "Orden alfabético" del catálogo (o su override en la preview). */
  const isAlphabetical = (): boolean => {
    const overrides = store.previewOverrides();
    if (store.isPreviewMode() && overrides?.sortAlphabetically !== undefined) {
      return overrides.sortAlphabetically;
    }
    return store.catalogInfo()?.sortAlphabetically ?? false;
  };
  /** Orden que se pide al server: el que eligió el comprador gana; si no,
   *  A→Z cuando el catálogo lo tiene activo; si no, el orden manual. */
  const resolveOrderBy = (): 'name' | 'price_asc' | 'price_desc' | undefined =>
    store.orderBy() ?? (isAlphabetical() ? 'name' : undefined);

  return {
    /** `opts.offers`: abrir en la pestaña "Ofertas" (link `?category=__offers__`). */
    async loadCatalog(slug: string, opts: { offers?: boolean } = {}) {
      patchState(store, () => ({ isLoading: true, loadFailed: false }));

      try {
        // 1. Single RPC: catalog info + categories + rate + plan status
        const catalogResult = await ecommerceService.getPublicCatalog(slug);

        if (catalogResult.isLeft()) {
          patchState(store, () => ({ isLoading: false, loadFailed: true }));
          return catalogResult;
        }

        const { catalogInfo, categories, viewAllHidden, exchangeRate, planExpired, isFreePlan, discounts } =
          catalogResult.value;

        // Free (incl. auto-downgraded) tenants only expose their first N products
        // in the public catalog. Resolve the cap once here and keep it in state
        // so pagination/search/load-more all respect the same ceiling.
        const productCap = isFreePlan
          ? await ecommerceService.getFreePlanMaxProducts()
          : null;

        // Pestaña "Ofertas": `?category=__offers__` (link de Productos →
        // Descuentos) abre el catálogo directo en ella; si ya no hay ofertas,
        // cae a "Ver todos". Sin pestaña en plan gratis con
        // tope de productos (el tope se calcula por posición, no por ofertas).
        const offersPromise = productCap
          ? Promise.resolve(false)
          : ecommerceService.hasOffers(String(catalogInfo.id), catalogInfo.hideSoldOut);
        const wantsOffers =
          !!opts.offers || store.selectedCategoryId() === OFFERS_CATEGORY_ID;
        const hasOffers = wantsOffers ? await offersPromise : false;

        patchState(store, () => ({
          catalogSlug: slug,
          autoDiscounts: discounts ?? [],
          catalogInfo,
          categories,
          viewAllHidden,
          exchangeRate,
          productCap,
          ...(wantsOffers
            ? hasOffers
              ? { hasOffers: true, selectedCategoryId: OFFERS_CATEGORY_ID }
              : { hasOffers: false, selectedCategoryId: null }
            : {}),
        }));
        if (!wantsOffers) {
          void offersPromise.then((v) => patchState(store, { hasOffers: v }));
        }

        // 2. Products query using tenant_id from RPC (no extra tenant lookup)
        const productsResult = await ecommerceService.getProducts(
          slug,
          undefined,
          store.selectedCategoryId() === OFFERS_CATEGORY_ID ? OFFERS_CATEGORY_ID : undefined,
          resolveOrderBy(),
          1,
          PAGE_SIZE,
          String(catalogInfo.id),
          productCap ?? undefined,
          catalogInfo.hideSoldOut
        );

        productsResult.mapRight(({ productList, totalCount, hasMore }) =>
          patchState(store, () => ({
            productList,
            totalCount,
            currentPage: 1,
            hasMore: hasMore ?? productList.length < totalCount,
          }))
        );

        patchState(store, () => ({
          isLoading: false,
          loadFailed: productsResult.isLeft(),
        }));
        return { planExpired, isFreePlan };
      } catch {
        patchState(store, () => ({ isLoading: false, loadFailed: true }));
        return undefined;
      }
    },

    /** Refresca SOLO la config del catálogo (info + categorías + tasa) sin
     *  tocar productos, carrito ni flags de loading — cero parpadeo. Lo
     *  dispara el aviso realtime cuando el comerciante guarda en "Editar
     *  catálogo" (p. ej. agrega su vendedor de WhatsApp) para que un
     *  visitante que YA está en el checkout vea el botón activarse en vivo,
     *  sin salir ni recargar. */
    async refreshCatalogInfo(slug: string) {
      try {
        const result = await ecommerceService.getPublicCatalog(slug);
        result.mapRight(
          ({ catalogInfo, categories, viewAllHidden, exchangeRate, discounts }) =>
            patchState(store, () => ({
              autoDiscounts: discounts ?? [],
              catalogInfo,
              categories,
              viewAllHidden,
              exchangeRate,
            }))
        );
      } catch {
        // Best-effort: si falla, la config cargada sigue siendo válida.
      }
    },

    async loadProducts(slug: string) {
      // Sin la config de la tienda no se listan productos: saldrían en otra moneda.
      if (store.loadFailed() && !store.catalogInfo()) return;

      patchState(store, () => ({ isLoading: true, loadFailed: false }));

      try {
        const tenantId = store.catalogInfo()?.id
          ? String(store.catalogInfo()!.id)
          : undefined;
        const result = await ecommerceService.getProducts(
          slug,
          store.searchTerm(),
          store.selectedCategoryId() ?? undefined,
          resolveOrderBy(),
          1,
          PAGE_SIZE,
          tenantId,
          store.productCap() ?? undefined,
          store.catalogInfo()?.hideSoldOut ?? false
        );

        if (result.isLeft()) patchState(store, () => ({ loadFailed: true }));
        result.mapRight(({ productList, totalCount, hasMore }) =>
          patchState(store, () => ({
            productList,
            totalCount,
            currentPage: 1,
            hasMore: hasMore ?? productList.length < totalCount,
            isLoading: false,
          }))
        );
      } catch {
        patchState(store, () => ({ isLoading: false }));
      }
    },

    async loadMoreProducts(slug: string) {
      if (store.isLoadingMore() || !store.hasMore() || store.loadFailed()) return;

      patchState(store, () => ({ isLoadingMore: true }));

      const nextPage = store.currentPage() + 1;

      try {
        const tenantId = store.catalogInfo()?.id
          ? String(store.catalogInfo()!.id)
          : undefined;
        const result = await ecommerceService.getProducts(
          slug,
          store.searchTerm(),
          store.selectedCategoryId() ?? undefined,
          resolveOrderBy(),
          nextPage,
          PAGE_SIZE,
          tenantId,
          store.productCap() ?? undefined,
          store.catalogInfo()?.hideSoldOut ?? false
        );

        if (result.isLeft()) patchState(store, () => ({ isLoadingMore: false }));
        result.mapRight(({ productList: newProducts, totalCount, hasMore }) => {
          const currentProducts = store.productList().products;
          const merged = ProductList.from([
            ...currentProducts,
            ...newProducts.products,
          ]);
          patchState(store, () => ({
            productList: merged,
            totalCount,
            currentPage: nextPage,
            hasMore: hasMore ?? merged.length < totalCount,
            isLoadingMore: false,
          }));
        });
      } catch {
        patchState(store, () => ({ isLoadingMore: false }));
      }
    },

    async loadProduct(id: string) {
      patchState(store, () => ({ isLoading: true }));

      try {
        const result = await ecommerceService.getProductById(id);
        result.mapRight((selectedProduct) =>
          patchState(store, () => ({ selectedProduct, isLoading: false }))
        );
      } catch {
        patchState(store, () => ({ isLoading: false }));
      }
    },

    setHeroLogoVisible(visible: boolean) {
      patchState(store, { heroLogoVisible: visible });
    },

    openInfoModal() {
      patchState(store, { isInfoModalOpen: true });
    },

    closeInfoModal() {
      patchState(store, { isInfoModalOpen: false });
    },

    setSearchTerm(searchTerm: string) {
      patchState(store, () => ({ searchTerm }));
    },

    setSelectedCategory(categoryId: string | null) {
      patchState(store, () => ({ selectedCategoryId: categoryId }));
    },

    setOrderBy(orderBy: 'name' | 'price_asc' | 'price_desc' | null) {
      patchState(store, () => ({ orderBy }));
    },

    clearSelectedProduct() {
      patchState(store, () => ({ selectedProduct: null }));
    },

    async createOrder(order: {
      name: string;
      phone: string;
      comments: string;
      items: any[];
      total: number;
      email?: string;
      nit?: string;
      payment_method?: string;
      shipping_method?: {
        name: string;
        type: 'pickup' | 'delivery' | 'shipping';
        fee: number;
        priceOnRequest?: boolean;
      } | null;
      shipping_address?: string | null;
      shipping_fee?: number;
      /** Fecha de entrega elegida por el cliente (YYYY-MM-DD). Opcional. */
      delivery_date?: string;
      /** Snapshot del descuento/recargo del checkout (contado). */
      payment_adjustment?: PublicOrderAdjustment | null;
      /** Condición elegida por el cliente ('cash' | 'credit'). Opcional. */
      payment_condition?: 'cash' | 'credit';
      /** Cupón aplicado en el checkout. */
      discount_code?: string;
      discount_amount?: number;
      discount_label?: string;
    }) {
      const catalogInfo = store.catalogInfo();
      if (!catalogInfo) return;

      patchState(store, () => ({ isLoading: true }));

      const result = await ecommerceService.createOrder({
        tenant_id: Number(catalogInfo.id),
        name: order.name,
        products: order.items,
        total_usd: order.total,
        phone: order.phone,
        comments: order.comments,
        email: order.email,
        nit: order.nit,
        payment_method: order.payment_method,
        shipping_method: order.shipping_method,
        shipping_address: order.shipping_address,
        shipping_fee: order.shipping_fee,
        delivery_date: order.delivery_date,
        payment_adjustment: order.payment_adjustment,
        payment_condition: order.payment_condition,
        seller_id: store.seller()?.id,
        discount_code: order.discount_code,
        discount_amount: order.discount_amount,
        discount_label: order.discount_label,
      });

      patchState(store, () => ({ isLoading: false }));
      return result;
    },

    /** Gate de crédito del checkout: compras previas (completadas o a crédito)
     *  del teléfono en esta tienda. null = no se pudo verificar (el caller
     *  decide; el checkout es permisivo para no bloquear ventas). */
    async getCustomerPurchaseCount(phone: string): Promise<number | null> {
      const catalogInfo = store.catalogInfo();
      if (!catalogInfo) return null;
      return ecommerceService.getCustomerPurchaseCount(
        Number(catalogInfo.id),
        phone
      );
    },

    /** ¿La tienda tiene cupones activos? (muestra el campo en el checkout). */
    async hasCoupons(): Promise<boolean> {
      const catalogInfo = store.catalogInfo();
      if (!catalogInfo) return false;
      return ecommerceService.hasCoupons(Number(catalogInfo.id));
    },

    /** Cotiza un cupón para el carrito (ítems y teléfono del cliente). */
    async validateCoupon(
      code: string,
      subtotal: number,
      items: CouponQuoteItem[] = [],
      phone: string | null = null
    ): Promise<CouponCheck> {
      const slug = store.catalogSlug();
      if (!slug) return { ok: false, reason: 'error' };
      return ecommerceService.validateCoupon(slug, code, subtotal, items, phone);
    },

    setSeller(seller: PublicSeller | null) {
      patchState(store, { seller });
    },

    async getPublicSeller(slug: string): Promise<PublicSeller | null> {
      const catalogInfo = store.catalogInfo();
      if (!catalogInfo) return null;
      return ecommerceService.getPublicSeller(Number(catalogInfo.id), slug);
    },

    enterPreviewMode() {
      patchState(store, { isPreviewMode: true });
    },

    exitPreviewMode() {
      patchState(store, { isPreviewMode: false, previewOverrides: null });
    },

    applyPreviewOverrides(overrides: Partial<CatalogInfo>) {
      const wasAlphabetical = isAlphabetical();
      patchState(store, {
        previewOverrides: { ...store.previewOverrides(), ...overrides },
      });
      // El toggle "Orden alfabético" cambia el orden que trae el server:
      // recargar la lista para que la preview lo refleje en vivo.
      if (store.catalogInfo() && isAlphabetical() !== wasAlphabetical) {
        void this.loadProducts('');
      }
    },

    reset() {
      patchState(store, () => initialState);
    },
  };
  })
);
