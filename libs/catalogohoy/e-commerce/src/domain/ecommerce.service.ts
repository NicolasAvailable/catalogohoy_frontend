import {
  CatalogTemplate,
  CustomerFieldsConfig,
  PaymentMethodEntity,
  ShippingMethod,
  SocialLinks,
  TenantCurrencyConfig,
  WhatsappButton,
} from '@catalogohoy/ecommerce-config';
import { Product, ProductList } from '@catalogohoy/product';
import { E } from '@shared/domain';

export interface BusinessHoursDay {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isOpen: boolean;
}

import type { CatalogLook } from './catalog-look';

export interface CatalogInfo {
  /** Opciones de diseño (CAT-103) de `design.look`; null = como hoy. */
  look?: CatalogLook | null;
  id: string;
  name: string;
  description: string | null;
  logo: string | null;
  banner: string | null;
  whatsappButtons: WhatsappButton[];
  openTime: string;
  closeTime: string;
  isOpen: boolean;
  businessHoursWeek: BusinessHoursDay[];
  themeColor: string;
  /** Idioma default del catálogo (es/en/fr/pt) configurado por el tenant. */
  defaultLanguage: string;
  showDesignSection: boolean;
  paymentMethods: PaymentMethodEntity[];
  showPaymentMethodsSection: boolean;
  socialLinks: SocialLinks;
  template: CatalogTemplate;
  currencySymbol: string;
  showReferencePrice: boolean;
  showLocalCurrencyPrice: boolean;
  whatsappOrderMessage: string | null;
  country: string | null;
  countryCode: string | null;
  state: string | null;
  city: string | null;
  showLocationSection: boolean;
  showCategoriesSection: boolean;
  currencyConfig: TenantCurrencyConfig | null;
  /** Shipping options the customer can choose at checkout. */
  shippingMethods: ShippingMethod[];
  /** Whether to render the Envío section in the checkout. */
  showShippingSection: boolean;
  /** Which customer fields to request and whether each is required. */
  customerFields: CustomerFieldsConfig;
  /** When true, the checkout shows a delivery-date picker for the customer. */
  deliveryDateEnabled: boolean;
  /** Weekdays with no delivery (JS: 0 = Sunday … 6 = Saturday). The date
   *  picker blocks these days. */
  deliveryBlockedWeekdays: number[];
  /** Meta (Facebook) Pixel ID del dueño (público). Si está seteado y el plan es
   *  pago, el storefront inicializa este pixel y dispara los eventos de compra.
   *  Null = el catálogo no tiene pixel configurado. */
  metaPixelId: string | null;
  /** CAT-84: % de impuesto INCLUIDO en los precios (desglose informativo en
   *  factura/checkout; no altera totales). Null/0 = no mostrar. */
  taxRate: number | null;
  /** Etiqueta del impuesto (IVA, ITBIS, IGV…). Null → "IVA". */
  taxLabel: string | null;
  /** When true, the checkout applies the per-method adjustment (`__adjust*`)
   *  of the payment method the customer picks. Default false = adjustments
   *  stay admin-only (current behavior). */
  applyAdjustmentsInCheckout: boolean;
  /** When true, the checkout offers "Pago a crédito" besides cash. */
  creditEnabled: boolean;
  /** Previous purchases (by phone) needed before credit unlocks. 0 = none. */
  creditMinPurchases: number;
  /** Merchant note under the credit option. Null/'' = default text. */
  creditNote: string | null;
  /** Show the units left ("Quedan N") to buyers. Default false. */
  showStock: boolean;
  /** Hide products with no units left (stock 0 or marked sold out) from the
   *  public catalog instead of showing them as "Agotado". Inventory is not
   *  touched: they come back as soon as they get stock. Default false. */
  hideSoldOut: boolean;
  /** Order the public catalog A→Z by product name instead of the manual
   *  (`position`) order. Lives in `customer_fields`. Default false. */
  sortAlphabetically: boolean;
  /** "Cuentas de clientes" (CAT-239): el comprador puede entrar con un código
   *  al correo, guardar sus datos y ver sus pedidos. Lives in `customer_fields`.
   *  Default false. */
  customerAccounts: boolean;
  /** false = el cliente se registra sin código (CAT-239). Default true. */
  customerEmailVerification: boolean;
  /** Cédula / dirección obligatorias al registrarse en "Mi cuenta". Default false. */
  customerSignupRequireDocument: boolean;
  customerSignupRequireAddress: boolean;
}

/** Snapshot of the payment adjustment applied to an order at checkout. Same
 *  shape the admin editor persists in `orders.payment_adjustment` (see
 *  OrderAdjustment in @catalogohoy/order — kept structurally identical here
 *  to avoid a cross-lib dependency). */
/** Cupón validado en el checkout (RPC `validate_discount_code`). */
export interface PublicCoupon {
  code: string;
  label: string;
  valueType: 'percent' | 'fixed';
  value: number;
  minOrder: number;
  /** Cotización del servidor (quote_discount_code): monto que descuenta para
   *  el carrito con el que se cotizó (ya aplica productos / categorías y el
   *  tope total). undefined = cotización vieja (validate_discount_code). */
  discount?: number;
  appliesTo?: 'order' | 'all' | 'products' | 'categories';
}

