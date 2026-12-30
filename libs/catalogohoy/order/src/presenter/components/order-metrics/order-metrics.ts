import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { EcommerceConfigStore, TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TenantStore } from '@catalogohoy/tenant';
import { ProductService, totalStockOf } from '@catalogohoy/product';
import {
  DatepickerComponent,
  DialogService,
  dialogConfig,
  IconComponent,
  ImageComponent,
  SelectComponent,
  StackedDayChartComponent,
} from '@ui';
import { ApexOptions, NgApexchartsModule } from 'ng-apexcharts';
import { Order, OrderItem, OrderStatus } from '../../../domain/order';
import {
  BASE_STATUS_META,
  dailyStatusSeries,
  defaultProfitStatusKeys,
  filterOrdersByStatusKeys,
  OrderStatusKey,
  statusKeyOf,
} from '../../../domain/order-stage';
import { orderLineNetFactor, orderPriceAdjustment } from '../../../domain/order-profit';
import { IdleStockProduct, idleStock } from '../../../domain/idle-stock';
import { OrderStageStore } from '../../../infrastructure/order-stage.store';
import { OrderRealtimeService } from '../../../infrastructure/order-realtime.service';
import { OrderStore } from '../../../infrastructure/order.store';
import { OrderMetricsCache, orderMetricsKey } from '../../../infrastructure/order-metrics-cache';
import { OrderMetricsPeriodStore } from '../../../infrastructure/order-metrics-period.store';
import { OrderDetailModal } from '../order-detail-modal/order-detail-modal';
import { MetricsSkeletonComponent } from '../metrics-skeleton/metrics-skeleton';

/** Estados elegidos para la ganancia de Métricas (por tienda). Misma clave que
 *  usaba la antigua pestaña Métricas de Órdenes, para no perder la elección. */
const PROFIT_STATUSES_KEY = 'orders.profitStatuses';

/** Qué parte de las métricas de órdenes se muestra:
 *  - `sales`: Métricas → Ventas y clientes (KPIs, gráficas, métodos de pago,
 *    estados, mejores clientes, horarios de compra y órdenes del periodo).
 *  - `products`: Métricas → Productos (más vendidos y ventas por producto). */
export type OrderMetricsSection = 'sales' | 'products';

/**
 * Métricas de órdenes (antes, la pestaña "Métricas" de Órdenes). Mismos datos y
 * mismo comportamiento: periodo, estados que cuentan en la ganancia (guardados
 * por tienda), refresco en tiempo real y desglose verificable por orden.
 */
@Component({
  selector: 'lib-order-metrics',
  standalone: true,
  imports: [
    MetricsSkeletonComponent,
    CommonModule,
    FormsModule,
    TranslocoPipe,
    IconComponent,
    ImageComponent,
    DatepickerComponent,
    SelectComponent,
    StackedDayChartComponent,
    NgApexchartsModule,
  ],
  templateUrl: './order-metrics.html',
})
export class OrderMetricsComponent implements OnInit, OnDestroy {
  public readonly section = input<OrderMetricsSection>('sales');

  private readonly dialogService = inject(DialogService);
  public readonly orderStore = inject(OrderStore);
  public readonly stageStore = inject(OrderStageStore);
  private readonly configStore = inject(EcommerceConfigStore);
  public readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly orderRealtime = inject(OrderRealtimeService);
  private readonly supabase = SupabaseClientProvider.getInstance();
  private readonly productService = inject(ProductService);

  // Símbolo de la moneda de referencia del catálogo (mismo criterio que Órdenes).
  public readonly cs = computed(
    () =>
      this.tenantCurrency.displaySymbol() ||
      this.configStore.config()?.currencySymbol ||
      '$'
  );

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

  // ── Métricas (agregados server-side sobre TODAS las órdenes) ──────────────
  protected readonly metrics = this.orderStore.metrics;
  protected readonly isLoadingMetrics = this.orderStore.isLoadingMetrics;
  // Periodo compartido por todas las pestañas de Métricas (selector en el
  // encabezado de la sección): al cambiarlo se recargan los números.
  private readonly period = inject(OrderMetricsPeriodStore);
  private readonly reloadOnPeriod = effect(() => {
    this.period.current();
    untracked(() => this.loadMetrics());
  });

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
      this.metricsOrders().some((o) => (o.products ?? []).some((it) => OrderMetricsComponent.customUnitCost(it) != null))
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

