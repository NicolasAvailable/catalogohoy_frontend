import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { EcommerceConfigStore, TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TenantStore } from '@catalogohoy/tenant';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import {
  FormBuilder,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Product, ProductStore, publicStockOf, variantStock } from '@catalogohoy/product';
import { RateStore, RateType } from '@catalogohoy/rate';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { whiteSpacesValidator } from '@shared/presenter';
import {
  ButtonComponent,
  CardComponent,
  DatepickerComponent,
  IconComponent,
  InputNumberComponent,
  InputPhoneComponent,
  InputTextComponent,
  SelectComponent,
  SelectItemDirective,
  SelectSelectedItemDirective,
  TextareaComponent,
  UploaderComponent,
  DialogService,
  ConfirmDialogService,
} from '@ui';
import {
  CreditInstallment,
  Order,
  OrderAdjustment,
  OrderItem,
  OrderItemAddon,
  OrderStatus,
  CustomerPaymentProof,
  PaymentEvidence,
} from '../../../domain/order';
import { isVentaFeatureEnabled } from '../../../domain/venta-feature';
import { OrderStore } from '../../../infrastructure/order.store';
import { OrderService } from '../../../infrastructure/order.service';
import { OrderAssigneesService } from '../../../infrastructure/order-assignees.service';
import { OrderStageStore } from '../../../infrastructure/order-stage.store';
import { behaviorOf, OrderStatusDef, OrderStatusKey } from '../../../domain/order-stage';
import { openOrderStagesEditor } from '../../components/order-stages-modal/order-stages-modal';
import { OrderImportDraftService } from '../../../infrastructure/order-import-draft.service';
import {
  OrderCustomer,
  OrderCustomerService,
} from '../../../infrastructure/order-customer.service';

/** Un adicional del catálogo (pool global), con su foto para mostrarlo como
 *  mini-producto en el selector y los chips del alta manual de órdenes. */
interface CatalogAddon {
  id: string;
  name: string;
  price: number;
  photo: string | null;
}

