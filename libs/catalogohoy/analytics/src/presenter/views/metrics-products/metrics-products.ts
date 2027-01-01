import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, untracked } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { OrderMetricsComponent, OrderMetricsPeriodStore } from '@catalogohoy/order';
import { SkeletonListComponent } from '@ui';
import { AnalyticsStore } from '../../../infrastructure';

/** Métricas → Productos: vendidos (órdenes) + más vistos (catálogo público). */
@Component({
  selector: 'lib-metrics-products',
  standalone: true,
  imports: [OrderMetricsComponent, DecimalPipe, TranslocoPipe, SkeletonListComponent],
  template: `
    <div class="flex flex-col gap-5">
      <lib-order-metrics section="products" />

      <!-- Productos más vistos (fichas abiertas en el catálogo público) -->
      <div class="flex flex-col gap-3" data-testid="metrics-top-viewed">
        <div>
          <h3 class="text-sm font-bold text-grey-500 uppercase tracking-wider">{{ 'Productos más vistos' | transloco }}</h3>
          <p class="text-xs text-grey-400">{{ 'Fichas de producto que más abrieron tus clientes en el periodo' | transloco }}</p>
        </div>
        <div class="bg-white rounded-xl border border-grey-100 shadow-sm overflow-auto">
          @if (analytics.isLoading()) {
          <ui-skeleton-list [count]="5" height="2.25rem" styleClass="p-4 !gap-2" />
          } @else if (topViewed().length === 0) {
          <p class="p-6 text-sm text-grey-300">{{ 'Cuando tus clientes abran las fichas de tus productos, aquí verás cuáles miran más.' | transloco }}</p>
          } @else {
          <table class="w-full text-sm">
            <thead class="bg-grey-25 text-grey-400 text-[11px] uppercase tracking-wider font-bold">
              <tr>
                <th class="px-3 py-3 text-left">{{ 'Producto' | transloco }}</th>
                <th class="px-3 py-3 text-right">{{ 'Vistas' | transloco }}</th>
                <th class="px-3 py-3 text-right">{{ 'Personas' | transloco }}</th>
                <th class="px-3 py-3 w-1/3"></th>
              </tr>
            </thead>
            <tbody>
              @for (p of topViewed(); track p.productId; let i = $index) {
              <tr class="border-t border-grey-50">
                <td class="px-3 py-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="text-xs font-bold text-grey-300 w-5 shrink-0">{{ i + 1 }}</span>
                    <span class="font-medium text-grey-700 truncate">{{ p.name || '—' }}</span>
                  </div>
                </td>
                <td class="px-3 py-2 text-right font-semibold text-grey-800">{{ p.views | number }}</td>
                <td class="px-3 py-2 text-right text-grey-600">{{ p.uniqueUsers | number }}</td>
                <td class="px-3 py-2">
                  <div class="h-2 rounded-full bg-violet-50 overflow-hidden">
                    <div class="h-full rounded-full bg-violet-400" [style.width.%]="(p.views / maxViews()) * 100"></div>
                  </div>
                </td>
              </tr>
              }
            </tbody>
          </table>
          }
        </div>
      </div>
    </div>
  `,
})
export class MetricsProductsComponent {
  protected readonly analytics = inject(AnalyticsStore);
  protected readonly topViewed = computed(() => this.analytics.data()?.topViewedProducts ?? []);
  protected readonly maxViews = computed(() => Math.max(1, ...this.topViewed().map((p) => p.views)));

  // Visitas del periodo elegido arriba (se vuelven a pedir al cambiarlo).
  private readonly period = inject(OrderMetricsPeriodStore);
  private readonly loadVisits = effect(() => {
    const range = this.period.current();
    if (range) untracked(() => this.analytics.ensureLoaded(range));
  });
}