  // ── Productos: resumen del periodo + stock parado ─────────────────────────
  /** Inventario (solo en la pestaña Productos). null = cargando. */
  protected readonly inventory = signal<IdleStockProduct[] | null>(null);
  private async loadInventory(): Promise<void> {
    const res = await this.productService.getAll();
    res
      .mapRight((list) =>
        this.inventory.set(
          list.products.map((p) => ({
            id: String(p.id),
            name: p.name,
            photo: p.photos?.[0] ?? null,
            stock: totalStockOf(p),
            cost: p.productionCost != null ? Number(p.productionCost) : null,
            price: Number(p.price) || 0,
          }))
        )
      )
      .mapLeft(() => this.inventory.set([]));
  }

  /** Productos con stock que no se vendieron en el periodo (cualquier estado
   *  menos cancelada), valorados a costo (o a precio si no tienen costo). */
  protected readonly idleStockRows = computed(() => {
    const inv = this.inventory();
    if (!inv) return [];
    const sold = new Set<string>();
    for (const o of this.metricsOrders()) {
      if (o.status === 'cancelled') continue;
      for (const it of o.products ?? []) if (!it.isCustom) sold.add(String(it.productId));
    }
    return idleStock(inv, sold);
  });
  protected readonly IDLE_PREVIEW = 10;
  protected readonly showAllIdle = signal(false);
  protected readonly visibleIdleRows = computed(() =>
    this.showAllIdle() ? this.idleStockRows() : this.idleStockRows().slice(0, this.IDLE_PREVIEW)
  );

  /** KPIs de la pestaña Productos. */
  protected readonly productKpis = computed(() => {
    const sold = this.soldProducts();
    const idle = this.idleStockRows();
    return {
      units: sold.reduce((n, r) => n + r.quantity, 0),
      revenue: sold.reduce((n, r) => n + r.revenue, 0),
      distinct: sold.length,
      idleProducts: idle.length,
      idleUnits: idle.reduce((n, r) => n + r.stock, 0),
      idleValue: idle.reduce((n, r) => n + r.value, 0),
    };
  });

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
    if (changes === 0) return;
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
  public readonly topProducts = computed(() => this.soldProducts().slice(0, 10));

