import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  HostListener,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MetaPixelService } from '@catalogohoy/core';
import {
  bestOrderValueDiscount,
  couponDiscountOf,
  freeShippingDiscount,
  nextDiscountHint,
  normalizeCouponCode,
} from '@catalogohoy/product';
import {
  flagEmoji,
  paymentMethodFields,
  ShippingMethod,
  SUPPORTED_COUNTRIES,
} from '@catalogohoy/ecommerce-config';
import {
  DatepickerComponent,
  IconComponent,
  InputTextComponent,
  QrCodeComponent,
  TextareaComponent,
} from '@ui';
import {
  CartItem,
  CouponCheck,
  isDivisasPaymentMethod,
  isNitFeatureEnabled,
  PublicCoupon,
  PublicOrderAdjustment,
  splitBuyerPhone,
  usesDivisasPromo,
} from '../../../domain';
import { BuyerAccountStore, CartStore, EcommerceStore } from '../../../infrastructure';
import { parseQuantityInput } from '../../utils/quantity-input';
import { TenantPricePipe } from '../../pipes/tenant-price.pipe';
import { CartChangesNotice } from '../../components/cart-changes-notice/cart-changes-notice';

function isPagoMovil(name: string): boolean {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .includes('pago movil');
}

type CheckoutPhase = 'form' | 'confirm' | 'sent';

