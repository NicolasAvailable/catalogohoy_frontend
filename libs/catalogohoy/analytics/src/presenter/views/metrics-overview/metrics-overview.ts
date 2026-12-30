import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { EcommerceConfigStore, TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { heatmapOptions, MetricsRange, MetricsSkeletonComponent, OrderMetrics, OrderMetricsCache, orderMetricsKey, OrderMetricsPeriodStore, OrderService, previousRange } from '@catalogohoy/order';
import { TenantStore } from '@catalogohoy/tenant';
import { IconComponent, SkeletonListComponent } from '@ui';
import { ApexOptions, NgApexchartsModule } from 'ng-apexcharts';
import { localUtcOffsetHours, shiftHourMatrix, TimeSeriesPoint } from '../../../domain';
import { AnalyticsStore } from '../../../infrastructure';

interface Kpi {
  label: string;
  hint: string;
  /** null = todavía no hay dato (la carga falló). */
  value: number | null;
  previous: number | null;
  format: 'int' | 'money' | 'pct';
  testId: string;
  loading: boolean;
}

const DAYS_LONG = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];

/**
 * Métricas → Visión general: el periodo elegido arriba vs. el anterior del
 * mismo largo. Cruza las visitas del catálogo (PostHog) con las órdenes (RPC
 * `order_metrics`).
 */
@Component({
  selector: 'lib-metrics-overview',
  standalone: true,
  imports: [NgApexchartsModule, DecimalPipe, IconComponent, TranslocoPipe, RouterLink, MetricsSkeletonComponent, SkeletonListComponent],
  templateUrl: './metrics-overview.html',
})
export class MetricsOverviewComponent implements OnInit {
  protected readonly analytics = inject(AnalyticsStore);
  private readonly orderService = inject(OrderService);
  private readonly tenantStore = inject(TenantStore);
  private readonly configStore = inject(EcommerceConfigStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);

  protected readonly current = signal<OrderMetrics | null>(null);
  protected readonly previous = signal<OrderMetrics | null>(null);
  protected readonly loadingOrders = signal(true);

  /** Mismo criterio de moneda que Ventas y clientes. */
  private readonly useBs = computed(() => !(this.configStore.config()?.showReferencePrice ?? true));
  protected readonly symbol = computed(() => {
    if (this.useBs()) {
      const s = this.tenantCurrency.localSymbol() || 'Bs.';
      return s.endsWith(' ') ? s : s + ' ';
    }
    return this.tenantCurrency.displaySymbol() || this.configStore.config()?.currencySymbol || '$';
  });

  private readonly period = inject(OrderMetricsPeriodStore);
  private readonly cache = inject(OrderMetricsCache);
  private tenantId: number | null = null;
  private ordersRequest = 0;

  async ngOnInit() {
    this.tenantId = await this.tenantStore.getTenantIdAsync();
    if (this.tenantId) this.tenantCurrency.load(this.tenantId);
    const range = this.period.current();
    if (range) this.loadOrders(range);
    else this.loadingOrders.set(false);
  }

  /** Al cambiar el periodo: órdenes del periodo y del anterior + visitas. */
  private readonly reloadOnPeriod = effect(() => {
    const range = this.period.current();
    if (!range) return;
    untracked(() => {
      this.analytics.ensureLoaded(range);
      if (this.tenantId) this.loadOrders(range);
    });
  });

  private async loadOrders(range: MetricsRange): Promise<void> {
    if (!this.tenantId) return;
    const request = ++this.ordersRequest;
    // Ya visto: se pinta de una vez y se actualiza por detrás.
    const key = orderMetricsKey(this.tenantId, range, this.useBs());
    const seen = key !== null && this.cache.overview?.key === key ? this.cache.overview : null;
    this.current.set(seen?.current ?? null);
    this.previous.set(seen?.previous ?? null);
    this.loadingOrders.set(!seen);
    const prev = previousRange(range);
    const [cur, before] = await Promise.all([
      this.orderService.getOrderMetrics(this.tenantId, range.start, range.end, range.todayStart, this.useBs()),
      this.orderService.getOrderMetrics(this.tenantId, prev.start, prev.end, range.todayStart, this.useBs()),
    ]);
    if (request !== this.ordersRequest) return;
    cur.mapRight((m) => this.current.set(m));
    before.mapRight((m) => this.previous.set(m));
    const current = this.current();
    if (key && current) this.cache.overview = { key, current, previous: this.previous() };
    this.loadingOrders.set(false);
  }

