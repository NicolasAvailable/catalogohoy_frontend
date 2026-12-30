import { Component, computed, input } from '@angular/core';
import { SkeletonListComponent } from '@ui';

/** Skeleton de carga de las vistas de Métricas: fila de KPIs, gráficas y una
 *  tabla, con las mismas tarjetas que la vista real. */
@Component({
  selector: 'lib-metrics-skeleton',
  standalone: true,
  imports: [SkeletonListComponent],
  template: `
    <div class="flex flex-col gap-5" data-testid="metrics-skeleton" aria-busy="true">
      @if (kpis() > 0) {
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4" [class]="kpiCols()">
        @for (_ of kpiItems(); track $index) {
        <div class="bg-white p-5 rounded-xl border border-grey-100 shadow-sm flex items-center gap-4">
          <ui-skeleton-list [count]="1" width="3rem" height="3rem" borderRadius="0.5rem" />
          <div class="flex flex-col gap-2 flex-1">
            <ui-skeleton-list [count]="1" width="60%" height="0.75rem" />
            <ui-skeleton-list [count]="1" width="80%" height="1.5rem" />
          </div>
        </div>
        }
      </div>
      }
      @if (charts() > 0) {
      <div class="grid grid-cols-1 gap-4" [class.lg:grid-cols-2]="charts() > 1">
        @for (_ of chartItems(); track $index) {
        <div class="bg-white p-5 rounded-xl border border-grey-100 shadow-sm flex flex-col gap-4">
          <ui-skeleton-list [count]="1" width="10rem" height="0.875rem" />
          <ui-skeleton-list [count]="1" height="14rem" borderRadius="0.75rem" />
        </div>
        }
      </div>
      }
      @if (rows() > 0) {
      <div class="bg-white p-5 rounded-xl border border-grey-100 shadow-sm flex flex-col gap-3">
        <ui-skeleton-list [count]="1" width="12rem" height="0.875rem" />
        <ui-skeleton-list [count]="rows()" height="2.25rem" styleClass="!gap-2" />
      </div>
      }
    </div>
  `,
})
export class MetricsSkeletonComponent {
  readonly kpis = input(4);
  readonly charts = input(2);
  readonly rows = input(5);

  protected readonly kpiItems = computed(() => Array.from({ length: this.kpis() }));
  protected readonly chartItems = computed(() => Array.from({ length: this.charts() }));
  protected readonly kpiCols = computed(() => (this.kpis() >= 5 ? 'lg:grid-cols-5' : this.kpis() === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'));
}
