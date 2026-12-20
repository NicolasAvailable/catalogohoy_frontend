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
  countryFlag,
  fmtCompactUsd,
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

type ChartMode = 'cumulative' | 'period';
type Breakdown = 'country' | 'currency';

/** Tonos del azul de marca (primary-500 #3e7bfa) para los planes. */
const PLAN_TONES = ['#3e7bfa', '#8fb3ff', '#1e3a8a', '#c7d7fe'];

/** Medidas del SVG del gráfico (unidades del viewBox). */
const CW = 640;
const CH = 230;

/**
 * "Resumen" de toda la plataforma con la marca de CatalogoHoy, pensado para
 * sacar capturas y publicarlas (LinkedIn). En `captureMode` (ruta /captura)
 * se dibuja como una tarjeta sobre fondo azul de marca, sin menú ni controles.
 *
 * Usa colores fijos (hex) a propósito: no sigue el modo oscuro del panel para
 * que la captura salga siempre igual.
 */
@Component({
  selector: 'app-showcase',
  standalone: true,
  imports: [NgClass, RouterLink],
  host: { class: 'flex-1 min-h-0 flex flex-col' },
  styles: [
    `
      :host {
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI',
          system-ui, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
      .num {
        font-feature-settings: 'tnum' 1;
        letter-spacing: -0.04em;
      }
      .capture-bg {
        background:
          radial-gradient(1200px 600px at 10% -10%, #7aa5ff 0%, transparent 60%),
          radial-gradient(900px 500px at 110% 110%, #1d4ed8 0%, transparent 60%),
          linear-gradient(135deg, #3e7bfa 0%, #2d63d1 100%);
      }
    `,
  ],
  template: `
    <div
      [ngClass]="
        captureMode()
          ? 'capture-bg min-h-screen w-full flex items-start justify-center px-12 py-14'
          : 'flex flex-col'
      "
    >
      <div
        data-testid="showcase-window"
        [ngClass]="
          captureMode()
            ? 'w-full max-w-[1200px] bg-white rounded-[28px] shadow-[0_40px_100px_-30px_rgba(15,23,70,0.55)] overflow-hidden'
            : 'w-full bg-white rounded-3xl border border-[#e6ebf5]'
        "
      >
        <div class="px-10 pt-8 pb-9 text-[#0f172a]">
          <!-- Encabezado -->
          <header class="flex items-center justify-between gap-6">
            <div class="flex items-center gap-3 min-w-0">
              <div
                class="w-12 h-12 rounded-2xl bg-[#eaf1ff] flex items-center justify-center shrink-0"
              >
                <img
                  src="https://yvkurjivijnhliofmfmj.supabase.co/storage/v1/object/public/catalogohoy/favicon-c.png"
                  alt=""
                  class="w-8 h-8 object-contain"
                />
              </div>
              <div class="flex flex-col min-w-0">
                <span class="text-[20px] leading-tight font-bold tracking-tight">
                  Lo que venden las tiendas en
                  <span class="text-[#3e7bfa]">CatalogoHoy</span>
                </span>
                <span class="text-[13px] text-[#64748b]">
                  @if (data(); as d) {
                    Ventas de nuestros clientes en sus catálogos ·
                    @if (range() === 'all') {
                      datos al {{ shortDate(d.to, true) }}
                    } @else {
                      {{ shortDate(d.from, true) }} – {{ shortDate(d.to, true) }}
                    }
                  } @else {
                    &nbsp;
                  }
                </span>
              </div>
            </div>

            <div class="flex items-center gap-2.5 shrink-0">
              <span
                class="inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-[#f1f5f9] text-[13px] font-medium text-[#334155]"
              >
                <span class="relative flex w-2 h-2">
                  <span
                    class="absolute inline-flex w-full h-full rounded-full bg-emerald-400 opacity-60 animate-ping"
                  ></span>
                  <span class="relative inline-flex w-2 h-2 rounded-full bg-emerald-500"></span>
                </span>
                Datos reales · {{ updatedAt() }}
              </span>
              @if (!captureMode()) {
                <label class="relative">
                  <select
                    data-testid="range-select"
                    class="appearance-none h-9 border border-[#e2e8f0] rounded-full pl-4 pr-9 text-[13px] font-medium bg-white cursor-pointer"
                    [value]="range()"
                    (change)="setRange($any($event.target).value)"
                  >
                    @for (r of rangeOptions; track r.value) {
                      <option [value]="r.value">{{ r.label }}</option>
                    }
                  </select>
                  <svg
                    viewBox="0 0 24 24"
                    class="w-3.5 h-3.5 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[#64748b]"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.5"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </label>
                <button
                  type="button"
                  (click)="load()"
                  aria-label="Recargar"
                  class="w-9 h-9 rounded-full border border-[#e2e8f0] flex items-center justify-center hover:bg-[#f8fafc] cursor-pointer"
                >
                  <svg
                    viewBox="0 0 24 24"
                    class="w-4 h-4 text-[#334155]"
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
                <a
                  routerLink="/captura"
                  [queryParams]="{ rango: range() }"
                  target="_blank"
                  class="h-9 px-4 rounded-full bg-[#3e7bfa] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-[#2d63d1]"
                >
                  <svg
                    viewBox="0 0 24 24"
                    class="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path
                      d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"
                    />
                    <circle cx="12" cy="13" r="3" />
                  </svg>
                  Modo captura
                </a>
              }
            </div>
          </header>

          @if (data(); as d) {
            <!-- Hero: cifra grande + gráfico -->
            <section
              class="grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-8 mt-8"
            >
              <div class="flex flex-col justify-between" data-testid="kpi-sales">
                <div>
                  <p
                    class="text-[12px] font-bold uppercase tracking-[0.14em] text-[#3e7bfa]"
                  >
                    Facturado por nuestros clientes
                  </p>
                  <p class="num text-[76px] leading-[1] font-extrabold mt-3">
                    {{ usd(d.salesUsd) }}
                  </p>
                  <p class="text-[15px] text-[#475569] mt-3 leading-relaxed">
                    en <b class="text-[#0f172a]">{{ int(d.salesOrders) }}</b> ventas
                    completadas de
                    <b class="text-[#0f172a]">{{ int(d.sellingStores) }}</b> tiendas en
                    <b class="text-[#0f172a]">{{ d.countries }}</b> países
                  </p>
                  <p
                    data-testid="not-revenue-note"
                    class="flex items-start gap-2 mt-4 rounded-xl bg-[#f5f8ff] border border-[#dfe8fd] px-3.5 py-2.5 text-[13px] leading-snug text-[#334155]"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      class="w-4 h-4 mt-px shrink-0 text-[#3e7bfa]"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 16v-4M12 8h.01" />
                    </svg>
                    <span>
                      No son ingresos de CatalogoHoy: es lo que vendieron los
                      comercios en sus propias tiendas.
                      CatalogoHoy está en producción desde marzo de 2026.
                    </span>
                  </p>
                  @if (growthPct(); as g) {
                    <span
                      class="inline-flex items-center gap-1 mt-4 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[13px] font-semibold"
                    >
                      ↑ {{ g }}% en los últimos 30 días
                    </span>
                  }
                </div>

                <div class="grid grid-cols-3 gap-2.5 mt-7" data-testid="kpi-received">
                  <div class="rounded-2xl bg-[#f8fafc] px-4 py-3">
                    <p class="num text-[19px] font-bold">{{ usd(d.avgTicketUsd) }}</p>
                    <p class="text-[12px] text-[#64748b] mt-0.5">Ticket promedio</p>
                  </div>
                  <div class="rounded-2xl bg-[#f8fafc] px-4 py-3">
                    <p class="num text-[19px] font-bold">{{ compact(d.receivedUsd) }}</p>
                    <p class="text-[12px] text-[#64748b] mt-0.5">
                      En {{ int(d.receivedOrders) }} pedidos
                    </p>
                  </div>
                  <div class="rounded-2xl bg-[#f8fafc] px-4 py-3">
                    <p class="num text-[19px] font-bold">{{ compact(d.creditUsd) }}</p>
                    <p class="text-[12px] text-[#64748b] mt-0.5">Vendido a crédito</p>
                  </div>
                </div>
              </div>

              <div class="rounded-3xl bg-[#f5f8ff] p-5 flex flex-col">
                <div class="flex items-center justify-between">
                  <p class="text-[14px] font-semibold text-[#1e293b]">
                    {{
                      chartMode() === 'cumulative'
                        ? 'Ventas acumuladas'
                        : d.bucket === 'week'
                          ? 'Ventas por semana'
                          : 'Ventas por día'
                    }}
                  </p>
                  <div
                    class="flex items-center bg-white rounded-full p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.06)]"
                    role="tablist"
                  >
                    @for (m of chartModes; track m.value) {
                      <button
                        type="button"
                        role="tab"
                        (click)="chartMode.set(m.value)"
                        [attr.aria-selected]="chartMode() === m.value"
                        class="px-3 py-1 rounded-full text-[12px] font-semibold transition-colors cursor-pointer"
                        [ngClass]="
                          chartMode() === m.value
                            ? 'bg-[#3e7bfa] text-white'
                            : 'text-[#64748b] hover:text-[#334155]'
                        "
                      >
                        {{ m.label }}
                      </button>
                    }
                  </div>
                </div>

                <div class="relative flex-1 min-h-[230px] mt-4" data-testid="chart">
                  <!-- Eje Y -->
                  @for (t of yTicks(); track t.pct) {
                    <div
                      class="absolute left-0 right-0 flex items-center translate-y-1/2"
                      [style.bottom.%]="t.pct"
                    >
                      <span class="w-11 text-[11px] text-[#94a3b8]">{{ t.label }}</span>
                      <span class="flex-1 border-t border-dashed border-[#dbe4f5]"></span>
                    </div>
                  }
                  <div class="absolute left-11 right-0 top-0 bottom-0">
                    @if (chartMode() === 'cumulative') {
                      <svg
                        [attr.viewBox]="'0 0 ' + cw + ' ' + ch"
                        preserveAspectRatio="none"
                        class="w-full h-full overflow-visible"
                      >
                        <defs>
                          <linearGradient id="chArea" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stop-color="#3e7bfa" stop-opacity="0.35" />
                            <stop offset="100%" stop-color="#3e7bfa" stop-opacity="0" />
                          </linearGradient>
                        </defs>
                        <path [attr.d]="area().fill" fill="url(#chArea)" />
                        <path
                          [attr.d]="area().line"
                          fill="none"
                          stroke="#3e7bfa"
                          stroke-width="3"
                          stroke-linejoin="round"
                          stroke-linecap="round"
                          vector-effect="non-scaling-stroke"
                        />
                        @for (p of area().points; track p.date) {
                          <rect
                            [attr.x]="p.x - area().step / 2"
                            y="0"
                            [attr.width]="area().step"
                            [attr.height]="ch"
                            fill="transparent"
                          >
                            <title>{{ p.tooltip }}</title>
                          </rect>
                        }
                      </svg>
                      @if (area().last; as l) {
                        <div
                          class="absolute w-3 h-3 rounded-full bg-[#3e7bfa] ring-4 ring-white shadow -translate-x-1/2 translate-y-1/2"
                          [style.left.%]="l.leftPct"
                          [style.bottom.%]="l.bottomPct"
                        ></div>
                        <div
                          class="absolute -translate-x-full px-2.5 py-1 rounded-lg bg-[#0f172a] text-white text-[12px] font-semibold whitespace-nowrap"
                          [style.left.%]="l.leftPct"
                          [style.bottom.%]="l.bottomPct + 5"
                        >
                          {{ compact(l.value) }}
                        </div>
                      }
                    } @else {
                      <div class="absolute inset-0 flex items-end gap-[3px]">
                        @for (b of bars(); track b.date) {
                          <div class="relative flex-1 h-full" [title]="b.tooltip">
                            <div
                              class="absolute bottom-0 left-[12%] right-[12%] rounded-t-[5px] bg-[#cfdcfb]"
                              [style.height.%]="b.receivedPct"
                            ></div>
                            <div
                              class="absolute bottom-0 left-[12%] right-[12%] rounded-t-[5px] bg-[#3e7bfa]"
                              [style.height.%]="b.salesPct"
                            ></div>
                          </div>
                        }
                      </div>
                    }
                  </div>
                </div>
                <div class="flex justify-between pl-11 mt-2 text-[11px] text-[#94a3b8]">
                  @for (l of xLabels(); track $index) {
                    <span>{{ l }}</span>
                  }
                </div>
                @if (chartMode() === 'period') {
                  <div class="flex items-center gap-4 mt-3 text-[12px] text-[#475569]">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2.5 h-2.5 rounded-[3px] bg-[#3e7bfa]"></span>
                      Ventas completadas
                    </span>
                    <span class="inline-flex items-center gap-1.5">
                      <span class="w-2.5 h-2.5 rounded-[3px] bg-[#cfdcfb]"></span>
                      Pedidos recibidos
                    </span>
                  </div>
                }
              </div>
            </section>

            <!-- Tarjetas de la plataforma -->
            <section
              class="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-7"
              data-testid="kpi-subscribers"
            >
              @for (k of tiles(); track k.label) {
                <div
                  class="rounded-2xl border border-[#e8edf6] px-5 py-4 flex items-center gap-4"
                >
                  <div
                    class="w-11 h-11 rounded-xl bg-[#eaf1ff] text-[#3e7bfa] flex items-center justify-center shrink-0"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      class="w-5 h-5"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    >
                      @switch (k.icon) {
                        @case ('store') {
                          <path d="M3 9 4.5 4h15L21 9" />
                          <path d="M4 9v11h16V9" />
                          <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
                          <path d="M10 20v-5h4v5" />
                        }
                        @case ('crown') {
                          <path d="m2 7 4.5 4L12 4l5.5 7L22 7l-2 12H4z" />
                        }
                        @case ('cart') {
                          <circle cx="9" cy="20" r="1.5" />
                          <circle cx="18" cy="20" r="1.5" />
                          <path
                            d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6"
                          />
                        }
                        @default {
                          <circle cx="12" cy="12" r="9" />
                          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                        }
                      }
                    </svg>
                  </div>
                  <div class="min-w-0">
                    <p class="num text-[24px] leading-tight font-bold">{{ k.value }}</p>
                    <p class="text-[12.5px] text-[#64748b] truncate">{{ k.label }}</p>
                  </div>
                </div>
              }
            </section>

            <!-- Desglose + suscriptores -->
            <section
              class="grid grid-cols-1 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-5 mt-5"
            >
              <div class="rounded-3xl border border-[#e8edf6] p-6">
                <div class="flex items-center justify-between">
                  <h2 class="text-[17px] font-bold tracking-tight">
                    {{
                      breakdown() === 'country'
                        ? 'Dónde se vende'
                        : 'En qué moneda se vende'
                    }}
                  </h2>
                  <div
                    class="flex items-center bg-[#f1f5f9] rounded-full p-0.5 text-[12px] font-semibold"
                  >
                    <button
                      type="button"
                      (click)="breakdown.set('country')"
                      class="px-3 py-1 rounded-full cursor-pointer"
                      [ngClass]="
                        breakdown() === 'country'
                          ? 'bg-white shadow-sm text-[#0f172a]'
                          : 'text-[#64748b]'
                      "
                    >
                      Países
                    </button>
                    <button
                      type="button"
                      (click)="breakdown.set('currency')"
                      class="px-3 py-1 rounded-full cursor-pointer"
                      [ngClass]="
                        breakdown() === 'currency'
                          ? 'bg-white shadow-sm text-[#0f172a]'
                          : 'text-[#64748b]'
                      "
                    >
                      Monedas
                    </button>
                  </div>
                </div>
                <ul class="mt-4 flex flex-col gap-3" data-testid="breakdown">
                  @for (row of breakdownRows(); track row.key) {
                    <li
                      class="grid grid-cols-[170px_1fr_90px] items-center gap-3 text-[14px]"
                    >
                      <span class="truncate text-[#1e293b] font-medium">
                        @if (row.flag) {
                          <span class="mr-1.5">{{ row.flag }}</span>
                        }
                        {{ row.label }}
                      </span>
                      <span class="h-2.5 rounded-full bg-[#eef3fe] overflow-hidden">
                        <span
                          class="block h-full rounded-full bg-[#3e7bfa]"
                          [style.width.%]="row.pct"
                        ></span>
                      </span>
                      <span class="num text-right font-semibold">
                        {{ compact(row.totalUsd) }}
                      </span>
                    </li>
                  }
                  @if (breakdownRest(); as rest) {
                    <li
                      class="grid grid-cols-[170px_1fr_90px] items-center gap-3 text-[14px] text-[#64748b]"
                    >
                      <span>{{ rest.label }}</span>
                      <span></span>
                      <span class="num text-right font-semibold">
                        {{ compact(rest.totalUsd) }}
                      </span>
                    </li>
                  }
                </ul>
              </div>

              <div class="rounded-3xl border border-[#e8edf6] p-6">
                <h2 class="text-[17px] font-bold tracking-tight">Tiendas suscritas</h2>
                <div class="flex items-center gap-6 mt-4">
                  <div class="relative w-[132px] h-[132px] shrink-0">
                    <svg viewBox="0 0 42 42" class="w-full h-full -rotate-90">
                      <circle
                        cx="21"
                        cy="21"
                        r="15.915"
                        fill="none"
                        stroke="#eef3fe"
                        stroke-width="5"
                      />
                      @for (s of donut(); track s.plan) {
                        <circle
                          cx="21"
                          cy="21"
                          r="15.915"
                          fill="none"
                          [attr.stroke]="s.color"
                          stroke-width="5"
                          [attr.stroke-dasharray]="s.dash"
                          [attr.stroke-dashoffset]="s.offset"
                        />
                      }
                    </svg>
                    <div
                      class="absolute inset-0 flex flex-col items-center justify-center"
                    >
                      <span class="num text-[28px] font-extrabold leading-none">
                        {{ int(d.subscribers) }}
                      </span>
                      <span class="text-[11px] text-[#64748b] mt-1">activas</span>
                    </div>
                  </div>
                  <ul class="flex-1 flex flex-col gap-2.5 text-[14px]">
                    @for (s of donut(); track s.plan) {
                      <li class="flex items-center justify-between">
                        <span class="inline-flex items-center gap-2 text-[#334155]">
                          <span
                            class="w-2.5 h-2.5 rounded-full"
                            [style.background]="s.color"
                          ></span>
                          Plan {{ planLabel(s.plan) }}
                        </span>
                        <span class="num font-semibold">{{ s.count }}</span>
                      </li>
                    }
                  </ul>
                </div>
                <div class="flex flex-wrap gap-1.5 mt-5">
                  @for (c of d.subscribersByChannel; track c.channel) {
                    <span
                      class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#f1f5f9] text-[12px] text-[#334155]"
                    >
                      {{ channelLabel(c.channel) }}
                      <b class="text-[#0f172a]">{{ c.count }}</b>
                    </span>
                  }
                </div>
                @if (mrr(); as m) {
                  <p class="text-[13px] text-[#475569] mt-4">
                    <b class="text-[#0f172a]">{{ usd(m.mrrUsd) }}</b> de ingreso
                    mensual recurrente
                  </p>
                }
              </div>
            </section>

            <!-- Pie -->
            <footer
              data-testid="last-day"
              class="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0f172a] text-white px-6 py-4"
            >
              <p class="text-[14px] text-[#cbd5e1]">
                <b class="text-white">Ayer, {{ shortDate(d.lastDay.date) }}:</b>
                {{ usd(d.lastDay.salesUsd) }} en {{ int(d.lastDay.sales) }} ventas ·
                {{ int(d.lastDay.stores) }} tiendas vendieron ·
                {{ int(d.lastDay.newStores) }} tiendas nuevas
              </p>
              <p class="text-[14px] font-semibold flex items-center gap-3">
                <span class="text-[#94a3b8] font-normal text-[12px]">
                  Ventas de las tiendas en USD · otras monedas a tasa de referencia
                </span>
                @if (captureMode()) {
                  catalogohoy.com
                } @else {
                  <a routerLink="/orders" class="hover:underline">Ver órdenes →</a>
                }
              </p>
            </footer>
          } @else if (loading()) {
            <div class="py-24 text-center text-[#94a3b8] text-[14px]">
              Cargando métricas...
            </div>
          } @else {
            <div class="py-24 text-center text-[#94a3b8] text-[14px]">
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

  /** Ruta /captura: tarjeta sobre fondo de marca, sin menú ni controles. */
  public readonly captureMode = input(false);
  /** Query param `?rango=all|90|30` (para abrir la captura con el mismo rango). */
  public readonly rango = input<string | undefined>(undefined);

  public readonly data = signal<ShowcaseMetrics | null>(null);
  public readonly mrr = signal<LiveRevenueMetrics | null>(null);
  public readonly loading = signal(false);
  public readonly range = signal<ShowcaseRange>('all');
  public readonly chartMode = signal<ChartMode>('cumulative');
  public readonly breakdown = signal<Breakdown>('country');
  public readonly loadedAt = signal<Date | null>(null);

  public readonly cw = CW;
  public readonly ch = CH;
  public readonly rangeOptions = RANGE_OPTIONS;
  public readonly chartModes: { value: ChartMode; label: string }[] = [
    { value: 'cumulative', label: 'Acumulado' },
    { value: 'period', label: 'Por período' },
  ];

  public readonly usd = fmtUsd;
  public readonly int = fmtInt;
  public readonly compact = fmtCompactUsd;
  public readonly shortDate = fmtShortDate;

  public readonly updatedAt = computed(() => {
    const at = this.loadedAt();
    if (!at) return '—';
    return new Intl.DateTimeFormat('es', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    })
      .format(at)
      .replace('.', '');
  });

  /** Solo se muestra si es crecimiento (últimos 30 días vs 30 anteriores). */
  public readonly growthPct = computed(() => {
    const d = this.data();
    if (!d || !d.prev30SalesUsd) return null;
    const g = ((d.last30SalesUsd - d.prev30SalesUsd) / d.prev30SalesUsd) * 100;
    return g >= 1 ? Math.round(g) : null;
  });

  private readonly cumulative = computed(() => {
    const d = this.data();
    if (!d) return [];
    let acc = 0;
    return d.series.map((p) => ({ date: p.date, value: (acc += p.salesUsd) }));
  });

  private readonly yMax = computed(() => {
    const d = this.data();
    if (!d) return 1;
    if (this.chartMode() === 'cumulative') {
      return niceMax(this.cumulative().at(-1)?.value ?? 0);
    }
    return niceMax(Math.max(0, ...d.series.map((p) => p.receivedUsd)));
  });

  public readonly yTicks = computed(() => {
    const max = this.yMax();
    return [0, 0.5, 1].map((f) => ({
      pct: f * 100,
      label: fmtCompactUsd(max * f),
    }));
  });

  public readonly area = computed(() => {
    const pts = this.cumulative();
    const bucket = this.data()?.bucket;
    const max = this.yMax();
    const n = pts.length;
    const step = n > 1 ? CW / (n - 1) : CW;
    const xy = pts.map((p, i) => ({
      date: p.date,
      x: n > 1 ? i * step : CW / 2,
      y: CH - (p.value / max) * CH,
      value: p.value,
      tooltip: `${bucket === 'week' ? 'Semana del ' : ''}${fmtShortDate(p.date)} · ${fmtUsd(p.value)} acumulado`,
    }));
    const line = xy
      .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');
    const first = xy[0];
    const lastPt = xy.at(-1);
    const fill =
      first && lastPt
        ? `${line} L${lastPt.x.toFixed(1)},${CH} L${first.x.toFixed(1)},${CH} Z`
        : '';
    return {
      line,
      fill,
      step,
      points: xy,
      last: lastPt
        ? {
            value: lastPt.value,
            leftPct: (lastPt.x / CW) * 100,
            bottomPct: (lastPt.value / max) * 100,
          }
        : null,
    };
  });

  public readonly bars = computed(() => {
    const d = this.data();
    if (!d) return [];
    const max = this.yMax();
    return d.series.map((p) => {
      const received = Math.max(p.receivedUsd, p.salesUsd);
      const label = fmtShortDate(p.date);
      return {
        date: p.date,
        salesPct: (p.salesUsd / max) * 100,
        receivedPct: (received / max) * 100,
        tooltip:
          (d.bucket === 'week' ? `Semana del ${label}` : label) +
          ` · ${fmtUsd(p.salesUsd)} en ${fmtInt(p.sales)} ventas` +
          ` · ${fmtInt(p.received)} pedidos`,
      };
    });
  });

  /** 5 fechas repartidas en el eje X. */
  public readonly xLabels = computed(() => {
    const s = this.data()?.series ?? [];
    if (s.length === 0) return [];
    const marks = 5;
    const idx = Array.from({ length: marks }, (_, i) =>
      Math.round((i * (s.length - 1)) / (marks - 1))
    );
    return [...new Set(idx)].map((i) => fmtShortDate(s[i].date));
  });

  public readonly tiles = computed(() => {
    const d = this.data();
    if (!d) return [];
    return [
      { icon: 'store', value: fmtInt(d.totalStores), label: 'Tiendas creadas' },
      { icon: 'crown', value: fmtInt(d.subscribers), label: 'Tiendas con suscripción' },
      { icon: 'cart', value: fmtInt(d.sellingStores), label: 'Tiendas con ventas' },
      { icon: 'globe', value: fmtInt(d.countries), label: 'Países vendiendo' },
    ];
  });

  private readonly allBreakdownRows = computed(() => {
    const d = this.data();
    if (!d) return [];
    if (this.breakdown() === 'country') {
      return d.byCountry.map((c) => ({
        key: c.country,
        label: COUNTRY_NAMES[c.country] ?? c.country,
        flag: countryFlag(c.country),
        totalUsd: c.totalUsd ?? 0,
      }));
    }
    return d.byCurrency.map((c) => ({
      key: c.currency,
      label: c.currency,
      flag: '',
      totalUsd: c.totalUsd ?? 0,
    }));
  });

  public readonly breakdownRows = computed(() => {
    const rows = this.allBreakdownRows().slice(0, 6);
    const top = rows[0]?.totalUsd || 1;
    return rows.map((r) => ({
      ...r,
      pct: Math.max(1.5, (r.totalUsd / top) * 100),
    }));
  });

  public readonly breakdownRest = computed(() => {
    const rest = this.allBreakdownRows().slice(6);
    if (rest.length === 0) return null;
    const noun = this.breakdown() === 'country' ? 'países' : 'monedas';
    return {
      label: `+ ${rest.length} ${noun} más`,
      totalUsd: rest.reduce((s, r) => s + r.totalUsd, 0),
    };
  });

  public readonly donut = computed(() => {
    const d = this.data();
    if (!d || d.subscribers === 0) return [];
    let acc = 0;
    return d.subscribersByPlan.map((p, i) => {
      const pct = (p.count / d.subscribers) * 100;
      const seg = {
        plan: p.plan,
        count: p.count,
        color: PLAN_TONES[i] ?? PLAN_TONES[PLAN_TONES.length - 1],
        dash: `${pct} ${100 - pct}`,
        offset: `${-acc}`,
      };
      acc += pct;
      return seg;
    });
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
      .mapLeft((e) =>
        toast.error(`No se pudieron cargar las métricas: ${e.message}`)
      );
  }

  /** MRR real (Stripe + manual) de la edge fn; si falla, el panel sigue sin él. */
  private async loadMrr(): Promise<void> {
    const result = await this.liveMetrics.getMetrics();
    result.mapRight((m) => this.mrr.set(m));
  }
}