  /** La función de visitas vieja ignora el periodo (siempre 30 días). */
  protected readonly visitsIgnorePeriod = computed(() => {
    const d = this.analytics.data();
    return !!d && !d.range && this.period.preset() !== 'last_30';
  });

  protected readonly visitors = computed(() => this.analytics.data()?.users?.amount ?? null);
  protected readonly prevVisitors = computed(() => this.analytics.data()?.previous?.uniqueUsers ?? null);

  private conversion(orders: number, visitors: number): number {
    return visitors > 0 ? (orders / visitors) * 100 : 0;
  }

  protected readonly kpis = computed<Kpi[]>(() => {
    const c = this.current();
    const p = this.previous();
    const v = this.visitors();
    const pv = this.prevVisitors();
    // Cada número espera solo a lo suyo: las visitas tardan mucho más.
    const visits = this.analytics.isLoading();
    const orders = this.loadingOrders();
    return [
      { label: 'Visitantes únicos', hint: 'Personas distintas que abrieron tu catálogo', value: v, previous: pv, format: 'int', testId: 'kpi-visitors', loading: visits },
      { label: 'Órdenes', hint: 'Órdenes creadas en el periodo', value: c?.rangeTotalOrders ?? null, previous: p ? p.rangeTotalOrders : null, format: 'int', testId: 'kpi-orders', loading: orders },
      { label: 'Facturación', hint: 'Monto total de las órdenes del periodo', value: c?.rangeTotalAmount ?? null, previous: p ? p.rangeTotalAmount : null, format: 'money', testId: 'kpi-revenue', loading: orders },
      { label: 'Ticket promedio', hint: 'Monto promedio por orden', value: c?.rangeAvgTicket ?? null, previous: p ? p.rangeAvgTicket : null, format: 'money', testId: 'kpi-ticket', loading: orders },
      {
        label: 'Conversión',
        hint: 'Órdenes por cada 100 visitantes',
        value: c && v !== null ? this.conversion(c.rangeTotalOrders, v) : null,
        previous: p && pv !== null ? this.conversion(p.rangeTotalOrders, pv) : null,
        format: 'pct',
        testId: 'kpi-conversion',
        loading: visits || orders,
      },
    ];
  });

  /** Variación % vs. el periodo anterior (null si no hay base para comparar). */
  protected variation(k: Kpi): number | null {
    if (k.previous === null || k.value === null) return null;
    if (k.previous === 0) return k.value === 0 ? 0 : null;
    return ((k.value - k.previous) / k.previous) * 100;
  }

  // ── Visitas por día (30 días) ─────────────────────────────────────────────
  protected readonly visitsChart = computed<ApexOptions>(() => {
    const d = this.analytics.data();
    const data = (d?.rangeDays ?? d?.pageViews?.series?.['one-month']?.[0]?.data ?? []) as TimeSeriesPoint[];
    return {
      chart: { type: 'area', height: 260, fontFamily: 'inherit', toolbar: { show: false }, zoom: { enabled: false }, animations: { speed: 400 } },
      colors: ['#6366f1'],
      dataLabels: { enabled: false },
      fill: { type: 'gradient', gradient: { shade: 'light', opacityFrom: 0.5, opacityTo: 0.05 } },
      grid: { borderColor: '#eef2ff', strokeDashArray: 4 },
      series: [{ name: 'Visitas', data: data.map((p) => ({ x: p.x, y: p.y })) }],
      stroke: { curve: 'smooth', width: 3 },
      xaxis: {
        type: 'datetime',
        axisBorder: { show: false },
        axisTicks: { show: false },
        crosshairs: { show: false },
        tooltip: { enabled: false },
        labels: { style: { colors: '#94a3b8', fontSize: '11px' }, datetimeUTC: true, datetimeFormatter: { day: 'dd MMM' } },
      },
      yaxis: { labels: { style: { colors: '#94a3b8', fontSize: '11px' }, formatter: (v: number) => `${Math.round(v)}` } },
      tooltip: { x: { format: 'dd MMM' } },
      states: { hover: { filter: { type: 'none' } }, active: { filter: { type: 'none' } } },
    };
  });
  protected readonly hasVisits = computed(
    () => {
      const d = this.analytics.data();
      return ((d?.rangeDays ?? d?.pageViews?.series?.['one-month']?.[0]?.data ?? []) as TimeSeriesPoint[]).some((p) => p.y > 0);
    }
  );

