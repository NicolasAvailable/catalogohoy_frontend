import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnDestroy,
  OnInit,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { EcommerceConfigStore, TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TenantStore } from '@catalogohoy/tenant';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import {
  ButtonComponent,
  ConfirmDialogService,
  DatepickerComponent,
  DialogService,
  dialogConfig,
  EmptyListComponent,
  IconComponent,
  ImageComponent,
  InputSearchComponent,
  MenuComponent,
  MenuItem,
  SelectComponent,
  SelectItemDirective,
  SelectSelectedItemDirective,
  StackedDayChartComponent,
  TabHeader,
  TooltipDirective, ModuleEmptyComponent } from '@ui';
import { PlanStore } from '@catalogohoy/plan';
import { OrderDetailModal } from '../../components/order-detail-modal/order-detail-modal';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { ApexOptions, NgApexchartsModule } from 'ng-apexcharts';
import {
  debounceTime,
  distinctUntilChanged,
  Subject,
  Subscription,
} from 'rxjs';
import { RateStore } from '@catalogohoy/rate';
import {
  creditAgeDays,
  effectiveOrderBs,
  isCreditOverdue,
  nextInstallment,
  Order,
  OrderItem,
  OrderStatus,
  overdueInstallment,
} from '../../../domain/order';
import {
  BASE_STATUS_META,
  dailyStatusSeries,
  defaultProfitStatusKeys,
  filterOrdersByStatusKeys,
  NEW_STAGE_KEY,
  OrderStatusDef,
  OrderStatusKey,
  resolveStatusKey,
  statusKeyOf,
} from '../../../domain/order-stage';
import { OrderStageStore } from '../../../infrastructure/order-stage.store';
import { openOrderStagesEditor } from '../../components/order-stages-modal/order-stages-modal';
import { OrderBoardComponent } from '../../components/order-board/order-board';
import { isVentaFeatureEnabled } from '../../../domain/venta-feature';
import { orderLineNetFactor, orderPriceAdjustment } from '../../../domain/order-profit';
import {
  CreditSummaryRow,
  OrderService,
} from '../../../infrastructure/order.service';
import { OrderPdfService } from '../../../infrastructure/order-pdf.service';
import { OrderExcelService } from '../../../infrastructure/order-excel.service';
import { OrderImportExportHubComponent } from '../order-import-export/order-import-export-hub';
import { OrderRealtimeService } from '../../../infrastructure/order-realtime.service';
import { OrderStore } from '../../../infrastructure/order.store';
import { OrderSellerNamesService } from '../../../infrastructure/order-seller-names.service';
import { OrderAssigneesService } from '../../../infrastructure/order-assignees.service';

type FilterTab = {
  label: string;
  value: OrderStatusKey | 'all';
  /** Color (hex) del punto, igual al del badge del estado. */
  color?: string;
};
/** Órdenes como tabla o como tablero (columnas por estado). */
type OrderViewMode = 'list' | 'board';
const VIEW_MODE_KEY = 'orders.viewMode';
/** Estados elegidos para la ganancia de Métricas (por tienda). */
const PROFIT_STATUSES_KEY = 'orders.profitStatuses';
type OrderBy = 'date_asc' | 'date_desc' | 'total_asc' | 'total_desc';
/** Presets del selector de rango del tab de Métricas. */
type MetricsPreset = 'today' | 'last_7' | 'last_30' | 'last_90' | 'custom';