  /** Todos los productos vendidos del periodo (los KPIs de Productos suman
   *  sobre esta lista; la gráfica y la tabla muestran solo los 10 primeros). */
  public readonly soldProducts = computed(() => {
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
          ? (OrderMetricsComponent.customUnitCost(item) ?? undefined)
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
      .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);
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
        const key = OrderMetricsComponent.saleKey(item);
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
      const lines = (order.products ?? []).filter((it) => OrderMetricsComponent.saleKey(it) === key);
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


  /** `silent`: refresco en tiempo real, sin poner la tabla en "Cargando". */
  private loadMetrics(silent = false) {
    const range = this.buildMetricsRange();
    if (!range) return;
    // Skeleton mientras carga un periodo nuevo; el refresco en tiempo real
    // (`silent`) actualiza sin taparlo.
    const request = ++this.skeletonRequest;
    const key = orderMetricsKey(this.tenantStore.tenantId(), range, range.useBs);
    // Mismo periodo ya visto (se volvió a la pestaña): se pinta de una vez y se
    // actualiza por detrás.
    const seen = key !== null && this.cache.orders?.key === key ? this.cache.orders : null;
    if (seen) this.metricsOrders.set(seen.orders);
    const hasMetrics = key !== null && this.cache.metricsKey === key && !!this.orderStore.metrics();
    const isSales = this.section() === 'sales';
    if (!silent) this.showSkeleton.set(isSales ? !hasMetrics : !seen);
    const metrics = this.orderStore.loadOrderMetrics(range).then(() => {
      if (request === this.skeletonRequest) this.cache.metricsKey = key;
    });
    const orders = this.loadMetricsOrders(range, silent || !!seen, key);
    // Ventas pinta los totales apenas llegan; la lista de órdenes (más pesada)
    // tiene su propia carga. Productos sale entero de esa lista.
    (isSales ? metrics : orders).finally(() => {
      if (request === this.skeletonRequest) this.showSkeleton.set(false);
    });
  }
  protected readonly showSkeleton = signal(true);
  private readonly cache = inject(OrderMetricsCache);
  private skeletonRequest = 0;

  /** Trae las órdenes del periodo (con sus productos) para el desglose y la
   *  ganancia estimada del rango. Reusa la ganancia por orden ya definida. */
  private metricsOrdersRequest = 0;
  private async loadMetricsOrders(range: { start: string; end: string }, silent = false, key: string | null = null): Promise<void> {
    const request = ++this.metricsOrdersRequest;
    if (!silent) this.isLoadingMetricsOrders.set(true);
    const orders = await this.orderStore.fetchOrdersInRange(range.start, range.end);
    // Si mientras tanto se pidió otro rango, esta respuesta ya no vale.
    if (request !== this.metricsOrdersRequest) return;
    this.metricsOrders.set(orders);
    this.cache.orders = key ? { key, orders } : null;
    this.isLoadingMetricsOrders.set(false);
  }

  /** [start, end) + todayStart (zona local del admin) + moneda de las métricas. */
  private buildMetricsRange():
    | { start: string; end: string; todayStart: string; useBs: boolean }
    | null {
    const range = this.period.range();
    return range ? { ...range, useBs: this.metricsUseBs() } : null;
  }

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
        ? OrderMetricsComponent.customUnitCost(item)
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

  // ── Helpers de la tabla "Órdenes del periodo" (mismos que en Órdenes) ─────
  public readonly PRODUCTS_PREVIEW = 3;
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

  statusKey(order: Order): OrderStatusKey {
    return statusKeyOf(order, this.stageStore.defs());
  }

  statusColor(key: OrderStatusKey): string {
    return this.stageStore.def(key)?.color ?? BASE_STATUS_META[key as OrderStatus]?.color ?? '#9ca3af';
  }

  statusLabel(order: Order): string {
    const key = this.statusKey(order);
    return this.stageStore.def(key)?.label ?? key;
  }

  getStatusDotClass(): string {
    return 'w-2 h-2 rounded-full shrink-0';
  }

  getStatusBadgeClass(): string {
    return 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-white border border-grey-100 text-grey-700';
  }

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

  async ngOnInit() {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (tenantId) {
      this.tenantCurrency.load(tenantId);
      this.loadProductCosts(tenantId);
      this.restoreProfitSelection(tenantId);
    }
    this.stageStore.load();
    if (this.section() === 'products') this.loadInventory();
    this.orderRealtime.subscribe();
  }

  ngOnDestroy() {
    this.orderRealtime.unsubscribe();
    if (this.metricsRefreshTimer) clearTimeout(this.metricsRefreshTimer);
  }

  /** Detalle de una orden en el mismo modal que Órdenes (sin salir de Métricas). */
  openOrderDetail(order: Order) {
    this.dialogService.open(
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
  }

  // ── Mejores clientes del periodo (mismos estados que la ganancia) ─────────
  public readonly topCustomers = computed(() => {
    const byKey = new Map<string, { name: string; phone: string; orders: number; total: number; last: string }>();
    for (const o of this.profitOrders()) {
      const name = (o.name ?? '').trim() || '—';
      const phone = o.phone ?? '';
      const key = phone.replace(/\D/g, '') || name.toLowerCase();
      const row = byKey.get(key) ?? { name, phone, orders: 0, total: 0, last: o.createdAt };
      row.orders += 1;
      row.total += Number(o.totalUsd) || 0;
      if (o.createdAt > row.last) row.last = o.createdAt;
      byKey.set(key, row);
    }
    return [...byKey.values()].sort((a, b) => b.total - a.total || b.orders - a.orders).slice(0, 10);
  });

  /** Clientes distintos y recurrentes (2+ órdenes) del periodo. */
  public readonly customerStats = computed(() => {
    const counts = new Map<string, number>();
    for (const o of this.profitOrders()) {
      const key = (o.phone ?? '').replace(/\D/g, '') || (o.name ?? '').trim().toLowerCase();
      if (!key) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const total = counts.size;
    const returning = [...counts.values()].filter((n) => n > 1).length;
    return { total, returning, newOnes: total - returning };
  });

  // ── ¿A qué hora te compran? (órdenes por día de la semana y hora, local) ──
  public readonly hasPurchaseHours = computed(() => this.profitOrders().length > 0);
  public readonly purchaseHoursOptions = computed<ApexOptions>(() => {
    const matrix: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));
    for (const o of this.profitOrders()) {
      const d = new Date(o.createdAt);
      if (isNaN(d.getTime())) continue;
      matrix[d.getDay()][d.getHours()] += 1;
    }
    return heatmapOptions(matrix, 'Órdenes', '100%');
  });

  // ── Productos: gráfica de los más vendidos (unidades) ────────────────────
  public readonly topProductsChart = computed<ApexOptions>(() => {
    const rows = this.topProducts();
    return {
      chart: { type: 'bar', height: Math.max(220, rows.length * 34 + 40), fontFamily: 'inherit', toolbar: { show: false }, animations: { speed: 400 } },
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '65%' } },
      colors: ['#6366f1'],
      dataLabels: { enabled: true, style: { fontSize: '11px' } },
      series: [{ name: 'Unidades', data: rows.map((r) => r.quantity) }],
      xaxis: {
        categories: rows.map((r) => (r.name.length > 28 ? r.name.slice(0, 27) + '…' : r.name)),
        labels: { style: { colors: '#94a3b8', fontSize: '11px' } },
      },
      yaxis: { labels: { style: { colors: '#475569', fontSize: '12px' }, maxWidth: 220 } },
      grid: { borderColor: '#eef2ff', strokeDashArray: 4 },
      tooltip: { y: { formatter: (v: number) => `${v} u.` } },
      states: { hover: { filter: { type: 'none' } }, active: { filter: { type: 'none' } } },
    };
  });
}