  // ── Ventas por día (30 días) ──────────────────────────────────────────────
  protected readonly salesChart = computed<ApexOptions>(() => {
    const byDay = this.current()?.byDay ?? [];
    const symbol = this.symbol();
    return {
      chart: { type: 'bar', height: 260, fontFamily: 'inherit', toolbar: { show: false }, animations: { speed: 400 } },
      colors: ['#10b981'],
      dataLabels: { enabled: false },
      plotOptions: { bar: { borderRadius: 4, columnWidth: '60%' } },
      grid: { borderColor: '#ecfdf5', strokeDashArray: 4 },
      series: [{ name: 'Ventas', data: byDay.map((d) => ({ x: new Date(d.date).getTime(), y: d.amount })) }],
      xaxis: {
        type: 'datetime',
        axisBorder: { show: false },
        axisTicks: { show: false },
        labels: { style: { colors: '#94a3b8', fontSize: '11px' }, datetimeUTC: false, datetimeFormatter: { day: 'dd MMM' } },
      },
      yaxis: { labels: { style: { colors: '#94a3b8', fontSize: '11px' }, formatter: (v: number) => `${symbol}${Math.round(v)}` } },
      tooltip: { x: { format: 'dd MMM' }, y: { formatter: (v: number) => `${symbol}${v.toLocaleString('es', { maximumFractionDigits: 2 })}` } },
      states: { hover: { filter: { type: 'none' } }, active: { filter: { type: 'none' } } },
    };
  });

  // ── ¿Cuándo te visitan más? (heatmap en la hora local del navegador) ──────
  /** PostHog devuelve la matriz en UTC; la llevamos a la hora del admin. */
  /** Igual que en Visitas: usuarios únicos o vistas de página. */
  protected readonly visitHoursMode = signal<'unique-users' | 'pageviews'>('unique-users');
  protected readonly visitHoursModes: { value: 'unique-users' | 'pageviews'; label: string }[] = [
    { value: 'unique-users', label: 'Usuarios únicos' },
    { value: 'pageviews', label: 'Vistas de página' },
  ];
  private readonly localVisitMatrix = computed<number[][] | null>(() => {
    const hours = this.analytics.data()?.activeHours;
    const utc = this.visitHoursMode() === 'unique-users' ? hours?.byUniqueUsers : hours?.byPageViews;
    if (!utc) return null;
    return shiftHourMatrix(utc, localUtcOffsetHours());
  });
  protected readonly hasVisitHours = computed(() => (this.localVisitMatrix() ?? []).some((r) => r.some((v) => v > 0)));
  protected readonly visitHoursChart = computed(() => heatmapOptions(this.localVisitMatrix() ?? [], this.visitHoursMode() === 'unique-users' ? 'Visitantes' : 'Vistas', '100%'));

  /** "Tus clientes entran más los jueves entre 8 y 9 pm". */
  protected readonly peakVisit = computed(() => {
    const m = this.localVisitMatrix();
    if (!m) return null;
    let best = { d: 0, h: 0, v: 0 };
    m.forEach((row, d) => row.forEach((v, h) => v > best.v && (best = { d, h, v })));
    if (!best.v) return null;
    const fmt = (h: number) => {
      const hh = h % 12 === 0 ? 12 : h % 12;
      return `${hh} ${h < 12 ? 'am' : 'pm'}`;
    };
    return { day: DAYS_LONG[best.d], from: fmt(best.h), to: fmt((best.h + 1) % 24) };
  });

  // ── Productos más vistos ─────────────────────────────────────────────────
  protected readonly topViewed = computed(() => (this.analytics.data()?.topViewedProducts ?? []).slice(0, 5));
  protected readonly topViewedChart = computed<ApexOptions>(() => {
    const rows = this.topViewed();
    return {
      chart: { type: 'bar', height: Math.max(200, rows.length * 38 + 40), fontFamily: 'inherit', toolbar: { show: false } },
      plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '60%' } },
      colors: ['#8b5cf6'],
      dataLabels: { enabled: true, style: { fontSize: '11px' } },
      series: [{ name: 'Vistas', data: rows.map((r) => r.views) }],
      xaxis: {
        categories: rows.map((r) => (r.name.length > 26 ? r.name.slice(0, 25) + '…' : r.name || '—')),
        labels: { style: { colors: '#94a3b8', fontSize: '11px' } },
      },
      yaxis: { labels: { style: { colors: '#475569', fontSize: '12px' }, maxWidth: 200 } },
      grid: { borderColor: '#f5f3ff', strokeDashArray: 4 },
      states: { hover: { filter: { type: 'none' } }, active: { filter: { type: 'none' } } },
    };
  });
}
