import { Component, computed, input, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent } from '@ui';
import { ApexOptions, NgApexchartsModule } from 'ng-apexcharts';
import { MetricsUpgradeDialogComponent } from '../metrics-upgrade-dialog/metrics-upgrade-dialog';

import { MetricsPage, MetricsRequiredPlan } from '../../../domain';
export type { MetricsPage } from '../../../domain';
type MockKind = 'kpis' | 'area' | 'bar' | 'stacked' | 'hbar' | 'donut' | 'heatmap' | 'table';
interface MockCard {
  title: string;
  kind: MockKind;
  span: 'full' | 'half' | 'third' | 'two-thirds';
}

/** Tarjetas del mockup por página: mismos títulos que la vista real. */
const PAGES: Record<MetricsPage, MockCard[]> = {
  overview: [
    { title: 'Tu catálogo en números', kind: 'kpis', span: 'full' },
    { title: 'Visitas en tu catálogo', kind: 'area', span: 'two-thirds' },
    { title: 'Conversión de visitas a órdenes', kind: 'donut', span: 'third' },
    { title: 'Ventas por día', kind: 'bar', span: 'full' },
    { title: '¿Cuándo te visitan más?', kind: 'heatmap', span: 'half' },
    { title: 'Productos más vistos', kind: 'hbar', span: 'half' },
  ],
  sales: [
    { title: 'Ventas, ticket promedio y ganancia', kind: 'kpis', span: 'full' },
    { title: 'Ventas por día', kind: 'area', span: 'two-thirds' },
    { title: 'Distribución por estado', kind: 'donut', span: 'third' },
    { title: 'Órdenes por día y estado', kind: 'stacked', span: 'full' },
    { title: 'Mejores clientes', kind: 'table', span: 'half' },
    { title: '¿A qué hora te compran?', kind: 'heatmap', span: 'half' },
    { title: 'Ingresos por método de pago', kind: 'stacked', span: 'half' },
    { title: 'Órdenes del periodo', kind: 'table', span: 'half' },
  ],
  products: [
    { title: 'Unidades vendidas por producto', kind: 'hbar', span: 'half' },
    { title: 'Productos más vistos', kind: 'hbar', span: 'half' },
    { title: 'Productos más vendidos', kind: 'table', span: 'full' },
    { title: 'Ventas por producto', kind: 'table', span: 'full' },
  ],
  visits: [
    { title: 'Visitas en tu catálogo', kind: 'area', span: 'full' },
    { title: 'Horas activas', kind: 'heatmap', span: 'two-thirds' },
    { title: '¿De dónde llegan tus visitas?', kind: 'donut', span: 'third' },
    { title: 'Navegador', kind: 'donut', span: 'third' },
    { title: 'Dispositivo', kind: 'donut', span: 'third' },
    { title: 'Sistema operativo', kind: 'donut', span: 'third' },
  ],
};

const SPAN_CLASS: Record<MockCard['span'], string> = {
  full: 'lg:col-span-6',
  'two-thirds': 'lg:col-span-4',
  half: 'lg:col-span-3',
  third: 'lg:col-span-2',
};

const BAR_DATA = [12, 19, 9, 24, 15, 28, 21, 17, 26, 14, 30, 22];
const AREA_DATA = [8, 14, 11, 19, 16, 24, 20, 29, 23, 31, 27, 35];

/**
 * Plan gratis: la sección Métricas se ve, pero sin ningún dato real. Mockup
 * con los mismos bloques de la vista (datos inventados, borrosos) y un candado
 * por tarjeta que abre el modal para mejorar el plan.
 */
@Component({
  selector: 'lib-metrics-locked',
  standalone: true,
  imports: [NgApexchartsModule, IconComponent, TranslocoPipe, MetricsUpgradeDialogComponent],
  template: `
    <div class="grid grid-cols-1 lg:grid-cols-6 gap-4" data-testid="metrics-locked">
      @for (card of cards(); track card.title) {
      <div [class]="spanClass(card)">
        <h3 class="text-sm font-bold text-grey-500">{{ card.title | transloco }}</h3>
        <div class="blur-[5px] opacity-70 pointer-events-none select-none" aria-hidden="true">
          @switch (card.kind) {
            @case ('kpis') {
            <div class="grid grid-cols-2 lg:grid-cols-5 gap-3">
              @for (k of kpis; track k) {
              <div class="rounded-lg border border-grey-100 p-4 flex flex-col gap-2">
                <span class="text-xs text-grey-400">{{ k | transloco }}</span>
                <span class="text-2xl font-bold text-grey-700">XXX</span>
                <span class="text-xs text-emerald-500">+ XX%</span>
              </div>
              }
            </div>
            }
            @case ('table') {
            <div class="flex flex-col gap-3 py-2">
              @for (r of [1, 2, 3, 4, 5]; track r) {
              <div class="flex items-center gap-4">
                <span class="h-3 rounded bg-grey-100" [style.width.%]="30 + r * 7"></span>
                <span class="h-3 w-10 rounded bg-grey-100 ml-auto"></span>
                <span class="h-3 w-16 rounded bg-grey-100"></span>
              </div>
              }
            </div>
            }
            @default {
            @let c = chartFor(card.kind);
            <apx-chart
              [chart]="c.chart!"
              [series]="c.series!"
              [colors]="c.colors!"
              [labels]="c.labels ?? []"
              [xaxis]="c.xaxis ?? {}"
              [yaxis]="c.yaxis ?? {}"
              [plotOptions]="c.plotOptions ?? {}"
              [dataLabels]="c.dataLabels ?? { enabled: false }"
              [legend]="c.legend ?? { show: false }"
              [grid]="c.grid ?? {}"
              [stroke]="c.stroke ?? {}"
              [fill]="c.fill ?? {}"
              [tooltip]="{ enabled: false }"
            ></apx-chart>
            }
          }
        </div>
        <button
          type="button"
          class="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 mt-3 w-11 h-11 rounded-full bg-white border border-grey-100 shadow-md flex items-center justify-center hover:scale-105 hover:border-primary-200 transition cursor-pointer"
          [attr.aria-label]="'Desbloquear métricas' | transloco"
          data-testid="metrics-lock"
          (click)="upgrade.show()"
        >
          <ui-icon name="lock" styleClass="size-4 text-grey-600" />
        </button>
      </div>
      }
    </div>
    <lib-metrics-upgrade-dialog #upgrade [requires]="requires()" />
  `,
})
export class MetricsLockedComponent {
  public readonly page = input.required<MetricsPage>();
  /** Plan que hace falta: cualquier pago (gratis) o Pro (Básico). */
  public readonly requires = input<MetricsRequiredPlan>('paid');
  protected readonly upgrade = viewChild.required(MetricsUpgradeDialogComponent);

