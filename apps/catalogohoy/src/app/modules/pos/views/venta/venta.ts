import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  EcommerceConfig,
  EcommerceConfigStore,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import {
  Order,
  OrderItem,
  OrderItemAddon,
  OrderStatus,
  OrderStore,
} from '@catalogohoy/order';
import {
  couponDiscountOf,
  couponStatus,
  Product,
  ProductList,
  ProductSize,
  ProductStore,
  ProductVariant,
  StoreCouponService,
  StoreDiscountService,
} from '@catalogohoy/product';
import { Client, ClientStore } from '@catalogohoy/client';
import { ExchangeRate, RateStore } from '@catalogohoy/rate';
import { isNativeApp } from '@catalogohoy/core';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { TenantStore } from '@catalogohoy/tenant';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { TooltipModule } from 'primeng/tooltip';
import { Exception, matchesSearch } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { IconComponent, InputPhoneComponent, allowAutofocus } from '@ui';
import { PosCartLine, PosCartStore, linesOverStock } from '../../pos-cart.store';
import {
  fillRemainingAmount,
  isSplitBalanced,
  splitAssigned,
  splitMethodLabel,
  splitPaymentsList,
  splitRemaining,
} from '../../pos-split.util';
import {
  isNetworkError,
  PosOfflineStore,
  QueuedSale,
} from '../../offline/pos-offline.store';
import { PosCajaStore } from '../../pos-caja.store';
import { PosSettingsStore } from '../../pos-settings.store';
import { PosPrinterService } from '../../pos-printer.service';
import { PosScanner } from '../../components/scanner/scanner';
import {
  PosSendInvoice,
  WALK_IN_NAME,
} from '../../components/send-invoice/send-invoice';

/** Un medio de pago ofrecido en el modal de cobro. */
interface PayMethod {
  label: string;
  icon: string;
  /** Ajuste % sobre el total con este medio (config del POS): + recargo,
   *  − descuento, 0 sin ajuste. */
  adjust: number;
}

/** Snapshot de una venta cobrada, para el comprobante (se arma antes de vaciar
 *  el carrito). */
interface PosSaleReceipt {
  number: number | null;
  dateStr: string;
  customer: string;
  phone: string;
  /** Cédula/RIF y dirección del cliente — salen bajo su nombre en el recibo. */
  nit: string;
  address: string;
  lines: { label: string; qty: number; total: number }[];
  subtotal: number;
  discount: number;
  /** Envío agregado a la venta. 0 = sin envío. */
  shipping: number;
  /** Ajuste del medio de pago (recargo + / descuento −). 0 = sin ajuste. */
  adjustAmount: number;
  total: number;
  /** Total en bolívares a la tasa del día (VE). 0 = sin tasa activa. */
  totalBs: number;
  /** CAT-84: impuesto INCLUIDO en el total — desglose fiscal base → IVA →
   *  total (no lo altera). `label` llega listo ("IVA 16%"). Null = sin impuesto. */
  tax: { label: string; amount: number; base: number } | null;
  method: string;
  /** Pago dividido/mixto: desglose por medio ([{method, amount}]). null = pago
   *  con un solo medio (se usa `method`). */
  payments: { method: string; amount: number }[] | null;
  received: number | null;
  change: number;
}