@Component({
  selector: 'lib-checkout',
  imports: [
    CartChangesNotice,
    DecimalPipe,
    FormsModule,
    DatepickerComponent,
    IconComponent,
    InputTextComponent,
    TextareaComponent,
    QrCodeComponent,
    TenantPricePipe,
    TranslocoPipe,
  ],
  templateUrl: './checkout.html',
  styleUrl: './checkout.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class Checkout {
  public readonly cartStore = inject(CartStore);
  public readonly ecommerceStore = inject(EcommerceStore);
  public readonly cs = this.ecommerceStore.currencySymbol;
  /** Whether to render the reference-currency price ($). Off for solo-Bs
   *  catalogs (Venezuela) that only want bolívares — same flag the catalog
   *  cards and product detail already honor. */
  public readonly showReferencePrice = this.ecommerceStore.showReferencePrice;
  private readonly metaPixel = inject(MetaPixelService);
  private readonly router = inject(Router);
  /** Sesión del comprador (CAT-239): autocompleta el formulario y liga el pedido. */
  public readonly buyer = inject(BuyerAccountStore);
  public readonly accountsEnabled = computed(
    () => this.info()?.customerAccounts === true && !this.isPreview
  );
  private buyerPrefilled = false;
  private readonly transloco = inject(TranslocoService);

  /** Rendered inside the catalog-editor preview iframe (?preview=true). In that
   *  mode there's no real cart, so the empty-cart guard must not bounce out —
   *  the merchant is just looking at how checkout will appear. */
  private readonly isPreview =
    new URLSearchParams(window.location.search).get('preview') === 'true';

  // --- Customer form ---
  public readonly name = signal('');
  public readonly phone = signal('');
  public readonly email = signal('');
  /** NIT del cliente (identificación tributaria, Guatemala). Solo se pide en
   *  los catálogos con la feature activa (ver `nitEnabled`). */
  public readonly nit = signal('');
  public readonly comments = signal('');
  public readonly countryCode = signal('+58');
  public readonly countryIso = signal('VE');
  public readonly countryDropdownOpen = signal(false);
  public readonly selectedPaymentMethod = signal<string>('');

  // --- Shipping ---
  public readonly selectedShippingId = signal<string | null>(null);
  public readonly customerAddress = signal('');

  // --- Delivery date ---
  /** Customer-chosen delivery date. Null until picked. Held as a `Date` for the
   *  PrimeNG datepicker; serialised to `YYYY-MM-DD` (local) only on submit. */
  public readonly deliveryDate = signal<Date | null>(null);

  // --- Post-order flow ---
  public readonly phase = signal<CheckoutPhase>('form');
  public readonly isSubmitting = signal(false);
  public readonly pendingWhatsappUrl = signal<string | null>(null);
  public readonly pendingMessage = signal<string>('');
  public readonly lastOrderId = signal<number | null>(null);

  public readonly info = this.ecommerceStore.effectiveCatalogInfo;

  /** Customer-field config (visible/required) for name/phone/email. */
  public readonly customerFields = computed(
    () =>
      this.info()?.customerFields ?? {
        name: { visible: true, required: true },
        phone: { visible: true, required: true },
        email: { visible: false, required: false },
      }
  );

  /** True cuando este catálogo pide el NIT (obligatorio) en el checkout.
   *  Gateado por allowlist de tenant (hoy solo Droguería El Paisano). */
  public readonly nitEnabled = computed(() =>
    isNitFeatureEnabled(Number(this.info()?.id))
  );

  /** Campo de identificación del cliente en el checkout (se guarda en
   *  `orders.nit`): NIT obligatorio en los catálogos con esa feature
   *  (Guatemala), o Cédula/RIF en Venezuela cuando la tienda lo activó en
   *  Editar catálogo → Datos del cliente. `null` = no se pide. */
  public readonly docField = computed<{ label: string; required: boolean } | null>(() => {
    if (this.nitEnabled()) return { label: 'NIT', required: true };
    const doc = this.customerFields().document;
    if (this.ecommerceStore.isVenezuela() && doc?.visible)
      return { label: 'Cédula / RIF', required: !!doc.required };
    return null;
  });

  /** Dirección del cliente. La piden dos fuentes:
   *  - el método de envío elegido (`requestCustomerAddress`): obligatoria y se
   *    muestra dentro de la sección Envío, como siempre;
   *  - "Datos del cliente → Dirección" en Editar catálogo: se muestra con los
   *    datos del cliente, obligatoria solo si la tienda lo marcó.
   *  Si el envío ya la pide, no se duplica el campo. `null` = no se pide. */
  public readonly addressField = computed<{
    inShipping: boolean;
    required: boolean;
  } | null>(() => {
    if (this.selectedShipping()?.requestCustomerAddress)
      return { inShipping: true, required: true };
    const a = this.customerFields().address;
    if (a?.visible) return { inShipping: false, required: !!a.required };
    return null;
  });

  readonly addressTouched = signal(false);
  readonly addressError = computed(() => {
    const a = this.addressField();
    return a?.required && this.addressTouched() && !this.customerAddress().trim()
      ? 'La dirección es obligatoria'
      : null;
  });

  /** Active shipping options, ordered, only when the section is enabled. */
  public readonly shippingMethods = computed<ShippingMethod[]>(() => {
    const i = this.info();
    if (!i?.showShippingSection) return [];
    return [...(i.shippingMethods ?? [])]
      .filter((m) => m.isActive)
      .sort((a, b) => a.position - b.position);
  });

  public readonly hasShipping = computed(() => this.shippingMethods().length > 0);

  // --- Delivery date ---
  /** Whether the merchant enabled the delivery-date picker for this catalog. */
  public readonly deliveryDateEnabled = computed(
    () => this.info()?.deliveryDateEnabled ?? false
  );

  /** Weekdays with no delivery (JS: 0 = Sunday … 6 = Saturday). */
  public readonly deliveryBlockedWeekdays = computed<number[]>(
    () => this.info()?.deliveryBlockedWeekdays ?? []
  );

  /** Local midnight today — used as the datepicker `minDate` so past dates
   *  can't be picked. */
  public readonly todayDate = computed(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  });

  private toIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /** True when the chosen date falls on a blocked weekday. The datepicker
   *  already disables those days (`disabledDays`); this is a submit-time guard
   *  in case a stale value slips through. */
  public readonly deliveryDateIsBlocked = computed(() => {
    const date = this.deliveryDate();
    if (!date) return false;
    return this.deliveryBlockedWeekdays().includes(date.getDay());
  });

  public readonly selectedShipping = computed<ShippingMethod | null>(
    () =>
      this.shippingMethods().find((m) => m.id === this.selectedShippingId()) ??
      null
  );

  /** Costo del envío elegido, sin descuentos. */
  private readonly baseShippingFee = computed(() => {
    const s = this.selectedShipping();
    // "A consultar": no suma nada al total (el vendedor cotiza el envío luego).
    return s && !s.priceOnRequest ? s.fee ?? 0 : 0;
  });

  /** Envío que se cobra: 0 si aplica un descuento de entrega gratuita. */
  public readonly shippingFee = computed(() =>
    this.freeShipping() ? 0 : this.baseShippingFee()
  );

  public readonly subtotal = computed(() => this.cartStore.totalPrice());

  // --- Descuentos automáticos (Productos → Descuentos) ---
  /** Subtotal y cantidad de artículos comprables (para compras mínimas). */
  private readonly cartTotals = computed(() => ({
    subtotal: this.subtotal(),
    items: this.cartStore
      .availableItems()
      .reduce((n, i) => n + (Number(i.quantity) || 0), 0),
  }));
  private readonly autoDiscounts = computed(() => this.ecommerceStore.autoDiscounts());

  /** Entrega gratuita: el descuento que cumple el carrito (si hay). */
  public readonly freeShipping = computed(() =>
    freeShippingDiscount(this.autoDiscounts(), this.cartTotals())
  );
  /** Lo que se ahorra el cliente en el envío (para mostrarlo tachado). */
  public readonly freeShippingSavings = computed(() =>
    this.freeShipping() ? this.baseShippingFee() : 0
  );

  /** Descuento por valor del pedido: el que más descuenta entre los que
   *  cumple el carrito. No se suma a un cupón: si hay cupón, gana el cupón. */
  public readonly orderValueDiscount = computed(() => {
    if (this.appliedCoupon() && this.couponDiscount() > 0) return null;
    return bestOrderValueDiscount(this.autoDiscounts(), this.cartTotals());
  });

  private readonly orderValueAdjustment = computed<PublicOrderAdjustment | null>(() => {
    const d = this.orderValueDiscount();
    if (!d) return null;
    const amount = Math.round(d.amount * 100) / 100;
    return {
      label: d.discount.name || 'Descuento',
      amount: -amount,
      magnitude: amount,
      kind: 'discount',
      visible: true,
    };
  });

  /** "Te faltan $5 para …": el descuento más cercano que todavía no cumple. */
  public readonly discountHint = computed(() =>
    nextDiscountHint(this.autoDiscounts(), this.cartTotals())
  );

  // --- Contado y crédito (condición de pago elegida por el cliente) ---
  /** Config del catálogo: aplicar los ajustes (__adjust*) del método elegido. */
  public readonly applyAdjustments = computed(
    () => this.info()?.applyAdjustmentsInCheckout ?? false
  );
  /** Config del catálogo: ofrecer "Pago a crédito" en el checkout. */
  public readonly creditEnabled = computed(
    () => this.info()?.creditEnabled ?? false
  );
  /** Compras previas necesarias para desbloquear el crédito (0 = ninguna). */
  public readonly creditMinPurchases = computed(
    () => this.info()?.creditMinPurchases ?? 0
  );
  /** Nota del comerciante bajo la opción de crédito ('' = texto default). */
  public readonly creditNote = computed(
    () => this.info()?.creditNote?.trim() || null
  );
  /** Condición elegida. Solo relevante cuando creditEnabled. */
  public readonly paymentCondition = signal<'cash' | 'credit'>('cash');
  public readonly isCredit = computed(
    () => this.creditEnabled() && this.paymentCondition() === 'credit'
  );

  /** Gate "crédito después de N compras": conteo de compras previas por
   *  teléfono (RPC). null = aún no verificado. */
  public readonly purchaseCount = signal<number | null>(null);
  /** RPC caído → fallback permisivo (el comerciante confirma la orden igual). */
  public readonly purchaseCheckFailed = signal(false);
  public readonly isCheckingCredit = signal(false);

  /** Crédito desbloqueado para este cliente. Sin mínimo = siempre; con mínimo,
   *  exige conteo verificado >= N (o RPC caído → permisivo). En la preview del
   *  editor no hay cliente real → se muestra desbloqueado. */
  public readonly creditUnlocked = computed(() => {
    if (this.isPreview) return true;
    const min = this.creditMinPurchases();
    if (min <= 0) return true;
    if (this.purchaseCheckFailed()) return true;
    const count = this.purchaseCount();
    return count !== null && count >= min;
  });

  /** Ajuste del método de pago elegido, aplicado al pedido. Solo cuando el
   *  catálogo activó "aplicar ajustes en el checkout" y el pago NO es a
   *  crédito. Mismas reglas y snapshot que el editor de órdenes del admin
   *  (% sobre el subtotal de productos, descuento capeado para no dejar el
   *  total negativo). */
  private readonly methodAdjustment = computed<PublicOrderAdjustment | null>(() => {
    if (!this.applyAdjustments() || this.isCredit()) return null;
    const name = this.selectedPaymentMethod();
    if (!name) return null;
    const method = this.availablePaymentMethods().find((m) => m.name === name);
    const d = method?.details ?? {};
    const type = d['__adjustType'];
    if (!type || type === 'none') return null;
    const value = Number(String(d['__adjustValue'] ?? '').replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) return null;
    // El panel guarda 'fixed' para monto fijo (antes se comparaba con 'amount' y
    // un descuento fijo se cobraba como porcentaje).
    const mode = (d['__adjustMode'] || 'percent') === 'percent' ? 'percent' : 'amount';
    const base = this.subtotal();
    let magnitude =
      mode === 'percent'
        ? Math.round(base * Math.min(value, 100)) / 100
        : value;
    const kind: 'discount' | 'surcharge' =
      type === 'discount' ? 'discount' : 'surcharge';
    if (kind === 'discount') {
      magnitude = Math.min(magnitude, base + this.shippingFee());
    }
    magnitude = Math.round(magnitude * 100) / 100;
    if (magnitude <= 0) return null;
    const suffix = mode === 'percent' ? ` (${value}%)` : '';
    return {
      label: `${kind === 'discount' ? 'Descuento' : 'Cargo adicional'} · ${name}${suffix}`,
      amount: kind === 'discount' ? -magnitude : magnitude,
      magnitude,
      kind,
      visible: d['__adjustVisible'] !== '0',
    };
  });

  /** Promo en divisas (catálogos de `divisas-promo.ts`): el carrito cobra el
   *  precio normal; si el método elegido es en divisas (efectivo/USDT), la
   *  diferencia con el precio promocional entra como descuento. */
  public readonly isDivisasPromo = computed(() =>
    usesDivisasPromo(Number(this.ecommerceStore.catalogInfo()?.id))
  );
  public readonly divisasSavings = computed(() =>
    this.isDivisasPromo() ? this.cartStore.divisasSavings() : 0
  );
  public readonly divisasMethodNames = computed(() =>
    this.availablePaymentMethods()
      .map((m) => m.name)
      .filter((n) => isDivisasPaymentMethod(n))
  );
  private readonly divisasAdjustment = computed<PublicOrderAdjustment | null>(() => {
    const savings = this.divisasSavings();
    const name = this.selectedPaymentMethod();
    if (savings <= 0 || this.isCredit() || !isDivisasPaymentMethod(name)) return null;
    return {
      label: `Precio en divisas · ${name}`,
      amount: -savings,
      magnitude: savings,
      kind: 'discount',
      visible: true,
    };
  });

  // --- Cupón de descuento (Productos → Descuentos → Cupones) ---
  /** La tienda tiene cupones activos: solo entonces se muestra el campo. */
  public readonly couponsAvailable = signal(false);
  public readonly couponInput = signal('');
  public readonly appliedCoupon = signal<PublicCoupon | null>(null);
  public readonly couponError = signal<string | null>(null);
  public readonly isCheckingCoupon = signal(false);

  /** Monto que descuenta el cupón sobre el subtotal de productos. 0 si el
   *  carrito bajó del mínimo de compra después de aplicarlo. */
  public readonly couponDiscount = computed(() => {
    const c = this.appliedCoupon();
    if (!c) return 0;
    const base = this.subtotal();
    if (base < c.minOrder) return 0;
    // Cotizado por el servidor (productos / categorías / tope): ese monto.
    if (c.discount !== undefined) return Math.min(c.discount, base);
    return couponDiscountOf(c.valueType, c.value, base);
  });

  /** Ítems con los que se cotiza el cupón (y firma para re-cotizar). */
  private readonly couponItems = computed(() =>
    this.cartStore.availableItems().map((i) => ({
      productId: i.productId ?? null,
      quantity: Number(i.quantity) || 0,
      total: Number(i.total) || 0,
    }))
  );
  private quotedSignature = '';
  private requoteTimer?: ReturnType<typeof setTimeout>;

  private customerPhoneDigits(): string | null {
    const digits = `${this.countryCode()}${this.phone()}`.replace(/\D/g, '');
    return digits.length >= 7 ? digits : null;
  }

  /** El carrito ya no llega al mínimo del cupón aplicado. */
  public readonly couponBelowMin = computed(() => {
    const c = this.appliedCoupon();
    return !!c && c.minOrder > 0 && this.subtotal() < c.minOrder;
  });

  private readonly couponAdjustment = computed<PublicOrderAdjustment | null>(() => {
    const c = this.appliedCoupon();
    const d = this.couponDiscount();
    if (!c || d <= 0) return null;
    return {
      label: `Cupón ${c.code}`,
      amount: -d,
      magnitude: d,
      kind: 'discount',
      visible: true,
    };
  });

  async applyCoupon() {
    const code = normalizeCouponCode(this.couponInput());
    if (!code || this.isCheckingCoupon()) return;
    this.isCheckingCoupon.set(true);
    this.couponError.set(null);
    const items = this.couponItems();
    const res = await this.ecommerceStore.validateCoupon(
      code,
      this.subtotal(),
      items,
      this.customerPhoneDigits()
    );
    this.isCheckingCoupon.set(false);
    if (res.ok) {
      this.quotedSignature = JSON.stringify(items);
      this.appliedCoupon.set(res.coupon);
      this.couponInput.set('');
      return;
    }
    this.appliedCoupon.set(null);
    this.couponError.set(this.couponErrorText(res));
  }

  /** El carrito cambió con un cupón cotizado: se vuelve a cotizar. Si ya no
   *  aplica, se quita y se avisa (y el campo queda con el código). */
  private async requoteCoupon() {
    const c = this.appliedCoupon();
    if (!c || c.discount === undefined || this.isCheckingCoupon()) return;
    const items = this.couponItems();
    const signature = JSON.stringify(items);
    if (signature === this.quotedSignature) return;
    this.isCheckingCoupon.set(true);
    const res = await this.ecommerceStore.validateCoupon(
      c.code,
      this.subtotal(),
      items,
      this.customerPhoneDigits()
    );
    this.isCheckingCoupon.set(false);
    this.quotedSignature = signature;
    if (res.ok) {
      this.appliedCoupon.set(res.coupon);
      return;
    }
    if (res.reason === 'error') return;
    this.appliedCoupon.set(null);
    this.couponInput.set(c.code);
    this.couponError.set(this.couponErrorText(res));
  }

  removeCoupon() {
    this.appliedCoupon.set(null);
    this.couponError.set(null);
  }

  private couponErrorText(res: Extract<CouponCheck, { ok: false }>): string {
    const t = (k: string, p?: Record<string, unknown>) => this.transloco.translate(k, p);
    switch (res.reason) {
      case 'expired':
        return t('Este cupón ya venció.');
      case 'not_started':
        return t('Este cupón todavía no está activo.');
      case 'usage_limit':
        return t('Este cupón ya alcanzó su límite de usos.');
      case 'min_order':
        return t('Este cupón requiere una compra mínima de {amount}.', {
          amount: this.priceForMessage(res.minOrder ?? 0),
        });
      case 'min_items':
        return t('Este cupón requiere al menos {n} artículos en el pedido.', {
          n: res.minItems ?? 0,
        });
      case 'not_applicable':
        return t('Este cupón no aplica a los productos de tu carrito.');
      case 'customer_limit':
        return t('Ya usaste este cupón el máximo de veces permitido.');
      case 'error':
        return t('No pudimos validar el cupón. Intenta de nuevo.');
      default:
        return t('Cupón no válido.');
    }
  }

  /** Ajuste final del pedido: el del método de pago, el de la promo en
   *  divisas y el del cupón (si aplican varios se suman en un solo snapshot,
   *  así la factura/PDF/admin lo itemizan sin lógica nueva). */
  public readonly paymentAdjustment = computed<PublicOrderAdjustment | null>(() => {
    const parts = [
      this.divisasAdjustment(),
      this.couponAdjustment(),
      this.orderValueAdjustment(),
      this.methodAdjustment(),
    ].filter((a): a is PublicOrderAdjustment => !!a);
    if (parts.length === 0) return null;
    if (parts.length === 1) return parts[0];
    const amount = Math.round(parts.reduce((s, a) => s + a.amount, 0) * 100) / 100;
    if (amount === 0) return null;
    return {
      label: parts.map((a) => a.label).join(' + '),
      amount,
      magnitude: Math.abs(amount),
      kind: amount < 0 ? 'discount' : 'surcharge',
      visible: true,
    };
  });

  public readonly total = computed(() =>
    Math.max(
      0,
      this.subtotal() +
        this.shippingFee() +
        (this.paymentAdjustment()?.amount ?? 0)
    )
  );

  /** CAT-84: desglose del impuesto incluido en el total, estilo factura
   *  fiscal — base imponible → IVA → total (el total NO cambia). */
  public readonly taxInfo = computed(() => {
    const rate = Number(this.info()?.taxRate ?? 0);
    const total = this.total();
    if (!rate || rate <= 0 || total <= 0) return null;
    const base = total / (1 + rate / 100);
    return {
      label: this.info()?.taxLabel?.trim() || 'IVA',
      rate,
      base,
      usd: total - base,
    };
  });

  /** Bolívares mirror of any price row — Venezuela only, honoring the
   *  merchant's "show local currency" toggle, and only with a rate. Same
   *  condition used by the catalog cards, so every surface stays in sync. */
  public readonly showBs = computed(
    () =>
      this.ecommerceStore.isVenezuela() &&
      this.ecommerceStore.showLocalCurrencyPrice() &&
      this.ecommerceStore.exchangeRate() > 0
  );
  public readonly totalBs = computed(
    () => this.total() * this.ecommerceStore.exchangeRate()
  );

  public readonly availablePaymentMethods = computed(() => {
    const i = this.info();
    if (!i?.showPaymentMethodsSection || !i.paymentMethods?.length) return [];
    if (this.ecommerceStore.isVenezuela()) return i.paymentMethods;
    return i.paymentMethods.filter((m) => !isPagoMovil(m.name));
  });

  /** Datos (banco, cuenta, etc.) del método de pago elegido, listos para
   *  mostrar en el checkout. Solo campos con valor. */
  public readonly selectedPaymentInfo = computed(() => {
    const name = this.selectedPaymentMethod();
    if (!name) return [];
    const method = this.availablePaymentMethods().find((m) => m.name === name);
    const details = method?.details ?? {};
    return paymentMethodFields(name, this.ecommerceStore.isVenezuela())
      .map((f) => ({ label: f.label, value: (details[f.key] ?? '').trim() }))
      .filter((f) => f.value.length > 0);
  });

  /** Chip corto del ajuste de un método ("-5%", "+$2") en su fila — solo
   *  cuando el catálogo aplica los ajustes en el checkout. */
  public methodAdjustChip(pm: {
    details?: Record<string, string> | null;
  }): { label: string; kind: 'discount' | 'surcharge' } | null {
    if (!this.applyAdjustments()) return null;
    const d = pm.details ?? {};
    const type = d['__adjustType'];
    const value = Number(String(d['__adjustValue'] ?? '').replace(',', '.'));
    if (!type || type === 'none' || !Number.isFinite(value) || value <= 0)
      return null;
    const amount =
      (d['__adjustMode'] || 'percent') === 'percent'
        ? `${value}%`
        : `${this.cs()}${value}`;
    return type === 'discount'
      ? { label: `-${amount}`, kind: 'discount' }
      : { label: `+${amount}`, kind: 'surcharge' };
  }

  /** True si el método tiene datos cargados (muestra el chevron en su fila). */
  public hasPaymentInfo(pm: { name: string; details?: Record<string, string> | null }): boolean {
    const details = pm.details ?? {};
    return paymentMethodFields(pm.name, this.ecommerceStore.isVenezuela()).some(
      (f) => (details[f.key] ?? '').trim().length > 0
    );
  }

  /** Feedback transitorio del botón "Copiar datos". */
  public readonly paymentInfoCopied = signal(false);

  public copyPaymentInfo(): void {
    const info = this.selectedPaymentInfo();
    if (!info.length) return;
    const text = info.map((f) => `${f.label}: ${f.value}`).join('\n');
    navigator.clipboard?.writeText(text).then(() => {
      this.paymentInfoCopied.set(true);
      setTimeout(() => this.paymentInfoCopied.set(false), 1800);
    });
  }

  /** WhatsApp seller button to send the order to (first configured one). */
  public readonly whatsappButton = computed(
    () => this.info()?.whatsappButtons?.find((b) => b.number?.trim()) ?? null
  );

  /** All configured seller WhatsApp buttons that have a number. The customer
   *  chooses which seller to send the order to (the catalog allows up to 3). */
  public readonly whatsappButtons = computed(() =>
    (this.info()?.whatsappButtons ?? []).filter((b) => b.number?.trim())
  );

  private userPickedCountry = false;

  constructor() {
    // Cuenta del comprador (CAT-239): llenar los datos guardados una sola vez,
    // sin pisar lo que ya haya escrito.
    effect(() => {
      const p = this.buyer.profile();
      if (!p || this.buyerPrefilled || !this.accountsEnabled()) return;
      this.buyerPrefilled = true;
      untracked(() => {
        if (!this.name().trim() && p.name) this.name.set(p.name);
        if (!this.email().trim() && p.email) this.email.set(p.email);
        if (!this.nit().trim() && p.document) this.nit.set(p.document);
        if (!this.customerAddress().trim() && p.address) this.customerAddress.set(p.address);
        if (!this.phone().trim() && p.phone) {
          const split = splitBuyerPhone(p.phone, this.countryCodes.map((c) => c.code));
          this.phone.set(split.number);
          if (split.code) {
            const match =
              this.countryCodes.find((c) => c.code === split.code && c.iso === this.info()?.countryCode) ??
              this.countryCodes.find((c) => c.code === split.code);
            if (match) {
              this.userPickedCountry = true;
              this.countryIso.set(match.iso);
              this.countryCode.set(match.code);
            }
          }
        }
      });
    });

    // Default phone country from the catalog's country (ISO-2).
    effect(() => {
      if (this.userPickedCountry) return;
      const iso = this.info()?.countryCode;
      if (!iso) return;
      const match = this.countryCodes.find((c) => c.iso === iso);
      if (!match) return;
      this.countryIso.set(match.iso);
      this.countryCode.set(match.code);
    });

    // Preselect the default shipping method (or the first) once they load.
    effect(() => {
      const methods = this.shippingMethods();
      if (!methods.length) return;
      if (this.selectedShippingId() && methods.some((m) => m.id === this.selectedShippingId())) {
        return;
      }
      const def = methods.find((m) => m.isDefault) ?? methods[0];
      this.selectedShippingId.set(def.id);
    });

    // Guard: an empty cart has nothing to check out. Bounce back to the store
    // (covers landing on /checkout directly and removing the last item). Only
    // while filling the form — after submit the cart is intentionally cleared
    // and we stay on the confirm/sent screens.
    effect(() => {
      if (this.isPreview) return;
      if (this.phase() === 'form' && !this.cartStore.hasAvailable()) {
        // Si no queda nada comprable porque se agotó/eliminó al revalidar, se
        // abre el carrito en la tienda: ahí el cliente ve los productos no
        // disponibles y puede eliminarlos o ver otros.
        if (!untracked(() => this.cartStore.isEmpty())) {
          untracked(() => this.cartStore.openCart());
        }
        this.router.navigate(['/'], { queryParamsHandling: 'preserve' });
      }
    });

    // El carrito puede tener días guardado: al entrar al checkout se revalida
    // contra los productos actuales (precio, stock, eliminados).
    if (!this.isPreview) void this.cartStore.revalidate();

    // Campo "¿Tienes un cupón?": solo si la tienda tiene cupones activos.
    effect(() => {
      const id = this.info()?.id;
      if (!id || this.isPreview) return;
      void untracked(() => this.ecommerceStore.hasCoupons()).then((v) =>
        this.couponsAvailable.set(v)
      );
    });

    // Cupón cotizado + el carrito cambia → re-cotizar (con debounce).
    effect(() => {
      const items = this.couponItems();
      const c = this.appliedCoupon();
      clearTimeout(this.requoteTimer);
      if (!c || c.discount === undefined || !items.length) return;
      this.requoteTimer = setTimeout(() => void this.requoteCoupon(), 400);
    });

    // Gate de crédito: al escribir el teléfono se consulta (con debounce) el
    // conteo de compras previas de ese número en esta tienda. En preview no
    // se consulta (no hay cliente real).
    effect(() => {
      const min = this.creditMinPurchases();
      const enabled = this.creditEnabled();
      const digits = `${this.countryCode()}${this.phone()}`.replace(/\D/g, '');
      clearTimeout(this.creditCheckTimer);
      if (!enabled || min <= 0 || this.isPreview) return;
      // El RPC matchea por los últimos 7 dígitos; menos que eso no identifica.
      if (digits.length < 7) {
        this.purchaseCount.set(null);
        this.purchaseCheckFailed.set(false);
        return;
      }
      const phoneFull = `${this.countryCode()} ${this.phone()}`.trim();
      this.creditCheckTimer = setTimeout(async () => {
        this.isCheckingCredit.set(true);
        const count = await this.ecommerceStore.getCustomerPurchaseCount(phoneFull);
        this.isCheckingCredit.set(false);
        if (count === null) {
          // RPC caído → permisivo: no bloqueamos la venta (el comerciante
          // confirma la orden de todas formas).
          this.purchaseCheckFailed.set(true);
          this.purchaseCount.set(null);
        } else {
          this.purchaseCheckFailed.set(false);
          this.purchaseCount.set(count);
        }
      }, 450);
    });

    // Si el crédito se bloquea (cambió el teléfono a uno sin compras), la
    // condición vuelve a contado para no dejar seleccionada una opción inválida.
    effect(() => {
      if (this.paymentCondition() === 'credit' && !this.creditUnlocked()) {
        this.paymentCondition.set('cash');
      }
    });
  }

  private creditCheckTimer: ReturnType<typeof setTimeout> | undefined;

  selectPaymentCondition(condition: 'cash' | 'credit') {
    if (condition === 'credit' && !this.creditUnlocked()) return;
    this.paymentCondition.set(condition);
  }

  // --- Cart line-item controls ---
  onIncrement(item: CartItem) {
    this.cartStore.incrementItem(item.id);
  }
  onDecrement(item: CartItem) {
    this.cartStore.decrementItem(item.id);
  }
  onQuantityChange(item: CartItem, event: Event) {
    const { input, value } = parseQuantityInput(event);
    if (value !== null) this.cartStore.updateQuantity(item.id, value);
    // El store puede recortar al stock; si el valor final no cambió, el binding
    // no repinta el campo, así que lo sincronizamos a mano.
    const current = this.cartStore.items().find((i) => i.id === item.id);
    if (current) input.value = String(current.quantity);
  }
  onRemove(item: CartItem) {
    this.cartStore.removeItem(item.id);
  }

  /** "Salir" de "Comprando como Ana": pide confirmación antes de cerrar la sesión. */
  public readonly confirmExit = signal(false);

  /**
   * Cierra la sesión del comprador y borra del pedido los datos que se
   * llenaron solos desde su cuenta (lo que haya cambiado a mano se queda).
   * Queda el aviso para entrar con otra cuenta o crear una nueva.
   */
  async exitAccount() {
    const p = this.buyer.profile();
    this.confirmExit.set(false);
    if (p) {
      const clearIf = (field: { (): string; set: (v: string) => void }, value: string | null | undefined) => {
        if (value && field().trim() === value.trim()) field.set('');
      };
      clearIf(this.name, p.name);
      clearIf(this.email, p.email);
      clearIf(this.nit, p.document);
      clearIf(this.customerAddress, p.address);
      const split = splitBuyerPhone(p.phone, this.countryCodes.map((c) => c.code));
      clearIf(this.phone, split.number);
    }
    this.buyerPrefilled = false;
    await this.buyer.logout();
  }

  /** "Entrar a mi cuenta" desde el checkout: vuelve acá al terminar. */
  openAccount() {
    if (this.isPreview) return;
    this.router.navigate(['/cuenta'], {
      queryParams: { volver: 'checkout' },
      queryParamsHandling: 'merge',
    });
  }

  goToStore() {
    // Inside the editor preview the checkout is the only thing being shown —
    // no navigation button may leave it, or the merchant gets bounced to the
    // storefront and loses the preview.
    if (this.isPreview) return;
    // Real "back" so the catalog keeps its already-loaded state/tenant context
    // (in dev the slug is derived from the path, so re-navigating to '/' from a
    // path route like /checkout can lose it). Fall back to the store root when
    // there's no history (e.g. the checkout was opened directly).
    if (window.history.length > 1) {
      window.history.back();
    } else {
      this.router.navigate(['/'], { queryParamsHandling: 'preserve' });
    }
  }

  // --- Shipping ---
  selectShipping(id: string) {
    this.selectedShippingId.set(id);
  }

  // --- Validation ---
  /** Touched por campo (blur): el submit vive deshabilitado mientras el form
   *  es inválido, así que los errores se muestran al salir de cada campo. */
  readonly nameTouched = signal(false);
  readonly phoneTouched = signal(false);
  readonly emailTouched = signal(false);
  readonly nitTouched = signal(false);

  readonly nameError = computed(() =>
    this.nameTouched() && !this.name().trim()
      ? 'El nombre es obligatorio'
      : null
  );

  readonly phoneError = computed(() => {
    const f = this.customerFields();
    return this.phoneTouched() &&
      f.phone.visible &&
      f.phone.required &&
      !this.phone().trim()
      ? 'El teléfono es obligatorio'
      : null;
  });

  readonly emailError = computed(() => {
    const f = this.customerFields();
    if (!f.email.visible || !this.emailTouched()) return null;
    const v = this.email().trim();
    if (!v) return f.email.required ? 'El correo es obligatorio' : null;
    return this.isValidEmail(v) ? null : 'Ingresa un correo válido';
  });

  readonly nitError = computed(() => {
    const d = this.docField();
    return d?.required && this.nitTouched() && !this.nit().trim()
      ? `${d.label === 'NIT' ? 'El NIT' : 'La cédula o RIF'} es obligatorio`
      : null;
  });

  /** Campos obligatorios que faltan, en el orden del formulario. Se muestran
   * en rojo encima del botón de pedido para que el cliente sepa qué le falta
   * (antes el botón quedaba deshabilitado sin explicar por qué). Debe seguir
   * las mismas reglas que `isValid`. */
  readonly missingFields = computed<string[]>(() => {
    const f = this.customerFields();
    const missing: string[] = [];
    if (!this.name().trim()) missing.push('Nombre');
    if (f.phone.visible && f.phone.required && !this.phone().trim())
      missing.push('Número de WhatsApp');
    if (f.email.visible && f.email.required && !this.isValidEmail(this.email()))
      missing.push('Correo electrónico');
    const doc = this.docField();
    if (doc?.required && !this.nit().trim()) missing.push(doc.label);
    if (this.hasShipping() && !this.selectedShippingId()) missing.push('Envío');
    const addr = this.addressField();
    if (addr?.required && !this.customerAddress().trim())
      missing.push(addr.inShipping ? 'Dirección de entrega' : 'Dirección');
    if (this.deliveryDateEnabled()) {
      const date = this.deliveryDate();
      if (
        !date ||
        this.toIsoDate(date) < this.toIsoDate(this.todayDate()) ||
        this.deliveryDateIsBlocked()
      )
        missing.push('Fecha de entrega');
    }
    const methods = this.availablePaymentMethods();
    if (!this.isCredit() && methods.length > 0 && !this.selectedPaymentMethod())
      missing.push('Método de pago');
    return missing;
  });

  get isValid(): boolean {
    const f = this.customerFields();
    // Name is always required, regardless of config.
    if (!this.name().trim()) return false;
    if (f.phone.visible && f.phone.required && !this.phone().trim()) return false;
    if (f.email.visible && f.email.required && !this.isValidEmail(this.email()))
      return false;
    // NIT / Cédula-RIF: solo cuando el catálogo lo pide como obligatorio.
    if (this.docField()?.required && !this.nit().trim()) return false;

    // A crédito no se pide método de pago (no está pagando ahora).
    const methods = this.availablePaymentMethods();
    if (!this.isCredit() && methods.length > 0 && !this.selectedPaymentMethod())
      return false;

    if (this.hasShipping() && !this.selectedShippingId()) return false;
    if (this.addressField()?.required && !this.customerAddress().trim()) return false;

    // Delivery date: required when the feature is on, must not be in the past
    // and must not land on a blocked weekday (the picker enforces both, this
    // guards submit).
    if (this.deliveryDateEnabled()) {
      const date = this.deliveryDate();
      if (!date) return false;
      if (this.toIsoDate(date) < this.toIsoDate(this.todayDate())) return false;
      if (this.deliveryDateIsBlocked()) return false;
    }

    return this.cartStore.hasAvailable();
  }

  private isValidEmail(value: string): boolean {
    const v = value.trim();
    if (!v) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
  }

  // --- Submit ---
  async onSubmit(button?: { name: string; number: string } | null) {
    if (!this.isValid || this.isSubmitting()) return;
    // The customer may pick which seller to send the order to; fall back to the
    // first configured one when no specific seller is passed.
    const seller = button ?? this.whatsappButton();
    if (!seller?.number) {
      alert(
        this.transloco.translate(
          'Este catálogo no tiene un número de WhatsApp configurado.'
        )
      );
      return;
    }

    this.isSubmitting.set(true);

    // Última revisión antes de crear la orden: si algo cambió (precio, stock,
    // eliminado), se actualiza el carrito y el cliente revisa antes de enviar.
    const changes = await this.cartStore.revalidate();
    if (changes?.length) {
      this.isSubmitting.set(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Solo las líneas comprables: las no disponibles se quedan en el carrito
    // (deshabilitadas) pero no van en la orden ni en el mensaje.
    const items = this.cartStore.availableItems();
    const subtotal = this.subtotal();
    const fee = this.shippingFee();
    const total = this.total();
    const f = this.customerFields();
    const sel = this.selectedShipping();
    const phoneFull = f.phone.visible ? `${this.countryCode()} ${this.phone()}`.trim() : '';

    const orderResult = await this.ecommerceStore.createOrder({
      name: this.name().trim() || 'Cliente',
      phone: phoneFull,
      email: f.email.visible ? this.email().trim() || undefined : undefined,
      nit: this.docField() ? this.nit().trim() || undefined : undefined,
      comments: this.comments(),
      items: items.map((item) => ({
        productId: item.productId,
        name: item.name,
        price: item.price,
        quantity: item.quantity,
        total: item.total,
        photo: item.photo,
        sku: item.sku ?? null,
        size: item.size ?? null,
        variantId: item.variantId ?? null,
        variantName: item.variantName ?? null,
        // Snapshot del tramo de mayoreo elegido (el precio unitario ya lo
        // refleja); antes se perdía al crear la orden.
        tierTitle: item.tierTitle ?? null,
        // Snapshot de adicionales elegidos (el precio unitario ya los suma);
        // se guardan para itemizarlos en admin/PDF/notificaciones.
        addons: item.addons.length
          ? item.addons.map((a) => ({ id: a.id, name: a.name, price: a.price }))
          : null,
      })),
      total,
      payment_method: this.isCredit()
        ? undefined
        : this.selectedPaymentMethod() || undefined,
      // Snapshot del descuento/recargo aplicado (misma forma que el admin) —
      // así la factura/PDF lo itemiza sin lógica nueva.
      payment_adjustment: this.paymentAdjustment() ?? undefined,
      // Cupón aplicado: la DB lo vuelve a validar y recorta el monto.
      ...(this.appliedCoupon() && this.couponDiscount() > 0
        ? {
            discount_code: this.appliedCoupon()!.code,
            discount_amount: this.couponDiscount(),
            discount_label: this.appliedCoupon()!.label,
          }
        : {}),
      // Solo cuando el catálogo ofrece el selector; undefined = flujo viejo.
      payment_condition: this.creditEnabled()
        ? this.isCredit()
          ? 'credit'
          : 'cash'
        : undefined,
      shipping_method: sel
        ? {
            name: sel.name,
            type: sel.type,
            // Entrega gratuita: el envío queda en 0 (es lo que se cobra).
            fee: sel.priceOnRequest ? 0 : this.shippingFee(),
            priceOnRequest: !!sel.priceOnRequest,
          }
        : null,
      shipping_address: this.addressField()
        ? this.customerAddress().trim() || null
        : null,
      shipping_fee: fee,
      // Only send when the feature is on and the customer picked a date; else
      // the server keeps its default (CURRENT_DATE). Serialise as local ISO to
      // avoid the UTC off-by-one that `toISOString()` would introduce.
      delivery_date:
        this.deliveryDateEnabled() && this.deliveryDate()
          ? this.toIsoDate(this.deliveryDate() as Date)
          : undefined,
    });

    if (!orderResult || orderResult.isLeft()) {
      this.isSubmitting.set(false);
      // Trigger enforce_order_limit (DB): el catálogo del plan gratis alcanzó
      // su tope mensual de pedidos — mensaje específico para el comprador.
      const isOrderLimit =
        orderResult?.isLeft() &&
        orderResult.value.message.includes('order_limit_reached');
      // Validación del servidor (trigger de órdenes): el carrito no coincide
      // con los precios/stock actuales. Se revalida para mostrar qué cambió.
      const isCartOutdated =
        orderResult?.isLeft() &&
        orderResult.value.message.includes('cart_outdated');
      // El cupón dejó de ser válido entre que se aplicó y se envió el pedido
      // (venció, se agotó o el vendedor lo pausó): se quita y se avisa.
      const isCouponInvalid =
        orderResult?.isLeft() &&
        /coupon_(invalid|min_order|customer_limit|not_applicable)/.test(orderResult.value.message);
      if (isCouponInvalid) {
        const code = this.appliedCoupon()?.code ?? '';
        this.appliedCoupon.set(null);
        this.couponInput.set(code);
        this.couponError.set(
          this.transloco.translate(
            /coupon_customer_limit/.test(orderResult.value.message)
              ? 'Ya usaste este cupón el máximo de veces permitido. Lo quitamos de tu pedido, revisa el total y envía de nuevo.'
              : 'El cupón ya no es válido. Lo quitamos de tu pedido, revisa el total y envía de nuevo.'
          )
        );
        return;
      }
      if (isCartOutdated) {
        const found = await this.cartStore.revalidate();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (found?.length) return;
        alert(
          this.transloco.translate(
            'Algunos productos de tu carrito cambiaron o ya no tienen stock. Revisa tu pedido e intenta de nuevo.'
          )
        );
        return;
      }
      alert(
        this.transloco.translate(
          isOrderLimit
            ? 'Este catálogo alcanzó su límite de pedidos de este mes. Contacta al negocio directamente para completar tu compra.'
            : 'Hubo un error al procesar tu pedido. Por favor intenta de nuevo.'
        )
      );
      return;
    }

    this.lastOrderId.set(orderResult.value.id);
    // Con la sesión abierta, el pedido queda en "Mis pedidos" (no bloquea).
    if (this.buyer.isLoggedIn()) void this.buyer.claimOrder(orderResult.value.id);

    const message = this.buildWhatsappMessage(items, subtotal, fee, total, sel);
    const whatsappNumber = seller.number.replace(/\D/g, '');
    const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`;

    // Conversión del catálogo (pixel del comerciante): el comprador hizo su
    // pedido por WhatsApp = Lead + Purchase. event_id = order-<id> para que Meta
    // los deduplique con los mismos eventos enviados server-side por la
    // Conversions API (trigger de la orden → meta-capi manda Lead y Purchase).
    // No-op si el catálogo no tiene pixel / plan no pago.
    // El pedido de una tienda NO va al pixel propio de CatalogoHoy (antes se
    // mandaba ahí como Purchase y ensuciaba los anuncios de la plataforma).
    const orderData = { currency: 'USD', value: total, num_items: items.length };
    const orderEventId = `order-${orderResult.value.id}`;
    this.metaPixel.trackActiveTenant('Lead', orderData, orderEventId);
    this.metaPixel.trackActiveTenant('Purchase', orderData, orderEventId);

    this.pendingMessage.set(message);
    this.pendingWhatsappUrl.set(whatsappUrl);
    // Flip the phase BEFORE clearing the cart so the empty-cart guard (which
    // only fires in the 'form' phase) doesn't bounce us off the confirm screen.
    this.phase.set('confirm');
    this.cartStore.clearCart();
    this.isSubmitting.set(false);
  }

  /** Formatea un monto para el mensaje de pedido por WhatsApp según la config
   *  de moneda del catálogo: un catálogo solo-Bs (precio de referencia oculto)
   *  muestra "Bs. X"; el resto muestra la moneda de referencia ("$X"). Espeja
   *  el criterio de la pantalla del checkout para que el mensaje sea coherente
   *  con lo que ve el cliente. */
  private priceForMessage(amount: number): string {
    if (!this.showReferencePrice() && this.showBs()) {
      return `Bs. ${(amount * this.ecommerceStore.exchangeRate()).toFixed(2)}`;
    }
    return `${this.cs()}${amount}`;
  }

  private buildWhatsappMessage(
    items: CartItem[],
    subtotal: number,
    fee: number,
    total: number,
    shipping: ShippingMethod | null
  ): string {
    let productsList = '';
    items.forEach((item) => {
      const sizeLabel = item.size ? ` (Talla ${item.size})` : '';
      const variantLabel = item.variantName ? ` (${item.variantName})` : '';
      productsList += `• ${item.name}${variantLabel}${sizeLabel} x${item.quantity} - ${this.priceForMessage(item.total)}\n`;
      // SKU indentado bajo el producto (solo si el producto tiene uno).
      if (item.sku) productsList += `   SKU: ${item.sku}\n`;
      // Adicionales elegidos, indentados bajo su producto. El precio del ítem
      // ya los incluye; acá solo se detallan.
      item.addons.forEach((addon) => {
        const addonPrice = addon.price > 0 ? ` (+${this.priceForMessage(addon.price)})` : '';
        productsList += `   ↳ ${addon.name}${addonPrice}\n`;
      });
    });

    // El Bs "espejo" del total solo cuando además se muestra la referencia
    // (catálogos VE dual-moneda). En un catálogo solo-Bs el total ya sale en
    // Bs vía priceForMessage, así que este mirror se omite para no duplicarlo.
    const totalBsStr =
      this.showReferencePrice() && this.showBs()
        ? ` (Bs. ${this.totalBs().toFixed(2)})`
        : '';

    const envioStr = shipping
      ? `*Envío:* ${shipping.name}${
          shipping.priceOnRequest
            ? ' (A consultar)'
            : fee > 0
            ? ` (${this.priceForMessage(fee)})`
            : ' (Gratis)'
        }\n`
      : '';
    const direccionStr =
      this.addressField() && this.customerAddress().trim()
        ? `*Dirección:* ${this.customerAddress().trim()}\n`
        : '';
    const commentsStr = this.comments() ? `*Comentarios:* ${this.comments()}` : '';
    // A crédito: no hay método de pago; se avisa la condición al vendedor.
    const paymentStr = this.isCredit()
      ? `*Condición de pago:* A crédito (a coordinar con el vendedor)`
      : this.selectedPaymentMethod()
      ? `*Método de pago:* ${this.selectedPaymentMethod()}\nPor favor compartir los datos para realizar el pago.`
      : '';
    // Línea del descuento/recargo de contado (el total ya lo incluye).
    const adj = this.paymentAdjustment();
    const adjStr = adj
      ? `*${adj.label}:* ${adj.kind === 'discount' ? '-' : '+'}${this.priceForMessage(adj.magnitude)}\n`
      : '';

    const phoneFull = this.customerFields().phone.visible
      ? `${this.countryCode()} ${this.phone()}`.trim()
      : '';

    // NIT / Cédula-RIF en su propia línea cuando el catálogo lo pide y el
    // cliente lo cargó.
    const docLabel = this.docField()?.label;
    const nitStr =
      docLabel && this.nit().trim()
        ? `*${docLabel}:* ${this.nit().trim()}`
        : '';

    const template = this.info()?.whatsappOrderMessage;
    if (template) {
      return template
        .replace(/\{nombre\}/g, this.name().trim() || 'Cliente')
        .replace(/\{telefono\}/g, phoneFull)
        .replace(/\{nit\}/g, nitStr ? `\n${nitStr}` : '')
        .replace(/\{productos\}/g, productsList.trimEnd())
        .replace(/\{total\}/g, this.priceForMessage(total))
        .replace(/\{totalBs\}/g, totalBsStr)
        .replace(/\{envio\}/g, envioStr)
        .replace(/\{direccion\}/g, direccionStr)
        .replace(/\{comentarios\}/g, commentsStr)
        .replace(/\{metodoPago\}/g, paymentStr);
    }

    let message = `¡Hola! Me gustaría hacer un pedido:\n\n`;
    message += `*Nombre:* ${this.name().trim() || 'Cliente'}\n`;
    if (phoneFull) message += `*Teléfono:* ${phoneFull}\n`;
    if (nitStr) message += `${nitStr}\n`;
    message += `\n*Productos:*\n${productsList}`;
    if (fee > 0 || adjStr) message += `\n*Subtotal:* ${this.priceForMessage(subtotal)}`;
    if (adjStr) message += `\n${adjStr.trimEnd()}`;
    message += `\n*Total:* ${this.priceForMessage(total)}${totalBsStr}\n`;
    if (envioStr) message += `\n${envioStr.trimEnd()}`;
    if (direccionStr) message += `\n${direccionStr.trimEnd()}`;
    if (commentsStr) message += `\n\n${commentsStr}`;
    if (paymentStr) message += `\n\n${paymentStr}`;
    return message;
  }

  // --- Post-order actions (confirm / sent) ---
  public readonly copied = signal(false);

  sendWhatsapp() {
    const url = this.pendingWhatsappUrl();
    if (!url) return;
    window.open(url, '_blank');
    this.phase.set('sent');
  }

  async copyMessage() {
    const msg = this.pendingMessage();
    if (!msg) return;
    try {
      await navigator.clipboard.writeText(msg);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      /* clipboard blocked — the textarea fallback in the template still works */
    }
  }

  viewInvoice() {
    if (this.isPreview) return;
    const id = this.lastOrderId();
    if (id == null) return;
    this.router.navigate(['/order', id, 'invoice'], {
      queryParamsHandling: 'preserve',
    });
  }

  backToStore() {
    if (this.isPreview) return;
    this.phase.set('form');
    this.router.navigate(['/'], { queryParamsHandling: 'preserve' });
  }

  // --- Country dropdown ---
  countryCodes = SUPPORTED_COUNTRIES.map((c) => ({
    iso: c.code,
    code: c.dialCode,
    flag: flagEmoji(c.code),
    label: c.label,
  }));

  public readonly selectedCountry = computed(
    () =>
      this.countryCodes.find((c) => c.iso === this.countryIso()) ??
      this.countryCodes[0]
  );

  selectCountry(country: { iso: string; code: string }) {
    this.userPickedCountry = true;
    this.countryIso.set(country.iso);
    this.countryCode.set(country.code);
    this.countryDropdownOpen.set(false);
  }

  toggleCountryDropdown(event: Event) {
    event.stopPropagation();
    this.countryDropdownOpen.update((v) => !v);
  }

  @HostListener('document:click')
  closeCountryDropdown() {
    if (this.countryDropdownOpen()) this.countryDropdownOpen.set(false);
  }
}
