import { NgClass } from '@angular/common';
import {
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { toast } from 'ngx-sonner';
import {
  LiveMetricsService,
  LiveRevenueMetrics,
} from '../dashboard/live-metrics.service';
import {
  CHANNEL_LABELS,
  COUNTRY_NAMES,
  daysBetween,
  fmtInt,
  fmtShortDate,
  fmtUsd,
  niceMax,
  PLAN_LABELS,
  RANGE_OPTIONS,
  ShowcaseMetrics,
  ShowcaseRange,
} from './showcase.model';
import { ShowcaseService } from './showcase.service';

type ChartMode = 'usd' | 'orders';
type Breakdown = 'country' | 'currency';

/** Tonos del gráfico de suscriptores por plan (negro → gris). */
const PLAN_TONES = ['#111111', '#6b6b6b', '#bdbdbd', '#e2e2e2'];

/**
 * "Resumen" de la plataforma: una vista limpia (blanco/negro, tipografía grande)
 * pensada para sacar capturas y publicarlas (LinkedIn). Con `captureMode`
 * (ruta /captura) se dibuja dentro de una ventana estilo macOS, sin el menú
 * del panel, lista para la captura.
 *
 * Usa colores fijos (neutral/hex) a propósito: no sigue el modo oscuro del
 * panel para que la captura salga siempre igual.
 */
@Component({
  selector: 'app-showcase',
  standalone: true,
  imports: [NgClass, RouterLink],
  host: { class: 'flex-1 min-h-0 flex flex-col' },
  styles: [
    `
      :host {
        font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter',
          'Segoe UI', system-ui, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .num {
        font-feature-settings: 'tnum' 1;
        letter-spacing: -0.035em;
      }
    `,
  ],
  template: `
    <div
      [ngClass]="
        captureMode()
          ? 'min-h-screen w-full bg-[#ececec] flex items-start justify-center px-10 py-12'
          : 'flex flex-col'
      "
    >
      <div
        data-testid="showcase-window"
        [ngClass]="
          captureMode()
            ? 'w-full max-w-[1180px] bg-white rounded-[14px] shadow-[0_30px_80px_-20px_rgba(0,0,0,0.35),0_0_0_1px_rgba(0,0,0,0.08)] overflow-hidden'
            : 'w-full bg-white rounded-2xl border border-neutral-200'
        "
      >
        @if (captureMode()) {
          <div
            class="h-11 flex items-center gap-2 px-4 border-b border-neutral-200 bg-[#f6f6f6]"
          >
            <span class="w-3 h-3 rounded-full bg-[#ff5f57]"></span>
            <span class="w-3 h-3 rounded-full bg-[#febc2e]"></span>
            <span class="w-3 h-3 rounded-full bg-[#28c840]"></span>
            <span class="ml-3 text-[13px] font-semibold text-neutral-600">
              CatalogoHoy Métricas
            </span>
          </div>
        }

        <div class="px-10 pt-6 pb-8 text-[#111]">
          <!-- Header -->
          <header
            class="flex items-center justify-between gap-6 pb-5 border-b border-neutral-200"
          >
            <div class="flex items-center gap-3 min-w-0">
              <img
                src="https://yvkurjivijnhliofmfmj.supabase.co/storage/v1/object/public/catalogohoy/favicon-c.png"
                alt=""
                class="w-11 h-11 rounded-xl object-cover shrink-0"
              />
              <div class="flex flex-col min-w-0">
                <span class="text-[22px] leading-tight font-bold tracking-tight">
                  CatalogoHoy Métricas
                </span>
                <span class="text-[13px] text-neutral-500">
                  @if (data(); as d) {
                    {{ daysLive() }} días vendiendo en la plataforma
                  } @else {
                    &nbsp;
                  }
                </span>
              </div>
            </div>

            <div
              class="hidden md:flex items-center bg-neutral-100 rounded-xl p-1"
              role="tablist"
            >
              @for (m of chartModes; track m.value) {
                <button
                  type="button"
                  role="tab"
                  (click)="chartMode.set(m.value)"
                  [attr.aria-selected]="chartMode() === m.value"
                  class="px-4 py-1.5 rounded-lg text-[14px] font-medium transition-colors cursor-pointer"
                  [ngClass]="
                    chartMode() === m.value
                      ? 'bg-white shadow-sm text-[#111]'
                      : 'text-neutral-500 hover:text-neutral-700'
                  "
                >
                  {{ m.label }}
                </button>
              }
            </div>

            <div class="flex items-center gap-3 shrink-0">
              <span class="text-[13px] text-neutral-500">
                Actualizado · {{ updatedAt() }}
              </span>
              <button
                type="button"
                (click)="load()"
                aria-label="Recargar"
                class="w-9 h-9 rounded-full border border-neutral-200 flex items-center justify-center hover:bg-neutral-50 cursor-pointer"
              >
                <svg
                  viewBox="0 0 24 24"
                  class="w-4 h-4"
                  [class.animate-spin]="loading()"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M21 12a9 9 0 1 1-3-6.7L21 8" />
                  <path d="M21 3v5h-5" />
                </svg>
              </button>
              @if (!captureMode()) {
                <a
                  routerLink="/captura"
                  [queryParams]="{ rango: range() }"
                  target="_blank"
                  class="px-3 h-9 rounded-full bg-[#111] text-white text-[13px] font-semibold inline-flex items-center hover:bg-black"
                >
                  Modo captura
                </a>
              }
            </div>
          </header>

          @if (data(); as d) {
            <!-- Título + rango -->
            <section class="flex items-start justify-between gap-4 pt-6">
              <div>
                <h1 class="text-[28px] leading-tight font-bold tracking-[-0.02em]">
                  Resumen de ventas
                </h1>
                <p class="text-[14px] text-neutral-500 mt-0.5">
                  {{ shortDate(d.from, true) }} – {{ shortDate(d.to, true) }} ·
                  todas las tiendas
                </p>
              </div>
              <label class="relative">
                <select
                  data-testid="range-select"
                  class="appearance-none border border-neutral-300 rounded-lg pl-3 pr-8 py-1.5 text-[14px] font-medium bg-white cursor-pointer"
                  [value]="range()"
                  (change)="setRange($any($event.target).value)"
                >
                  @for (r of rangeOptions; track r.value) {
                    <option [value]="r.value">{{ r.label }}</option>
                  }
                </select>
                <svg
                  viewBox="0 0 24 24"
                  class="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                >
                  <path d="m7 9 5-5 5 5M7 15l5 5 5-5" />
                </svg>
              </label>
            </section>

            <!-- KPIs -->
            <section
              class="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto_1fr] gap-6 md:gap-10 pt-6 pb-7 border-b border-neutral-200"
            >
              <div data-testid="kpi-sales">
                <p class="text-[15px] text-neutral-600">Ventas procesadas</p>
                <p class="num text-[64px] leading-[1.05] font-bold mt-1">
                  {{ usd(d.salesUsd) }}
                </p>
                <p class="text-[14px] text-neutral-500 mt-2">
                  {{ int(d.salesOrders) }} ventas en {{ int(d.sellingStores) }}
                  tiendas
                </p>
              </div>
              <div data-testid="kpi-received">
                <p class="text-[15px] text-neutral-600">Pedidos recibidos</p>
                <p class="num text-[64px] leading-[1.05] font-bold mt-1">
                  {{ usd(d.receivedUsd) }}
                </p>
                <p class="text-[14px] text-neutral-500 mt-2">
                  {{ int(d.receivedOrders) }} pedidos · ticket promedio
                  {{ usd(d.avgTicketUsd) }}
                </p>
              </div>
              <div
                class="hidden md:block w-px border-l border-dashed border-neutral-300"
              ></div>
              <div data-testid="kpi-subscribers">
                <p class="text-[15px] text-neutral-600">Suscriptores activos</p>
                <p class="num text-[64px] leading-[1.05] font-bold mt-1">
                  {{ int(d.subscribers) }}
                </p>
                <p class="text-[14px] text-neutral-500 mt-2">
                  @if (mrr(); as m) {
                    {{ usd(m.mrrUsd) }} MRR ·
                  }
                  {{ int(d.totalStores) }} tiendas creadas
                </p>
              </div>
            </section>

            <!-- Gráfico -->
            <section class="pt-5 pb-6 border-b border-neutral-200">
              <div class="flex items-center justify-between text-[14px]">
                <div class="flex items-center gap-5 text-neutral-600">
                  <span class="inline-flex items-center gap-2">
                    <span class="w-3 h-3 rounded-[3px] bg-[#d9d9d9]"></span>
                    Pedidos recibidos
                  </span>
                  <span class="inline-flex items-center gap-2">
                    <span class="w-3 h-3 rounded-[3px] bg-[#111]"></span>
                    Ventas cerradas
                  </span>
                </div>
                <span class="text-neutral-500">
                  {{ d.series.length }}
                  {{ d.bucket === 'week' ? 'semanas' : 'días' }} ·
                  {{ d.countries }} países · {{ d.currencies }} monedas
                </span>
              </div>

              <div class="relative mt-7 h-[220px] pl-16" data-testid="chart">
                <!-- Grid + eje Y -->
                @for (t of yTicks(); track t.value) {
                  <div
                    class="absolute left-0 right-0 flex items-center translate-y-1/2"
                    [style.bottom.%]="t.pct"
                  >
                    <span
                      class="w-14 pr-2 text-right text-[12px] text-neutral-500 -translate-y-px"
                    >
                      {{ t.label }}
                    </span>
                    <span class="flex-1 border-t border-neutral-200"></span>
                  </div>
                }
                <!-- Barras -->
                <div class="absolute left-16 right-0 top-0 bottom-0 flex items-end gap-[3px] px-1">
                  @for (b of bars(); track b.date) {
                    <div
                      class="relative flex-1 h-full flex items-end justify-center group"
                      [title]="b.tooltip"
                    >
                      <div
                        class="absolute bottom-0 w-[78%] max-w-[42px] rounded-t-[4px] bg-[#d9d9d9]"
                        [style.height.%]="b.receivedPct"
                      ></div>
                      <div
                        class="absolute bottom-0 w-[78%] max-w-[42px] rounded-t-[4px] bg-[#111]"
                        [style.height.%]="b.salesPct"
                      ></div>
                    </div>
                  }
                </div>
              </div>
              <!-- Eje X -->
              <div class="flex pl-16 mt-2 px-1">
                @for (b of bars(); track b.date) {
                  <span
                    class="flex-1 text-center text-[12px] text-neutral-500 whitespace-nowrap overflow-visible"
                  >
                    {{ b.showLabel ? b.label : '' }}
                  </span>
                }
              </div>
              <p class="text-[13px] text-neutral-500 mt-4">
                Montos en USD · otras monedas a tasa de referencia · sin
                catálogos de prueba
              </p>
            </section>

            <!-- Desglose + suscriptores -->
            <section class="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 pt-6">
              <div>
                <div class="flex items-center justify-between">
                  <h2 class="text-[19px] font-bold tracking-tight">
                    Ventas por {{ breakdown() === 'country' ? 'país' : 'moneda' }}
                  </h2>
                  <div class="flex items-center gap-1 text-[13px]">
                    <button
                      type="button"
                      (click)="breakdown.set('country')"
                      class="px-2 py-0.5 rounded-md cursor-pointer"
                      [ngClass]="breakdown() === 'country' ? 'bg-neutral-100 font-semibold' : 'text-neutral-500'"
                    >
                      Países
                    </button>
                    <button
                      type="button"
                      (click)="breakdown.set('currency')"
                      class="px-2 py-0.5 rounded-md cursor-pointer"
                      [ngClass]="breakdown() === 'currency' ? 'bg-neutral-100 font-semibold' : 'text-neutral-500'"
                    >
                      Monedas
                    </button>
                  </div>
                </div>
                <ul class="mt-3" data-testid="breakdown">
                  @for (row of breakdownRows(); track row.key) {
                    <li
                      class="flex items-center justify-between py-2.5 border-b border-neutral-200 text-[15px]"
                    >
                      <span class="text-neutral-700">
                        {{ row.label }}
                        <span class="text-neutral-400 text-[13px]">
                          · {{ int(row.stores) }}
                          {{ row.stores === 1 ? 'tienda' : 'tiendas' }}
                        </span>
                      </span>
                      <span class="num font-semibold">{{ usd(row.totalUsd) }}</span>
                    </li>
                  }
                  @if (breakdownRest(); as rest) {
                    <li
                      class="flex items-center justify-between py-2.5 text-[15px] text-neutral-500"
                    >
                      <span>{{ rest.label }}</span>
                      <span class="num font-semibold">{{ usd(rest.totalUsd) }}</span>
                    </li>
                  }
                </ul>
              </div>

              <div>
                <h2 class="text-[19px] font-bold tracking-tight">Suscriptores</h2>
                <p class="text-[14px] text-neutral-500 mt-0.5">
                  {{ int(d.subscribers) }} activos ·
                  @for (p of d.subscribersByPlan; track p.plan; let last = $last) {
                    {{ p.count }} {{ planLabel(p.plan) }}{{ last ? '' : ' · ' }}
                  }
                </p>
                <!-- Barra apilada por plan -->
                <div class="flex h-3 rounded-full overflow-hidden mt-4 bg-neutral-100">
                  @for (p of planShares(); track p.plan) {
                    <div [style.width.%]="p.pct" [style.background]="p.color"></div>
                  }
                </div>
                <div class="flex flex-wrap gap-x-5 gap-y-1 mt-2.5 text-[13px] text-neutral-600">
                  @for (p of planShares(); track p.plan) {
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2.5 h-2.5 rounded-[3px]" [style.background]="p.color"></span>
                      {{ planLabel(p.plan) }} {{ p.pct.toFixed(0) }}%
                    </span>
                  }
                </div>
                <ul class="mt-4">
                  @for (c of d.subscribersByChannel; track c.channel) {
                    <li
                      class="flex items-center justify-between py-2.5 border-b border-neutral-200 last:border-0 text-[15px]"
                    >
                      <span class="text-neutral-700">{{ channelLabel(c.channel) }}</span>
                      <span class="num font-semibold">{{ int(c.count) }}</span>
                    </li>
                  }
                </ul>
                @if (mrr(); as m) {
                  <p class="text-[14px] mt-3">
                    <span class="font-semibold">{{ usd(m.mrrUsd) }} MRR</span>
                    <span class="text-neutral-500"> · {{ usd(m.arrUsd) }} ARR</span>
                  </p>
                }
              </div>
            </section>

            <!-- Franja del último día -->
            <section
              data-testid="last-day"
              class="mt-8 bg-[#f4f4f4] rounded-2xl px-7 py-5 grid grid-cols-2 md:grid-cols-[1.2fr_1fr_1fr_1fr_1fr_auto] gap-5 items-center"
            >
              <div>
                <p class="text-[18px] font-semibold">{{ shortDate(d.lastDay.date) }} UTC</p>
                <p class="text-[13px] text-neutral-500">Ayer</p>
              </div>
              <div>
                <p class="num text-[18px] font-semibold">{{ usd(d.lastDay.salesUsd) }}</p>
                <p class="text-[13px] text-neutral-500">Ventas</p>
              </div>
              <div>
                <p class="num text-[18px] font-semibold">{{ int(d.lastDay.sales) }}</p>
                <p class="text-[13px] text-neutral-500">Ventas cerradas</p>
              </div>
              <div>
                <p class="num text-[18px] font-semibold">{{ int(d.lastDay.stores) }}</p>
                <p class="text-[13px] text-neutral-500">Tiendas vendiendo</p>
              </div>
              <div>
                <p class="num text-[18px] font-semibold">{{ int(d.lastDay.newStores) }}</p>
                <p class="text-[13px] text-neutral-500">Tiendas nuevas</p>
              </div>
              @if (!captureMode()) {
                <a routerLink="/orders" class="text-[14px] font-semibold hover:underline">
                  Ver órdenes →
                </a>
              } @else {
                <span class="text-[14px] font-semibold">catalogohoy.com</span>
              }
            </section>
          } @else if (loading()) {
            <div class="py-24 text-center text-neutral-400 text-[14px]">
              Cargando métricas...
            </div>
          } @else {
            <div class="py-24 text-center text-neutral-400 text-[14px]">
              No se pudieron cargar las métricas.
            </div>
          }
        </div>
      </div>
    </div>
  `,
})
export class Showcase implements OnInit {
  private readonly service = inject(ShowcaseService);
  private readonly liveMetrics = inject(LiveMetricsService);

  /** Ruta /captura: ventana estilo macOS sin el menú del panel. */
  public readonly captureMode = input(false);
  /** Query param `?rango=all|90|30` (para abrir la captura con el mismo rango). */
  public readonly rango = input<string | undefined>(undefined);

  public readonly data = signal<ShowcaseMetrics | null>(null);
  public readonly mrr = signal<LiveRevenueMetrics | null>(null);
  public readonly loading = signal(false);
  public readonly range = signal<ShowcaseRange>('all');
  public readonly chartMode = signal<ChartMode>('usd');
  public readonly breakdown = signal<Breakdown>('country');
  public readonly loadedAt = signal<Date | null>(null);

  public readonly rangeOptions = RANGE_OPTIONS;
  public readonly chartModes: { value: ChartMode; label: string }[] = [
    { value: 'usd', label: 'Ventas' },
    { value: 'orders', label: 'Pedidos' },
  ];

  public readonly usd = fmtUsd;
  public readonly int = fmtInt;
  public readonly shortDate = fmtShortDate;

  public readonly updatedAt = computed(() => {
    const at = this.loadedAt();
    if (!at) return '—';
    return new Intl.DateTimeFormat('es', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(at);
  });

  public readonly daysLive = computed(() => {
    const d = this.data();
    return d ? daysBetween(d.launchDate, d.to) : 0;
  });

  private readonly yMax = computed(() => {
    const d = this.data();
    if (!d) return 1;
    const key = this.chartMode() === 'usd' ? 'receivedUsd' : 'received';
    return niceMax(Math.max(0, ...d.series.map((p) => p[key])));
  });

  public readonly yTicks = computed(() => {
    const max = this.yMax();
    const usdMode = this.chartMode() === 'usd';
    return [0, 0.5, 1].map((f) => {
      const v = max * f;
      const label = usdMode
        ? v >= 1000
          ? `$${Number((v / 1000).toFixed(1))}k`
          : `$${fmtInt(v)}`
        : fmtInt(v);
      return { value: v, pct: f * 100, label };
    });
  });

  public readonly bars = computed(() => {
    const d = this.data();
    if (!d) return [];
    const max = this.yMax();
    const usdMode = this.chartMode() === 'usd';
    const n = d.series.length;
    const every = Math.max(1, Math.ceil(n / 9));
    return d.series.map((p, i) => {
      const sales = usdMode ? p.salesUsd : p.sales;
      const received = Math.max(usdMode ? p.receivedUsd : p.received, sales);
      const label = fmtShortDate(p.date);
      return {
        date: p.date,
        label,
        showLabel: (n - 1 - i) % every === 0,
        salesPct: (sales / max) * 100,
        receivedPct: (received / max) * 100,
        tooltip:
          (d.bucket === 'week' ? `Semana del ${label}` : label) +
          ` · ${fmtUsd(p.salesUsd)} en ${fmtInt(p.sales)} ventas` +
          ` · ${fmtInt(p.received)} pedidos`,
      };
    });
  });

  private readonly allBreakdownRows = computed(() => {
    const d = this.data();
    if (!d) return [];
    if (this.breakdown() === 'country') {
      return d.byCountry.map((c) => ({
        key: c.country,
        label: COUNTRY_NAMES[c.country] ?? c.country,
        stores: c.stores,
        totalUsd: c.totalUsd ?? 0,
      }));
    }
    return d.byCurrency.map((c) => ({
      key: c.currency,
      label: c.currency,
      stores: c.stores,
      totalUsd: c.totalUsd ?? 0,
    }));
  });

  public readonly breakdownRows = computed(() =>
    this.allBreakdownRows().slice(0, 5)
  );

  public readonly breakdownRest = computed(() => {
    const rest = this.allBreakdownRows().slice(5);
    if (rest.length === 0) return null;
    const noun = this.breakdown() === 'country' ? 'países' : 'monedas';
    return {
      label: `${rest.length} ${noun} más`,
      totalUsd: rest.reduce((s, r) => s + r.totalUsd, 0),
    };
  });

  public readonly planShares = computed(() => {
    const d = this.data();
    if (!d || d.subscribers === 0) return [];
    return d.subscribersByPlan.map((p, i) => ({
      plan: p.plan,
      pct: (p.count / d.subscribers) * 100,
      color: PLAN_TONES[i] ?? PLAN_TONES[PLAN_TONES.length - 1],
    }));
  });

  ngOnInit(): void {
    const r = this.rango();
    if (r === 'all' || r === '90' || r === '30') this.range.set(r);
    void this.load();
    void this.loadMrr();
  }

  public setRange(value: ShowcaseRange): void {
    this.range.set(value);
    void this.load();
  }

  public planLabel(plan: string): string {
    return PLAN_LABELS[plan] ?? plan;
  }

  public channelLabel(channel: string): string {
    return CHANNEL_LABELS[channel as keyof typeof CHANNEL_LABELS] ?? channel;
  }

  public async load(): Promise<void> {
    this.loading.set(true);
    const result = await this.service.getMetrics(this.range());
    this.loading.set(false);
    result
      .mapRight((m) => {
        this.data.set(m);
        this.loadedAt.set(new Date());
      })
      .mapLeft((e) => toast.error(`No se pudieron cargar las métricas: ${e.message}`));
  }

  /** MRR real (Stripe + manual) de la edge fn; si falla, el panel sigue sin él. */
  private async loadMrr(): Promise<void> {
    const result = await this.liveMetrics.getMetrics();
    result.mapRight((m) => this.mrr.set(m));
  }
}