  protected readonly cards = computed(() => PAGES[this.page()]);
  protected readonly kpis = ['Visitantes', 'Órdenes', 'Facturación', 'Ticket promedio', 'Conversión'];

  /** Abre el modal de mejorar plan (lo usa también el aviso de arriba). */
  openUpgrade(): void {
    this.upgrade().show();
  }

  protected spanClass(card: MockCard): string {
    return 'relative bg-white rounded-xl border border-grey-100 shadow-sm p-5 flex flex-col gap-3 overflow-hidden ' + SPAN_CLASS[card.span];
  }

  private readonly charts = new Map<MockKind, ApexOptions>();

  protected chartFor(kind: MockKind): ApexOptions {
    const cached = this.charts.get(kind);
    if (cached) return cached;
    const base = {
      fontFamily: 'inherit',
      toolbar: { show: false },
      animations: { enabled: false },
      sparkline: { enabled: false },
    };
    const axis = { labels: { show: false }, axisBorder: { show: false }, axisTicks: { show: false } };
    let opts: ApexOptions;
    switch (kind) {
      case 'area':
        opts = {
          chart: { ...base, type: 'area', height: 220 },
          series: [{ name: 'x', data: AREA_DATA }],
          colors: ['#6366f1'],
          stroke: { curve: 'smooth', width: 3 },
          fill: { type: 'gradient', gradient: { opacityFrom: 0.5, opacityTo: 0.05 } },
          xaxis: axis,
          yaxis: { show: false },
          grid: { borderColor: '#eef2ff', strokeDashArray: 4 },
        };
        break;
      case 'bar':
        opts = {
          chart: { ...base, type: 'bar', height: 220 },
          series: [{ name: 'x', data: BAR_DATA }],
          colors: ['#6366f1'],
          plotOptions: { bar: { borderRadius: 4, columnWidth: '55%' } },
          xaxis: axis,
          yaxis: { show: false },
          grid: { borderColor: '#eef2ff', strokeDashArray: 4 },
        };
        break;
      case 'stacked':
        opts = {
          chart: { ...base, type: 'bar', height: 220, stacked: true },
          series: [
            { name: 'a', data: BAR_DATA.slice(0, 8) },
            { name: 'b', data: BAR_DATA.slice(2, 10).map((v) => Math.round(v / 2)) },
            { name: 'c', data: BAR_DATA.slice(4, 12).map((v) => Math.round(v / 3)) },
          ],
          colors: ['#4f46e5', '#818cf8', '#c7d2fe'],
          plotOptions: { bar: { borderRadius: 3, columnWidth: '55%' } },
          xaxis: axis,
          yaxis: { show: false },
          grid: { borderColor: '#eef2ff', strokeDashArray: 4 },
        };
        break;
      case 'hbar':
        opts = {
          chart: { ...base, type: 'bar', height: 220 },
          series: [{ name: 'x', data: [30, 24, 19, 14, 9] }],
          colors: ['#6366f1'],
          plotOptions: { bar: { horizontal: true, borderRadius: 4, barHeight: '60%' } },
          xaxis: { ...axis, categories: ['xxxxxxxx', 'xxxxxx', 'xxxxxxxxx', 'xxxxx', 'xxxxxxx'] },
          yaxis: { labels: { style: { colors: '#cbd5e1' } } },
          grid: { borderColor: '#eef2ff', strokeDashArray: 4 },
        };
        break;
      case 'donut':
        opts = {
          chart: { ...base, type: 'donut', height: 220 },
          series: [55, 25, 12, 8],
          labels: ['a', 'b', 'c', 'd'],
          colors: ['#4f46e5', '#818cf8', '#a5b4fc', '#e0e7ff'],
          plotOptions: { pie: { donut: { size: '68%' } } },
          stroke: { width: 2, colors: ['#fff'] },
        };
        break;
      case 'heatmap':
      default: {
        const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
        opts = {
          chart: { ...base, type: 'heatmap', height: 240 },
          series: days.map((name, d) => ({
            name,
            data: Array.from({ length: 24 }, (_, h) => ({
              x: String(h),
              y: Math.max(0, Math.round(10 * Math.sin((h - 6) / 4) + ((d * 7 + h * 3) % 6))),
            })),
          })),
          colors: ['#6366f1'],
          plotOptions: { heatmap: { radius: 3, shadeIntensity: 0.6 } },
          stroke: { width: 2, colors: ['#fff'] },
          xaxis: { labels: { show: false }, axisTicks: { show: false } },
          yaxis: { labels: { style: { colors: '#cbd5e1' } } },
        };
      }
    }
    this.charts.set(kind, opts);
    return opts;
  }
}