@Component({
  selector: 'lib-order-list',
  standalone: true,
  imports: [ModuleEmptyComponent,
    CommonModule,
    FormsModule,
    TranslocoPipe,
    IconComponent,
    ButtonComponent,
    DatepickerComponent,
    EmptyListComponent,
    InputSearchComponent,
    ImageComponent,
    MenuComponent,
    SelectComponent,
    SelectItemDirective,
    SelectSelectedItemDirective,
    TooltipDirective,
    StackedDayChartComponent,
    PaginatorModule,
    NgApexchartsModule,
    OrderImportExportHubComponent,
    OrderBoardComponent,
  ],
  templateUrl: './order-list.html',
  styleUrl: './order-list.css',
  host: {
    class: 'flex-1 flex flex-col min-h-0',
  },
})
export class OrderListComponent implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly dialogService = inject(DialogService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly toastService = inject(ToastService);
  public readonly orderStore = inject(OrderStore);
  public readonly stageStore = inject(OrderStageStore);
  private readonly configStore = inject(EcommerceConfigStore);
  public readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly orderPdf = inject(OrderPdfService);
  private readonly orderExcel = inject(OrderExcelService);
  private readonly rateStore = inject(RateStore);
  private readonly orderService = inject(OrderService);
  public readonly sellerNames = inject(OrderSellerNamesService);
  /** Responsables (equipo) para mostrar "Responsable: Ana" y filtrar. */
  public readonly assignees = inject(OrderAssigneesService);
  /** Filtro por responsable: 'all' = todas, 'none' = sin asignar, o users.id. */
  public readonly assigneeFilter = signal<number | 'none' | 'all'>('all');
  public readonly assigneeFilterOptions = computed(() => [
    { value: 'all' as const, label: 'Todos los responsables' },
    { value: 'none' as const, label: 'Sin asignar' },
    ...this.assignees.list().map((p) => ({ value: p.id, label: p.name })),
  ]);
  private readonly planStore = inject(PlanStore);
  private readonly supabase = SupabaseClientProvider.getInstance();

  /** Bs a mostrar por orden: pendientes a la tasa ACTUAL, el resto su snapshot.
   *  Ver {@link effectiveOrderBs}. */
  public orderBs(order: Order): number {
    return effectiveOrderBs(order, this.rateStore.rateValue());
  }
  // Primary "Total" column symbol = the catalog's reference/display currency.
  // For Venezuela that's the chosen reference (USD '$' or EUR '€'); for every
  // other country it's the local currency (DOP 'RD$', MXN '$', COP '$'…),
  // because there display == product currency. `order.totalUsd` is always
  // stored in this reference currency.
  public readonly cs = computed(
    () =>
      this.tenantCurrency.displaySymbol() ||
      this.configStore.config()?.currencySymbol ||
      '$'
  );

  // Whether to render the second "Total Bs" column. Gated on the tenant's
  // dual-currency flag (true only for Venezuela-style catalogs), NOT the
  // country code — so a non-VE catalog never shows bolivars.
  public readonly showBs = computed(() => this.tenantCurrency.showDualCurrency());

  /** Umbral de días para considerar "vencida" una orden a crédito SIN cuotas.
   *  Fase 2 (CAT-79) lo hace configurable por usuario
   *  (users.credit_reminder_days); mientras tanto, el default del feature. */
  private readonly CREDIT_THRESHOLD_DAYS = 7;

  /** Todas las órdenes a crédito del tenant (query liviana aparte de la
   *  paginación). Alimenta la barra "por cobrar" del filtro A crédito. */
  private readonly creditSummary = signal<CreditSummaryRow[] | null>(null);

  public readonly creditStats = computed(() => {
    if (this.selectedFilter() !== 'credit') return null;
    const rows = this.creditSummary();
    if (!rows) return null;
    const overdue = rows.filter((r) =>
      isCreditOverdue(
        {
          status: 'credit',
          createdAt: r.createdAt,
          creditInstallments: r.creditInstallments,
        },
        this.CREDIT_THRESHOLD_DAYS
      )
    ).length;
    return {
      count: rows.length,
      totalUsd: rows.reduce((acc, r) => acc + r.totalUsd, 0),
      overdue,
    };
  });

  private async refreshCreditSummary(): Promise<void> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return;
    const res = await this.orderService.getCreditSummary(tenantId);
    // Ante error se conserva el último valor (la barra simplemente no cambia).
    res.mapRight((rows) => this.creditSummary.set(rows));
  }

  /** Chip de cobranza de una fila a crédito (null para otros estados).
   *  Prioridad: cuota vencida (rojo) → antigüedad sobre umbral sin cuotas
   *  (ámbar) → próxima cuota / antigüedad (gris). */
  public creditChip(
    order: Order
  ): { kind: 'due' | 'next' | 'age'; tone: string; date?: string; days?: number } | null {
    if (order.status !== 'credit') return null;
    const due = overdueInstallment(order);
    if (due) return { kind: 'due', tone: 'due', date: this.shortDate(due.dueDate) };
    const age = creditAgeDays(order);
    const hasInstallments = !!order.creditInstallments?.length;
    if (!hasInstallments && age > this.CREDIT_THRESHOLD_DAYS) {
      return { kind: 'age', tone: 'warn', days: age };
    }
    const next = nextInstallment(order);
    if (next) return { kind: 'next', tone: 'ok', date: this.shortDate(next.dueDate) };
    return { kind: 'age', tone: 'ok', days: age };
  }

  /** El cliente pidió pagar A CRÉDITO en el checkout y la orden sigue
   *  pendiente de confirmación. Una vez movida a status 'credit', mandan los
   *  chips de cobranza de arriba. */
  /** Chip del pago en línea con tarjeta (Stripe). null = sin pago en línea. */
  public onlinePaymentChip(order: Order): { label: string; cls: string } | null {
    switch (order.paymentStatus) {
      case 'paid':
        return { label: 'Pagado con tarjeta', cls: 'bg-green-50 text-green-700' };
      case 'pending':
        return { label: 'Pago con tarjeta pendiente', cls: 'bg-amber-50 text-amber-700' };
      case 'refunded':
        return { label: 'Reembolsado', cls: 'bg-grey-100 text-grey-600' };
      case 'partially_refunded':
        return { label: 'Reembolso parcial', cls: 'bg-grey-100 text-grey-600' };
      case 'disputed':
        return { label: 'Pago en disputa', cls: 'bg-red-50 text-red-700' };
      default:
        return null;
    }
  }

  public creditRequested(order: Order): boolean {
    return order.paymentCondition === 'credit' && order.status === 'pending';
  }

  public creditChipClass(tone: string): string {
    const base =
      'inline-flex items-center rounded-full px-1.5 py-0.5 text-[0.625rem] font-semibold whitespace-nowrap ';
    if (tone === 'due') return base + 'bg-red-50 text-red-600';
    if (tone === 'warn') return base + 'bg-amber-50 text-amber-600';
    return base + 'bg-grey-50 text-grey-400';
  }

  /** "YYYY-MM-DD" → "DD/MM" sin pasar por Date (evita corrimientos de TZ). */
  private shortDate(iso: string): string {
    const [, m, d] = iso.split('-');
    return d && m ? `${d}/${m}` : iso;
  }

  // ── Menú ⋯ de acciones por orden (CAT-80): Notificar / Enviar factura /
  //    Eliminar. Los envíos son plantillas reales por Cloud API (un click,
  //    sin wa.me), desde el número de la plataforma. Mismo patrón de menú que
  //    el listado de Productos. ────────────────────────────────────────────
  public readonly orderMenuItems = signal<MenuItem[]>([]);
  /** Orden con un envío WhatsApp en curso (spinner + bloquea el menú). */
  public readonly sendingActionId = signal<number | null>(null);

  /** Arma y abre el menú ⋯ de la fila. Los envíos solo aparecen con teléfono
   *  válido; en plan gratis van con candado (el server igual rechaza con
   *  plan_required — el gate real es server-side). */
  public openOrderMenu(event: Event, order: Order, menu: MenuComponent): void {
    const hasPhone = (order.phone ?? '').replace(/\D/g, '').length >= 8;
    const locked = this.planStore.isFreePlan();
    const items: MenuItem[] = [];
    if (order.status === 'credit' || order.status === 'pending') {
      items.push({
        // "Recordar pago" y no "Notificar": el nombre dice exactamente qué hace
        // (feedback de Nicolas — "Notificar" era ambiguo). Sin teléfono queda
        // DESHABILITADO (visible, feedback de Nicolas), no oculto.
        label: 'Recordar pago',
        icon: locked && hasPhone ? 'lock' : 'message-circle',
        disabled: !hasPhone,
        command: () => this.sendWhatsAppAction(order, 'notify'),
      });
    }
    items.push({
      label: 'Enviar factura',
      icon: locked && hasPhone ? 'lock' : 'file-text',
      disabled: !hasPhone,
      command: () => this.sendWhatsAppAction(order, 'invoice'),
    });
    if (this.canDeleteOrder()) {
      items.push({
        label: 'Eliminar',
        icon: 'trash',
        styleClass: 'danger',
        command: () => this.onDeleteOrder(order),
      });
    }
    this.orderMenuItems.set(items);
    menu.toggle(event);
  }

  /** Ejecuta la acción elegida del menú ⋯ y lo cierra (autoClose off). */
  public onOrderMenuSelect(item: MenuItem, menu: MenuComponent): void {
    if (item.disabled) return;
    menu.hide();
    item.command?.({} as never);
  }

  /** Confirmación previa al envío: un misclick acá es un WhatsApp REAL al
   *  cliente de la tienda. */
  private sendWhatsAppAction(order: Order, action: 'notify' | 'invoice'): void {
    if (this.planStore.isFreePlan()) {
      this.toastService.error(
        new Exception(
          'Disponible en planes pagos. Mejorá tu plan para enviarle mensajes a tus clientes.'
        )
      );
      return;
    }
    if (this.sendingActionId() !== null) return;
    const num = order.orderNumber ?? order.id;
    const labels =
      action === 'notify'
        ? {
            header: '¿Enviar recordatorio de pago?',
            content: `Le enviamos un WhatsApp a ${order.name} (${order.phone}) recordándole el pago pendiente de la orden #${num}.`,
          }
        : {
            header: '¿Enviar la factura?',
            content: `Le enviamos un WhatsApp a ${order.name} (${order.phone}) con el PDF de la factura de la orden #${num}.`,
          };
    // .info() = botón Enviar en azul primary (warning lo pinta rojo, que es
    // para acciones destructivas — feedback de Nicolas).
    this.confirmDialogService
      .info({
        headerLabel: labels.header,
        contentLabel: labels.content,
        acceptLabel: 'Enviar',
        rejectLabel: 'Cancelar',
      })
      .subscribe((result) => {
        result.fold(
          () => {
            // Usuario canceló
          },
          () => void this.executeWhatsAppAction(order, action)
        );
      });
  }

  private async executeWhatsAppAction(
    order: Order,
    action: 'notify' | 'invoice'
  ): Promise<void> {
    this.sendingActionId.set(order.id);
    this.toastService.wait(
      action === 'invoice'
        ? 'Generando y enviando la factura...'
        : 'Enviando recordatorio...'
    );
    try {
      let pdf: { url: string; filename: string } | undefined;
      if (action === 'invoice') {
        // Mismo criterio de Bs que la descarga manual del PDF.
        const rendered = await this.orderPdf.download(
          { ...order, totalBs: this.orderBs(order) },
          undefined,
          { as: 'blob' }
        );
        if (!rendered) throw new Error('pdf_failed');
        const tenantId = await this.tenantStore.getTenantIdAsync();
        if (!tenantId) throw new Error('no_tenant');
        const uploaded = await this.orderService.uploadInvoicePdf(
          tenantId,
          order.id,
          rendered.blob,
          rendered.filename
        );
        if (uploaded.isLeft()) throw uploaded.value;
        pdf = uploaded.value as { url: string; filename: string };
      }
      const sent = await this.orderService.sendOrderAction(order.id, action, pdf);
      sent.fold(
        (error) => {
          const msg =
            error.message === 'plan_required'
              ? 'Disponible en planes pagos. Mejorá tu plan para enviarle mensajes a tus clientes.'
              : error.message === 'no_phone'
                ? 'La orden no tiene un teléfono válido.'
                : 'No se pudo enviar el mensaje. Probá de nuevo en unos minutos.';
          this.toastService.error(new Exception(msg));
        },
        () =>
          this.toastService.success(
            action === 'invoice'
              ? 'Factura enviada por WhatsApp'
              : 'Recordatorio enviado por WhatsApp'
          )
      );
    } catch {
      this.toastService.error(
        new Exception('No se pudo enviar el mensaje. Probá de nuevo en unos minutos.')
      );
    } finally {
      this.sendingActionId.set(null);
    }
  }

  /** Moneda de las métricas, según la config del catálogo (mismo criterio que la
   *  factura): si muestra la referencia (USD/EUR o local) → montos en total_usd
   *  con el símbolo de display; si es solo-bolívares (Venezuela con referencia
   *  oculta) → montos en total_bs con "Bs.". */
  protected readonly metricsUseBs = computed(
    () => !(this.configStore.config()?.showReferencePrice ?? true)
  );
  protected readonly metricSymbol = computed(() => {
    if (!this.metricsUseBs()) return this.cs();
    const s = this.tenantCurrency.localSymbol() || 'Bs.';
    return s.endsWith(' ') ? s : s + ' ';
  });
  private readonly orderRealtime = inject(OrderRealtimeService);
  private readonly permissions = inject(TeamPermissionsStore);
  protected readonly canCreateOrder = computed(() => this.permissions.isOwner() || this.permissions.can()('ordenes', 'create'));
  /** "Registrar venta" (venta en tienda) es solo para administradores (owner),
   *  a diferencia de crear orden que también puede un miembro con permiso. */
  protected readonly isAdmin = computed(() => this.permissions.isOwner());
  /** Beta cerrada: la venta en tienda (recibo + evidencia de pago) solo está
   *  habilitada para los tenants del allowlist mientras la validamos. */
  protected readonly ventaFeatureEnabled = computed(() =>
    isVentaFeatureEnabled(this.tenantStore.tenantId())
  );

  // ── Tabs: "Órdenes" (tabla) | "Métricas" (dashboard) ──────────────────────
  protected readonly orderTabs: TabHeader[] = [
    { ref: 'ordenes', label: 'Órdenes' },
    { ref: 'metricas', label: 'Métricas' },
  ];
  protected readonly activeTab = signal<'ordenes' | 'metricas'>('ordenes');

  // ── Métricas (agregados server-side sobre TODAS las órdenes) ──────────────
  protected readonly metrics = this.orderStore.metrics;
  protected readonly isLoadingMetrics = this.orderStore.isLoadingMetrics;
  protected readonly metricsPresets: { key: MetricsPreset; label: string }[] = [
    { key: 'today', label: 'Hoy' },
    { key: 'last_7', label: '7 días' },
    { key: 'last_30', label: '30 días' },
    { key: 'last_90', label: '90 días' },
    { key: 'custom', label: 'Personalizado' },
  ];
  protected readonly metricsPreset = signal<MetricsPreset>('last_30');
  protected readonly customFrom = signal<Date | null>(null);
  protected readonly customTo = signal<Date | null>(null);

  /** Conteo + monto por estado, resueltos a las 3 categorías que mostramos. */
  protected readonly metricByStatus = computed(() => {
    const map: Record<string, { count: number; amount: number }> = {};
    (this.orderStore.metrics()?.byStatus ?? []).forEach(
      (s) => (map[s.status] = { count: s.count, amount: s.amount })
    );
    const zero = { count: 0, amount: 0 };
    return {
      completed: map['completed'] ?? zero,
      pending: map['pending'] ?? zero,
      credit: map['credit'] ?? zero,
      cancelled: map['cancelled'] ?? zero,
    };
  });

  /** Area chart "Ventas por día" — mismo estilo que los reports (gradiente real
   *  + tokens del proyecto). Se recomputa cuando cambian las métricas/periodo. */
  protected readonly salesAreaOptions = computed<ApexOptions>(() => {
    const byDay = this.orderStore.metrics()?.byDay ?? [];
    const symbol = this.metricSymbol();
    return {
      chart: {
        type: 'area',
        height: 260,
        fontFamily: 'inherit',
        foreColor: 'inherit',
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { speed: 400, animateGradually: { enabled: false } },
      },
      colors: ['#6366f1'],
      dataLabels: { enabled: false },
      fill: {
        type: 'gradient',
        gradient: {
          shade: 'light',
          type: 'vertical',
          shadeIntensity: 0.2,
          opacityFrom: 0.55,
          opacityTo: 0.05,
          stops: [0, 100],
        },
      },
      grid: {
        borderColor: '#eef2ff',
        strokeDashArray: 4,
        padding: { left: 8, right: 8, top: 0, bottom: 0 },
      },
      series: [
        {
          name: 'Ventas',
          data: byDay.map((d) => ({
            x: new Date(d.date).getTime(),
            y: d.amount,
          })),
        },
      ],
      stroke: { curve: 'smooth', width: 3 },
      xaxis: {
        type: 'datetime',
        axisBorder: { show: false },
        axisTicks: { show: false },
        // Sin la línea vertical ni el recuadro de la fecha que se deslizan con
        // el cursor (era lo que "se movía" en el hover).
        crosshairs: { show: false },
        tooltip: { enabled: false },
        labels: {
          style: { colors: '#94a3b8', fontSize: '11px' },
          datetimeFormatter: { day: 'dd MMM' },
        },
      },
      yaxis: {
        labels: {
          style: { colors: '#94a3b8', fontSize: '11px' },
          formatter: (v: number) => `${symbol}${Math.round(v)}`,
        },
      },
      markers: { size: 0, hover: { size: 0, sizeOffset: 0 } },
      // Sin efecto de hover que "mueva" la gráfica (ni marker que aparezca ni
      // filtro de realce sobre la serie).
      states: {
        hover: { filter: { type: 'none' } },
        active: { filter: { type: 'none' } },
      },
    };
  });

  /** Gráfica "Órdenes por día y estado" (barras apiladas, incluye estados
   *  propios). Cantidad de órdenes o monto, según el selector. */
  protected readonly statusDailyMetric = signal<'count' | 'amount'>('count');
  protected readonly statusDailyMetricOptions: { value: 'count' | 'amount'; label: string }[] = [
    { value: 'count', label: 'Órdenes' },
    { value: 'amount', label: 'Monto' },
  ];
  protected readonly statusDaily = computed(() => {
    const rows = this.orderStore.metricsByDayStatus();
    const byDay = this.orderStore.metrics()?.byDay ?? [];
    if (!rows || !byDay.length) return null;
    const raw = byDay.map((d) => d.date);
    const days = raw.map((d) => {
      const dt = new Date(d);
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    });
    const series = dailyStatusSeries(raw, rows, this.stageStore.defs(), this.statusDailyMetric());
    return series.length ? { days, series } : null;
  });
  protected readonly statusDailyFormat = computed(() => {
    const symbol = this.metricSymbol();
    return this.statusDailyMetric() === 'count'
      ? (v: number) => `${Math.round(v)}`
      : (v: number) => `${symbol}${v.toLocaleString('es', { maximumFractionDigits: 2 })}`;
  });

  /** % que representa un método sobre el total cobrado por todos los métodos. */
  protected paymentMethodShare(amount: number): number {
    const total = (this.orderStore.metrics()?.byPaymentMethod ?? []).reduce(
      (acc, m) => acc + m.amount,
      0
    );
    return total > 0 ? (amount / total) * 100 : 0;
  }

  /** Donut "Distribución por estado" (por monto facturado en el periodo). */
  protected readonly statusDonutOptions = computed<ApexOptions>(() => {
    const s = this.metricByStatus();
    const symbol = this.metricSymbol();
    const total =
      s.completed.amount +
      s.pending.amount +
      s.credit.amount +
      s.cancelled.amount;
    return {
      chart: {
        type: 'donut',
        height: 260,
        fontFamily: 'inherit',
        foreColor: 'inherit',
      },
      labels: ['Completadas', 'Pendientes', 'A crédito', 'Canceladas'],
      series: [
        s.completed.amount,
        s.pending.amount,
        s.credit.amount,
        s.cancelled.amount,
      ],
      colors: ['#22c55e', '#f97316', '#3b82f6', '#ef4444'],
      stroke: { width: 0 },
      dataLabels: { enabled: false },
      legend: { position: 'bottom', fontSize: '13px' },
      plotOptions: {
        pie: {
          expandOnClick: false,
          donut: {
            size: '70%',
            labels: {
              show: true,
              total: {
                show: true,
                label: 'Total',
                formatter: () => `${symbol}${total.toFixed(2)}`,
              },
            },
          },
        },
      },
      // Sin realce/expansión de los segmentos al pasar el mouse.
      states: {
        hover: { filter: { type: 'none' } },
        active: { filter: { type: 'none' } },
      },
    };
  });
  protected readonly canEditOrder = computed(() => this.permissions.isOwner() || this.permissions.can()('ordenes', 'edit'));
  protected readonly canDeleteOrder = computed(() => this.permissions.isOwner() || this.permissions.can()('ordenes', 'delete'));

  private readonly searchSubject = new Subject<string>();
  private searchSubscription?: Subscription;

  public readonly searchQuery = signal('');
  public readonly selectedFilter = signal<OrderStatusKey | 'all'>('all');
  public readonly selectedOrder = signal<OrderBy>('date_desc');
  public readonly selectedDate = signal<Date | null>(null);
  /** Hay búsqueda, fecha o filtro de estado activo (vacío = "sin resultados"). */
  public readonly hasActiveFilter = computed(
    () => !!this.searchQuery() || !!this.selectedDate() || this.selectedFilter() !== 'all'
  );
  public readonly isProcessing = signal(false);
  // Id de la orden cuyo PDF se está generando (null = ninguna). Deshabilita su
  // botón de descarga y le muestra un spinner mientras dura.
  public readonly downloadingPdfId = signal<number | null>(null);
  public readonly mobileShowAll = signal(false);

  /** Mapa productId → costo de producción ACTUAL del tenant, para la ganancia
   *  estimada por orden. Vacío hasta que carga (y si el tenant no registró
   *  costos, queda vacío → no mostramos ganancia). */
  public readonly productCosts = signal<Record<string, number>>({});

  /** Órdenes del periodo seleccionado en Métricas (las que se están
   *  contabilizando) — para el desglose verificable y la ganancia del periodo. */
  public readonly metricsOrders = signal<Order[]>([]);
  public readonly isLoadingMetricsOrders = signal(false);

  /** ¿El tenant registró costos? Sin costos no mostramos ganancia. Cuenta
   *  tanto el costo de los productos del catálogo como el de los productos
   *  adicionales (líneas manuales) de las órdenes del periodo — una tienda sin
   *  inventario (Arriaga Cars) solo tiene estos últimos. */
  public readonly hasCostData = computed(
    () =>
      Object.keys(this.productCosts()).length > 0 ||
      this.metricsOrders().some((o) => (o.products ?? []).some((it) => OrderListComponent.customUnitCost(it) != null))
  );

  /** Costo por unidad de una línea manual ("Producto adicional"), o null. */
  private static customUnitCost(item: { isCustom?: boolean; productionCost?: number | null }): number | null {
    if (!item.isCustom) return null;
    const c = Number(item.productionCost);
    return Number.isFinite(c) && c > 0 ? c : null;
  }

  /** Estados que el usuario eligió para la ganancia (CAT-102). null = por
   *  defecto: todos menos los que se comportan como Cancelada. Se guarda por
   *  tienda en localStorage. */
  public readonly profitStatusSelection = signal<OrderStatusKey[] | null>(null);

  /** Estados que hoy cuentan para la ganancia (los elegidos que aún existen). */
  public readonly profitStatusKeys = computed<OrderStatusKey[]>(() => {
    const defs = this.stageStore.defs();
    const picked = this.profitStatusSelection();
    if (!picked) return defaultProfitStatusKeys(defs);
    const existing = new Set(defs.map((d) => d.key));
    return picked.filter((k) => existing.has(k));
  });

  /** ¿Se cambió la selección por defecto? (muestra "Restablecer"). */
  public readonly isProfitFilterCustom = computed(() => this.profitStatusSelection() !== null);

  /** Chips del filtro de ganancia: estados visibles + los ocultos que tengan
   *  órdenes en el periodo (para poder sacarlos o incluirlos igual). */
  public readonly profitStatusChips = computed(() => {
    const defs = this.stageStore.defs();
    const inPeriod = new Set(this.metricsOrders().map((o) => statusKeyOf(o, defs)));
    const selected = new Set(this.profitStatusKeys());
    return defs
      .filter((d) => !d.hidden || inPeriod.has(d.key))
      .map((d) => ({ key: d.key, label: d.label, color: d.color, selected: selected.has(d.key) }));
  });

  /** Órdenes del periodo que entran en la ganancia (según los estados elegidos). */
  public readonly profitOrders = computed(() =>
    filterOrdersByStatusKeys(this.metricsOrders(), this.profitStatusKeys(), this.stageStore.defs())
  );

  /** Ventas (total de las órdenes) que entran en la ganancia. */
  public readonly profitSales = computed(() =>
    this.profitOrders().reduce((sum, o) => sum + (Number(o.totalUsd) || 0), 0)
  );

  /** Ganancia estimada total del periodo = suma de la ganancia por orden de
   *  los estados elegidos (por defecto, todo menos canceladas). */
  public readonly metricsProfit = computed(() =>
    this.profitOrders().reduce((sum, o) => sum + (this.estimatedProfit(o) ?? 0), 0)
  );

  toggleProfitStatus(key: OrderStatusKey): void {
    const current = this.profitStatusKeys();
    const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    this.setProfitSelection(next);
  }

  resetProfitStatuses(): void {
    this.setProfitSelection(null);
  }

  private setProfitSelection(keys: OrderStatusKey[] | null): void {
    // Si coincide con el valor por defecto, se guarda como "por defecto" para
    // que siga la lógica si la tienda crea estados nuevos.
    const defaults = defaultProfitStatusKeys(this.stageStore.defs());
    const isDefault =
      keys !== null && keys.length === defaults.length && defaults.every((k) => keys.includes(k));
    const value = keys === null || isDefault ? null : keys;
    this.profitStatusSelection.set(value);
    try {
      const storageKey = this.profitStorageKey();
      if (!storageKey) return;
      if (value === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* sin localStorage: queda solo en memoria */
    }
  }

  private profitStorageKey(): string | null {
    const tenantId = this.tenantStore.tenantId();
    return tenantId ? `${PROFIT_STATUSES_KEY}.${tenantId}` : null;
  }

  private restoreProfitSelection(tenantId: number): void {
    try {
      const raw = localStorage.getItem(`${PROFIT_STATUSES_KEY}.${tenantId}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) this.profitStatusSelection.set(parsed as OrderStatusKey[]);
    } catch {
      /* valor corrupto o sin localStorage: queda el por defecto */
    }
  }

  /** Tiempo real: con Métricas abierta, cualquier cambio en las órdenes
   *  (nueva, cambio de estado, borrado) recalcula los números del periodo. */
  private metricsRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly metricsRealtime = effect(() => {
    const changes = this.orderRealtime.changes();
    if (changes === 0 || this.activeTab() !== 'metricas') return;
    untracked(() => {
      if (this.metricsRefreshTimer) clearTimeout(this.metricsRefreshTimer);
      this.metricsRefreshTimer = setTimeout(() => {
        this.metricsRefreshTimer = null;
        this.loadMetrics(true);
      }, 800);
    });
  });

  /** Productos más vendidos del periodo (estados de la ganancia): unidades, ventas y
   *  ganancia estimada (ventas − costo actual × unidades). `profit` es null si
   *  el producto no tiene costo registrado o es una línea manual. */
  public readonly topProducts = computed(() => {
    const costs = this.productCosts();
    const byKey = new Map<
      string,
      { key: string; name: string; photo: string | null; quantity: number; revenue: number; profit: number | null }
    >();
    for (const order of this.profitOrders()) {
      // CAT-228: el descuento de la orden (POS / método de pago) se prorratea
      // en las líneas → baja ventas y ganancia, nunca el costo.
      const factor = orderLineNetFactor(order);
      for (const item of order.products ?? []) {
        const key = item.isCustom ? `custom:${item.name}` : String(item.productId);
        const qty = Number(item.quantity) || 0;
        const revenue = (Number(item.total) || 0) * factor;
        const cost = item.isCustom
          ? (OrderListComponent.customUnitCost(item) ?? undefined)
          : costs[String(item.productId)];
        const row = byKey.get(key) ?? {
          key,
          name: item.name,
          photo: item.photo ?? null,
          quantity: 0,
          revenue: 0,
          profit: cost != null ? 0 : null,
        };
        row.quantity += qty;
        row.revenue += revenue;
        if (cost != null) row.profit = (row.profit ?? 0) + revenue - cost * qty;
        byKey.set(key, row);
      }
    }
    return [...byKey.values()]
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
      .slice(0, 10);
  });

  // ── Ventas por producto (CAT-219, pedido Motofox) ──────────────────────
  // Elegir UN producto y ver a quién se le vendió, cuántas unidades y cuándo,
  // con el mismo periodo y los mismos estados que la ganancia de arriba.

  /** Producto elegido (misma clave que topProducts: id, o `custom:<nombre>`). */
  public readonly salesProductKey = signal<string | null>(null);

  private static saleKey(item: { isCustom?: boolean; name: string; productId?: unknown }): string {
    return item.isCustom ? `custom:${item.name}` : String(item.productId);
  }

  /** Todos los productos vendidos en el periodo (no solo el top 10), para el
   *  selector. El nombre es el de la venta más reciente. */
  public readonly soldProductOptions = computed(() => {
    const byKey = new Map<string, { key: string; name: string; sku: string; photo: string | null }>();
    for (const order of this.profitOrders()) {
      for (const item of order.products ?? []) {
        const key = OrderListComponent.saleKey(item);
        if (!byKey.has(key)) {
          byKey.set(key, { key, name: item.name, sku: item.sku ?? '', photo: item.photo ?? null });
        }
      }
    }
    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

  /** Historial del producto elegido: una fila por orden, agrupado por cliente
   *  y totales. null si no hay producto elegido. */
  public readonly productSales = computed(() => {
    const key = this.salesProductKey();
    if (!key) return null;
    const defs = this.stageStore.defs();
    const rows: {
      orderId: number;
      orderNumber: number | null;
      date: string;
      customer: string;
      phone: string;
      detail: string;
      quantity: number;
      total: number;
      statusLabel: string;
      statusColor: string;
    }[] = [];
    for (const order of this.profitOrders()) {
      const lines = (order.products ?? []).filter((it) => OrderListComponent.saleKey(it) === key);
      if (!lines.length) continue;
      const def = defs.find((d) => d.key === statusKeyOf(order, defs));
      rows.push({
        orderId: order.id,
        orderNumber: order.orderNumber ?? null,
        date: order.createdAt,
        customer: (order.name ?? '').trim() || '—',
        phone: order.phone ?? '',
        detail: [...new Set(lines.map((l) => [l.variantName, l.size].filter(Boolean).join(' · ')).filter(Boolean))].join(', '),
        quantity: lines.reduce((n, l) => n + (Number(l.quantity) || 0), 0),
        total: lines.reduce((n, l) => n + (Number(l.total) || 0), 0),
        statusLabel: def?.label ?? order.status,
        statusColor: def?.color ?? '#9ca3af',
      });
    }
    rows.sort((a, b) => b.date.localeCompare(a.date));

    const customers = new Map<string, { customer: string; phone: string; orders: number; quantity: number; total: number; last: string }>();
    for (const r of rows) {
      const ck = r.phone.replace(/\D/g, '') || r.customer.toLowerCase();
      const c = customers.get(ck) ?? { customer: r.customer, phone: r.phone, orders: 0, quantity: 0, total: 0, last: r.date };
      c.orders += 1;
      c.quantity += r.quantity;
      c.total += r.total;
      if (r.date > c.last) c.last = r.date;
      customers.set(ck, c);
    }
    const byCustomer = [...customers.values()].sort((a, b) => b.quantity - a.quantity || b.total - a.total);
    const option = this.soldProductOptions().find((o) => o.key === key);
    return {
      name: option?.name ?? '',
      photo: option?.photo ?? null,
      rows,
      byCustomer,
      quantity: rows.reduce((n, r) => n + r.quantity, 0),
      total: rows.reduce((n, r) => n + r.total, 0),
    };
  });

  /** Click en una fila del top 10: abre su historial de ventas. */
  public showProductSales(key: string): void {
    this.salesProductKey.set(key);
    setTimeout(() =>
      document.getElementById('product-sales')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    );
  }

  /** Abre el detalle de una orden del historial del producto. */
  public openSaleOrder(orderId: number): void {
    const order = this.profitOrders().find((o) => o.id === orderId);
    if (order) this.openOrderDetail(order);
  }

  /** How many product lines to show before collapsing the products cell. */
  public readonly PRODUCTS_PREVIEW = 3;
  /** Order ids whose products cell is expanded ("Ver más"). */
  private readonly expandedProducts = signal<Set<number>>(new Set());

  public isProductsExpanded(orderId: number): boolean {
    return this.expandedProducts().has(orderId);
  }

  public toggleProductsExpanded(orderId: number): void {
    const next = new Set(this.expandedProducts());
    if (next.has(orderId)) next.delete(orderId);
    else next.add(orderId);
    this.expandedProducts.set(next);
  }

  public visibleProducts(order: Order): OrderItem[] {
    if (this.isProductsExpanded(order.id)) return order.products;
    return order.products.slice(0, this.PRODUCTS_PREVIEW);
  }
  // Pagination state — desktop table only (mobile keeps the "show all" toggle)
  public readonly pageFirst = signal(0);
  public readonly pageRows = signal(10);

  /** Plural de los filtros de los estados base. */
  private readonly baseFilterLabels: Record<OrderStatus, string> = {
    pending: 'Pendientes',
    completed: 'Completadas',
    credit: 'A crédito',
    cancelled: 'Canceladas',
  };

  /** Todas + un filtro por estado visible (base y propios de la tienda). Los
   *  base sin renombrar usan el plural ("Pendientes"). */
  public readonly filterTabs = computed<FilterTab[]>(() => [
    { label: 'Todas', value: 'all' },
    ...this.stageStore.visibleDefs().map((d) => ({
      label:
        d.system && d.label === BASE_STATUS_META[d.baseStatus].label
          ? this.baseFilterLabels[d.baseStatus]
          : d.label,
      value: d.key,
      color: d.color,
    })),
  ]);

  /** Opciones del selector de estado de una orden: los visibles (+ el suyo
   *  si está oculto) y "+ Crear estado" al final para quien puede editar. */
  statusSelectOptions(order: Order) {
    const options = this.stageStore.optionsFor(this.statusKey(order));
    return this.canEditOrder() ? options : this.stageStore.visibleOptions();
  }
  protected readonly NEW_STAGE_KEY = NEW_STAGE_KEY;

  /** Clave del estado que muestra el selector de una orden. */
  statusKey(order: Order): OrderStatusKey {
    return statusKeyOf(order, this.stageStore.defs());
  }

  /** Color (hex) del punto de un estado. */
  statusColor(key: OrderStatusKey): string {
    return (
      this.stageStore.def(key)?.color ??
      BASE_STATUS_META[key as OrderStatus]?.color ??
      '#9ca3af'
    );
  }

  /** Abre el editor de estados de la tienda (nombre, color, checks, ocultar). */
  openStagesEditor() {
    const ref = openOrderStagesEditor(this.dialogService);
    ref?.onClose.subscribe(() => {
      // Si borró u ocultó el estado que estaba filtrando, volver a Todas.
      const f = this.selectedFilter();
      if (f !== 'all' && !this.stageStore.visibleDefs().some((d) => d.key === f)) {
        this.selectedFilter.set('all');
      }
      this.reloadOrders();
    });
  }

  // ── Carrusel de estados (filtros) ─────────────────────────────────────────
  private readonly chipsRef = viewChild<ElementRef<HTMLElement>>('chips');
  public readonly chipsCanLeft = signal(false);
  public readonly chipsCanRight = signal(false);

  private readonly chipsArrowsEffect = effect((onCleanup) => {
    const el = this.chipsRef()?.nativeElement;
    this.filterTabs();
    if (!el) return;
    const observer = new ResizeObserver(() => this.updateChipArrows());
    observer.observe(el);
    const timer = setTimeout(() => this.updateChipArrows());
    onCleanup(() => {
      observer.disconnect();
      clearTimeout(timer);
    });
  });

  updateChipArrows() {
    const el = this.chipsRef()?.nativeElement;
    if (!el) return;
    this.chipsCanLeft.set(el.scrollLeft > 2);
    this.chipsCanRight.set(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }

  scrollChips(direction: -1 | 1) {
    const el = this.chipsRef()?.nativeElement;
    el?.scrollBy({ left: direction * el.clientWidth * 0.7, behavior: 'smooth' });
  }

  // ── Vista lista / tablero ─────────────────────────────────────────────────
  public readonly viewMode = signal<OrderViewMode>(this.readViewMode());
  private readonly board = viewChild(OrderBoardComponent);

  setViewMode(mode: OrderViewMode) {
    this.viewMode.set(mode);
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // Sin storage: solo dura esta visita.
    }
    if (mode === 'list') this.reloadOrders();
  }

  private readViewMode(): OrderViewMode {
    try {
      return localStorage.getItem(VIEW_MODE_KEY) === 'board' ? 'board' : 'list';
    } catch {
      return 'list';
    }
  }

  public readonly orderOptions: {
    label: string;
    value: OrderBy;
    icon: string;
  }[] = [
    { label: 'Más nuevas', value: 'date_desc', icon: 'arrow-down' },
    { label: 'Más viejas', value: 'date_asc', icon: 'arrow-up' },
    { label: 'Total más alto', value: 'total_desc', icon: 'trending-up' },
    { label: 'Total más bajo', value: 'total_asc', icon: 'trending-down' },
  ];

  /** Server-side already filters + sorts + paginates, so this is just
   *  whatever the store currently has. Kept as a computed for readability. */
  public readonly filteredOrders = computed(() => this.orderStore.orderList().items);

  public readonly mobileOrders = computed(() => {
    const orders = this.filteredOrders();
    return this.mobileShowAll() ? orders : orders.slice(0, 5);
  });

  /** Desktop table — pagination is server-side, so the page contains
   *  exactly what the backend returned, just filtered by status locally. */
  public readonly paginatedOrders = computed(() => this.filteredOrders());

  public onPageChange(event: PaginatorState) {
    this.pageFirst.set(event.first ?? 0);
    this.pageRows.set(event.rows ?? 10);
    this.reloadOrders();
  }

  async ngOnInit() {
    // Prime the tenant currency cache (localStorage → DB fallback).
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (tenantId) {
      this.tenantCurrency.load(tenantId);
      this.loadProductCosts(tenantId);
      this.restoreProfitSelection(tenantId);
      // Vendedores (CAT-87): para mostrar "Vendedor: Juan" en sus órdenes.
      this.sellerNames.load(tenantId, true);
      this.assignees.load(tenantId, true);
    }
    // Estados propios de la tienda (Despacho, Revisión...) para filtros y selectores.
    this.stageStore.load();
    // Tasa activa: para mostrar el Bs de los pedidos pendientes a la tasa de hoy.
    this.rateStore.loadRates();

    // Setup debounced search
    this.searchSubscription = this.searchSubject
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe((query) => {
        this.searchQuery.set(query);
        this.pageFirst.set(0);
        this.reloadOrders();
      });

    // Initial load pulls just the first page — no more full-table download.
    this.reloadOrders();
    // Grand total (unfiltered) for the footer label.
    this.orderStore.loadGrandTotalCount();
    this.orderRealtime.subscribe();

    // Deep-link: ?order=ID abre el modal de detalle (botón "Ver pedido" de
    // las notificaciones WhatsApp, o al recargar con el modal abierto). El
    // query param se mantiene mientras el modal está abierto y se limpia al
    // cerrarlo (ver openOrderDetail).
    const deepLinkOrderId = this.activatedRoute.snapshot.queryParamMap.get('order');
    if (deepLinkOrderId) {
      this.openDeepLinkOrder(Number(deepLinkOrderId));
    }
  }

  ngOnDestroy() {
    this.searchSubscription?.unsubscribe();
    this.orderRealtime.unsubscribe();
    if (this.metricsRefreshTimer) clearTimeout(this.metricsRefreshTimer);
  }

  openOrderDetail(order: Order) {
    // Reflect the open modal in the URL (?order=ID) so a reload reopens it.
    this.setOrderParam(order.id);
    const ref = this.dialogService.open(
      OrderDetailModal,
      dialogConfig({
        data: {
          order,
          currencySymbol: this.cs(),
          showDualBs: this.tenantCurrency.showDualCurrency(),
        },
        showHeader: false,
        style: { width: '72rem', maxWidth: '95vw' },
        contentStyle: { padding: '0', overflow: 'hidden' },
      })
    );
    ref?.onClose.subscribe(() => {
      this.clearOrderParam();
      // El detalle puede cambiar estado, montos o borrar: refrescar el tablero.
      this.board()?.reload();
    });
  }

  private setOrderParam(orderId: number): void {
    this.router.navigate([], {
      queryParams: { order: orderId },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private clearOrderParam(): void {
    if (!this.activatedRoute.snapshot.queryParamMap.has('order')) return;
    this.router.navigate([], {
      queryParams: { order: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private async openDeepLinkOrder(orderId: number): Promise<void> {
    const order = await this.orderStore.getOrderById(orderId);
    if (order) this.openOrderDetail(order);
  }

  onCreateOrder() {
    this.router.navigate(['/admin/orders/create']);
  }

  /** Venta en tienda: abre el alta de orden en modo "Registrar venta" (nace
   *  completada → genera recibo/nota de entrega y descuenta stock). */
  onRegisterSale() {
    this.router.navigate(['/admin/orders/create-venta']);
  }

  // ── Métricas ──────────────────────────────────────────────────────────────
  onTabChange(ref: string | number | undefined) {
    const tab = ref === 'metricas' ? 'metricas' : 'ordenes';
    this.activeTab.set(tab);
    // Cargar (o refrescar) al entrar al tab de métricas: el RPC es barato y así
    // los números reflejan cualquier orden creada desde que se abrió la vista.
    if (tab === 'metricas') this.loadMetrics();
  }

  setMetricsPreset(preset: MetricsPreset) {
    this.metricsPreset.set(preset);
    if (preset !== 'custom') {
      this.customFrom.set(null);
      this.customTo.set(null);
      this.loadMetrics();
    }
  }

  onCustomFrom(d: Date | null) {
    this.customFrom.set(d);
    this.loadMetrics();
  }

  onCustomTo(d: Date | null) {
    this.customTo.set(d);
    this.loadMetrics();
  }

  /** `silent`: refresco en tiempo real, sin poner la tabla en "Cargando". */
  private loadMetrics(silent = false) {
    const range = this.buildMetricsRange();
    if (!range) return;
    this.orderStore.loadOrderMetrics(range);
    this.loadMetricsOrders(range, silent);
  }

  /** Trae las órdenes del periodo (con sus productos) para el desglose y la
   *  ganancia estimada del rango. Reusa la ganancia por orden ya definida. */
  private metricsOrdersRequest = 0;
  private async loadMetricsOrders(range: { start: string; end: string }, silent = false): Promise<void> {
    const request = ++this.metricsOrdersRequest;
    if (!silent) this.isLoadingMetricsOrders.set(true);
    const orders = await this.orderStore.fetchOrdersInRange(range.start, range.end);
    // Si mientras tanto se pidió otro rango, esta respuesta ya no vale.
    if (request !== this.metricsOrdersRequest) return;
    this.metricsOrders.set(orders);
    this.isLoadingMetricsOrders.set(false);
  }

  private startOfDay(d: Date): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  private addDays(d: Date, n: number): Date {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }

  /** [start, end) + todayStart como ISO, calculados en la zona horaria local
   *  del admin (mismo criterio que "Ventas hoy" del código anterior). */
  private buildMetricsRange():
    | { start: string; end: string; todayStart: string; useBs: boolean }
    | null {
    const today = this.startOfDay(new Date());
    const todayStart = today.toISOString();
    let start: Date;
    let end = this.addDays(today, 1); // exclusivo: arranque de mañana

    switch (this.metricsPreset()) {
      case 'today':
        start = today;
        break;
      case 'last_7':
        start = this.addDays(today, -6);
        break;
      case 'last_30':
        start = this.addDays(today, -29);
        break;
      case 'last_90':
        start = this.addDays(today, -89);
        break;
      case 'custom': {
        const from = this.customFrom();
        const to = this.customTo();
        if (!from || !to) return null; // esperar a que elija ambas fechas
        start = this.startOfDay(from);
        end = this.addDays(this.startOfDay(to), 1);
        break;
      }
      default:
        start = this.addDays(today, -29);
    }

    return {
      start: start.toISOString(),
      end: end.toISOString(),
      todayStart,
      useBs: this.metricsUseBs(),
    };
  }

  onEditOrder(order: Order) {
    this.router.navigate(['/admin/orders/edit', order.id]);
  }

  selectFilter(filter: OrderStatusKey | 'all') {
    this.selectedFilter.set(filter);
    this.pageFirst.set(0);
    this.reloadOrders();
  }

  setOrder(order: OrderBy) {
    this.selectedOrder.set(order);
    this.pageFirst.set(0);
    this.reloadOrders();
  }

  setAssigneeFilter(value: number | 'none' | 'all' | null) {
    this.assigneeFilter.set(value ?? 'all');
    this.pageFirst.set(0);
    this.reloadOrders();
  }

  private assigneeQuery(): number | 'none' | undefined {
    const value = this.assigneeFilter();
    return value === 'all' ? undefined : value;
  }

  reloadOrders() {
    const date = this.selectedDate() ?? undefined;
    const search = this.searchQuery() || undefined;
    const { status, stageId } = this.filterQuery();
    const assignee = this.assigneeQuery();
    const orderBy = this.selectedOrder();
    const pageSize = this.pageRows();
    const page = Math.floor(this.pageFirst() / pageSize) + 1;
    this.orderStore.loadOrders({ date, search, status, stageId, assignee, orderBy, page, pageSize });
    // La barra "por cobrar" del filtro A crédito se refresca junto con la tabla
    // (también cubre los cambios de estado, que terminan llamando acá).
    if (status === 'credit') this.refreshCreditSummary();
  }

  /** Filtro seleccionado → query. Un estado base muestra solo las órdenes que
   *  NO están en un estado propio (cada orden aparece en una sola columna). */
  private filterQuery(): { status: OrderStatus | 'all'; stageId?: string | null } {
    const filter = this.selectedFilter();
    if (filter === 'all') return { status: 'all' };
    const resolved = resolveStatusKey(filter, this.stageStore.defs());
    if (!resolved) return { status: 'all' };
    const hasCustom = this.stageStore.defs().some((d) => !d.system);
    if (!resolved.stageId && !hasCustom) return { status: resolved.status };
    return { status: resolved.status, stageId: resolved.stageId };
  }

  onDateChange(date: Date | null) {
    this.selectedDate.set(date);
    this.pageFirst.set(0);
    this.reloadOrders();
  }

  onSearch(query: string) {
    this.searchSubject.next(query);
  }

  getStatusSeverity(
    status: string
  ): 'success' | 'info' | 'warn' | 'danger' | 'secondary' {
    switch (status) {
      case 'completed':
        return 'success';
      case 'pending':
        return 'warn';
      case 'credit':
        return 'info';
      default:
        return 'secondary';
    }
  }

  getStatusLabel(key: OrderStatusKey): string {
    return this.stageStore.def(key)?.label ?? key;
  }

  getStatusBadgeClass(): string {
    return 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white border border-grey-100 text-grey-700';
  }

  getStatusDotClass(): string {
    return 'w-2 h-2 rounded-full shrink-0';
  }

  /** Etiqueta legible del método de pago guardado en la orden (mismo criterio
   *  que el modal de detalle). Un valor libre no catalogado se muestra tal cual. */
  paymentLabel(method: string): string {
    const labels: Record<string, string> = {
      efectivo: 'Efectivo',
      transferencia: 'Transferencia',
      tarjeta_credito: 'Tarjeta de crédito',
      pago_movil: 'Pago móvil',
      binance: 'Binance',
      zelle: 'Zelle',
      paypal: 'PayPal',
    };
    return labels[method] ?? method;
  }

  /** Etiqueta i18n del estado de la orden (para el badge estático del desglose). */
  statusLabel(order: Order): string {
    return this.getStatusLabel(this.statusKey(order));
  }

  /** Carga el costo de producción ACTUAL de los productos del tenant, para
   *  estimar la ganancia por orden. Falla en silencio (la ganancia es un extra;
   *  sin costos registrados simplemente no se muestra). */
  private async loadProductCosts(tenantId: number): Promise<void> {
    const { data, error } = await this.supabase
      .from('products')
      .select('id, production_cost')
      .eq('tenant_id', tenantId)
      .not('production_cost', 'is', null);
    if (error || !data) return;
    const map: Record<string, number> = {};
    for (const row of data as { id: number | string; production_cost: number }[]) {
      const cost = Number(row.production_cost);
      if (Number.isFinite(cost) && cost > 0) map[String(row.id)] = cost;
    }
    this.productCosts.set(map);
  }

  /** Ganancia ESTIMADA de la orden:
   *    ventas de sus líneas de producto − costo actual×cantidad − comisión.
   *  Notas:
   *   - Costo: usa el `production_cost` VIGENTE del producto (no un snapshot al
   *     vender) → es una aproximación. Productos sin costo registrado no
   *     restan costo. Las líneas manuales ("Producto adicional") restan el
   *     `productionCost` que se les puso al crear la orden (snapshot).
   *   - Comisión: la que paga el vendedor (oculta al cliente) sí resta.
   *   - Descuentos (POS / método de pago): restan de la ganancia; el costo
   *     queda fijo (CAT-228). Los recargos suman.
   *   - Envío: no entra — la base son las ventas de producto, que no incluyen
   *     el flete (el flete lo paga el cliente y se despacha aparte).
   *  null = no hay costos cargados → la fila no muestra ganancia. */
  estimatedProfit(order: Order): number | null {
    const costs = this.productCosts();
    if (!order.products?.length || !this.hasCostData()) return null;
    let revenue = 0;
    let cogs = 0;
    for (const item of order.products) {
      revenue += Number(item.total) || 0;
      const cost = item.isCustom
        ? OrderListComponent.customUnitCost(item)
        : costs[String(item.productId)];
      if (cost != null) cogs += cost * (Number(item.quantity) || 0);
    }
    // CAT-228: el descuento/recargo de la orden (POS, método de pago) no está
    // en las líneas; se suma aquí para que el descuento salga de la ganancia
    // y no "se coma" el costo (total $9 con costo $5 → ganancia $4, no $5).
    const adjustment = orderPriceAdjustment(order);
    const commission = Number(order.commission) || 0;
    return revenue + adjustment - cogs - commission;
  }

  getWhatsAppLink(phone: string): string {
    // Remove all non-numeric characters except +
    const cleanPhone = phone.replace(/[^\d+]/g, '');
    return `https://wa.me/${cleanPhone}`;
  }

  async onStatusChange(order: Order, newKey: OrderStatusKey | typeof NEW_STAGE_KEY) {
    if (newKey === NEW_STAGE_KEY) {
      // "+ Crear estado": crea uno y deja la orden en él.
      const ref = openOrderStagesEditor(this.dialogService, true);
      ref?.onClose.subscribe((created?: OrderStatusDef) => {
        if (created) this.onStatusChange(order, created.key);
      });
      return;
    }
    if (newKey === this.statusKey(order) || this.isProcessing()) return;
    const target = resolveStatusKey(newKey, this.stageStore.defs());
    if (!target) return;

    this.isProcessing.set(true);
    const result = await this.orderStore.updateOrderStatus(
      order.id,
      order.status,
      target.status,
      target.stageId
    );
    result.fold(
      (error) => this.toastService.error(new Exception(error)),
      () => {
        const label = this.getStatusLabel(newKey);
        this.toastService.success(`Estado actualizado a "${label}"`);
      }
    );
    this.isProcessing.set(false);
  }

  getPaymentMethodLabel(method: string): string {
    const labels: Record<string, string> = {
      efectivo: 'Efectivo',
      transferencia: 'Transferencia',
      tarjeta_credito: 'Tarjeta de crédito',
      pago_movil: 'Pago móvil',
      binance: 'Binance',
      zelle: 'Zelle',
      paypal: 'PayPal',
    };
    return labels[method] || method;
  }

  onDeleteOrder(order: Order) {
    if (this.isProcessing()) return;

    this.confirmDialogService
      .warning({
        headerLabel: '¿Eliminar orden?',
        contentLabel: `¿Estás seguro de que deseas eliminar la orden de "${order.name}"? Esta acción no se puede deshacer.`,
        acceptLabel: 'Eliminar',
        rejectLabel: 'Cancelar',
      })
      .subscribe((result) => {
        result.fold(
          () => {
            // Usuario canceló
          },
          async () => {
            // Usuario confirmó
            this.isProcessing.set(true);
            const deleteResult = await this.orderStore.deleteOrder(order.id);
            deleteResult.fold(
              (error) => {
                this.toastService.error(new Exception(error));
              },
              () => {
                this.toastService.success('Orden eliminada correctamente');
                // Refresh both the current page (in case the page shrank to
                // fewer rows than pageSize and we can backfill from the next
                // page) and the grand total footer label.
                this.reloadOrders();
                this.orderStore.loadGrandTotalCount();
              }
            );
            this.isProcessing.set(false);
          }
        );
      });
  }

  public readonly importExportHub = viewChild(OrderImportExportHubComponent);

  /** Abre el hub "Exportar / Importar órdenes". */
  public openImportExport(): void {
    this.importExportHub()?.open();
  }

  /** Se recuperaron órdenes desde un respaldo → recarga el listado y el total. */
  public onOrdersRestored(): void {
    this.reloadOrders();
    this.orderStore.loadGrandTotalCount();
  }

  public readonly isExporting = signal(false);

  /** Exporta a Excel TODAS las órdenes que matchean el filtro actual (no solo
   *  la página cargada). Una fila por orden. */
  public async exportToExcel(): Promise<void> {
    if (this.isExporting()) return;
    this.isExporting.set(true);
    try {
      const orders = await this.orderStore.fetchAllForExport({
        date: this.selectedDate() ?? undefined,
        search: this.searchQuery() || undefined,
        ...this.filterQuery(),
        assignee: this.assigneeQuery(),
        orderBy: this.selectedOrder(),
      });
      if (orders.length === 0) {
        this.toastService.error(new Exception('No hay órdenes para exportar'));
        return;
      }
      this.orderExcel
        .exportOrders(orders, this.cs())
        .fold(
          (error) => this.toastService.error(new Exception(error.message)),
          () =>
            this.toastService.success(
              `${orders.length} órdenes exportadas a Excel`
            )
        );
    } finally {
      this.isExporting.set(false);
    }
  }

  async downloadPdf(order: Order): Promise<void> {
    // Evita descargas simultáneas / doble click: el PDF de órdenes largas tarda
    // (baja las imágenes de cada producto), así que sin esto el usuario clickea
    // varias veces y se generan varios PDF a la vez.
    if (this.downloadingPdfId() !== null) return;
    this.downloadingPdfId.set(order.id);
    // Toast de espera ("Generando PDF…") para que se vea que está trabajando;
    // el success/error lo cierra solo (dismissWait).
    this.toastService.wait('Generando PDF...');
    try {
      // Pendientes: el recibo se emite a la tasa ACTUAL (mismo criterio que el
      // listado/detalle). El PDF deriva el rate de totalBs/totalUsd, así que le
      // pasamos el Bs efectivo; el resto de estados usa su snapshot congelado.
      await this.orderPdf.download({ ...order, totalBs: this.orderBs(order) });
      this.toastService.success('PDF descargado');
    } catch {
      this.toastService.error(new Exception('No se pudo generar el PDF'));
    } finally {
      this.downloadingPdfId.set(null);
    }
  }
}