/** Resultado de validar un cupón: el cupón o el motivo del rechazo. */
export type CouponCheck =
  | { ok: true; coupon: PublicCoupon }
  | {
      ok: false;
      reason:
        | 'not_found'
        | 'expired'
        | 'not_started'
        | 'usage_limit'
        | 'min_order'
        | 'min_items'
        | 'not_applicable'
        | 'customer_limit'
        | 'error';
      minOrder?: number;
      minItems?: number;
    };

/** Ítem del carrito para cotizar un cupón. */
export interface CouponQuoteItem {
  productId: string | number | null;
  quantity: number;
  total: number;
}

/** Descuento automático del checkout (get_public_catalog → discounts):
 *  por valor del pedido o entrega gratuita. */
export interface PublicAutoDiscount {
  id: number;
  name: string;
  type: string;
  valueType: 'percent' | 'fixed';
  value: number;
  minOrder: number;
  minItems: number;
  freeShipping: boolean;
}

export interface PublicOrderAdjustment {
  label: string;
  /** Signed: negative = discount, positive = surcharge. */
  amount: number;
  magnitude: number;
  kind: 'discount' | 'surcharge';
  visible: boolean;
}

/** Invoice-safe view of an order, fetched by id for the public receipt. */
export interface PublicOrder {
  id: number;
  /** Per-tenant display number (#N) — the same one the admin receipt shows. */
  orderNumber: number | null;
  status: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** NIT del cliente (identificación tributaria). Null si el catálogo no lo pide. */
  nit: string | null;
  products: {
    productId?: string | number;
    name: string;
    quantity: number;
    price: number;
    total: number;
    size?: string | null;
    sku?: string | null;
    photo?: string;
    /** Paid extras added to this line at checkout (name + per-unit price +
     *  quantity; quantity absent = 1). */
    addons?:
      | { id?: string; name: string; price: number; quantity?: number }[]
      | null;
  }[];
  totalUsd: number;
  totalBs: number | null;
  shippingMethod: { name: string; type: string; fee: number } | null;
  shippingAddress: string | null;
  shippingFee: number;
  paymentMethod: string | null;
  /** Discount/surcharge applied at checkout (e.g. cash discount). Null for
   *  orders without one. The invoice only itemizes it when `visible`. */
  paymentAdjustment: PublicOrderAdjustment | null;
  comments: string | null;
  createdAt: string;
}

export interface Category {
  id: string;
  name: string;
  /** The seeded default "Ver todos" row — clicking it clears the active
   *  filter on the public catalog (acts as a show-all pill). */
  isViewAll?: boolean;
}

export interface PaginatedProductList {
  productList: ProductList;
  totalCount: number;
  /** Whether the server has more rows after this page. Set when the page was
   *  filtered after fetching ("Ocultar agotados" on sized products), where
   *  `loaded < totalCount` no longer tells if there is a next page. */
  hasMore?: boolean;
}

export interface PublicCatalogData {
  catalogInfo: CatalogInfo;
  categories: Category[];
  /** True cuando el tenant OCULTÓ su categoría "Ver todos" (la fila is_view_all
   *  existe pero is_visible=false): el catálogo no debe renderizar ningún tab
   *  de "Ver todos" (ni el seedeado ni el sintético), pero sigue mostrando
   *  todos los productos por defecto. */
  viewAllHidden: boolean;
  exchangeRate: number;
  planExpired: boolean;
  isFreePlan: boolean;
  /** Descuentos activos que no son cupón (valor del pedido, envío gratis…). */
  discounts: PublicAutoDiscount[];
}

/** Por categoría: productos visibles y cuántos tienen stock (CAT-103). */
export type CategoryStats = Record<string, { total: number; inStock: number }>;

export interface BaseEcommerceService {
  getPublicCatalog(slug: string): Promise<E.Either<Error, PublicCatalogData>>;
  getCatalogInfo(slug: string): Promise<E.Either<Error, CatalogInfo>>;
  getProducts(
    slug: string,
    search?: string,
    categoryId?: string,
    orderBy?: 'name' | 'price_asc' | 'price_desc',
    page?: number,
    pageSize?: number,
    tenantId?: string,
    cap?: number,
    hideSoldOut?: boolean
  ): Promise<E.Either<Error, PaginatedProductList>>;
  getProductById(id: string): Promise<E.Either<Error, Product>>;
  /** Productos actuales de un carrito (solo los que siguen existiendo). */
  getCartProducts(
    tenantId: number,
    productIds: string[]
  ): Promise<E.Either<Error, Product[]>>;
  /** Max products the free plan allows — the public-catalog cap for downgraded
   *  (free) tenants. Read from the `plans` table (public). */
  getFreePlanMaxProducts(): Promise<number>;
  getCategories(slug: string): Promise<E.Either<Error, Category[]>>;
  createOrder(order: {
    tenant_id: number;
    name: string;
    products: any[];
    total_usd: number;
    phone: string;
    comments: string;
    email?: string;
    nit?: string;
    payment_method?: string;
    shipping_method?: {
      name: string;
      type: 'pickup' | 'delivery' | 'shipping';
      fee: number;
    } | null;
    shipping_address?: string | null;
    shipping_fee?: number;
  }): Promise<E.Either<Error, { id: number }>>;
  getPublicOrder(id: number): Promise<E.Either<Error, PublicOrder>>;
}
