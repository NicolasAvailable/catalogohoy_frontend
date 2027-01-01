import { Component, computed, effect, inject, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { MetricsPeriodPickerComponent, OrderMetricsPeriodStore } from '@catalogohoy/order';
import { PlanStore } from '@catalogohoy/plan';
import { IconComponent } from '@ui';
import { filter, map } from 'rxjs';
import { MetricsLockedComponent } from '../../components/metrics-locked/metrics-locked';
import { MetricsPage, metricsPageLock } from '../../../domain';
import { AnalyticsStore } from '../../../infrastructure';

export const METRICS_TABS: { page: MetricsPage; label: string; icon: string }[] = [
  { page: 'overview', label: 'Visión general', icon: 'activity' },
  { page: 'sales', label: 'Ventas y clientes', icon: 'dollar-sign' },
  { page: 'products', label: 'Productos', icon: 'package' },
  { page: 'visits', label: 'Visitas', icon: 'eye' },
];

/**
 * Sección Métricas del panel. En plan gratis NO se monta ninguna vista real
 * (ni se piden datos): se muestra el mockup bloqueado de la sub-página.
 */
@Component({
  selector: 'lib-metrics-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslocoPipe, IconComponent, MetricsLockedComponent, MetricsPeriodPickerComponent],
  host: { class: 'flex-1 flex flex-col min-h-0' },
  template: `
    <div class="flex flex-col gap-5 px-4 sm:px-6 pb-6 mt-4">
      <header>
        <h1 class="text-2xl sm:text-3xl font-bold text-grey-800 mb-1">{{ 'Métricas' | transloco }}</h1>
        <p class="text-sm sm:text-base text-grey-400">
          {{ 'Cómo le va a tu catálogo: visitas, ventas, productos y clientes' | transloco }}
        </p>
      </header>

      <nav class="flex items-center gap-1 border-b border-grey-100 overflow-x-auto" data-testid="metrics-tabs">
        @for (t of tabs; track t.page) {
        <a
          [routerLink]="['/admin/metrics', t.page]"
          routerLinkActive="!text-primary-600 !border-primary-500"
          class="relative flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold whitespace-nowrap -mb-px border-b-2 border-transparent text-grey-400 hover:text-grey-600 transition-colors"
        >
          <ui-icon [name]="t.icon" styleClass="size-4" />
          {{ t.label | transloco }}
          @if (lockOf(t.page) === 'pro') {
          <span class="inline-flex items-center gap-0.5 rounded-md bg-primary-50 px-1.5 py-0.5 text-[10px] font-semibold text-primary-600">
            <ui-icon name="crown" styleClass="size-3" /> Pro
          </span>
          }
        </a>
        }
      </nav>

      @if (lock(); as requires) {
      <div class="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-primary-100 bg-primary-50 px-4 py-3" data-testid="metrics-free-banner">
        <ui-icon name="lock" styleClass="size-5 text-primary-500 shrink-0" />
        <p class="text-sm text-primary-700 flex-1">
          {{ (requires === 'pro'
            ? 'Visión general y Productos son del plan Pro. Con tu plan Básico ves Ventas y Visitas.'
            : 'Estás en el plan Gratis. Mejora tu plan para ver las métricas de tu catálogo.') | transloco }}
        </p>
        <button type="button" class="text-sm font-semibold text-primary-600 hover:underline cursor-pointer text-left" (click)="locked_.openUpgrade()">
          {{ 'Ver qué incluye' | transloco }}
        </button>
      </div>
      <lib-metrics-locked #locked_ [page]="page()" [requires]="requires" />
      } @else {
      <!-- Un solo periodo para todas las pestañas -->
      <lib-metrics-period-picker />
      @if (page() !== 'sales') {
      @if (analytics.isRefreshing()) {
      <p class="flex items-center gap-1.5 -mt-2 text-xs text-grey-400" data-testid="metrics-refreshing">
        <ui-icon name="loader-circle" styleClass="size-3 animate-spin" /> {{ 'Actualizando visitas…' | transloco }}
      </p>
      } @else if (analytics.error()) {
      <p class="-mt-2 text-xs text-amber-600" data-testid="metrics-visits-error">
        {{ (analytics.data()
          ? 'No pudimos actualizar las visitas. Ves los últimos datos guardados.'
          : 'No pudimos cargar las visitas. Vuelve a intentarlo en un momento.') | transloco }}
      </p>
      }
      }
      <router-outlet />
      }
    </div>
  `,
})
export class MetricsShellComponent {
  private readonly router = inject(Router);
  private readonly planStore = inject(PlanStore);
  protected readonly tabs = METRICS_TABS;
  protected readonly analytics = inject(AnalyticsStore);
  private readonly period = inject(OrderMetricsPeriodStore);

  /** Las visitas son lo más lento: se piden al entrar a Métricas, desde
   *  cualquier pestaña, para que ya estén al pasar a las otras. */
  private readonly preloadVisits = effect(() => {
    const range = this.period.current();
    if (!range || !this.planStore.tenantPlanUsage() || this.lockOf('visits')) return;
    untracked(() => this.analytics.ensureLoaded(range));
  });

  /** Gratis: todo bloqueado. Básico: Visión general y Productos piden Pro. */
  private readonly plan = computed(() => ({
    id: this.planStore.tenantPlanUsage()?.plan.id ?? null,
    isFree: this.planStore.isFreePlan(),
  }));
  protected lockOf(page: MetricsPage) {
    return metricsPageLock(page, this.plan());
  }
  protected readonly lock = computed(() => this.lockOf(this.page()));

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url)
    ),
    { initialValue: this.router.url }
  );

  protected readonly page = computed<MetricsPage>(() => {
    const seg = this.url().split('?')[0].split('/').filter(Boolean).pop() ?? '';
    return (METRICS_TABS.find((t) => t.page === seg)?.page ?? 'overview') as MetricsPage;
  });

  constructor() {
    if (!this.planStore.tenantPlanUsage()) this.planStore.loadTenantPlanUsage();
  }
}
