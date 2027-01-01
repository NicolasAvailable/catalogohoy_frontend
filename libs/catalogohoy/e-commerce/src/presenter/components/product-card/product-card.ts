import { CatalogLookState } from '../../../domain/catalog-look.state';
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { Product, publicStockOf, variantStock } from '@catalogohoy/product';
import { TranslocoPipe } from '@jsverse/transloco';
import { firstImageUrl, isVideoUrl, productThumbUrl } from '@shared/domain';
import { StripHtmlPipe } from '@shared/presenter';
import {
  DialogService,
  IconComponent,
  ProductMediaComponent,
  dialogConfig,
} from '@ui';
import { divisasPriceOf, usesDivisasPromo } from '../../../domain';
import { CartStore, EcommerceStore } from '../../../infrastructure';
import { TenantPricePipe } from '../../pipes/tenant-price.pipe';
import { ProductDetailModal } from '../product-detail-modal/product-detail-modal';
import { parseQuantityInput } from '../../utils/quantity-input';

@Component({
  selector: 'lib-product-card',
  imports: [
    DecimalPipe,
    IconComponent,
    ProductMediaComponent,
    StripHtmlPipe,
    TenantPricePipe,
    TranslocoPipe,
  ],
  templateUrl: './product-card.html',
  styleUrl: './product-card.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductCard {
  public readonly product = input.required<Product>();
  public readonly viewMode = input<'grid' | 'list'>('grid');
  private readonly cartStore = inject(CartStore);
  /** Texto del botón de agregar definido en el diseño del catálogo. */
  public readonly lookState = inject(CatalogLookState);
  public readonly ecommerceStore = inject(EcommerceStore);
  private readonly dialogService = inject(DialogService);

  public readonly cs = computed(() => this.ecommerceStore.currencySymbol());
  public readonly showReferencePrice = this.ecommerceStore.showReferencePrice;
  public readonly showLocalCurrencyPrice = this.ecommerceStore.showLocalCurrencyPrice;

  // Cover for the grid card. Prefer an image so the grid stays cheap to
  // render (no <video> elements opening media decoders per card). Only
  // when EVERY media is a video does this fall back to the first video
  // URL — the browser will show its first frame via the <video> tag's
  // poster behavior.
  public readonly coverUrl = computed(() => {
    const list = this.product().photos ?? [];
    return firstImageUrl(list) ?? list[0] ?? '';
  });

  /** La tarjeta pide la miniatura; la foto completa solo se descarga al abrir
   *  el producto (o como respaldo si la miniatura no existe todavía). */
  public readonly thumbUrl = computed(() => productThumbUrl(this.coverUrl()) ?? this.coverUrl());

  public readonly hasVideo = computed(() =>
    (this.product().photos ?? []).some((url) => isVideoUrl(url))
  );

  /** Units left across sizes/variants (`null` = unlimited). */
  private readonly totalStock = computed(() => publicStockOf(this.product()));

  public readonly isOutOfStock = computed(() => {
    const p = this.product();
    const total = this.totalStock();
    return p.isSoldOut || (total !== null && total <= 0);
  });

  /** "Quedan N" label — only when the catalog enables "Mostrar stock". */
  public readonly stockLeft = computed(() =>
    this.ecommerceStore.showStock() && !this.isOutOfStock()
      ? this.totalStock()
      : null
  );

  public readonly isWholesale = computed(() => this.product().isWholesale);

  /** Products with sizes need a size picked before adding, so the card's
   *  "Agregar" button delegates to the modal where the buyer can choose. */
  public readonly isSized = computed(
    () => this.product().isSized && this.product().sizes.length > 0
  );

  /** Size labels that are still in stock (null stock = unlimited). Shown as
   *  chips on the card so buyers see availability without opening the modal. */
  public readonly availableSizes = computed(() => {
    // De-dup names: with variants the same size label can repeat across
    // variants, but the card only needs to list each label once.
    const product = this.product();
    const sizes = product.isVariant && product.sellBase === false && product.variants.length
      ? product.variants.filter(v => !v.isHidden).flatMap(v => v.sizes ?? [])
      : product.sizes;
    const names = sizes.filter((s) => s.stock === null || s.stock > 0)
      .map((s) => s.name);
    return [...new Set(names)];
  });

  private static readonly MAX_VISIBLE_SIZES = 4;

  public readonly visibleSizes = computed(() =>
    this.availableSizes().slice(0, ProductCard.MAX_VISIBLE_SIZES)
  );

  public readonly extraSizesCount = computed(() =>
    Math.max(0, this.availableSizes().length - ProductCard.MAX_VISIBLE_SIZES)
  );

  public readonly minWholesalePrice = computed(() => {
    const tiers = this.product().wholesaleTiers;
    if (!tiers.length) return this.product().price;
    return Math.min(...tiers.map((t) => t.price));
  });

  /** Products with variants need the buyer to pick one in the modal (each
   *  variant has its own price), so the card delegates to "Ver más". */
  public readonly isVariant = computed(
    () => this.product().isVariant && this.product().variants.length > 0
  );

  /** Price shown on the card for variant products: only the base/original
   *  price (the modal's default selection) — variant prices are seen inside
   *  the modal when picking an option. The base price is optional for
   *  variant products (variants carry the price then), so it falls back to
   *  the variants' min-max range when empty. */
  public readonly variantPriceRange = computed(() => {
    const p = this.product();
    const basePrice = p.pricePromotional > 0 ? p.pricePromotional : p.price;
    if (p.sellBase !== false && basePrice > 0) {
      return { min: basePrice, max: basePrice };
    }
    const prices = p.variants.filter(v => !v.isHidden && (p.sellBase !== false || (variantStock(v) ?? Infinity) > 0)).map((v) => v.price);
    if (!prices.length) {
      return { min: p.price, max: p.price };
    }
    return { min: Math.min(...prices), max: Math.max(...prices) };
  });

  /** Promo en divisas (catálogos de `divisas-promo.ts`): precio para quien
   *  paga en divisas/USDT. `null` = el catálogo no la usa o no hay promo. */
  public readonly divisasPrice = computed(() =>
    usesDivisasPromo(Number(this.ecommerceStore.catalogInfo()?.id))
      ? divisasPriceOf(this.product())
      : null
  );

  public readonly availableStock = computed(() => {
    const p = this.product();
    return p.stock !== null ? Number(p.stock) : null;
  });

  public readonly cartQuantity = computed(() => {
    const items = this.cartStore
      .items()
      .filter((i) => i.productId === String(this.product().id));
    return items.reduce((sum, i) => sum + i.quantity, 0);
  });

  private readonly cartItemId = computed(() => {
    const item = this.cartStore
      .items()
      .find((i) => i.productId === String(this.product().id));
    return item?.id ?? null;
  });

  /** El campo de cantidad solo es editable cuando el producto ocupa una sola
   *  línea del carrito (con varias tallas/variantes no sabríamos cuál cambiar). */
  public readonly cartLineCount = computed(
    () =>
      this.cartStore
        .items()
        .filter((i) => i.productId === String(this.product().id)).length
  );

  public readonly canIncrement = computed(() => {
    const stock = this.availableStock();
    if (stock === null) return true;
    return this.cartQuantity() < stock;
  });

  openModal(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    this.dialogService.open(
      ProductDetailModal,
      dialogConfig({
        data: { product: this.product() },
        showHeader: false,
        style: { width: '56rem', maxWidth: '95vw' },
        contentStyle: { padding: '0', overflow: 'hidden' },
      })
    );
  }

  onAddToCart(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    this.cartStore.addProduct(this.product());
  }

  onIncrement(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    const id = this.cartItemId();
    if (id) this.cartStore.incrementItem(id);
  }

  onDecrement(event: Event) {
    event.preventDefault();
    event.stopPropagation();
    const id = this.cartItemId();
    if (id) this.cartStore.decrementItem(id);
  }

  onQuantityChange(event: Event) {
    const { input, value } = parseQuantityInput(event);
    const id = this.cartItemId();
    if (id && value !== null) this.cartStore.updateQuantity(id, value);
    input.value = String(this.cartQuantity());
  }

  get hasDiscount(): boolean {
    const p = this.product();
    return p.pricePromotional > 0 && p.pricePromotional < p.price;
  }
}