/** Heatmap 7×24 (domingo arriba) con el mismo estilo que el de visitas. */
/** Heatmap día × hora con el estilo de Métricas › Visitas. `height` '100%'
 *  llena el contenedor (h-72 en Visitas y Visión general). */
export function heatmapOptions(matrix: number[][], label: string, height: number | string = 300): ApexOptions {
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  const series = [...days].reverse().map((day, ri) => {
    const dayIndex = 6 - ri;
    return {
      name: day,
      data: Array.from({ length: 24 }, (_, h) => ({ x: String(h), y: matrix[dayIndex]?.[h] ?? 0 })),
    };
  });
  return {
    chart: { type: 'heatmap', height, fontFamily: 'inherit', toolbar: { show: false }, animations: { enabled: false } },
    colors: ['#6366f1'],
    dataLabels: {
      enabled: true,
      style: { fontSize: '10px', fontWeight: '400', colors: ['#fff'] },
      formatter: (val: number) => (val === 0 ? '' : String(val)),
    },
    plotOptions: {
      heatmap: {
        shadeIntensity: 0.6,
        radius: 4,
        enableShades: true,
        colorScale: { ranges: [{ from: 0, to: 0, color: '#EEF2FF', name: '0' }] },
      },
    },
    series,
    stroke: { width: 2, colors: ['#fff'] },
    tooltip: { theme: 'dark', y: { formatter: (val: number) => `${val} ${label.toLowerCase()}` } },
    xaxis: {
      type: 'category',
      labels: {
        style: { fontSize: '11px', colors: '#9ca3af' },
        formatter: (val: string) => {
          const h = parseInt(val);
          if (h === 0) return '12am';
          if (h === 12) return '12pm';
          return h < 12 ? `${h}am` : `${h - 12}pm`;
        },
      },
      tooltip: { enabled: false },
    },
    yaxis: { labels: { style: { fontSize: '11px', colors: '#9ca3af' } } },
    legend: { show: false },
  };
}