@Component({
  selector: 'lib-order-save',
  standalone: true,
  imports: [
    DatePipe,
    DecimalPipe,
    ReactiveFormsModule,
    FormsModule,
    RouterLink,
    TranslocoPipe,
    CardComponent,
    InputTextComponent,
    TextareaComponent,
    ButtonComponent,
    IconComponent,
    InputNumberComponent,
    SelectComponent,
    SelectItemDirective,
    SelectSelectedItemDirective,
    DatepickerComponent,
    InputPhoneComponent,
    UploaderComponent,
  ],
  templateUrl: './order-save.html',
  styleUrl: './order-save.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class OrderSave implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toastService = inject(ToastService);
  public readonly orderStore = inject(OrderStore);
  public readonly stageStore = inject(OrderStageStore);
  private readonly importDraft = inject(OrderImportDraftService);
  public readonly productStore = inject(ProductStore);
  public readonly rateStore = inject(RateStore);
  private readonly configStore = inject(EcommerceConfigStore);
  public readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly orderService = inject(OrderService);

  /** Vendedores con comisión de la tienda (CAT-87) y el elegido para esta venta. */
  public readonly sellers = signal<{ id: string; name: string; isActive: boolean; commissionPct: number }[]>([]);
  public readonly sellerId = signal<string | null>(null);

  /** Responsable de la orden: alguien del equipo (dueño o miembro aceptado). */
  public readonly assignees = inject(OrderAssigneesService);
  public readonly assignedUserId = signal<number | null>(null);
  /** El equipo + el responsable actual aunque ya no esté en el equipo, para
   *  no perderlo al editar. */
  public readonly assigneeOptions = computed(() => {
    const opts = this.assignees.list().map((p) => ({
      id: p.id,
      label: p.isOwner ? `${p.name} (dueño)` : p.name,
    }));
    const current = this.assignedUserId();
    if (current != null && !opts.some((o) => o.id === current)) {
      opts.push({ id: current, label: 'Persona que ya no está en el equipo' });
    }
    return opts;
  });
  /** Activos + el de la orden (aunque esté inactivo), para no perderlo al editar. */
  public readonly sellerOptions = computed(() =>
    this.sellers()
      .filter((s) => s.isActive || s.id === this.sellerId())
      .map((s) => ({ id: s.id, label: `${s.name} (${s.commissionPct}%)` }))
  );
  // Prices/totals are expressed in the catalog's reference (display) currency:
  // VE shows its chosen reference (USD '$' or EUR '€') with the Bs. column
  // alongside; every other country shows its local currency.
  public readonly cs = computed(
    () =>
      this.tenantCurrency.displaySymbol() ||
      this.configStore.config()?.currencySymbol ||
      '$'
  );
  private readonly permissions = inject(TeamPermissionsStore);
  protected readonly canEditOrder = computed(() => this.permissions.isOwner() || this.permissions.can()('ordenes', 'edit'));

  /** ISO country (lowercase) used to preselect the phone input's country code,
   *  matching the catalog's configured country. Defaults to Venezuela. */
  protected readonly defaultPhoneCountry = computed(() =>
    (this.configStore.config()?.countryCode || 'VE').toLowerCase()
  );

  /** Beta cerrada: la tarjeta de "Evidencia de pago" (y el resto de la venta en
   *  tienda) solo se muestra para los tenants del allowlist mientras la
   *  validamos. Los demás catálogos ven el alta de orden sin cambios. */
  protected readonly ventaFeatureEnabled = computed(() =>
    isVentaFeatureEnabled(this.tenantStore.tenantId())
  );

  private static readonly CUSTOM_PRODUCT_ID = '__custom__';

  public readonly selectableProducts = computed(() => {
    const real = this.productStore.productList().products;
    const customOption = {
      id: OrderSave.CUSTOM_PRODUCT_ID,
      name: 'Otros',
      price: 0,
      photos: [] as string[],
      isWholesale: false,
      wholesaleTiers: [] as { title: string; price: number }[],
      outOfStock: false,
    };
    // Los agotados se listan (para que se entienda por qué no aparecen) pero
    // deshabilitados: no se puede agregar a una orden algo sin existencia.
    return [
      customOption,
      ...real.map((p) => ({ ...p, outOfStock: OrderSave.isOutOfStock(p) })),
    ];
  });

  /** Agotado con la misma regla que la tarjeta del catálogo: marcado como
   *  "Agotado" o sin unidades (tallas/variantes incluidas). `null` = ilimitado. */
  private static isOutOfStock(p: Product): boolean {
    if (p.isSoldOut) return true;
    const total = publicStockOf(p);
    return total !== null && total <= 0;
  }

  public readonly form = inject(FormBuilder).group({
    name: ['', [Validators.required, whiteSpacesValidator()]],
    phone: [''],
    // Datos del cliente que se guardan en su ficha (Clientes) para la
    // próxima compra: cédula/RIF (orders.nit), dirección y apodo.
    document: [''],
    address: [''],
    nickname: [''],
    comments: [''],
    status: ['pending' as OrderStatus],
    // Default: today. Admin can pick any date via the datepicker.
    deliveryDate: [new Date() as Date | null, [Validators.required]],
    // Manual orders mirror the public-catalog checkout: the admin picks
    // which method the customer paid with so the order list shows it.
    paymentMethod: [''],
    // Admin-only proof-of-payment note (goes with `paymentEvidenceImages`).
    paymentEvidenceNote: [''],
  });

  /** Active payment methods from the catalog config — same source the
   *  public checkout uses. Inactive methods stay hidden so the manual
   *  order form mirrors what's currently advertised in the catalog. */
  public readonly orderPaymentMethods = computed(() =>
    this.configStore.paymentMethodsList().filter((m) => m.isActive)
  );

  /** Valor reactivo del método de pago. El form control no es signal, así que lo
   *  espejamos para que los computed que dependen del ajuste (ej. `totalBs`)
   *  reaccionen cuando el usuario cambia de método. */
  public readonly paymentMethodValue = toSignal(
    this.form.controls.paymentMethod.valueChanges,
    { initialValue: this.form.controls.paymentMethod.value }
  );

  /** Status del form como signal (para el estado propio elegido). */
  private readonly statusValue = toSignal(this.form.controls.status.valueChanges, {
    initialValue: this.form.controls.status.value,
  });

  /** Estado propio de la tienda elegido (Despacho, Revisión...). */
  private readonly stageId = signal<string | null>(null);
  /** Estado propio con el que se cargó la orden (edición). */
  private loadedStageId: string | null = null;
  /** CAT-220: la orden se cargó completada (ya cobrada). No se editan sus
   *  ítems ni montos; guardar solo cambia el estado. */
  protected readonly completedLock = signal(false);

  /** Estados visibles de la tienda (+ el de la orden si está oculto). */
  public readonly statusDefs = computed(() => {
    const visible = this.stageStore.visibleDefs();
    const current = this.stageStore.def(this.selectedKey());
    return current && current.hidden ? [...visible, current] : visible;
  });

  /** Estado propio vigente: si el usuario elige un estado base distinto al
   *  comportamiento del estado propio, la orden sale de él. */
  public readonly selectedStageId = computed(() => {
    const id = this.stageId();
    if (!id) return null;
    const def = this.stageStore.def(`stage:${id}`);
    if (!def) return id;
    return def.baseStatus === this.statusValue() ? id : null;
  });

  /** Clave del estado elegido (base o `stage:<id>`). */
  public readonly selectedKey = computed<OrderStatusKey>(() => {
    const id = this.selectedStageId();
    return id ? `stage:${id}` : (this.statusValue() as OrderStatusKey);
  });

  /** Qué hace el estado elegido, en una línea. */
  public readonly selectedHint = computed(() => {
    const b = behaviorOf(this.statusValue() ?? 'pending');
    if (!b.countsAsSale) return 'No cuenta como venta ni descuenta stock.';
    if (b.paid) return 'Descuenta stock y se marca como pagada.';
    if (b.deductsStock) return 'Descuenta stock, queda por cobrar.';
    return 'Cuenta como venta, no descuenta stock todavía.';
  });

  private readonly dialogService = inject(DialogService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly customerService = inject(OrderCustomerService);

  // --- Buscador de clientes guardados ---------------------------------------
  /** Texto del buscador de clientes. */
  public readonly customerQuery = signal('');
  public readonly customerResults = signal<OrderCustomer[]>([]);
  public readonly isSearchingCustomers = signal(false);
  /** Ya se buscó con el texto actual (para mostrar "sin resultados"). */
  public readonly customerSearched = signal(false);
  /** Cliente elegido del buscador (para el chip "Cliente guardado"). */
  public readonly selectedCustomer = signal<OrderCustomer | null>(null);
  private customerSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private customerSearchSeq = 0;

  onCustomerQuery(value: string) {
    this.customerQuery.set(value);
    this.customerSearched.set(false);
    if (this.customerSearchTimer) clearTimeout(this.customerSearchTimer);
    if (value.trim().length < 2) {
      this.customerResults.set([]);
      this.isSearchingCustomers.set(false);
      return;
    }
    this.isSearchingCustomers.set(true);
    this.customerSearchTimer = setTimeout(() => this.runCustomerSearch(value), 250);
  }

  private async runCustomerSearch(term: string) {
    const seq = ++this.customerSearchSeq;
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) {
      this.isSearchingCustomers.set(false);
      return;
    }
    const result = await this.customerService.search(Number(tenantId), term);
    // Una búsqueda más nueva ya salió: esta respuesta llegó tarde.
    if (seq !== this.customerSearchSeq) return;
    this.isSearchingCustomers.set(false);
    this.customerSearched.set(true);
    result.fold(
      () => this.customerResults.set([]),
      (list) => this.customerResults.set(list)
    );
  }

  /** Rellena los datos de la orden con el cliente elegido. */
  pickCustomer(c: OrderCustomer) {
    const f = this.form.controls;
    f.name.setValue(c.name ?? '');
    f.phone.setValue(c.phone ?? '');
    f.document.setValue(c.document ?? '');
    f.address.setValue(c.address ?? '');
    f.nickname.setValue(c.nickname ?? '');
    this.selectedCustomer.set(c);
    this.customerQuery.set('');
    this.customerResults.set([]);
    this.customerSearched.set(false);
  }

  /** Quita el cliente elegido y deja los campos vacíos para uno nuevo. */
  clearCustomer() {
    const f = this.form.controls;
    for (const c of [f.name, f.phone, f.document, f.address, f.nickname]) c.setValue('');
    this.selectedCustomer.set(null);
  }

  /** Completa el apodo desde la ficha del cliente al editar una orden. */
  private async loadNicknameFor(phone: string) {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId || !phone) return;
    const result = await this.customerService.findByPhone(Number(tenantId), phone);
    result.mapRight((c) => {
      if (c?.nickname && !this.form.controls.nickname.value) {
        this.form.controls.nickname.setValue(c.nickname);
      }
    });
  }

  /** Guarda el apodo en la ficha del cliente (best-effort, no bloquea). */
  private async saveCustomerNickname() {
    const phone = (this.form.controls.phone.value || '').trim();
    const nickname = (this.form.controls.nickname.value || '').trim();
    if (!phone || !nickname) return;
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return;
    await this.customerService.saveNickname(Number(tenantId), phone, nickname);
  }

  /** "+ Crear estado": crea uno y lo deja elegido en esta orden. */
  createStage() {
    const ref = openOrderStagesEditor(this.dialogService, true);
    ref?.onClose.subscribe((created?: OrderStatusDef) => {
      if (created) this.selectStatus(created);
    });
  }

  selectStatus(def: OrderStatusDef) {
    this.stageId.set(def.system ? null : def.rowId);
    this.form.controls.status.setValue(def.baseStatus);
  }


  /** Snapshot del ajuste + método con que se CARGÓ la orden (edición). Sirve
   *  para respetar el ajuste guardado y NO recalcularlo desde la config actual
   *  (que pudo cambiar) mientras el usuario no cambie el método de pago. */
  private readonly loadedPaymentMethod = signal<string>('');
  private readonly loadedAdjustment = signal<OrderAdjustment | null>(null);

  /** El cliente pidió pagar A CRÉDITO en el checkout (payment_condition).
   *  Muestra el aviso sobre el Estado para que el comerciante confirme la
   *  orden como "A crédito" con un click informado. */
  public readonly creditRequested = signal(false);
  /** CAT-192: comprobante que subió el comprador en el checkout (solo lectura). */
  public readonly customerProof = signal<CustomerPaymentProof | null>(null);
  public readonly customerProofIsPdf = computed(
    () =>
      this.customerProof()?.contentType === 'application/pdf' ||
      /\.pdf$/i.test(this.customerProof()?.url ?? '')
  );

  /** Borrador del plan de cuotas (CAT-79). Solo aplica con status 'credit';
   *  se persiste como orders.credit_installments. Mismo estilo signal-array
   *  que `products`. */
  public readonly installments = signal<
    { date: Date | null; amount: number | null; paid: boolean }[]
  >([]);

  public addInstallment(): void {
    this.installments.update((list) => {
      // Sugerencia de fecha: 30 días después de la última cuota (o de hoy).
      const last = [...list].reverse().find((c) => c.date)?.date ?? new Date();
      const suggested = new Date(last.getTime() + 30 * 86_400_000);
      return [...list, { date: suggested, amount: null, paid: false }];
    });
  }

  public removeInstallment(index: number): void {
    this.installments.update((list) => list.filter((_, i) => i !== index));
  }

  public onInstallmentDate(index: number, date: Date | null): void {
    this.installments.update((list) =>
      list.map((c, i) => (i === index ? { ...c, date } : c))
    );
  }

  public onInstallmentAmount(index: number, amount: number | null): void {
    this.installments.update((list) =>
      list.map((c, i) => (i === index ? { ...c, amount } : c))
    );
  }

  public toggleInstallmentPaid(index: number): void {
    this.installments.update((list) =>
      list.map((c, i) => (i === index ? { ...c, paid: !c.paid } : c))
    );
  }

  /** Reparte el total de la orden en partes iguales entre las cuotas (la
   *  última absorbe el redondeo para que la suma cierre exacta). */
  public splitInstallmentsEvenly(): void {
    const n = this.installments().length;
    if (!n) return;
    const total = this.calculateTotal();
    const base = Math.floor((total / n) * 100) / 100;
    const last = Math.round((total - base * (n - 1)) * 100) / 100;
    this.installments.update((list) =>
      list.map((c, i) => ({ ...c, amount: i === n - 1 ? last : base }))
    );
  }

  public readonly installmentsSum = computed(() =>
    this.installments().reduce((acc, c) => acc + (c.amount ?? 0), 0)
  );

  /** Hint suave: hay montos cargados pero no cuadran con el total. */
  public readonly installmentsMismatch = computed(() => {
    const sum = this.installmentsSum();
    if (sum <= 0) return false;
    return Math.abs(sum - this.calculateTotal()) > 0.01;
  });

  /** Payload jsonb del plan: solo cuotas con fecha, solo si la orden queda a
   *  crédito. null limpia el plan (p.ej. al cobrar y pasar a completada). */
  private buildInstallmentsPayload(): CreditInstallment[] | null {
    if (this.form.controls.status.value !== 'credit') return null;
    const list = this.installments()
      .filter((c) => c.date instanceof Date)
      .map((c) => ({
        dueDate: this.toIsoDate(c.date as Date),
        amount: c.amount != null && c.amount > 0 ? c.amount : null,
        paid: c.paid === true,
      }));
    return list.length ? list : null;
  }


  public readonly id = input<string | undefined>(undefined);
  /** When opened as "Registrar venta" (route query `?mode=venta`) the screen
   *  defaults the order to `completed` (a closed in-store sale → genera recibo
   *  y descuenta stock) and relabels the UI. Otherwise it's the normal manual
   *  order flow. */
  /** True when opened as "Registrar venta" (route `create?mode=venta`). Read
   *  from the query param in ngOnInit (no componentInputBinding dependency). */
  protected readonly isVenta = signal(false);
  public readonly products = signal<OrderItem[]>([]);
  /** POS: monto en efectivo que entrega el cliente; el cambio se calcula solo.
   *  Solo se usa en el form (calculadora para dar el vuelto); no se persiste. */
  public readonly amountReceived = signal<number | null>(null);
  public readonly change = computed(() => {
    const r = this.amountReceived();
    if (r == null || r === 0) return 0;
    // El cliente paga el bruto (subtotal + envío); la comisión es un costo del
    // vendedor, así que el vuelto se calcula sobre lo que el cliente entrega.
    return r - this.grossTotal();
  });
  /** Admin-only proof-of-payment images (transfer screenshots, receipts).
   *  Uploaded via <ui-uploader> to the same storage the product gallery uses;
   *  the note lives in the `paymentEvidenceNote` form control. */
  public readonly paymentEvidenceImages = signal<string[]>([]);
  /** Soft cap so a sale can't accumulate an unbounded gallery of proofs. */
  public readonly evidenceMaxImages = 6;
  /** Lightbox: which evidence image is open in the big preview (null = closed). */
  public readonly evidencePreviewUrl = signal<string | null>(null);
  public readonly isCreate = signal<boolean>(true);
  /** Al editar: unidades que la orden YA tiene descontadas, por unidad de
   *  stock (producto|variante|talla). Se suman a lo disponible porque al
   *  guardar la base primero las repone y después descuenta lo nuevo. */
  private readonly heldStock = signal<Map<string, number>>(new Map());
  /** Nombre legible de cada unidad de stock que la orden tiene descontada. */
  private readonly heldLabels = signal<Map<string, string>>(new Map());
  /** Al editar: cantidades con las que se abrió la orden si su estado ya
   *  descontaba stock (si no, 0). Solo se bloquea lo que se AGREGA por encima
   *  de esto, para no trabar órdenes viejas que ya venían descuadradas. */
  private readonly baselineQty = signal<Map<string, number>>(new Map());
  public readonly isSubmitting = signal<boolean>(false);
  public readonly selectedRateType = signal<RateType>('bcv_usd');
  /** Envío/flete del alta manual (lo paga el cliente). Se suma al total. */
  public readonly shippingFee = signal<number>(0);
  /** Comisión (opcional) que paga el VENDEDOR: un costo suyo que se RESTA del
   *  total y no se le muestra al cliente. Puede cargarse como monto fijo o como
   *  porcentaje sobre el subtotal de productos. */
  public readonly commissionMode = signal<'fixed' | 'percent'>('fixed');
  public readonly commissionAmount = signal<number>(0);
  public readonly commissionPercent = signal<number>(0);
  /** Monto resuelto de la comisión (lo que efectivamente se resta y se guarda). */
  public readonly effectiveCommission = computed(() => {
    if (this.commissionMode() === 'percent') {
      const pct = Math.min(100, Math.max(0, this.commissionPercent() || 0));
      return (this.productsSubtotal() * pct) / 100;
    }
    return Math.max(0, this.commissionAmount() || 0);
  });
  /** Método de envío original de la orden (si vino del checkout público), para
   *  preservar su nombre al editar en vez de pisarlo con "Envío". */
  private readonly originalShippingMethod = signal<{
    name: string;
    type: 'pickup' | 'delivery' | 'shipping';
    fee: number;
  } | null>(null);
  /** Opción de envío elegida: '' = sin envío, un id de método del catálogo, o
   *  '__manual__' para cargar un monto libre (flete/comisión). */
  public readonly shippingSelection = signal<string>('');
  /** Opciones del selector de envío: los métodos ACTIVOS del catálogo (Editar
   *  catálogo → Envío, mismos que ve el checkout) + la opción de monto manual. */
  public readonly shippingOptions = computed<
    {
      value: string;
      name: string;
      fee: number;
      type: 'pickup' | 'delivery' | 'shipping';
      kind: 'catalog' | 'manual';
    }[]
  >(() => {
    const methods = (this.configStore.config()?.shippingMethods ?? []).filter(
      (m) => m.isActive
    );
    const opts = methods.map((m) => ({
      value: m.id,
      name: m.name,
      fee: m.fee ?? 0,
      type: m.type,
      kind: 'catalog' as const,
    }));
    return [
      ...opts,
      {
        value: '__manual__',
        name: 'Otro (monto manual)',
        fee: 0,
        type: 'shipping' as const,
        kind: 'manual' as const,
      },
    ];
  });

  /** Opciones del envío para el selector de tarjetas (estilo "Estado de la
   *  orden"): "Sin envío" + métodos del catálogo + monto manual. */
  public readonly shippingChoices = computed<
    { value: string; name: string; fee: number; kind: 'none' | 'catalog' | 'manual' }[]
  >(() => [
    { value: '', name: 'Sin envío', fee: 0, kind: 'none' },
    ...this.shippingOptions().map((o) => ({
      value: o.value,
      name: o.name,
      fee: o.fee,
      kind: o.kind,
    })),
  ]);

  public readonly exchangeRate = computed(() => {
    const rate = this.rateStore.rate();
    if (!rate) return 0;
    const rateMap: Record<string, number> = {
      bcv_usd: rate.bcv_usd ?? 0,
      bcv_eur: rate.bcv_eur ?? 0,
      custom: rate.custom_rate ?? 0,
    };
    return rateMap[this.selectedRateType()] ?? 0;
  });

  /** Total en bolívares = total (USD) × tasa activa. Reactivo: se recalcula solo
   *  al editar cantidades/precios/envío/comisión o cambiar la tasa (antes era un
   *  signal que solo se refrescaba con un botón "Recalcular" → al editar un
   *  pedido el USD se actualizaba pero el Bs quedaba viejo). */
  public readonly totalBs = computed(
    () => this.calculateTotal() * this.exchangeRate()
  );

  public readonly rateOptions: {
    label: string;
    value: RateType;
    icon: string;
  }[] = [
    { label: 'Dólar BCV', value: 'bcv_usd', icon: 'dollar-sign' },
    { label: 'Euro BCV', value: 'bcv_eur', icon: 'euro' },
    { label: 'Personalizada', value: 'custom', icon: 'settings-2' },
  ];

  ngOnInit(): void {
    this.stageStore.load();
    // Prime tenant currency cache (localStorage → DB fallback) and load the
    // list of payment methods configured by the tenant so the selector can
    // populate.
    this.tenantStore.getTenantIdAsync().then((tid) => {
      if (tid) {
        this.tenantCurrency.load(tid);
        this.configStore.loadPaymentMethods(String(tid));
        // Config del catálogo: de acá sale countryCode para preseleccionar
        // el país del input de teléfono (sin esto queda el fallback VE).
        this.configStore.loadConfig(String(tid));
        this.orderService.listSellers(tid).then((list) => this.sellers.set(list));
        this.assignees.load(tid, true);
      }
    });

    // Cargar tasas de cambio
    this.rateStore.loadRates().then(() => {
      const rate = this.rateStore.rate();
      if (rate) {
        this.selectedRateType.set(rate.active_rate);
      }
    });

    // Cargar productos primero, luego la orden (para que el select tenga opciones)
    this.productStore.productList$().then(() => {
      const orderId = this.id();
      if (orderId) {
        this.isCreate.set(false);
        // Descartá cualquier draft de import rancio (si el usuario importó y en
        // vez de guardar se fue a editar otra orden).
        this.importDraft.consume();
        this.loadOrder(orderId);
      } else {
        this.prefillFromImport();
      }
    });

    // Registrar venta: el modo lo indica el query param ?mode=venta. Una venta
    // en tienda nace cerrada (completada) para generar el recibo y descontar
    // stock de una vez.
    this.isVenta.set(
      this.route.snapshot.data['mode'] === 'venta' ||
        this.route.snapshot.queryParamMap.get('mode') === 'venta'
    );
    if (this.isVenta() && !this.id()) {
      this.form.controls.status.setValue('completed');
    }
  }

  private async loadOrder(id: string) {
    const result = await this.orderStore.getOrderById(Number(id));
    if (result) {
      this.setValuesForm(result);
    }
  }

  /** Si venimos del import de Excel (hub "Importar orden"), consume el draft:
   *  matchea cada línea contra el catálogo (SKU y luego nombre) y precarga los
   *  productos + el cliente. Las líneas sin match quedan como ítem libre. */
  private prefillFromImport(): void {
    const draft = this.importDraft.consume();
    if (!draft) return;

    const catalog = this.productStore.productList().products;
    const bySku = new Map<string, (typeof catalog)[number]>();
    const byName = new Map<string, (typeof catalog)[number]>();
    for (const p of catalog) {
      if (p.sku) bySku.set(this.normKey(p.sku), p);
      byName.set(this.normKey(p.name), p);
    }

    let matched = 0;
    let custom = 0;
    const items: OrderItem[] = draft.lines.map((line) => {
      const hit =
        (line.sku ? bySku.get(this.normKey(line.sku)) : undefined) ??
        byName.get(this.normKey(line.name));
      const price = line.price || hit?.price || 0;
      if (hit) {
        matched++;
        return {
          productId: hit.id,
          name: hit.name,
          price,
          quantity: line.quantity,
          total: price * line.quantity,
          photo: hit.photos?.[0],
          isCustom: false,
        };
      }
      custom++;
      return {
        productId: OrderSave.CUSTOM_PRODUCT_ID,
        name: line.name,
        price,
        quantity: line.quantity,
        total: price * line.quantity,
        isCustom: true,
        description: line.sku || '',
      };
    });

    this.products.set(items);
    if (draft.client.name) this.form.controls.name.setValue(draft.client.name);
    if (draft.client.phone) this.form.controls.phone.setValue(draft.client.phone);
    // Doc (CI/RIF) y dirección del encabezado → sus campos del cliente.
    if (draft.client.doc) this.form.controls.document.setValue(draft.client.doc);
    if (draft.client.address) this.form.controls.address.setValue(draft.client.address);

    this.toastService.success(
      `Orden cargada: ${items.length} productos (${matched} del catálogo, ${custom} libres). Revisá y guardá.`
    );
  }

  private normKey(s: string): string {
    return s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .trim();
  }

  /** Format a Date as "YYYY-MM-DD" in local time. `toISOString()` would
   *  shift by the timezone offset and can land on a different calendar day. */
  private toIsoDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private setValuesForm(order: Order) {
    this.form.controls.name.setValue(order.name);
    this.form.controls.phone.setValue(order.phone || '');
    this.form.controls.document.setValue(order.nit || '');
    this.form.controls.address.setValue(order.shippingAddress || '');
    if (order.phone) void this.loadNicknameFor(order.phone);
    this.form.controls.comments.setValue(order.comments || '');
    this.stageId.set(order.stageId ?? null);
    this.loadedStageId = order.stageId ?? null;
    this.form.controls.status.setValue(order.status);
    this.completedLock.set(order.status === 'completed');
    this.form.controls.paymentMethod.setValue(order.paymentMethod || '');
    this.loadedPaymentMethod.set(order.paymentMethod || '');
    this.loadedAdjustment.set(order.paymentAdjustment ?? null);
    this.creditRequested.set(
      order.paymentCondition === 'credit' && order.status === 'pending'
    );
    this.form.controls.paymentEvidenceNote.setValue(
      order.paymentEvidence?.note || ''
    );
    this.paymentEvidenceImages.set(order.paymentEvidence?.images ?? []);
    this.customerProof.set(order.customerPaymentProof ?? null);
    if (order.deliveryDate) {
      // Parse "YYYY-MM-DD" as local date (avoid the UTC-shift that new Date(iso) causes).
      const [y, m, d] = order.deliveryDate.split('-').map(Number);
      this.form.controls.deliveryDate.setValue(new Date(y, m - 1, d));
    }
    // Plan de cuotas guardado (mismo parseo local que deliveryDate).
    this.installments.set(
      (order.creditInstallments ?? []).map((c) => {
        const [cy, cm, cd] = c.dueDate.split('-').map(Number);
        return {
          date: new Date(cy, cm - 1, cd),
          amount: c.amount ?? null,
          paid: c.paid === true,
        };
      })
    );

    const loadedDeducts = behaviorOf(order.status).deductsStock;
    const held = new Map<string, number>();
    const labels = new Map<string, string>();
    const applied =
      order.stockApplied ?? (loadedDeducts ? order.products : []);
    for (const l of applied) {
      const k = OrderSave.stockKey(l.productId, l.variantId, l.size);
      held.set(k, (held.get(k) ?? 0) + (Number(l.quantity) || 0));
    }
    // stock_applied no trae nombres: se toman de las filas de la orden.
    for (const l of order.products) {
      const k = OrderSave.stockKey(l.productId, l.variantId, l.size);
      if (held.has(k) && !labels.has(k)) {
        labels.set(k, [l.name, l.variantName, l.size].filter(Boolean).join(' · '));
      }
    }
    this.heldStock.set(held);
    this.heldLabels.set(labels);
    const baseline = new Map<string, number>();
    if (loadedDeducts) {
      for (const l of order.products) {
        const k = OrderSave.stockKey(l.productId, l.variantId, l.size);
        baseline.set(k, (baseline.get(k) ?? 0) + (Number(l.quantity) || 0));
      }
    }
    this.baselineQty.set(baseline);

    const storeProducts = this.productStore.productList().products;
    this.products.set(
      order.products.map((p) => {
        const match = storeProducts.find((sp) => String(sp.id) === String(p.productId));
        return {
          ...p,
          productId: match ? match.id : p.productId,
        };
      })
    );
    const sm = order.shippingMethod ?? null;
    this.originalShippingMethod.set(sm);
    this.shippingFee.set(order.shippingFee ?? sm?.fee ?? 0);
    // La comisión se guarda como monto resuelto: al editar se muestra en modo
    // "monto fijo" con ese valor (el % es una comodidad al crear).
    this.commissionMode.set('fixed');
    this.commissionAmount.set(order.commission ?? 0);
    this.commissionPercent.set(0);
    this.sellerId.set(order.sellerId ?? null);
    this.assignedUserId.set(order.assignedUserId ?? null);
    if (sm) {
      // Mapear al método del catálogo por nombre; si no matchea (manual o
      // método borrado), cae a "Otro" conservando el snapshot original.
      const match = (this.configStore.config()?.shippingMethods ?? []).find(
        (m) => m.isActive && m.name === sm.name
      );
      this.shippingSelection.set(match ? match.id : '__manual__');
    } else {
      this.shippingSelection.set('');
    }
  }

  public addProduct() {
    this.products.update((products) => [
      ...products,
      {
        productId: '',
        name: '',
        price: 0,
        quantity: 1,
        total: 0,
      },
    ]);
  }

  public addCustomProduct() {
    this.products.update((products) => [
      ...products,
      {
        productId: OrderSave.CUSTOM_PRODUCT_ID,
        name: '',
        price: 0,
        quantity: 1,
        total: 0,
        isCustom: true,
        description: '',
      },
    ]);
  }

  public cancelCustomProduct(index: number) {
    this.products.update((products) => {
      const updated = [...products];
      updated[index] = {
        productId: '',
        name: '',
        price: 0,
        quantity: 1,
        total: 0,
        isCustom: false,
        description: undefined,
        productionCost: null,
      };
      return updated;
    });
  }

  public removeProduct(index: number) {
    this.products.update((products) => products.filter((_, i) => i !== index));
  }

  public onProductSelect(index: number, productId: string) {
    if (productId === OrderSave.CUSTOM_PRODUCT_ID) {
      this.products.update((products) => {
        const updated = [...products];
        updated[index] = {
          ...updated[index],
          productId: OrderSave.CUSTOM_PRODUCT_ID,
          name: '',
          price: 0,
          photo: undefined,
          total: 0,
          isCustom: true,
          description: '',
        };
        return updated;
      });
      return;
    }

    const selectedProduct = this.productStore
      .productList()
      .products.find((p) => p.id === productId);

    // Un agotado no se puede agregar (el select ya lo muestra deshabilitado).
    if (selectedProduct && OrderSave.isOutOfStock(selectedProduct)) return;

    if (selectedProduct) {
      const isWholesale =
        selectedProduct.isWholesale && selectedProduct.wholesaleTiers.length > 0;
      const price = isWholesale
        ? selectedProduct.wholesaleTiers[0].price
        : selectedProduct.pricePromotional > 0
          ? selectedProduct.pricePromotional
          : selectedProduct.price;

      this.products.update((products) => {
        const updated = [...products];
        updated[index] = {
          ...updated[index],
          productId: selectedProduct.id,
          name: selectedProduct.name,
          price,
          photo: selectedProduct.photos?.[0],
          total: price * updated[index].quantity,
          isCustom: false,
          productionCost: null,
          // Al mayor arranca en el primer tramo; el select de escala permite
          // cambiarlo (onTierSelect). Producto normal no lleva tramo.
          tierTitle: isWholesale ? selectedProduct.wholesaleTiers[0].title : null,
          // Cambiar de producto descarta variante y adicionales del anterior.
          variantId: null,
          variantName: null,
          addons: null,
        };
        return updated;
      });
    }
  }

  /** Tramos de mayoreo del producto de la fila (vacío si no es al mayor). */
  public getWholesaleTiers(
    productId: string | number
  ): { title: string; price: number }[] {
    const product = this.productStore
      .productList()
      .products.find((p) => p.id === productId);
    return product?.isWholesale ? product.wholesaleTiers ?? [] : [];
  }

  /** Cambia el tramo de mayoreo de la fila: actualiza precio y snapshot.
   *  Preserva los adicionales elegidos (su suma va encima del tramo). */
  public onTierSelect(index: number, tierTitle: string) {
    const row = this.products()[index];
    const tier = this.getWholesaleTiers(row.productId).find(
      (t) => t.title === tierTitle
    );
    if (!tier) return;
    this.products.update((products) => {
      const updated = [...products];
      const price = tier.price + this.addonsSum(updated[index].addons);
      updated[index] = {
        ...updated[index],
        price,
        tierTitle: tier.title,
        total: price * updated[index].quantity,
      };
      return updated;
    });
  }

  /** Variantes del producto de la fila (vacío si no tiene). */
  public getVariants(
    productId: string | number
  ): {
    id: string;
    name: string;
    price: number;
    photo: string | null;
    outOfStock: boolean;
  }[] {
    const product = this.productStore
      .productList()
      .products.find((p) => p.id === productId);
    if (!product?.isVariant) return [];
    // Misma regla que la venta: una variante sin stock propio descuenta del
    // producto, así que se agota cuando se agota el producto.
    const productStock =
      product.stock === null || product.stock === '' ? null : Number(product.stock);
    return (product.variants ?? []).map((v) => {
      const own = variantStock(v);
      // Con tallas cada talla lleva su stock (null = ilimitada): no se cae al
      // stock del producto para no marcar agotado algo que sí se puede vender.
      const available = v.sizes?.length ? own : own ?? productStock;
      return {
        id: v.id,
        name: v.name,
        price: v.price,
        photo: v.photos?.[0] ?? null,
        outOfStock: product.isSoldOut || (available !== null && available <= 0),
      };
    });
  }

  /** Cambia la variante de la fila (null = Producto original): actualiza
   *  snapshot, foto y unitario (variante + adicionales elegidos). */
  public onVariantSelect(index: number, variantId: string | null) {
    const row = this.products()[index];
    const product = this.productStore
      .productList()
      .products.find((p) => p.id === row.productId);
    if (!product) return;
    const variant = variantId
      ? product.variants?.find((v) => v.id === variantId) ?? null
      : null;
    this.products.update((products) => {
      const updated = [...products];
      const addonsSum = this.addonsSum(updated[index].addons);
      const base = variant
        ? variant.price
        : product.pricePromotional > 0
          ? product.pricePromotional
          : product.price;
      const price = base + addonsSum;
      updated[index] = {
        ...updated[index],
        variantId: variant?.id ?? null,
        variantName: variant?.name ?? null,
        photo: variant?.photos?.[0] ?? product.photos?.[0],
        price,
        total: price * updated[index].quantity,
      };
      return updated;
    });
  }

  /** Clave de deduplicación de un adicional: mismo nombre + precio = el mismo
   *  adicional (aunque esté definido en productos distintos con ids propios). */
  private addonKey(a: { name: string; price: number }): string {
    return `${a.name.trim().toLowerCase()}|${a.price}`;
  }

  /** Pool global de adicionales: unión de los adicionales de TODOS los productos
   *  del catálogo, deduplicados por nombre+precio y ordenados por nombre. Permite
   *  agregar a una orden manual cualquier adicional, no solo los del producto de
   *  la fila. Conserva la foto para mostrarlo como un mini-producto. */
  public readonly allAddons = computed<CatalogAddon[]>(() => {
    const seen = new Map<string, CatalogAddon>();
    for (const product of this.productStore.productList().products) {
      for (const a of product.addons ?? []) {
        const key = this.addonKey(a);
        if (!seen.has(key)) {
          seen.set(key, {
            id: a.id,
            name: a.name,
            price: a.price,
            photo: a.photo ?? null,
          });
        }
      }
    }
    return [...seen.values()].sort((x, y) => x.name.localeCompare(y.name));
  });

  /** Adicionales del pool global que la fila aún NO tiene (opciones del
   *  selector "Agregar adicional"). Se compara por nombre+precio para que un
   *  adicional ya agregado no vuelva a ofrecerse. */
  public availableAddons(index: number): CatalogAddon[] {
    const selected = new Set(
      (this.products()[index]?.addons ?? []).map((a) => this.addonKey(a))
    );
    return this.allAddons().filter((a) => !selected.has(this.addonKey(a)));
  }

  /** Foto del adicional para mostrar en el chip. El snapshot de la orden solo
   *  guarda nombre+precio, así que la imagen se resuelve del pool global. */
  public addonPhoto(addon: { name: string; price: number }): string | null {
    return (
      this.allAddons().find((a) => this.addonKey(a) === this.addonKey(addon))
        ?.photo ?? null
    );
  }

  /** Agrega a la fila un adicional elegido en el selector del pool global. */
  public onAddonAdd(index: number, addonId: string | null): void {
    if (!addonId) return;
    const addon = this.allAddons().find((a) => a.id === addonId);
    if (!addon) return;
    if (this.products()[index]?.addons?.some((a) => a.id === addon.id)) return;
    this.onAddonToggle(index, addon);
  }

  /** Contribución de los adicionales al unitario: Σ precio × cantidad (la
   *  cantidad ausente cuenta como 1). */
  private addonsSum(addons: OrderItemAddon[] | null | undefined): number {
    return (addons ?? []).reduce(
      (sum, a) => sum + a.price * (a.quantity ?? 1),
      0
    );
  }

  /** Marca/desmarca un adicional de la fila: actualiza el snapshot y
   *  recalcula el unitario como base (tramo o precio/promo) + adicionales —
   *  el mismo criterio que el checkout del storefront. Al agregar arranca en
   *  cantidad 1. */
  public onAddonToggle(index: number, addon: OrderItemAddon) {
    this.products.update((products) => {
      const updated = [...products];
      const row = updated[index];
      const current = row.addons ?? [];
      const addons = current.some((a) => a.id === addon.id)
        ? current.filter((a) => a.id !== addon.id)
        : [...current, { ...addon, quantity: addon.quantity ?? 1 }];
      const price = this.rowBaseUnitPrice(row) + this.addonsSum(addons);
      updated[index] = {
        ...row,
        addons: addons.length ? addons : null,
        price,
        total: price * row.quantity,
      };
      return updated;
    });
  }

  /** Cantidad actual de un adicional en la fila (1 por defecto). */
  public addonQty(addon: OrderItemAddon): number {
    return addon.quantity ?? 1;
  }

  /** Cambia la cantidad de un adicional (+1 / -1). Bajar de 1 lo quita. */
  public changeAddonQty(index: number, addonId: string | undefined, delta: number) {
    this.products.update((products) => {
      const updated = [...products];
      const row = updated[index];
      const addons = (row.addons ?? [])
        .map((a) =>
          a.id === addonId ? { ...a, quantity: (a.quantity ?? 1) + delta } : a
        )
        .filter((a) => (a.quantity ?? 1) > 0);
      const price = this.rowBaseUnitPrice(row) + this.addonsSum(addons);
      updated[index] = {
        ...row,
        addons: addons.length ? addons : null,
        price,
        total: price * row.quantity,
      };
      return updated;
    });
  }

  /** Precio unitario de la fila SIN adicionales: variante o tramo elegido,
   *  o el precio (promo) actual del producto. Si el producto ya no está en
   *  el store, se deduce restando los adicionales del precio guardado. */
  /** Stock limitado de la unidad que descuenta la fila (producto, variante o
   *  talla). `null` = ilimitado o producto fuera del catálogo. Sigue la misma
   *  regla que la venta: una variante sin stock propio descuenta del producto. */
  private rowAvailable(row: OrderItem): number | null {
    if (row.isCustom) return null;
    const product = this.productStore
      .productList()
      .products.find((p) => p.id === row.productId);
    if (!product) return null;
    const num = (v: unknown): number | null =>
      v === null || v === undefined || v === '' || !Number.isFinite(Number(v))
        ? null
        : Number(v);
    const variant = row.variantId
      ? product.variants?.find((v) => v.id === row.variantId)
      : undefined;
    if (row.size) {
      const sizes = variant ? variant.sizes : product.sizes;
      const size = sizes?.find((sz) => sz.name === row.size);
      if (size) return num(size.stock);
    }
    if (variant) {
      const own = num(variant.stock);
      if (own !== null) return own;
    }
    return num(product.stock);
  }

  private static stockKey(
    productId: string | number | null | undefined,
    variantId?: string | null,
    size?: string | null
  ): string {
    return `${productId ?? ''}|${variantId ?? ''}|${size ?? ''}`;
  }

  /** Por unidad de stock: lo pedido en el form, lo que se puede usar (stock
   *  actual + lo que esta orden ya tiene descontado) y con cuánto se abrió. */
  private readonly stockUsage = computed(() => {
    const held = this.heldStock();
    const baseline = this.baselineQty();
    const used = new Map<
      string,
      { qty: number; available: number; baseline: number; label: string }
    >();
    for (const row of this.products()) {
      const base = this.rowAvailable(row);
      if (base === null) continue;
      const key = OrderSave.stockKey(row.productId, row.variantId, row.size);
      const label = [row.name, row.variantName, row.size].filter(Boolean).join(' · ');
      const entry = used.get(key) ?? {
        qty: 0,
        available: Math.max(0, base) + (held.get(key) ?? 0),
        baseline: baseline.get(key) ?? 0,
        label,
      };
      entry.qty += row.quantity;
      used.set(key, entry);
    }
    return used;
  });

  /** Lo disponible para la fila (null = ilimitado) y si la orden se pasa. */
  public rowStockInfo(row: OrderItem): { available: number; over: boolean } | null {
    if (!row.productId || row.isCustom) return null;
    const e = this.stockUsage().get(
      OrderSave.stockKey(row.productId, row.variantId, row.size)
    );
    if (!e) return null;
    return { available: e.available, over: e.qty > e.available && e.qty > e.baseline };
  }

  /** Nombres de las filas cuya cantidad (sumada por unidad de stock) supera lo
   *  disponible. Al editar solo cuenta lo que se agregó por encima de lo que
   *  la orden ya traía. */
  private rowsOverStock(): string[] {
    return [...this.stockUsage().values()]
      .filter((e) => e.qty > e.available && e.qty > e.baseline)
      .map((e) => `${e.label} (${e.available} disponibles)`);
  }

  private rowBaseUnitPrice(row: OrderItem): number {
    const product = this.productStore
      .productList()
      .products.find((p) => p.id === row.productId);
    if (!product) {
      return row.price - this.addonsSum(row.addons);
    }
    if (row.variantId) {
      const variant = product.variants?.find((v) => v.id === row.variantId);
      if (variant) return variant.price;
    }
    if (row.tierTitle) {
      const tier = product.wholesaleTiers?.find(
        (t) => t.title === row.tierTitle
      );
      if (tier) return tier.price;
    }
    return product.pricePromotional > 0
      ? product.pricePromotional
      : product.price;
  }

  public onCustomNameChange(index: number, name: string) {
    this.products.update((products) => {
      const updated = [...products];
      updated[index] = { ...updated[index], name };
      return updated;
    });
  }

  public onCustomDescriptionChange(index: number, description: string) {
    this.products.update((products) => {
      const updated = [...products];
      updated[index] = { ...updated[index], description };
      return updated;
    });
  }

  public onCustomPriceChange(index: number, price: number) {
    const safePrice = price || 0;
    this.products.update((products) => {
      const updated = [...products];
      updated[index] = {
        ...updated[index],
        price: safePrice,
        total: safePrice * updated[index].quantity,
      };
      return updated;
    });
  }

  /** Costo de producción por unidad del producto adicional (para la ganancia). */
  public onCustomCostChange(index: number, cost: number | null) {
    const safeCost = cost != null && Number.isFinite(cost) && cost > 0 ? cost : null;
    this.products.update((products) => {
      const updated = [...products];
      updated[index] = { ...updated[index], productionCost: safeCost };
      return updated;
    });
  }

  public onQuantityChange(index: number, quantity: number) {
    this.products.update((products) => {
      const updated = [...products];
      updated[index] = {
        ...updated[index],
        quantity: quantity || 1,
        total: updated[index].price * (quantity || 1),
      };
      return updated;
    });
  }

  /** Suma de las líneas de producto (sin envío). */
  public productsSubtotal(): number {
    return this.products().reduce((sum, product) => sum + product.total, 0);
  }

  /** Total de la orden = productos + envío. */
  /** Lo que paga el cliente: subtotal + envío (antes de la comisión del
   *  vendedor). Base del cálculo de cambio del POS. */
  public grossTotal(): number {
    const adj = this.paymentAdjustment();
    return (
      this.productsSubtotal() +
      this.effectiveShippingFee() +
      (adj ? adj.amount : 0)
    );
  }

  /** Total neto que se guarda/muestra: lo que paga el cliente MENOS la comisión
   *  que paga el vendedor (nunca baja de 0). */
  public calculateTotal(): number {
    return Math.max(0, this.grossTotal() - this.effectiveCommission());
  }

  /** Costo de envío que efectivamente se suma al total (0 si no hay envío). */
  public effectiveShippingFee(): number {
    return this.shippingSelection() === '' ? 0 : this.shippingFee() || 0;
  }

  /** Ajuste (descuento/recargo) del método de pago elegido. `amount` es SIGNED:
   *  negativo = descuento (resta del total), positivo = recargo (suma). Se toma
   *  del método configurado en Editar catálogo → Pagos y se aplica sobre el
   *  subtotal de productos. A diferencia de la comisión (costo oculto del
   *  vendedor), esto SÍ se le muestra al cliente como línea en la factura. */
  public paymentAdjustment(): {
    label: string;
    amount: number;
    magnitude: number;
    kind: 'discount' | 'surcharge';
    visible: boolean;
  } | null {
    const name = this.paymentMethodValue();
    if (!name) return null;
    // Edición: si el método no cambió respecto al guardado, respetá el snapshot
    // almacenado (no recalcules desde la config, que pudo cambiar). Así no se
    // pisan totales históricos ni se le inyecta un ajuste a una orden creada sin
    // él (ej. del checkout público). Recalcula solo al cambiar de método.
    if (!this.isCreate() && name === this.loadedPaymentMethod()) {
      return this.loadedAdjustment();
    }
    const method = this.configStore
      .paymentMethodsList()
      .find((m) => m.name === name);
    const d = method?.details ?? {};
    const type = d['__adjustType'];
    // Tolerá coma decimal (norma LatAm/VE): "5,5" → 5.5.
    let value = Number(String(d['__adjustValue'] ?? '').replace(',', '.'));
    if (!type || type === 'none' || !Number.isFinite(value) || value <= 0)
      return null;
    const mode = d['__adjustMode'] || 'percent';
    if (mode === 'percent') value = Math.min(value, 100);
    let magnitude =
      mode === 'percent' ? (this.productsSubtotal() * value) / 100 : value;
    // Un descuento nunca puede dejar el total (productos + envío) en negativo.
    if (type === 'discount') {
      magnitude = Math.min(
        magnitude,
        this.productsSubtotal() + this.effectiveShippingFee()
      );
    }
    if (magnitude <= 0) return null;
    const suffix = mode === 'percent' ? ` (${value}%)` : '';
    const visible = d['__adjustVisible'] !== '0';
    return type === 'discount'
      ? { label: `Descuento · ${name}${suffix}`, amount: -magnitude, magnitude, kind: 'discount', visible }
      : { label: `Cargo adicional · ${name}${suffix}`, amount: magnitude, magnitude, kind: 'surcharge', visible };
  }

  public setCommissionMode(mode: 'fixed' | 'percent'): void {
    this.commissionMode.set(mode);
  }

  /** Monto fijo de la comisión (no baja de 0). */
  public onCommissionAmountChange(value: number): void {
    this.commissionAmount.set(Math.max(0, value || 0));
  }

  /** Porcentaje de la comisión (0–100). */
  public onCommissionPercentChange(value: number): void {
    this.commissionPercent.set(Math.min(100, Math.max(0, value || 0)));
  }

  /** Cambia la opción de envío. Un método del catálogo precarga su costo
   *  (editable para esta orden); "Otro" deja el monto libre; vacío = sin envío. */
  public onShippingSelectionChange(value: string | null): void {
    const sel = value ?? '';
    this.shippingSelection.set(sel);
    if (sel === '') {
      this.shippingFee.set(0);
      return;
    }
    if (sel === '__manual__') return; // el admin escribe el monto
    const method = (this.configStore.config()?.shippingMethods ?? []).find(
      (m) => m.id === sel
    );
    if (method) this.shippingFee.set(method.fee ?? 0);
  }

  /** Actualiza el monto de envío (no baja de 0). Tanto el total en la moneda de
   *  referencia como el de Bs. se recalculan solos (ambos son reactivos). */
  public onShippingFeeChange(value: number): void {
    this.shippingFee.set(Math.max(0, value || 0));
  }

  /** Snapshot de envío para guardar según la opción elegida: vacío = null;
   *  un método del catálogo = su nombre/tipo con el costo (posiblemente
   *  ajustado); "Otro" con monto > 0 = etiqueta "Envío" (o el método original
   *  al editar una orden del catálogo). */
  private buildShippingMethod(): {
    name: string;
    type: 'pickup' | 'delivery' | 'shipping';
    fee: number;
  } | null {
    const sel = this.shippingSelection();
    if (sel === '') return null;
    const fee = this.shippingFee() || 0;
    if (sel === '__manual__') {
      if (fee <= 0) return null;
      const original = this.originalShippingMethod();
      return original ? { ...original, fee } : { name: 'Envío', type: 'shipping', fee };
    }
    const method = (this.configStore.config()?.shippingMethods ?? []).find(
      (m) => m.id === sel
    );
    if (method) return { name: method.name, type: method.type, fee };
    const original = this.originalShippingMethod();
    return original ? { ...original, fee } : null;
  }

  public async onRateTypeChange(rateType: RateType) {
    this.selectedRateType.set(rateType);
    // `totalBs` es computed sobre `exchangeRate()` (que depende de
    // `selectedRateType`), así que se recalcula solo al cambiar la tasa.
    const result = await this.rateStore.updateActiveRate(rateType);
    result.fold(
      (error: string) => {
        this.toastService.error(new Exception(error));
      },
      () => {
        this.toastService.success('Tasa activa actualizada');
      }
    );
  }

  /** <ui-uploader> finished uploading: append the new URL(s) up to the cap. */
  public onEvidenceUploaded(value: string | string[]): void {
    const incoming = Array.isArray(value) ? value : [value];
    this.paymentEvidenceImages.update((imgs) => {
      const room = this.evidenceMaxImages - imgs.length;
      return room <= 0 ? imgs : [...imgs, ...incoming.slice(0, room)];
    });
  }

  /** Remove one proof-of-payment image from the list. Does not delete the
   *  uploaded file from storage (same behaviour as the product gallery). */
  public removeEvidenceImage(url: string): void {
    this.paymentEvidenceImages.update((imgs) => imgs.filter((u) => u !== url));
  }

  /** Open the big preview (lightbox) for a proof-of-payment image. */
  public openEvidencePreview(url: string): void {
    this.evidencePreviewUrl.set(url);
  }

  public closeEvidencePreview(): void {
    this.evidencePreviewUrl.set(null);
  }

  /** Builds the PaymentEvidence to persist, or null when the admin left both
   *  the note and the images empty (keeps the column null for plain orders). */
  private buildPaymentEvidence(): PaymentEvidence | null {
    const note = (this.form.controls.paymentEvidenceNote.value || '').trim();
    const images = this.paymentEvidenceImages();
    if (!note && images.length === 0) return null;
    return { note: note || undefined, images };
  }

  /** Lo que la base devolvería al inventario si se guarda así: lo que la
   *  orden tiene descontado y ya no estaría en ella (fila quitada, cantidad
   *  menor o un estado que no descuenta). Vacío al crear. */
  private stockToReturn(status: OrderStatus): { label: string; qty: number }[] {
    if (this.isCreate()) return [];
    const after = new Map<string, number>();
    if (behaviorOf(status).deductsStock) {
      for (const row of this.products()) {
        if (!row.productId || row.isCustom) continue;
        const k = OrderSave.stockKey(row.productId, row.variantId, row.size);
        after.set(k, (after.get(k) ?? 0) + (Number(row.quantity) || 0));
      }
    }
    const labels = this.heldLabels();
    const out: { label: string; qty: number }[] = [];
    for (const [k, qty] of this.heldStock()) {
      const back = qty - (after.get(k) ?? 0);
      if (back > 0) out.push({ label: labels.get(k) || 'Producto', qty: back });
    }
    return out;
  }

  /** Modal "¿Devolver al inventario estos productos?". Solo si el catálogo
   *  devuelve stock (switch en Estados); con el switch apagado nunca se
   *  devuelve y no se pregunta. true = devolver, false = no devolver,
   *  null = cerró el modal (no se guarda), undefined = no hacía falta. */
  private async askReturnStock(status: OrderStatus): Promise<boolean | null | undefined> {
    if (!this.stageStore.returnsStock()) return undefined;
    const items = this.stockToReturn(status);
    if (!items.length) return undefined;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const list = items
      .map((i) => `<li><b>${i.qty}</b> × ${esc(i.label)}</li>`)
      .join('');
    return new Promise((resolve) => {
      let answered = false;
      this.confirmDialog
        .info({
          headerLabel: '¿Devolver al inventario estos productos?',
          contentLabel:
            `Al guardar, estos productos salen de la orden:<ul class="list-disc pl-6 my-3">${list}</ul>` +
            '¿Los sumamos de nuevo al stock? Si no volvieron físicamente, elige "No devolver".',
          acceptLabel: 'Sí, devolver',
          rejectLabel: 'No devolver',
        })
        .subscribe({
          next: (r) => {
            answered = true;
            resolve(r.isRight());
          },
          complete: () => {
            if (!answered) resolve(null);
          },
        });
    });
  }

  /** Orden completada (CAT-220): solo se guarda el cambio de estado, sin
   *  tocar ítems, montos ni datos del cliente. */
  private async saveStatusOnly() {
    const newStatus = this.form.controls.status.value as OrderStatus;
    const stageId = this.selectedStageId() ?? null;
    if (newStatus === 'completed' && stageId === this.loadedStageId) {
      this.router.navigate(['/admin/orders']);
      return;
    }
    const returnStock = await this.askReturnStock(newStatus);
    if (returnStock === null) return;
    this.isSubmitting.set(true);
    const result = await this.orderStore.updateOrderStatus(
      Number(this.id()),
      'completed',
      newStatus,
      stageId,
      returnStock
    );
    result.fold(
      (error) => {
        this.toastService.error(error as unknown as Exception);
        this.isSubmitting.set(false);
      },
      () => {
        this.toastService.success('Estado actualizado');
        this.router.navigate(['/admin/orders']);
      }
    );
  }

  public async save() {
    if (this.completedLock()) {
      await this.saveStatusOnly();
      return;
    }
    if (this.form.invalid) {
      this.toastService.error(
        'Por favor completa los campos requeridos' as unknown as Exception
      );
      return;
    }

    if (this.products().length === 0) {
      this.toastService.error(
        'Debes agregar al menos un producto' as unknown as Exception
      );
      return;
    }

    // Una orden que descuenta stock (nueva o editada) no puede pedir más
    // unidades de las que hay (CAT-164). Si no, la base descuenta hasta 0 y al
    // quitarlas después las "devuelve" y aparece stock que no existe.
    if (behaviorOf(this.statusValue() ?? 'pending').deductsStock) {
      const over = this.rowsOverStock();
      if (over.length) {
        this.toastService.warning(
          `Llegaste al límite de stock de ${over.join(', ')}. Ajustá las cantidades para guardar la orden.`
        );
        return;
      }
    }

    const returnStock = await this.askReturnStock(
      this.form.controls.status.value as OrderStatus
    );
    if (returnStock === null) return;

    this.isSubmitting.set(true);

    const delivery = this.form.controls.deliveryDate.value;
    const orderData = {
      name: this.form.controls.name.value as string,
      phone: this.form.controls.phone.value || undefined,
      // Cédula/RIF y dirección del cliente: van en la orden y el trigger
      // los copia a su ficha en Clientes.
      nit: (this.form.controls.document.value || '').trim() || null,
      shippingAddress: (this.form.controls.address.value || '').trim() || null,
      comments: this.form.controls.comments.value || undefined,
      status: this.form.controls.status.value as OrderStatus,
      // Solo se toca el estado propio si la orden tenía uno o se eligió uno.
      stageId: this.selectedStageId() ?? (this.loadedStageId ? null : undefined),
      products: this.products(),
      totalUsd: this.calculateTotal(),
      totalBs: this.totalBs(),
      deliveryDate: delivery ? this.toIsoDate(delivery) : undefined,
      paymentMethod: this.form.controls.paymentMethod.value || undefined,
      paymentEvidence: this.buildPaymentEvidence(),
      shippingFee: this.effectiveShippingFee(),
      commission: this.effectiveCommission(),
      sellerId: this.sellerId(),
      assignedUserId: this.assignedUserId(),
      paymentAdjustment: this.paymentAdjustment(),
      shippingMethod: this.buildShippingMethod(),
      creditInstallments: this.buildInstallmentsPayload(),
    };

    try {
      if (this.isCreate()) {
        const result = await this.orderStore.createOrder(orderData);
        result.fold(
          (error) => {
            this.toastService.error(error as unknown as Exception);
            this.isSubmitting.set(false);
          },
          () => {
            void this.saveCustomerNickname();
            this.toastService.success(
              this.isVenta()
                ? 'Venta registrada exitosamente'
                : 'Orden creada exitosamente'
            );
            this.router.navigate(['/admin/orders']);
          }
        );
      } else {
        const result = await this.orderStore.updateOrder({
          id: Number(this.id()),
          ...orderData,
          returnStock,
        });
        result.fold(
          (error) => {
            this.toastService.error(error as unknown as Exception);
            this.isSubmitting.set(false);
          },
          () => {
            void this.saveCustomerNickname();
            this.toastService.success('Orden actualizada exitosamente');
            this.router.navigate(['/admin/orders']);
          }
        );
      }
    } catch {
      this.toastService.error('Error inesperado' as unknown as Exception);
      this.isSubmitting.set(false);
    }
  }
}
