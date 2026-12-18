import { CatalogLookState } from '../../../domain/catalog-look.state';
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  Product,
  ProductAddon,
  ProductVariant,
  WholesaleTier,
  publicStockOf,
  variantStock,
} from '@catalogohoy/product';
import { TranslocoPipe } from '@jsverse/transloco';
import { MetaPixelService, PosthogService } from '@catalogohoy/core';
import { isVideoUrl } from '@shared/domain';
import { SafeDescriptionHtmlPipe } from '@shared/presenter';
import {
  DynamicDialogConfig,
  DynamicDialogRef,
  IconComponent,
  ImageComponent,
  ProductMediaComponent,
} from '@ui';
import { CartStore, EcommerceStore } from '../../../infrastructure';
import {
  baseVariantUsesProductName,
  divisasPriceOf,
  usesDivisasPromo,
} from '../../../domain';
import { TenantPricePipe } from '../../pipes/tenant-price.pipe';
import { parseQuantityInput } from '../../utils/quantity-input';

@Component({
  selector: 'lib-product-detail-modal',
  imports: [
    DecimalPipe,
    IconComponent,
    ImageComponent,
    ProductMediaComponent,
    SafeDescriptionHtmlPipe,
    TenantPricePipe,
    TranslocoPipe,
  ],
  templateUrl: './product-detail-modal.html',
  styleUrl: './product-detail-modal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDetailModal {
  private readonly ref = inject(DynamicDialogRef);
  private readonly config = inject(DynamicDialogConfig);
  private readonly cartStore = inject(CartStore);
  /** Texto del botón de agregar definido en el diseño del catálogo. */
  public readonly lookState = inject(CatalogLookState);
  private readonly metaPixel = inject(MetaPixelService);
  private readonly posthog = inject(PosthogService);
  public readonly ecommerceStore = inject(EcommerceStore);
  public readonly cs = this.ecommerceStore.currencySymbol;
  public readonly showReferencePrice = this.ecommerceStore.showReferencePrice;
  public readonly showLocalCurrencyPrice = this.ecommerceStore.showLocalCurrencyPrice;
  /** Promo en divisas (catálogos de `divisas-promo.ts`): el precio normal no
   *  se tacha y el promocional se muestra aparte como precio en divisas. */
  public readonly isDivisasPromo = usesDivisasPromo(
    Number(this.ecommerceStore.catalogInfo()?.id)
  );

  public readonly product: Product = this.config.data.product;
  public readonly currentImageIndex = signal(0);
  public readonly quantity = signal(1);
  public readonly descriptionExpanded = signal(false);
  public readonly selectedSize = signal<string | null>(null);

  /** Optional paid extras the buyer can add. Multi-select: their prices sum
   *  on top of the selected variant/base price. */
  public readonly addons: ProductAddon[] = this.product.addons ?? [];
  public readonly hasAddons = this.addons.length > 0;

  /** Ids of the addons currently checked. Seeded with any default-on addons. */
  public readonly selectedAddonIds = signal<Set<string>>(
    new Set(this.addons.filter((a) => a.isDefault).map((a) => a.id))
  );

  constructor() {
    // Meta Pixel del catálogo: el comprador vio el detalle de un producto.
    // No-op si el catálogo no tiene pixel o el plan no es pago.
    const value =
      this.product.pricePromotional > 0
        ? this.product.pricePromotional
        : this.product.price;
    this.metaPixel.trackActiveTenant('ViewContent', {
      content_ids: [String(this.product.id)],
      content_name: this.product.name,
      content_type: 'product',
      value,
      currency: 'USD',
    });
    // Vista de ficha para "productos más vistos" (asistente de WhatsApp).
    // No-op si el catálogo no tiene tracking público (plan gratis/vencido).
    this.posthog.captureStorefront('product_viewed', {
      product_id: this.product.id,
      product_name: this.product.name,
    });
  }

  public isAddonSelected(id: string): boolean {
    return this.selectedAddonIds().has(id);
  }

  toggleAddon(addon: ProductAddon): void {
    this.selectedAddonIds.update((set) => {
      const next = new Set(set);
      if (next.has(addon.id)) next.delete(addon.id);
      else next.add(addon.id);
      return next;
    });
  }

  /** Sum of the prices of the currently-selected addons (per unit). */
  public readonly addonsTotal = computed(() => {
    const ids = this.selectedAddonIds();
    return this.addons
      .filter((a) => ids.has(a.id))
      .reduce((sum, a) => sum + a.price, 0);
  });

  public readonly selectedAddons = computed(() => {
    const ids = this.selectedAddonIds();
    return this.addons.filter((a) => ids.has(a.id));
  });

  /** Aspect ratios reportados por cada slide cuando carga la imagen o el
   *  video (clave = índice del slide en `product.photos`, valor = w/h).
   *  El container del carrusel usa el ratio del slide actual para que cada
   *  foto/video se vea con su formato real — vertical, horizontal o
   *  cuadrado — sin recortar. */
  private readonly slideAspects = signal<Map<number, number>>(new Map());

  /** Aspect ratio del slide visible ahora. Cae a 4/5 (un poco vertical) si
   *  el slide actual todavía no reportó dimensiones — eso reduce el "salto"
   *  visual cuando los media cargan. */
  public readonly currentSlideAspect = computed(() => {
    const real = this.slideAspects().get(this.currentImageIndex());
    return real ?? 4 / 5;
  });

  public setSlideAspect(index: number, ratio: number): void {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    this.slideAspects.update((map) => {
      const next = new Map(map);
      next.set(index, ratio);
      return next;
    });
  }

  /** Los slides de imagen renderizan via ui-image (p-image no expone load),
   *  así que las dimensiones para `--media-aspect` se miden acá preloadeando.
   *  El browser cachea, no hay fetch duplicado. Videos siguen reportando por
   *  (aspectChange) de ui-product-media. */
  private readonly preloadAspects = effect(() => {
    this.galleryMedia().forEach((url, index) => {
      if (isVideoUrl(url)) return;
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          this.setSlideAspect(index, img.naturalWidth / img.naturalHeight);
        }
      };
      img.src = url;
    });
  });

  public readonly isSized = this.product.isSized && this.product.sizes.length > 0;

  public readonly isVariant =
    this.product.isVariant && this.product.variants.length > 0;

  /** Sentinel id for the synthetic "Producto original" option. */
  private static readonly BASE_ID = '__base__';

  /** Exposed for the template: the base option's label ('Producto original')
   *  is app copy and gets translated at render; real variant names are tenant
   *  data and render as-is. */
  public readonly baseOptionId = ProductDetailModal.BASE_ID;

  /** Options shown in the public selector: the base/original product ALWAYS
   *  first, followed by the real variants. The base uses the product's own
   *  price, media and sizes (its sizes may be empty). Opening a product with
   *  variants therefore lands on the original product by default — the buyer
   *  then switches to a variant if they want. */
  public readonly selectorOptions: ProductVariant[] = (() => {
    const options: ProductVariant[] = [];
    if (this.isVariant && this.product.sellBase !== false) {
      const hasPromo = !this.isDivisasPromo && this.product.pricePromotional > 0;
      // Gate por catálogo: algunos tenants muestran la opción base con el NOMBRE
      // DEL PRODUCTO en vez de "Producto original" (la base ES el producto
      // principal; solo cambia el rótulo). El template resuelve la etiqueta a
      // partir de `name`: si no es el fallback 'Producto original', la muestra
      // tal cual.
      const useProductName = baseVariantUsesProductName(
        Number(this.ecommerceStore.catalogInfo()?.id)
      );
      options.push({
        id: ProductDetailModal.BASE_ID,
        name: useProductName ? this.product.name : 'Producto original',
        price: hasPromo ? this.product.pricePromotional : this.product.price,
        originalPrice: hasPromo ? this.product.price : 0,
        photos: this.product.photos,
        // La base usa el stock a nivel de producto, para que effectiveStock lo
        // respete al seleccionarla.
        stock: this.product.stock !== null ? Number(this.product.stock) : null,
        sizes: this.product.sizes,
      });
    }
    // Hidden variants (e.g. a colour that sold out) stay on the product but
    // never reach the buyer's option selector. With "Ocultar productos
    // agotados" on, a variant whose own stock reached 0 is left out too
    // (caso Sajamax 2026-12-10: el color rojo se agotó y seguía saliendo);
    // with it off it stays listed but disabled with "Agotado".
    const hideSoldOut = this.ecommerceStore.catalogInfo()?.hideSoldOut ?? false;
    options.push(
      ...this.product.variants.filter(
        (v) => !v.isHidden && !(hideSoldOut && variantStock(v) === 0)
      )
    );
    return options;
  })();

  /** A real variant whose own stock (or its sizes) sums 0. The base option
   *  is never flagged here: it shares the product stock, and a product at 0
   *  is already shown as sold out as a whole. */
  isOptionSoldOut(variant: ProductVariant): boolean {
    return variant.id !== ProductDetailModal.BASE_ID && variantStock(variant) === 0;
  }

  /** Defaults to the base/original product so clicking a product always opens
   *  on the product itself, not a variant. */
  public readonly selectedVariant = signal<ProductVariant | null>(
    this.isVariant && (this.product.sellBase !== false || this.selectorOptions.length === 1) ? this.selectorOptions[0] ?? null : null
  );

  /** Variant id for the current selection, normalising the base sentinel to
   *  null (the base/original product is stored without a variant). */
  private selectedVariantId(): string | null {
    const id = this.selectedVariant()?.id ?? null;
    return id === ProductDetailModal.BASE_ID ? null : id;
  }

  /** Name of the REAL variant selected (null for the base/original product).
   *  Shown under the title so the buyer sees they're purchasing that option,
   *  not the whole original product at the variant's price. */
  get selectedOptionName(): string | null {
    const v = this.selectedVariant();
    if (!v || v.id === ProductDetailModal.BASE_ID) return null;
    return v.name;
  }

  selectVariant(variant: ProductVariant): void {
    if (this.isOptionSoldOut(variant)) return;
    this.selectedVariant.set(variant);
    // The available sizes change per variant, so drop the size selection.
    this.selectedSize.set(null);
    this.quantity.set(1);
    // The gallery swaps to the variant's own media — reset to the first slide.
    this.currentImageIndex.set(0);
  }

  /** Media shown in the gallery: the selected variant's own photos/videos when
   *  it has any, otherwise the product's media. */
  public readonly galleryMedia = computed(() => {
    const v = this.selectedVariant();
    return v && v.photos?.length ? v.photos : this.product.photos;
  });

  /** Sizes shown for the current selection: the selected option owns its own
   *  sizes (the base/original option carries the product's sizes). */
  public readonly availableSizes = computed(() => {
    if (this.isVariant) return this.selectedVariant()?.sizes ?? [];
    return this.isSized ? this.product.sizes : [];
  });

  public readonly shouldClampDescription = (() => {
    const desc = this.product.description ?? '';
    if (!desc) return false;
    const text = desc.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const blocks = (desc.match(/<(p|br|li|h[1-6])\b/gi) ?? []).length;
    return text.length > 150 || blocks >= 3;
  })();

  public readonly isClamped = computed(
    () => this.shouldClampDescription && !this.descriptionExpanded()
  );

  private readonly descriptionEl = viewChild<ElementRef<HTMLElement>>('descriptionEl');
  private readonly carouselEl = viewChild<ElementRef<HTMLElement>>('carousel');
  private carouselScrollTimer: ReturnType<typeof setTimeout> | null = null;
  private suppressScrollSync = false;

  // Reset the inner scroll position when the description collapses so the
  // clamped preview always shows the start of the text, not whatever the
  // user had scrolled into view.
  private readonly resetScrollOnCollapse = effect(() => {
    if (this.descriptionExpanded()) return;
    const el = this.descriptionEl()?.nativeElement;
    if (el) el.scrollTop = 0;
  });

  toggleDescription(): void {
    if (!this.shouldClampDescription) return;
    this.descriptionExpanded.update((v) => !v);
  }

  /** Expands the description from the clamped state. Bound to the wrap's
   *  click/Enter/Space when clamped only — once expanded, the inner
   *  description scrolls and a dedicated "Ver menos" button collapses it. */
  onWrapActivate(event: Event): void {
    if (!this.shouldClampDescription || this.descriptionExpanded()) return;
    if (event.type === 'keydown') event.preventDefault();
    this.descriptionExpanded.set(true);
  }

  public readonly isWholesale =
    this.product.isWholesale && this.product.wholesaleTiers.length > 0;

  /** Units left across sizes/variants (`null` = unlimited). */
  private readonly totalStock = publicStockOf(this.product);

  public readonly isOutOfStock =
    this.product.isSoldOut || (this.totalStock !== null && this.totalStock <= 0);

  public readonly availableStock =
    this.product.stock !== null ? Number(this.product.stock) : null;

  /** Stock available for the currently-selected size (or the product-level
   *  stock when the product isn't sized / no size selected yet). `null`
   *  means unlimited. */
  public readonly effectiveStock = computed(() => {
    if (this.availableSizes().length) {
      const size = this.selectedSize();
      if (!size) return null;
      const entry = this.availableSizes().find((s) => s.name === size);
      return entry?.stock ?? null;
    }
    // Variante sin tallas: usa el stock propio del variante cuando lo lleva
    // (null = ilimitado). Antes caía siempre al stock del producto (compartido).
    if (this.isVariant) {
      const v = this.selectedVariant();
      if (!v) return null;
      return v.stock ?? null;
    }
    return this.availableStock;
  });

  public readonly cartQuantity = computed(() => {
    const size = this.selectedSize();
    const vid = this.selectedVariantId();
    return this.cartStore
      .items()
      .filter(
        (i) =>
          i.productId === String(this.product.id) &&
          (this.availableSizes().length ? i.size === size : true) &&
          (this.isVariant ? i.variantId === vid : true)
      )
      .reduce((sum, i) => sum + i.quantity, 0);
  });

  /** "Quedan N" label — only when the catalog enables "Mostrar stock". Units
   *  of the current selection not yet in the cart; before a size/variant is
   *  picked, the product total. */
  public readonly stockLeft = computed(() => {
    if (!this.ecommerceStore.showStock() || this.isOutOfStock) return null;
    const stock = this.effectiveStock();
    if (stock === null) {
      const pending =
        (this.availableSizes().length && !this.selectedSize()) ||
        (this.isVariant && !this.selectedVariant());
      return pending ? this.totalStock : null;
    }
    return Math.max(0, stock - this.cartQuantity());
  });

  public readonly canAddMore = computed(() => {
    const stock = this.effectiveStock();
    if (stock === null) return true;
    return this.cartQuantity() + this.quantity() <= stock;
  });

  public readonly canSubmit = computed(() => {
    if (this.availableSizes().length && !this.selectedSize()) return false;
    if (this.isVariant && !this.selectedVariant()) return false;
    return this.canAddMore();
  });

  public readonly isSizeOutOfStock = (sizeName: string): boolean => {
    const entry = this.availableSizes().find((s) => s.name === sizeName);
    if (!entry || entry.stock === null) return false;
    return entry.stock <= 0;
  };

  selectSize(name: string): void {
    if (this.isSizeOutOfStock(name)) return;
    this.selectedSize.set(name);
    // Quantity may exceed the new size's stock — clamp back to 1 when
    // switching sizes for safety.
    this.quantity.set(1);
  }

  /** Base/variant price for the current selection, WITHOUT addons. */
  get basePrice(): number {
    if (this.isVariant) {
      return this.selectedVariant()?.price ?? this.product.price;
    }
    return !this.isDivisasPromo && this.product.pricePromotional > 0
      ? this.product.pricePromotional
      : this.product.price;
  }

  /** Precio en divisas/USDT de la selección actual (solo la opción base del
   *  producto lleva promo). `null` = no aplica. */
  get divisasPrice(): number | null {
    if (!this.isDivisasPromo || (this.isVariant && this.product.sellBase === false)) return null;
    if (this.isVariant && this.selectedVariantId() !== null) return null;
    return divisasPriceOf(this.product);
  }

  /** Header price = base/variant price. Addons never alter it; they only
   *  show in the footer total (unitTotal). */
  get displayPrice(): number {
    return this.basePrice;
  }

  /** Charged per unit = base/variant price + selected addons. */
  get unitTotal(): number {
    return this.basePrice + this.addonsTotal();
  }

  /** Struck-through "before" price for the current selection. */
  get originalDisplayPrice(): number {
    if (this.isVariant) return this.selectedVariant()?.originalPrice ?? 0;
    return this.product.price;
  }

  get hasDiscount(): boolean {
    if (this.isVariant) {
      const v = this.selectedVariant();
      return !!v && v.originalPrice > 0 && v.originalPrice > v.price;
    }
    return (
      !this.isDivisasPromo &&
      this.product.pricePromotional > 0 &&
      this.product.pricePromotional < this.product.price
    );
  }

  get currentImage(): string {
    const media = this.galleryMedia();
    if (!media.length) return 'assets/placeholder-product.png';
    return media[this.currentImageIndex()] || media[0];
  }

  get currentIsVideo(): boolean {
    return isVideoUrl(this.currentImage);
  }

  /** Feedback del botón compartir: el icono pasa a check ~2s tras copiar. */
  public readonly linkCopied = signal(false);

  /** Copia el link directo del producto (`?product={id}`, el mismo patrón
   *  que el botón compartir del listado de productos del admin). Se parte de
   *  la URL actual para preservar el slug del tenant en dev y subdominios. */
  async shareProduct(): Promise<void> {
    const url = new URL(window.location.href);
    url.searchParams.set('product', String(this.product.id));
    try {
      await navigator.clipboard?.writeText(url.toString());
      this.linkCopied.set(true);
      setTimeout(() => this.linkCopied.set(false), 1800);
    } catch {
      /* clipboard puede no estar disponible en navegadores muy viejos */
    }
  }

  /** Abre el preview fullscreen del slide visible. p-image no expone API
   *  programática, así que se dispara su botón interno (.p-image-preview-mask,
   *  el mismo que se clickea con el hover en desktop). */
  openImagePreview(): void {
    const slides = this.carouselEl()?.nativeElement.querySelectorAll(
      '.pdm__carousel-slide'
    );
    const slide = slides?.[this.currentImageIndex()];
    slide
      ?.querySelector<HTMLButtonElement>('.p-image-preview-mask')
      ?.click();
  }

  isVideoUrl(url: string): boolean {
    return isVideoUrl(url);
  }

  setImage(index: number) {
    this.currentImageIndex.set(index);
    const el = this.carouselEl()?.nativeElement;
    if (!el) return;
    // Programmatic scroll: suppress the scroll handler so the smooth
    // animation doesn't ping-pong the index back as it crosses slides.
    this.suppressScrollSync = true;
    el.scrollTo({ left: index * el.clientWidth, behavior: 'smooth' });
    if (this.carouselScrollTimer) clearTimeout(this.carouselScrollTimer);
    this.carouselScrollTimer = setTimeout(() => {
      this.suppressScrollSync = false;
    }, 400);
  }

  /** Debounced scroll handler — updates the active index after the user
   *  has stopped scrolling so we don't fight the snap animation. */
  onCarouselScroll(): void {
    if (this.suppressScrollSync) return;
    if (this.carouselScrollTimer) clearTimeout(this.carouselScrollTimer);
    this.carouselScrollTimer = setTimeout(() => {
      const el = this.carouselEl()?.nativeElement;
      if (!el || el.clientWidth === 0) return;
      const index = Math.round(el.scrollLeft / el.clientWidth);
      if (index !== this.currentImageIndex()) this.currentImageIndex.set(index);
    }, 80);
  }

  incrementQuantity() {
    // Tope con el stock de la selección (talla/variante), no solo el del
    // producto: en productos con tallas `products.stock` es NULL.
    const stock = this.effectiveStock();
    if (stock !== null) {
      const maxCanAdd = stock - this.cartQuantity();
      if (this.quantity() >= maxCanAdd) return;
    }
    this.quantity.update((q) => q + 1);
  }

  decrementQuantity() {
    this.quantity.update((q) => (q > 1 ? q - 1 : 1));
  }

  /** Cantidad escrita a mano (p. ej. 200 unidades sin pulsar "+" 200 veces).
   *  Mínimo 1 y, si hay stock, lo que queda descontando lo ya en el carrito. */
  onQuantityChange(event: Event) {
    const { input, value } = parseQuantityInput(event);
    if (value !== null) {
      let qty = Math.max(1, value);
      const stock = this.effectiveStock();
      if (stock !== null) {
        qty = Math.min(qty, Math.max(1, stock - this.cartQuantity()));
      }
      this.quantity.set(qty);
    }
    input.value = String(this.quantity());
  }

  close() {
    this.ref.close();
  }

  onAddToCart() {
    if (this.availableSizes().length && !this.selectedSize()) return;
    if (this.isVariant && !this.selectedVariant()) return;
    const sel = this.selectedVariant();
    // The base/original option carries no real variant — add at the base price.
    const variant = sel && sel.id !== ProductDetailModal.BASE_ID ? sel : null;
    const addons = this.selectedAddons();
    for (let i = 0; i < this.quantity(); i++) {
      this.cartStore.addProduct(this.product, {
        size: this.selectedSize(),
        variant,
        addons,
      });
    }
    this.cartStore.openCart();
    this.ref.close();
  }

  onAddTierToCart(tier: WholesaleTier) {
    this.cartStore.addWholesaleProduct(this.product, tier);
    this.cartStore.openCart();
    this.ref.close();
  }
}