@Component({
  selector: 'pos-venta',
  standalone: true,
  imports: [
    DecimalPipe,
    FormsModule,
    IconComponent,
    InputPhoneComponent,
    PosScanner,
    PosSendInvoice,
    RouterLink,
    TranslocoPipe,
    TooltipModule,
  ],
  templateUrl: './venta.html',
  styleUrl: './venta.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class PosVenta implements OnInit {
  // En móvil no abrimos el teclado solo.
  protected readonly autofocus = allowAutofocus();
  readonly productStore = inject(ProductStore);
  readonly cart = inject(PosCartStore);
  readonly caja = inject(PosCajaStore);
  private readonly settings = inject(PosSettingsStore);
  private readonly orderStore = inject(OrderStore);
  private readonly couponService = inject(StoreCouponService);
  private readonly discountService = inject(StoreDiscountService);
  private readonly rateStore = inject(RateStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly configStore = inject(EcommerceConfigStore);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly posPrinter = inject(PosPrinterService);
  private readonly transloco = inject(TranslocoService);
  readonly offline = inject(PosOfflineStore);

  /** Tenant resuelto (para el snapshot offline). */
  private readonly resolvedTenantId = signal<number | null>(null);
  /** La última venta se cobró sin conexión (badge en la pantalla de éxito). */
  readonly lastSaleOffline = signal(false);

  /** F1 (CAT-85): cada vez que el POS tiene datos frescos Y conexión, espeja
   *  productos/config/tasa en IndexedDB para poder operar sin red después. */
  private readonly offlineSnapshotFx = effect(() => {
    const tid = this.resolvedTenantId();
    const products = this.productStore.productList().products;
    const config = this.configStore.config();
    const rate = this.rateStore.rate();
    if (!tid || !this.offline.online() || products.length === 0 || !config)
      return;
    void this.offline.saveSnapshot({
      savedAt: Date.now(),
      tenantId: tid,
      products: products as unknown[],
      config,
      rate,
    });
  });

  private static readonly DEFAULT_METHODS: PayMethod[] = [
    { label: 'Efectivo', icon: 'banknote', adjust: 0 },
    { label: 'Tarjeta', icon: 'credit-card', adjust: 0 },
    { label: 'Transferencia', icon: 'wallet', adjust: 0 },
    { label: 'Pago móvil', icon: 'smartphone', adjust: 0 },
  ];

  // ── UI state ────────────────────────────────────────────────────────────
  readonly search = signal('');
  /** Cámara para leer códigos: solo en la web. En la app se quitó el botón
   *  (Nicolás, 28-dic-2026) porque no leía bien. */
  readonly showScanner = signal(false);
  /** Producto cuyas variantes/tallas/adicionales se están eligiendo. */
  readonly optionsProduct = signal<Product | null>(null);
  /** Variante elegida que tiene tallas propias: el modal pasa a pedir la talla
   *  (ej. color "Negro" → S/M/L), para descontar el stock de esa talla. */
  readonly optionsVariant = signal<ProductVariant | null>(null);
  /** El usuario eligió "Producto original" en un producto con variantes Y
   *  tallas a nivel principal: el modal pasa a elegir la talla del principal
   *  (CAT-94). */
  readonly optionsBaseSizes = signal(false);
  /** Cantidades de adicionales elegidas en el modal (addonId → cantidad). */
  readonly addonSelection = signal<Record<string, number>>({});
  readonly showCobrar = signal(false);
  readonly amountReceived = signal<number | null>(null);
  readonly isCharging = signal(false);
  /** Pago dividido/mixto: cobrar el total repartido entre varios medios. */
  readonly splitMode = signal(false);
  /** Filas del pago dividido: cada una un medio de pago y el monto cobrado. */
  readonly splitRows = signal<{ method: string; amount: number | null }[]>([]);
  /** Pantalla de éxito con el comprobante, tras cobrar. */
  readonly showSuccess = signal(false);
  readonly lastSale = signal<PosSaleReceipt | null>(null);
  /** Orden guardada de la última venta (null si se cobró sin conexión). */
  readonly lastOrder = signal<Order | null>(null);
  /** En la app no se ofrece escanear productos. */
  readonly isNative = isNativeApp();
  // Acciones rápidas (mini-modales)
  readonly showCustomer = signal(false);
  readonly showNote = signal(false);
  readonly showDiscount = signal(false);
  readonly showCreateProduct = signal(false);
  /** Paso del modal de cliente: elegir uno guardado o llenar los datos. */
  readonly customerStep = signal<'pick' | 'form'>('pick');
  /** El modal se abrió desde "Cobrar": al terminar (con o sin cliente) sigue
   *  al medio de pago. */
  readonly customerForCharge = signal(false);
  readonly customerSearch = signal('');
  readonly clientStore = inject(ClientStore);
  private readonly permissions = inject(TeamPermissionsStore);
  /** Quien no puede ver Clientes no ve la lista: solo escribe los datos. */
  readonly canPickClient = computed(
    () => this.permissions.isOwner() || this.permissions.can()('clientes', 'view')
  );
  /** Clientes guardados (los de compra más reciente primero), por nombre,
   *  apodo, documento o teléfono. */
  readonly clientResults = computed<Client[]>(() => {
    const q = this.customerSearch().trim();
    const digits = /^[\d\s+().-]+$/.test(q) ? q.replace(/\D/g, '') : '';
    return this.clientStore
      .clientList()
      .items.filter(
        (c) =>
          !q ||
          matchesSearch(`${c.name} ${c.nickname ?? ''} ${c.document ?? ''}`, q) ||
          (!!digits &&
            `${c.phone} ${c.document ?? ''}`.replace(/\D/g, '').includes(digits))
      )
      .slice(0, 30);
  });
  readonly customerNameDraft = signal('');
  readonly customerPhoneDraft = signal('');
  readonly customerNitDraft = signal('');
  readonly customerAddressDraft = signal('');

  /** Etiqueta del documento de identidad/fiscal según el país del catálogo:
   *  cédula/RIF en VE, DNI/CUIT en AR, RUT en CL… Son nombres propios de cada
   *  país (no se traducen); solo el fallback genérico pasa por transloco. */
  readonly documentLabel = computed(() => {
    const cc = (this.configStore.config()?.countryCode || '').toUpperCase();
    const map: Record<string, string> = {
      VE: 'Cédula o RIF',
      CO: 'Cédula o NIT',
      AR: 'DNI o CUIT',
      MX: 'RFC',
      PE: 'DNI o RUC',
      CL: 'RUT',
      EC: 'Cédula o RUC',
      BO: 'CI o NIT',
      PY: 'CI o RUC',
      UY: 'CI o RUT',
      GT: 'DPI o NIT',
      DO: 'Cédula o RNC',
      CR: 'Cédula',
      PA: 'Cédula o RUC',
      HN: 'DNI o RTN',
      SV: 'DUI o NIT',
      NI: 'Cédula o RUC',
    };
    return map[cc] || this.transloco.translate('Documento');
  });

  /** Placeholder del documento: con ejemplo local en VE, genérico en el resto. */
  readonly documentPlaceholder = computed(() => {
    const cc = (this.configStore.config()?.countryCode || '').toUpperCase();
    return cc === 'VE'
      ? 'Ej: V-12.345.678'
      : this.transloco.translate('Número de documento');
  });
  /** País por defecto del select de teléfono: el del catálogo del tenant
   *  (ISO en minúsculas, ej. 'hn'). Fallback 've'. */
  readonly defaultPhoneCountry = computed(() =>
    (
      this.tenantCurrency.countryCode() ??
      this.configStore.config()?.countryCode ??
      'VE'
    ).toLowerCase()
  );
  readonly noteDraft = signal('');
  readonly discountDraft = signal(0);
  /** Pestaña activa del modal de descuento: porcentaje o monto fijo. */
  readonly discountTab = signal<'percent' | 'amount' | 'coupon'>('percent');
  /** Pestaña Cupón del modal de descuento: código escrito y su validación. */
  readonly couponDraft = signal('');
  readonly couponError = signal<string | null>(null);
  readonly isCheckingCoupon = signal(false);
  /** Borrador del descuento por monto fijo (en la moneda de la venta). */
  readonly discountFixedDraft = signal<number | null>(null);
  readonly newProductName = signal('');
  readonly newProductPrice = signal<number | null>(null);
  /** Modal de búsqueda del catálogo (estilo TiendaNube: "Buscar productos"). */
  readonly showProductSearch = signal(false);
  /** Envío agregado a la venta (monto). */
  readonly showShipping = signal(false);
  readonly shippingDraft = signal<number | null>(null);
  readonly shipping = signal(0);

  /** Símbolo de la moneda de referencia del catálogo (igual que el checkout). */
  readonly cs = computed(
    () =>
      this.tenantCurrency.displaySymbol() ||
      this.configStore.config()?.currencySymbol ||
      '$'
  );

  /** "Tasa personalizada" activa pero sin valor: sin esto la tasa daba 0 y el
   *  cobro quedaba bloqueado para siempre. Se cobra con la del BCV y se avisa. */
  readonly customRateMissing = computed(() => {
    const rate = this.rateStore.rate();
    return (
      this.tenantCurrency.showDualCurrency() &&
      rate?.active_rate === 'custom' &&
      !(Number(rate.custom_rate) > 0) &&
      Number(rate.bcv_usd) > 0
    );
  });

  /** Tasa activa (solo relevante para VE; 0 en el resto → totalBs 0). */
  private readonly exchangeRate = computed(() => {
    const rate = this.rateStore.rate();
    if (!rate) return 0;
    const map: Record<string, number> = {
      bcv_usd: rate.bcv_usd ?? 0,
      bcv_eur: rate.bcv_eur ?? 0,
      custom: (this.customRateMissing() ? rate.bcv_usd : rate.custom_rate) ?? 0,
    };
    return map[rate.active_rate] ?? 0;
  });

  /** Productos vendibles filtrados por el buscador (nombre/descr/SKU, también
   *  el SKU de variantes y tallas). Se ocultan los productos ocultos. */
  readonly products = computed<Product[]>(() => {
    const q = this.search().trim().toLowerCase();
    const all = this.productStore
      .productList()
      .products.filter((p) => !p.isHidden);
    if (!q) return all;
    return all.filter((p) => this.matchesQuery(p, q));
  });

  /** Medios de pago del modal de cobro: primero los habilitados en la
   *  Configuración del POS; si no, los ACTIVOS del catálogo; y como último
   *  recurso, un set por defecto. */
  readonly payMethods = computed<PayMethod[]>(() => {
    const configured = this.settings
      .enabledMethods()
      .map((m) => ({ label: m.label, icon: m.icon, adjust: m.adjustPercent }));
    if (configured.length) return configured;
    const active = this.configStore
      .paymentMethodsList()
      .filter((m) => m.isActive)
      .map((m) => ({ label: m.name, icon: this.iconForMethod(m.name), adjust: 0 }));
    return active.length ? active : PosVenta.DEFAULT_METHODS;
  });

  /** Ajuste % del medio de pago elegido (recargo/descuento configurado). */
  readonly selectedAdjust = computed(() => {
    const label = this.cart.paymentMethod();
    return this.payMethods().find((m) => m.label === label)?.adjust ?? 0;
  });

  /** Monto del ajuste del medio de pago sobre el total del carrito. En pago
   *  dividido no se aplica recargo/descuento por medio (v1): el total a repartir
   *  es el del carrito + envío, sin ajuste. */
  readonly adjustAmount = computed(() =>
    this.splitMode() ? 0 : (this.cart.total() * this.selectedAdjust()) / 100
  );

  /** Total del carrito con envío (antes del ajuste del medio de pago) — para
   *  el botón Cobrar y el subtotal del panel. */
  readonly displayTotal = computed(() => this.cart.total() + this.shipping());

  /** Total REAL a cobrar = carrito + envío ± ajuste del medio de pago. */
  readonly chargeTotal = computed(() =>
    Math.max(0, this.cart.total() + this.shipping() + this.adjustAmount())
  );

  /** Total a cobrar en bolívares a la tasa del día. Gateado por
   *  `showDualCurrency` (mismo flag que usa Órdenes): la tasa BCV es GLOBAL,
   *  así que sin este gate un catálogo no-VE también mostraría Bs. 0 = no
   *  mostrar la línea Bs (ni en modal, éxito, recibo, térmica o WhatsApp). */
  readonly chargeTotalBs = computed(() =>
    this.tenantCurrency.showDualCurrency()
      ? this.chargeTotal() * this.exchangeRate()
      : 0
  );

  /** El medio elegido es efectivo → mostramos el campo "recibido" y el vuelto. */
  readonly isCash = computed(() =>
    /efectivo|cash|contado/i.test(this.cart.paymentMethod())
  );

  /** Vuelto = recibido − total a cobrar (nunca negativo). */
  readonly change = computed(() => {
    const r = this.amountReceived();
    if (r == null) return 0;
    return Math.max(0, r - this.chargeTotal());
  });

  // ── Pago dividido / mixto (aritmética en pos-split.util) ──────────────────
  /** Suma ya asignada en las filas del pago dividido. */
  readonly splitAssigned = computed(() => splitAssigned(this.splitRows()));
  /** Monto que falta por asignar para cuadrar (negativo = se pasaron). */
  readonly splitRemaining = computed(() =>
    splitRemaining(this.chargeTotal(), this.splitRows())
  );
  /** El pago dividido cuadra: hay al menos un medio con monto y la suma iguala
   *  el total a cobrar (tolerancia de centavos para el redondeo). */
  readonly splitBalanced = computed(() =>
    isSplitBalanced(this.chargeTotal(), this.splitRows())
  );
  /** ¿Se puede confirmar el cobro? Con pago dividido exige que cuadre. */
  readonly canCharge = computed(() =>
    this.splitMode() ? this.splitBalanced() : true
  );
  /** Etiqueta legible del/los medio(s): en pago dividido une los medios usados
   *  ("Efectivo + Pago móvil") para el recibo y la columna `payment_method`
   *  (el arqueo usa el desglose `payments`, no esta etiqueta). */
  readonly methodLabel = computed(() => {
    if (!this.splitMode()) return this.cart.paymentMethod();
    return splitMethodLabel(this.splitRows()) || this.cart.paymentMethod();
  });

  /** Qué elige el modal de opciones para el producto activo. */
  readonly optionsMode = computed<
    'variant' | 'variant-size' | 'size' | 'addons' | null
  >(() => {
    const p = this.optionsProduct();
    if (!p) return null;
    if (this.optionsVariant()?.sizes?.length) return 'variant-size';
    if (this.optionsBaseSizes() && p.isSized && p.sizes?.length) return 'size';
    if (p.isVariant && p.variants?.length) return 'variant';
    if (p.isSized && p.sizes?.length) return 'size';
    if (p.addons?.length) return 'addons';
    return null;
  });

  /** Sentinela de la opción "Producto original" en el modal de variantes. */
  private static readonly BASE_OPTION_ID = '__base__';
  readonly baseOptionId = PosVenta.BASE_OPTION_ID;

  /** Opciones del modal de variantes: el "Producto original" (precio/stock base)
   *  SIEMPRE primero — igual que el selector de la tienda pública
   *  (product-detail-modal) — seguido de las variantes NO ocultas. Antes el POS
   *  solo listaba las variantes y no dejaba vender la opción principal. */
  readonly variantOptions = computed<ProductVariant[]>(() => {
    const p = this.optionsProduct();
    if (!p?.isVariant || !p.variants?.length) return [];
    const hasPromo = p.pricePromotional > 0;
    const base: ProductVariant = {
      id: PosVenta.BASE_OPTION_ID,
      name: 'Producto original',
      // Mismo precio que cobra `addSimple` (unitPrice contempla promo y mayoreo),
      // para que lo que se muestra == lo que se agrega al carrito.
      price: this.unitPrice(p),
      originalPrice: hasPromo ? p.price : 0,
      photos: p.photos ?? [],
      stock: this.stockNum(p),
      sizes: [],
    };
    const visible = p.variants.filter(v => !v.isHidden);
    return p.sellBase === false ? visible : [base, ...visible];
  });

  ngOnInit(): void {
    this.productStore.productList$();
    this.rateStore.loadRates();
    this.tenantStore.getTenantIdAsync().then(async (tid) => {
      // Sin red el tenant puede no resolver: caer al último tenant que abrió
      // el POS en este dispositivo (CAT-85) antes del 'default'.
      const key = tid ? String(tid) : this.offline.lastTenantKey() || 'default';
      this.settings.load(key);
      await this.offline.init(tid ?? null);
      if (!this.offline.online()) await this.hydrateFromCache();
      if (!tid) return;
      this.resolvedTenantId.set(tid);
      this.tenantCurrency.load(tid);
      this.configStore.loadPaymentMethods(String(tid));
      this.configStore.loadConfig(String(tid));
    });

    // Lector USB (keyboard-wedge): los escáneres por USB "tipean" el código muy
    // rápido y cierran con Enter. Escuchamos globalmente y, ante una ráfaga
    // veloz terminada en Enter, la tratamos como escaneo → SKU al carrito. No
    // interceptamos cuando el foco está en un campo (búsqueda/modales).
    document.addEventListener('keydown', this.onWedgeKey, true);
    this.destroyRef.onDestroy(() =>
      document.removeEventListener('keydown', this.onWedgeKey, true)
    );
  }

  // ── Lector USB (keyboard-wedge) ─────────────────────────────────────────────
  private wedgeBuffer = '';
  private wedgeLastTs = 0;
  private wedgeFast = true;
  /** ms máximos entre teclas para considerarlas parte del mismo escaneo (los
   *  escáneres tipean <30ms/char; un humano ~150ms). */
  private static readonly WEDGE_GAP_MS = 100;

  private readonly onWedgeKey = (e: KeyboardEvent): void => {
    // No robar teclas cuando el cajero está escribiendo en un campo.
    const el = document.activeElement as HTMLElement | null;
    if (
      el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable)
    ) {
      return;
    }
    const now = e.timeStamp || performance.now();

    // Muchos escáneres cierran con Enter (CR); otros con Tab. Ambos son fin de código.
    if (e.key === 'Enter' || e.key === 'Tab') {
      const code = this.wedgeBuffer;
      const fast = this.wedgeFast;
      this.wedgeBuffer = '';
      this.wedgeFast = true;
      // Un código real: ráfaga veloz de ≥3 caracteres.
      if (fast && code.length >= 3) {
        e.preventDefault(); // evita el salto de foco del Tab
        this.cameraFlow = false;
        this.onScan(code);
      }
      return;
    }

    // Solo caracteres imprimibles (dígitos/letras del código de barras).
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;

    const gap = now - this.wedgeLastTs;
    if (gap > PosVenta.WEDGE_GAP_MS) {
      // Nueva secuencia (o tecleo humano lento): reinicia el buffer.
      this.wedgeBuffer = '';
      this.wedgeFast = true;
    } else if (this.wedgeBuffer.length > 0 && gap > PosVenta.WEDGE_GAP_MS / 2) {
      // Dentro de la secuencia pero demasiado lento para un escáner: es humano.
      this.wedgeFast = false;
    }
    this.wedgeBuffer += e.key;
    this.wedgeLastTs = now;
  };

  // ── Búsqueda / matching ──────────────────────────────────────────────────
  // Palabra por palabra y en cualquier orden, como el buscador de Productos
  // (CAT-218): "cauchos tinsun" encuentra "CAUCHO 90/90-18 TIMSUN".
  private matchesQuery(p: Product, q: string): boolean {
    const skus = [
      p.sku,
      ...(p.sizes ?? []).map((s) => s.sku),
      ...(p.variants ?? []).flatMap((v) => [
        v.sku,
        ...(v.sizes ?? []).map((s) => s.sku),
      ]),
    ];
    return matchesSearch([p.name, p.description, ...skus].filter(Boolean).join(' '), q);
  }

  // ── Precio / stock ─────────────────────────────────────────────────────────
  /** Unitario base del producto: primer tramo si es al mayor, si no promo/precio. */
  unitPrice(p: Product): number {
    if (p.isWholesale && p.wholesaleTiers?.length) {
      return p.wholesaleTiers[0].price;
    }
    return p.pricePromotional > 0 ? p.pricePromotional : p.price;
  }

  /** Stock del producto simple como número (null = sin control / ilimitado). */
  stockNum(p: Product): number | null {
    if (p.stock == null || p.stock === '') return null;
    const n = Number(p.stock);
    return Number.isFinite(n) ? n : null;
  }

  // ── Agregar al carrito ─────────────────────────────────────────────────────
  onProductClick(p: Product): void {
    this.optionsVariant.set(null);
    this.optionsBaseSizes.set(false);
    if (p.isVariant && p.variants?.length) {
      this.optionsProduct.set(p);
      return;
    }
    if (p.isSized && p.sizes?.length) {
      this.optionsProduct.set(p);
      return;
    }
    if (p.addons?.length) {
      this.addonSelection.set({});
      this.optionsProduct.set(p);
      return;
    }
    this.addSimple(p);
  }

  /** Toast tras agregar al carrito. Si el stock limitado no alcanzó para sumar
   *  la unidad, avisa en vez de confirmar (CAT-164). */
  private notifyAdded(added: boolean, label: string): void {
    if (added) {
      // Buscando o escaneando no se ve el carrito: se muestra cuánto lleva y
      // las dos salidas (seguir o cobrar). Con lector USB basta el aviso corto.
      if (this.showProductSearch() || this.cameraFlow) this.added.set(label);
      else this.toast.success(`${label} agregado`);
      return;
    }
    this.toast.warning(
      `Llegaste al límite de stock de ${label}: no hay más unidades disponibles.`
    );
  }

  /** Último producto agregado desde el buscador o la cámara (null = sin aviso). */
  readonly added = signal<string | null>(null);
  /** El próximo agregado viene de la cámara (puede pasar antes por opciones). */
  private cameraFlow = false;

  /** Unidades en el carrito por producto, para marcarlas en el buscador. */
  readonly inCart = computed(() => {
    const qty: Record<string, number> = {};
    for (const l of this.cart.lines()) qty[l.productId] = (qty[l.productId] ?? 0) + l.quantity;
    return qty;
  });

  /** "−" de la tarjeta: quita una unidad de lo último agregado de ese producto. */
  removeOne(p: Product): void {
    const line = this.cart.lines().filter((l) => l.productId === p.id).pop();
    if (line) this.cart.decrement(line.key);
    this.added.set(null);
  }

  keepAdding(): void {
    this.added.set(null);
    if (!this.showProductSearch()) this.openScanner();
  }

  goToCharge(): void {
    this.closeProductSearch();
    this.openCobrar();
  }

  /** +1 desde el carrito; con stock limitado no pasa de lo disponible. */
  incrementLine(l: PosCartLine): void {
    if (!this.cart.increment(l.key)) {
      this.notifyAdded(false, l.variantName ? `${l.name} · ${l.variantName}` : l.name);
    }
  }

  addSimple(p: Product): void {
    const price = this.unitPrice(p);
    const added = this.cart.addLine({
      productId: p.id,
      name: p.name,
      price,
      photo: p.photos?.[0],
      sku: p.sku,
      available: this.stockNum(p),
      tierTitle:
        p.isWholesale && p.wholesaleTiers?.length
          ? p.wholesaleTiers[0].title
          : null,
    });
    this.notifyAdded(added, `${p.name}`);
  }

  addVariant(p: Product, v: ProductVariant): void {
    // La opción "Producto original" agrega el producto base (sin variante), con
    // el precio y el stock a nivel de producto — igual que la tienda pública.
    if (v.id === PosVenta.BASE_OPTION_ID) {
      // Si el principal tiene tallas propias, primero se elige la talla (CAT-94).
      if (p.isSized && p.sizes?.length) {
        this.optionsBaseSizes.set(true);
        return;
      }
      this.addSimple(p);
      this.optionsProduct.set(null);
      return;
    }
    // Variante con tallas (color → tallas): primero se elige la talla.
    if (v.sizes?.length) {
      this.optionsProduct.set(p);
      this.optionsVariant.set(v);
      return;
    }
    const price = v.price > 0 ? v.price : this.unitPrice(p);
    const added = this.cart.addLine({
      productId: p.id,
      name: p.name,
      price,
      photo: v.photos?.[0] ?? p.photos?.[0],
      sku: v.sku ?? p.sku,
      variantId: v.id,
      variantName: v.name,
      available: v.stock,
    });
    this.optionsProduct.set(null);
    this.notifyAdded(added, `${p.name} · ${v.name}`);
  }

  addVariantSize(p: Product, v: ProductVariant, s: ProductSize): void {
    const added = this.cart.addLine({
      productId: p.id,
      name: p.name,
      price: v.price > 0 ? v.price : this.unitPrice(p),
      photo: v.photos?.[0] ?? p.photos?.[0],
      sku: s.sku ?? v.sku ?? p.sku,
      variantId: v.id,
      variantName: v.name,
      size: s.name,
      available: s.stock,
    });
    this.closeOptions();
    this.notifyAdded(added, `${p.name} · ${v.name} · ${s.name}`);
  }

  addSize(p: Product, s: ProductSize): void {
    const added = this.cart.addLine({
      productId: p.id,
      name: p.name,
      price: this.unitPrice(p),
      photo: p.photos?.[0],
      sku: s.sku ?? p.sku,
      size: s.name,
      available: s.stock,
    });
    this.closeOptions();
    this.notifyAdded(added, `${p.name} · ${s.name}`);
  }

  // ── Adicionales ─────────────────────────────────────────────────────────
  addonQty(id: string): number {
    return this.addonSelection()[id] ?? 0;
  }

  incAddon(id: string): void {
    this.addonSelection.update((sel) => ({ ...sel, [id]: (sel[id] ?? 0) + 1 }));
  }

  decAddon(id: string): void {
    this.addonSelection.update((sel) => {
      const q = (sel[id] ?? 0) - 1;
      const next = { ...sel };
      if (q <= 0) delete next[id];
      else next[id] = q;
      return next;
    });
  }

  /** Total del combo actual: unitario base del producto + Σ adicionales. */
  addonsRunningTotal(p: Product): number {
    const sel = this.addonSelection();
    const add = (p.addons ?? []).reduce(
      (s, a) => s + a.price * (sel[a.id] ?? 0),
      0
    );
    return this.unitPrice(p) + add;
  }

  /** Agrega el producto con los adicionales elegidos (el unitario ya los suma). */
  confirmAddons(p: Product): void {
    const sel = this.addonSelection();
    const chosen: OrderItemAddon[] = (p.addons ?? [])
      .filter((a) => (sel[a.id] ?? 0) > 0)
      .map((a) => ({ id: a.id, name: a.name, price: a.price, quantity: sel[a.id] }));
    const added = this.cart.addLine({
      productId: p.id,
      name: p.name,
      price: this.addonsRunningTotal(p),
      photo: p.photos[0],
      sku: p.sku,
      available: this.stockNum(p),
      addons: chosen.length ? chosen : null,
    });
    this.optionsProduct.set(null);
    this.notifyAdded(added, `${p.name}`);
  }

  closeOptions(): void {
    this.optionsProduct.set(null);
    this.optionsVariant.set(null);
    this.optionsBaseSizes.set(false);
  }

  /** Vuelve de la lista de tallas a la de variantes. */
  backToVariants(): void {
    this.optionsVariant.set(null);
    this.optionsBaseSizes.set(false);
  }

  // ── Escáner ────────────────────────────────────────────────────────────────
  openScanner(): void {
    this.added.set(null);
    this.showScanner.set(true);
  }

  closeScanner(): void {
    this.showScanner.set(false);
  }

  onCameraScan(code: string): void {
    this.cameraFlow = true;
    this.onScan(code);
  }

  /** Un código detectado (o SKU ingresado): busca el producto/variante/talla y
   *  lo agrega. Si no matchea, avisa. */
  onScan(code: string): void {
    this.showScanner.set(false);
    if (!code.trim()) return;
    if (this.addByCode(code)) return;
    this.toast.error(
      `No encontramos un producto con el código "${code}"` as unknown as Exception
    );
  }

  /** Enter en el buscador de "Agregar productos": los lectores USB tipean el
   *  código ahí y mandan Enter. Si es un código exacto lo agrega y limpia el
   *  campo para el siguiente escaneo; si queda un solo resultado, lo elige. */
  onSearchEnter(): void {
    const q = this.search().trim();
    if (!q) return;
    if (this.addByCode(q)) {
      this.search.set('');
      return;
    }
    const list = this.products();
    if (list.length === 1) this.onProductClick(list[0]);
  }

  /** Normaliza un código para compararlo: sin espacios, minúsculas y sin ceros
   *  a la izquierda (un UPC-A se lee a veces como EAN-13 con un 0 delante). */
  private normCode(code: string | null | undefined): string {
    return (code ?? '').replace(/\s+/g, '').toLowerCase().replace(/^0+(?=.)/, '');
  }

  /** Busca por SKU/código (talla de variante → variante → talla → producto) y
   *  agrega al carrito la opción exacta. `true` si encontró algo. */
  private addByCode(code: string): boolean {
    const q = this.normCode(code);
    if (!q) return false;
    const eq = (sku: string | null | undefined) =>
      !!sku && this.normCode(sku) === q;
    const all = this.productStore
      .productList()
      .products.filter((p) => !p.isHidden);

    // 1) talla de una variante por SKU exacto
    for (const p of all) {
      for (const v of p.variants ?? []) {
        const s = v.sizes?.find((x) => eq(x.sku));
        if (s) {
          this.addVariantSize(p, v, s);
          return true;
        }
      }
    }
    // 2) variante por SKU exacto
    for (const p of all) {
      const v = p.variants?.find((x) => eq(x.sku));
      if (v) {
        this.addVariant(p, v);
        return true;
      }
    }
    // 3) talla por SKU exacto
    for (const p of all) {
      const s = p.sizes?.find((x) => eq(x.sku));
      if (s) {
        this.addSize(p, s);
        return true;
      }
    }
    // 4) producto por SKU exacto
    const byExact = all.find((p) => eq(p.sku));
    if (byExact) {
      this.onProductClick(byExact);
      return true;
    }
    // 5) tolerante: el SKU del producto contiene el código
    const byLike =
      q.length >= 4 && all.find((p) => this.normCode(p.sku).includes(q));
    if (byLike) {
      this.onProductClick(byLike);
      return true;
    }
    return false;
  }

  // ── Acciones rápidas ───────────────────────────────────────────────────────
  openCustomer(forCharge = false): void {
    this.customerForCharge.set(forCharge);
    this.customerSearch.set('');
    this.customerStep.set(
      this.canPickClient() && !this.cart.customerName() ? 'pick' : 'form'
    );
    if (this.canPickClient() && this.offline.online()) {
      this.clientStore.loadClients();
    }
    this.customerNameDraft.set(this.cart.customerName());
    this.customerPhoneDraft.set(this.cart.customerPhone());
    this.customerNitDraft.set(this.cart.customerNit());
    this.customerAddressDraft.set(this.cart.customerAddress());
    this.showCustomer.set(true);
  }

  /** Cliente guardado: la venta queda a su nombre. */
  pickClient(c: Client): void {
    this.cart.setCustomer(c.name, c.phone, c.document ?? '', c.address ?? '');
    this.finishCustomer();
  }

  /** "Crear cliente": lo que se escribió en el buscador pasa al formulario. */
  newCustomer(): void {
    const q = this.customerSearch().trim();
    const isPhone = /^[\d\s+().-]+$/.test(q);
    this.customerNameDraft.set(isPhone ? '' : q);
    this.customerPhoneDraft.set(isPhone ? q : '');
    this.customerNitDraft.set('');
    this.customerAddressDraft.set('');
    this.customerStep.set('form');
  }

  /** Cierra el modal; si venía de "Cobrar", sigue al medio de pago. */
  finishCustomer(): void {
    this.showCustomer.set(false);
    if (this.customerForCharge()) this.openPayment();
  }

  saveCustomer(): void {
    if (!this.customerNameDraft().trim()) return;
    this.cart.setCustomer(
      this.customerNameDraft().trim(),
      this.customerPhoneDraft().trim(),
      this.customerNitDraft().trim(),
      this.customerAddressDraft().trim()
    );
    this.finishCustomer();
  }

  clearCustomer(): void {
    this.cart.setCustomer('', '', '', '');
    this.finishCustomer();
  }

  openNote(): void {
    this.noteDraft.set(this.cart.note());
    this.showNote.set(true);
  }

  saveNote(): void {
    this.cart.setNote(this.noteDraft().trim());
    this.showNote.set(false);
  }

  openDiscount(): void {
    this.discountTab.set(this.cart.coupon() ? 'coupon' : this.cart.discountMode());
    this.couponDraft.set(this.cart.coupon()?.code ?? '');
    this.couponError.set(null);
    this.discountDraft.set(this.cart.discountPercent());
    this.discountFixedDraft.set(this.cart.discountFixed() || null);
    this.showDiscount.set(true);
  }

  applyDiscount(pct: number): void {
    this.discountTab.set('percent');
    this.discountDraft.set(pct);
  }

  /** "Quitar": saca el descuento de la venta y cierra el modal. */
  removeDiscount(): void {
    this.cart.clearDiscount();
    this.showDiscount.set(false);
  }

  /** Pestaña Cupón: cotiza el código para el carrito con las mismas reglas
   *  que la orden (productos / categorías, mínimos, límite por cliente, tope)
   *  y lo aplica como descuento global. */
  async applyCoupon(): Promise<void> {
    const code = this.couponDraft().trim();
    if (!code || this.isCheckingCoupon()) return;
    const t = (k: string, p?: Record<string, unknown>) => this.transloco.translate(k, p);
    this.isCheckingCoupon.set(true);
    this.couponError.set(null);
    const items = this.toOrderItems().map((i) => ({
      productId: i.productId ?? null,
      quantity: Number(i.quantity) || 0,
      total: Number(i.total) || 0,
    }));
    const phone = (this.cart.customerPhone() || '').replace(/\D/g, '') || null;
    const res = await this.discountService.quoteAdmin(code, items, phone);
    this.isCheckingCoupon.set(false);
    if (res.isLeft()) {
      if (/Could not find the function|PGRST202/i.test(res.value.message)) {
        return this.applyCouponLegacy(code);
      }
      this.couponError.set(t('No pudimos validar el cupón. Intenta de nuevo.'));
      return;
    }
    const q = res.value;
    if (!q.valid) {
      const messages: Record<string, string> = {
        expired: 'Este cupón ya venció.',
        not_started: 'Este cupón todavía no está activo.',
        usage_limit: 'Este cupón ya alcanzó su límite de usos.',
        not_applicable: 'Este cupón no aplica a los productos de tu carrito.',
        customer_limit: 'Este cliente ya usó este cupón el máximo de veces permitido.',
      };
      if (q.error === 'min_order') {
        this.couponError.set(
          t('Este cupón requiere una compra mínima de {amount}.', {
            amount: `${this.cs()}${Number(q.minOrder ?? 0).toFixed(2)}`,
          })
        );
      } else if (q.error === 'min_items') {
        this.couponError.set(t('Este cupón requiere al menos {n} artículos en el pedido.', { n: q.minItems ?? 0 }));
      } else {
        this.couponError.set(t(messages[q.error ?? ''] ?? 'Cupón no válido.'));
      }
      return;
    }
    const discount = q.discount ?? 0;
    const sub = this.cart.subtotal();
    // Cupón a todo el pedido sin tope: queda como % / monto (se recalcula si
    // cambia el carrito). Si aplica a algunos productos o lo recortó el tope,
    // queda el monto cotizado.
    const whole =
      q.appliesTo === 'order' &&
      Math.abs(couponDiscountOf(q.valueType ?? 'percent', q.value ?? 0, sub) - discount) < 0.01;
    this.cart.setCoupon(
      { code: q.code ?? code, label: q.name || `Cupón ${q.code ?? code}`, minOrder: q.minOrder ?? 0 },
      whole ? q.valueType ?? 'percent' : 'fixed',
      whole ? q.value ?? 0 : discount
    );
    this.showDiscount.set(false);
    this.toast.success(`${t('Cupón')} ${q.code ?? code}: -${this.cs()}${discount.toFixed(2)}`);
  }

  /** Validación vieja (sin quote_discount_code_admin en la base): solo
   *  estado y compra mínima, descuento sobre todo el subtotal. */
  private async applyCouponLegacy(code: string): Promise<void> {
    const t = (k: string, p?: Record<string, unknown>) => this.transloco.translate(k, p);
    this.isCheckingCoupon.set(true);
    const res = await this.couponService.findByCode(code);
    this.isCheckingCoupon.set(false);
    if (res.isLeft()) {
      this.couponError.set(t('No pudimos validar el cupón. Intenta de nuevo.'));
      return;
    }
    const c = res.value;
    const status = c ? couponStatus(c) : null;
    if (!c || status === 'paused') {
      this.couponError.set(t('Cupón no válido.'));
      return;
    }
    if (status === 'expired') return void this.couponError.set(t('Este cupón ya venció.'));
    if (status === 'scheduled') return void this.couponError.set(t('Este cupón todavía no está activo.'));
    if (status === 'used_up') return void this.couponError.set(t('Este cupón ya alcanzó su límite de usos.'));
    if (this.cart.subtotal() < c.minOrder) {
      this.couponError.set(
        t('Este cupón requiere una compra mínima de {amount}.', {
          amount: `${this.cs()}${c.minOrder.toFixed(2)}`,
        })
      );
      return;
    }
    this.cart.setCoupon(
      { code: c.code, label: c.name || `Cupón ${c.code}`, minOrder: c.minOrder },
      c.valueType,
      c.value
    );
    this.showDiscount.set(false);
    this.toast.success(
      `${t('Cupón')} ${c.code}: -${this.cs()}${couponDiscountOf(c.valueType, c.value, this.cart.subtotal()).toFixed(2)}`
    );
  }

  saveDiscount(): void {
    if (this.discountTab() === 'coupon') {
      void this.applyCoupon();
      return;
    }
    if (this.discountTab() === 'amount') {
      this.cart.setDiscountFixed(this.discountFixedDraft() ?? 0);
    } else {
      this.cart.setDiscountPercent(this.discountDraft());
    }
    this.showDiscount.set(false);
  }

  openCreateProduct(): void {
    this.newProductName.set('');
    this.newProductPrice.set(null);
    this.showCreateProduct.set(true);
  }

  /** Producto "suelto" (no del catálogo): se agrega solo a esta venta. */
  createSimpleProduct(): void {
    const name = this.newProductName().trim();
    const price = this.newProductPrice() ?? 0;
    if (!name || price <= 0) {
      this.toast.error(
        'Poné un nombre y un precio válido' as unknown as Exception
      );
      return;
    }
    this.cart.addLine({
      productId: `__custom__${name}`,
      name,
      price,
      isCustom: true,
    });
    this.showCreateProduct.set(false);
  }

  // ── Buscar en el catálogo (modal) ──────────────────────────────────────────
  openProductSearch(): void {
    this.search.set('');
    this.added.set(null);
    this.cameraFlow = false;
    this.showProductSearch.set(true);
  }

  closeProductSearch(): void {
    this.added.set(null);
    this.showProductSearch.set(false);
  }

  // ── Envío ────────────────────────────────────────────────────────────────
  openShipping(): void {
    this.shippingDraft.set(this.shipping() || null);
    this.showShipping.set(true);
  }

  saveShipping(): void {
    this.shipping.set(Math.max(0, this.shippingDraft() ?? 0));
    this.showShipping.set(false);
  }

  clearShipping(): void {
    this.shipping.set(0);
    this.showShipping.set(false);
  }

  // ── Cobro ────────────────────────────────────────────────────────────────
  /** Cobrar: primero ofrece asignar un cliente (opcional) y luego el pago. Si
   *  la venta ya tiene cliente, va directo al pago. */
  openCobrar(): void {
    if (this.cart.isEmpty()) return;
    if (this.cart.customerName()) this.openPayment();
    else this.openCustomer(true);
  }

  /** Desde el pago: cambiar o agregar el cliente y volver al pago. */
  changeCustomer(): void {
    this.showCobrar.set(false);
    this.openCustomer(true);
  }

  private openPayment(): void {
    if (!this.cart.paymentMethod()) {
      this.cart.setPaymentMethod(this.payMethods()[0]?.label ?? 'Efectivo');
    }
    this.amountReceived.set(null);
    this.disableSplit();
    this.showCobrar.set(true);
  }

  selectMethod(label: string): void {
    this.cart.setPaymentMethod(label);
  }

  /** Activa el pago dividido y siembra las filas: el medio actual + un segundo
   *  medio distinto (si lo hay). Los montos arrancan vacíos. */
  enableSplit(): void {
    const methods = this.payMethods();
    const first = this.cart.paymentMethod() || methods[0]?.label || 'Efectivo';
    const rows: { method: string; amount: number | null }[] = [
      { method: first, amount: null },
    ];
    const second = methods.find((m) => m.label !== first)?.label;
    if (second) rows.push({ method: second, amount: null });
    this.splitRows.set(rows);
    this.splitMode.set(true);
  }

  /** Vuelve al cobro con un solo medio de pago. */
  disableSplit(): void {
    this.splitMode.set(false);
    this.splitRows.set([]);
  }

  /** Agrega otra fila de pago, eligiendo por defecto un medio no usado aún. */
  addSplitRow(): void {
    const methods = this.payMethods();
    const used = new Set(this.splitRows().map((r) => r.method));
    const next =
      methods.find((m) => !used.has(m.label))?.label ??
      methods[0]?.label ??
      'Efectivo';
    this.splitRows.update((rows) => [...rows, { method: next, amount: null }]);
  }

  removeSplitRow(i: number): void {
    this.splitRows.update((rows) => rows.filter((_, idx) => idx !== i));
  }

  setSplitMethod(i: number, method: string): void {
    this.splitRows.update((rows) =>
      rows.map((r, idx) => (idx === i ? { ...r, method } : r))
    );
  }

  setSplitAmount(i: number, amount: number | null): void {
    const v = amount == null || isNaN(amount) ? null : Math.max(0, amount);
    this.splitRows.update((rows) =>
      rows.map((r, idx) => (idx === i ? { ...r, amount: v } : r))
    );
  }

  /** Atajo "poner el resto": asigna a esta fila el monto que falta para cuadrar. */
  fillRemaining(i: number): void {
    this.setSplitAmount(
      i,
      fillRemainingAmount(this.chargeTotal(), this.splitRows(), i)
    );
  }

  /** Desglose de pagos a persistir/mostrar (solo filas con monto > 0). null =
   *  pago con un solo medio. */
  private splitPaymentsList(): { method: string; amount: number }[] | null {
    return this.splitMode() ? splitPaymentsList(this.splitRows()) : null;
  }

  private toIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /** Convierte las líneas del carrito al shape que persiste la orden. */
  private toOrderItems(): OrderItem[] {
    return this.cart.lines().map((l) => ({
      productId: l.productId,
      name: l.name,
      price: l.price,
      quantity: l.quantity,
      total: l.total,
      photo: l.photo,
      sku: l.sku,
      size: l.size,
      variantId: l.variantId,
      variantName: l.variantName,
      tierTitle: l.tierTitle,
      addons: l.addons,
      isCustom: l.isCustom,
      description: l.description,
    }));
  }

  async charge(): Promise<void> {
    if (this.cart.isEmpty() || this.isCharging()) return;
    // Pago dividido: no cobrar hasta que los montos cuadren con el total.
    if (this.splitMode() && !this.splitBalanced()) return;

    // Revalida contra el stock limitado antes de crear la orden: una venta en
    // tienda nace completada y descuenta stock en el acto (CAT-164).
    const over = linesOverStock(this.cart.lines());
    if (over.length) {
      const names = over
        .map((l) => (l.variantName ? `${l.name} · ${l.variantName}` : l.name))
        .join(', ');
      this.toast.warning(
        `Llegaste al límite de stock de ${names}. Ajustá las cantidades para cobrar.`
      );
      return;
    }

    // VE (doble moneda): no persistir una venta con total_bs=0 porque la tasa
    // del día todavía no cargó (loadRates hace un round-trip al abrir /pos).
    // Una orden 'completed' con total_bs=0 no la corrige el backfill de
    // pendientes → subcontaría Bs para siempre. Pedimos reintentar.
    const totalBs = this.chargeTotalBs();
    if (this.tenantCurrency.showDualCurrency() && totalBs <= 0) {
      // Si la carga falló, el reintento que pide el aviso tiene que servir.
      if (this.offline.online() && !this.rateStore.isLoading()) this.rateStore.loadRates();
      // Offline sin tasa espejada: "probá en un momento" sería mentira — la
      // tasa no va a llegar hasta que vuelva la red.
      this.toast.error(
        (this.offline.online()
          ? 'Cargando la tasa del día, probá de nuevo en un momento.'
          : 'Sin conexión y sin tasa del día guardada: reconectá para poder cobrar en bolívares.') as unknown as Exception
      );
      return;
    }

    // Una venta en tienda nace cerrada (completada): descuenta stock y genera el
    // recibo, igual que "Registrar venta".
    const orderData = {
      name: this.cart.customerName() || WALK_IN_NAME,
      phone: this.cart.customerPhone() || undefined,
      // Datos de factura del cliente (cédula/RIF + dirección, opcionales).
      nit: this.cart.customerNit() || undefined,
      shippingAddress: this.cart.customerAddress() || undefined,
      comments: this.cart.note() || undefined,
      status: 'completed' as OrderStatus,
      products: this.toOrderItems(),
      totalUsd: this.chargeTotal(),
      totalBs,
      deliveryDate: this.toIsoDate(new Date()),
      paymentMethod: this.methodLabel() || undefined,
      // Pago dividido/mixto: desglose por medio (null = pago con un solo medio).
      payments: this.splitPaymentsList(),
      shippingFee: this.shipping() || undefined,
      // Venta de mostrador: marca el origen (métricas/devoluciones) y la imputa a
      // la caja abierta (si la hay) para el arqueo.
      source: 'pos',
      posCashSessionId: this.caja.openSessionId(),
      // Cupón aplicado: la DB lo valida, recorta el monto y suma el uso.
      ...(this.cart.coupon() && this.cart.discountAmount() > 0
        ? {
            discountCode: this.cart.coupon()!.code,
            discountAmount: Math.round(this.cart.discountAmount() * 100) / 100,
            discountLabel: this.cart.coupon()!.label,
          }
        : {}),
    };

    // F2 (CAT-85): sin conexión, la venta va a la cola local y se sincroniza
    // sola al volver la red. El recibo sale igual (sin número de orden).
    if (!this.offline.online()) {
      await this.chargeOffline(orderData, totalBs);
      return;
    }

    this.isCharging.set(true);
    try {
      const result = await this.orderStore.createOrder(orderData);
      await result.fold(
        async (error) => {
          // La red se cayó entre que abrió el modal y confirmó el cobro:
          // misma cola offline en vez de perder la venta. `navigator.onLine`
          // de respaldo por si el mensaje del motor no está contemplado.
          if (isNetworkError(error) || !navigator.onLine) {
            this.offline.online.set(false);
            await this.chargeOffline(orderData, totalBs);
            return;
          }
          this.toast.error(error as unknown as Exception);
          this.isCharging.set(false);
        },
        async (order) => {
          // Snapshot del comprobante ANTES de vaciar el carrito. Usa el MISMO
          // total_bs que se persistió (no recalcula: si la tasa cambia durante
          // el createOrder, el recibo debe coincidir con la DB).
          this.lastSale.set(
            this.buildReceipt(order.orderNumber ?? order.id ?? null, totalBs)
          );
          this.lastOrder.set(order);
          this.lastSaleOffline.set(false);
          this.toast.success('Venta cobrada ✓');
          // Si la venta se imputó a una caja, refresca su arqueo.
          if (this.caja.hasOpenSession()) this.caja.refresh();
          this.finishSale();
        }
      );
    } catch {
      this.toast.error('Error inesperado al cobrar' as unknown as Exception);
      this.isCharging.set(false);
    }
  }

  /** F2 (CAT-85): cobra sin conexión — encola la venta con uuid idempotente,
   *  genera el recibo local (sin número) y deja el sync para el reconnect. */
  private async chargeOffline(
    orderData: QueuedSale['order'],
    totalBs: number
  ): Promise<void> {
    this.isCharging.set(true);
    try {
      await this.offline.enqueue(orderData);
      this.lastSale.set(this.buildReceipt(null, totalBs));
      this.lastOrder.set(null);
      this.lastSaleOffline.set(true);
      this.toast.success('Venta guardada sin conexión ✓');
      this.finishSale();
    } catch {
      this.toast.error(
        'No se pudo guardar la venta en este dispositivo' as unknown as Exception
      );
      this.isCharging.set(false);
    }
  }

  /** Cierre común del cobro (online u offline): limpia carrito y abre éxito. */
  private finishSale(): void {
    this.cart.clear();
    this.shipping.set(0);
    this.amountReceived.set(null);
    this.disableSplit();
    this.showCobrar.set(false);
    this.showSuccess.set(true);
    this.isCharging.set(false);
  }

  /** F1 (CAT-85): siembra los stores desde el espejo local cuando no hay red. */
  private async hydrateFromCache(): Promise<void> {
    const snap = await this.offline.loadSnapshot();
    if (!snap) return;
    if (
      Array.isArray(snap.products) &&
      snap.products.length > 0 &&
      this.productStore.productList().products.length === 0
    ) {
      this.productStore.set(ProductList.from(snap.products as Product[]));
    }
    if (snap.config) this.configStore.hydrate(snap.config as EcommerceConfig);
    if (snap.rate) this.rateStore.hydrate(snap.rate as ExchangeRate);
  }

  /** Arma el comprobante desde el carrito ANTES de vaciarlo. `totalBs` es el
   *  mismo valor persistido en la orden (no se recalcula, para que el recibo
   *  coincida con la DB aunque la tasa cambie durante el createOrder). */
  private buildReceipt(number: number | null, totalBs: number): PosSaleReceipt {
    const lines = this.cart.lines().map((l) => ({
      label:
        l.variantName || l.size
          ? `${l.name} · ${l.variantName ?? l.size}`
          : l.name,
      qty: l.quantity,
      total: l.total,
    }));
    return {
      number,
      dateStr: new Date().toLocaleString('es-ES', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      customer: this.cart.customerName(),
      phone: this.cart.customerPhone(),
      nit: this.cart.customerNit(),
      address: this.cart.customerAddress(),
      lines,
      subtotal: this.cart.subtotal(),
      discount: this.cart.discountAmount(),
      shipping: this.shipping(),
      adjustAmount: this.adjustAmount(),
      total: this.chargeTotal(),
      totalBs,
      tax: this.buildTaxLine(this.chargeTotal()),
      method: this.methodLabel(),
      payments: this.splitPaymentsList(),
      // El efectivo recibido / vuelto solo aplica al cobro con un medio único.
      received: this.splitMode() ? null : this.amountReceived(),
      change: this.splitMode() ? 0 : this.change(),
    };
  }

  /** CAT-84: desglose fiscal del impuesto incluido en `total` —
   *  base = total/(1+rate), IVA = total − base. Null = sin impuesto. */
  private buildTaxLine(
    total: number
  ): { label: string; amount: number; base: number } | null {
    const cfg = this.configStore.config();
    // Number(): numeric(5,2) puede llegar como string según el serializador.
    const rate = Number(cfg?.taxRate ?? 0);
    if (!rate || rate <= 0 || total <= 0) return null;
    const name = cfg?.taxLabel?.trim() || 'IVA';
    const base = total / (1 + rate / 100);
    return {
      label: `${name} ${+rate.toFixed(2)}%`,
      amount: total - base,
      base,
    };
  }

  /** Cierra la pantalla de éxito para empezar otra venta. */
  newSale(): void {
    this.showSuccess.set(false);
    this.lastSale.set(null);
    this.amountReceived.set(null);
  }

  /** Abre el comprobante en una ventana e invoca la impresión del navegador
   *  (formato ticket 80 mm). Usa el encabezado/pie/logo de la Configuración. */
  /** Etiquetas del comprobante en el idioma activo. El ticket (HTML/ESC-POS)
   *  y el texto de WhatsApp se generan fuera de las plantillas Angular, así
   *  que no pasan por el pipe transloco. */
  private receiptLabels() {
    const t = (key: string) => this.transloco.translate(key);
    return {
      subtotal: t('Subtotal'),
      discount: t('Descuento'),
      shipping: t('Envío'),
      surcharge: t('Recargo'),
      total: t('Total').toUpperCase(),
      totalBs: t('Total Bs'),
      payment: t('Pago'),
      received: t('Recibido'),
      change: t('Vuelto'),
      receipt: t('Comprobante'),
      qty: t('Cant.'),
      detail: t('Detalle'),
      // Etiqueta del documento según el país (cédula/RIF, DNI/CUIT, RUT…).
      nit: this.documentLabel(),
      taxBase: t('Base imponible'),
    };
  }

  async printReceipt(): Promise<void> {
    const sale = this.lastSale();
    if (!sale) return;
    const t = this.settings.ticket();
    const cs = this.cs();
    const L = this.receiptLabels();

    // Si hay una impresora térmica conectada por USB, imprimir por ESC-POS.
    if (this.posPrinter.connected()) {
      const ok = await this.posPrinter.printReceipt(
        {
          header: t.header,
          footer: t.footer,
          currency: cs,
          number: sale.number,
          dateStr: sale.dateStr,
          customer: sale.customer,
          nit: sale.nit || undefined,
          nitLabel: L.nit,
          address: sale.address || undefined,
          lines: sale.lines,
          subtotal: sale.subtotal,
          discount: sale.discount,
          shipping: sale.shipping,
          adjustAmount: sale.adjustAmount,
          method: sale.method,
          total: sale.total,
          totalBs: sale.totalBs,
          tax: sale.tax ? { ...sale.tax, baseLabel: L.taxBase } : undefined,
          received: sale.received,
          change: sale.change,
          labels: L,
        },
        this.settings.printer().width
      );
      if (ok) {
        this.toast.success('Recibo enviado a la impresora ✓');
        return;
      }
      // Si falló (se desconectó), cae al recibo por navegador.
    }
    // Tamaño configurable (Configuración → Tickets): ticket angosto (58/80 mm)
    // u hoja con layout de factura (media carta / carta).
    const format = t.format ?? '80';
    const html =
      format === 'media-carta' || format === 'carta'
        ? this.sheetReceiptHtml(sale, format)
        : this.ticketReceiptHtml(sale, format);
    const w = window.open('', '_blank', 'width=380,height=640');
    if (!w) {
      this.toast.error(
        'Permití las ventanas emergentes para imprimir el recibo' as unknown as Exception
      );
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    // Dar tiempo a que renderice el logo/estilos antes de imprimir.
    setTimeout(() => w.print(), 250);
  }

  private escHtml(s: string): string {
    return s.replace(
      /[&<>]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string
    );
  }

  /** Recibo angosto estilo ticket (58 u 80 mm) para la impresión del navegador. */
  private ticketReceiptHtml(sale: PosSaleReceipt, width: '58' | '80'): string {
    const t = this.settings.ticket();
    const cs = this.cs();
    const L = this.receiptLabels();
    const esc = (s: string) => this.escHtml(s);
    const money = (n: number) => `${cs}${n.toFixed(2)}`;
    const mm = width === '58' ? '58mm' : '80mm';
    const fs = width === '58' ? '10.5px' : '12px';
    const fsTot = width === '58' ? '11.5px' : '13px';
    const rows = sale.lines
      .map(
        (l) =>
          `<div class="r"><span>${l.qty}× ${esc(l.label)}</span><span>${money(l.total)}</span></div>`
      )
      .join('');
    return `<!doctype html><html><head><meta charset="utf-8"><title>Recibo</title>
      <style>
        @page { margin: 0; }
        body { width: ${mm}; margin: 0 auto; padding: 5mm 4mm; font-family: 'Courier New', monospace; font-size: ${fs}; color: #000; }
        .c { text-align: center; }
        .logo { max-width: 60%; max-height: 40px; display: block; margin: 0 auto 6px; }
        .hd { font-weight: 700; white-space: pre-wrap; margin-bottom: 6px; }
        .rule { border-top: 1px dashed #000; margin: 6px 0; }
        .r { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
        .tot { font-weight: 700; font-size: ${fsTot}; }
        .ft { margin-top: 8px; white-space: pre-wrap; }
        .meta { font-size: .92em; }
      </style></head><body>
      ${t.printLogo && t.logo ? `<img class="logo" src="${t.logo}" alt="logo">` : ''}
      ${t.header ? `<div class="c hd">${esc(t.header)}</div>` : ''}
      <div class="c meta">${esc(sale.dateStr)}${sale.number != null ? ` · #${sale.number}` : ''}</div>
      ${sale.customer ? `<div class="c meta">${esc(sale.customer)}</div>` : ''}
      ${sale.nit ? `<div class="c meta">${esc(L.nit)}: ${esc(sale.nit)}</div>` : ''}
      ${sale.address ? `<div class="c meta">${esc(sale.address)}</div>` : ''}
      <div class="rule"></div>
      ${rows}
      <div class="rule"></div>
      <div class="r"><span>${esc(L.subtotal)}</span><span>${money(sale.subtotal)}</span></div>
      ${sale.discount > 0 ? `<div class="r"><span>${esc(L.discount)}</span><span>-${money(sale.discount)}</span></div>` : ''}
      ${sale.shipping > 0 ? `<div class="r"><span>${esc(L.shipping)}</span><span>${money(sale.shipping)}</span></div>` : ''}
      ${sale.adjustAmount ? `<div class="r"><span>${sale.adjustAmount > 0 ? esc(L.surcharge) : esc(L.discount)} (${esc(sale.method)})</span><span>${sale.adjustAmount > 0 ? '+' : '-'}${money(Math.abs(sale.adjustAmount))}</span></div>` : ''}
      ${sale.tax ? `<div class="r meta"><span>${esc(L.taxBase)}</span><span>${money(sale.tax.base)}</span></div><div class="r meta"><span>${esc(sale.tax.label)}</span><span>${money(sale.tax.amount)}</span></div>` : ''}
      <div class="r tot"><span>${esc(L.total)}</span><span>${money(sale.total)}</span></div>
      ${sale.totalBs > 0 ? `<div class="r tot"><span>${esc(L.totalBs)}</span><span>Bs. ${sale.totalBs.toFixed(2)}</span></div>` : ''}
      ${
        sale.payments && sale.payments.length
          ? `<div class="r"><span>${esc(L.payment)}</span><span></span></div>` +
            sale.payments
              .map(
                (p) =>
                  `<div class="r meta"><span>· ${esc(p.method)}</span><span>${money(p.amount)}</span></div>`
              )
              .join('')
          : sale.method
            ? `<div class="r"><span>${esc(L.payment)}</span><span>${esc(sale.method)}</span></div>`
            : ''
      }
      ${sale.received != null ? `<div class="r"><span>${esc(L.received)}</span><span>${money(sale.received)}</span></div><div class="r"><span>${esc(L.change)}</span><span>${money(sale.change)}</span></div>` : ''}
      ${t.footer ? `<div class="c ft">${esc(t.footer)}</div>` : ''}
      </body></html>`;
  }

  /** Recibo en hoja (media carta / carta) con layout de factura: encabezado con
   *  logo, tabla de artículos y bloque de totales. Mismos datos que el ticket. */
  private sheetReceiptHtml(
    sale: PosSaleReceipt,
    format: 'media-carta' | 'carta'
  ): string {
    const t = this.settings.ticket();
    const cs = this.cs();
    const L = this.receiptLabels();
    const esc = (s: string) => this.escHtml(s);
    const money = (n: number) => `${cs}${n.toFixed(2)}`;
    const page = format === 'carta' ? 'letter' : 'A5';
    const fs = format === 'carta' ? '13px' : '12px';
    const rows = sale.lines
      .map(
        (l) =>
          `<tr><td class="qty">${l.qty}</td><td>${esc(l.label)}</td><td class="amt">${money(l.total)}</td></tr>`
      )
      .join('');
    const totalRow = (
      label: string,
      value: string,
      cls = ''
    ) => `<tr class="${cls}"><td>${label}</td><td class="amt">${value}</td></tr>`;
    let totals = totalRow(esc(L.subtotal), money(sale.subtotal));
    if (sale.discount > 0)
      totals += totalRow(esc(L.discount), '-' + money(sale.discount));
    if (sale.shipping > 0)
      totals += totalRow(esc(L.shipping), money(sale.shipping));
    if (sale.adjustAmount)
      totals += totalRow(
        `${sale.adjustAmount > 0 ? esc(L.surcharge) : esc(L.discount)} (${esc(sale.method)})`,
        (sale.adjustAmount > 0 ? '+' : '-') + money(Math.abs(sale.adjustAmount))
      );
    if (sale.tax) {
      totals += totalRow(esc(L.taxBase), money(sale.tax.base), 'muted');
      totals += totalRow(esc(sale.tax.label), money(sale.tax.amount), 'muted');
    }
    totals += totalRow(esc(L.total), money(sale.total), 'grand');
    if (sale.totalBs > 0)
      totals += totalRow(esc(L.totalBs), 'Bs. ' + sale.totalBs.toFixed(2), 'grand');
    if (sale.payments && sale.payments.length) {
      totals += totalRow(esc(L.payment), '');
      for (const p of sale.payments)
        totals += totalRow('· ' + esc(p.method), money(p.amount), 'muted');
    } else if (sale.method) {
      totals += totalRow(esc(L.payment), esc(sale.method));
    }
    if (sale.received != null) {
      totals += totalRow(esc(L.received), money(sale.received));
      totals += totalRow(esc(L.change), money(sale.change));
    }
    return `<!doctype html><html><head><meta charset="utf-8"><title>Recibo</title>
      <style>
        @page { size: ${page} portrait; margin: 14mm; }
        body { margin: 0; font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; font-size: ${fs}; color: #111; }
        .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 14px; }
        .hd { font-weight: 700; white-space: pre-wrap; font-size: 1.1em; }
        .logo { max-height: 56px; max-width: 160px; }
        .meta { color: #555; font-size: .9em; margin-bottom: 14px; }
        table { width: 100%; border-collapse: collapse; }
        .items th { text-align: left; font-size: .75em; text-transform: uppercase; letter-spacing: .06em; color: #666; border-bottom: 1px solid #bbb; padding: 4px 6px; }
        .items td { padding: 5px 6px; border-bottom: 1px solid #e4e4e4; }
        .items .qty, .items th.qty { width: 3em; }
        .amt { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .totals { width: 55%; margin: 12px 0 0 auto; }
        .totals td { padding: 3px 6px; }
        .totals .muted td { color: #777; font-size: .9em; }
        .totals .grand td { font-weight: 700; font-size: 1.15em; border-top: 1px solid #bbb; padding-top: 6px; }
        .ft { margin-top: 24px; text-align: center; white-space: pre-wrap; color: #333; }
      </style></head><body>
      <div class="top">
        <div class="hd">${t.header ? esc(t.header) : ''}</div>
        ${t.printLogo && t.logo ? `<img class="logo" src="${t.logo}" alt="logo">` : ''}
      </div>
      <div class="meta">${esc(L.receipt)}${sale.number != null ? ` #${sale.number}` : ''} · ${esc(sale.dateStr)}${sale.customer ? ` · ${esc(sale.customer)}` : ''}${sale.nit ? ` · ${esc(L.nit)}: ${esc(sale.nit)}` : ''}${sale.address ? `<br>${esc(sale.address)}` : ''}</div>
      <table class="items">
        <thead><tr><th class="qty">${esc(L.qty)}</th><th>${esc(L.detail)}</th><th class="amt">${esc(L.total)}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <table class="totals">${totals}</table>
      ${t.footer ? `<div class="ft">${esc(t.footer)}</div>` : ''}
      </body></html>`;
  }

  /** Se guardó el teléfono al enviar la factura: el recibo también lo muestra. */
  onSaleContact(order: Order): void {
    this.lastOrder.set(order);
    this.lastSale.update(
      (s) => s && { ...s, phone: order.phone ?? '', customer: order.name }
    );
  }

  // ── Helpers de presentación ──────────────────────────────────────────────
  private iconForMethod(name: string): string {
    const n = name.toLowerCase();
    if (/efectivo|cash|contado/.test(n)) return 'banknote';
    if (/tarjeta|card|crédito|credito|débito|debito/.test(n)) return 'credit-card';
    if (/móvil|movil|zelle|pago/.test(n)) return 'smartphone';
    return 'wallet';
  }

  /** Etiqueta corta del stock para el chip de la tarjeta de producto. `text` es
   *  la key i18n (KEY-AS-TEXT) y `params` los valores a interpolar en la plantilla
   *  vía el pipe `transloco`. */
  stockLabel(p: Product): {
    text: string;
    tone: 'ok' | 'low' | 'out';
    params?: Record<string, unknown>;
  } {
    if (p.isSoldOut) return { text: 'Agotado', tone: 'out' };
    const n = this.stockNum(p);
    if (n == null) return { text: 'Disponible', tone: 'ok' };
    if (n <= 0) return { text: 'Sin stock', tone: 'out' };
    if (n <= 5) return { text: 'Quedan {count}', tone: 'low', params: { count: n } };
    return { text: '{count} en stock', tone: 'ok', params: { count: n } };
  }
}
