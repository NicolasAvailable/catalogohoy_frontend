import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { isNativeApp } from '@catalogohoy/core';
import { PlanStore } from '@catalogohoy/plan';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent } from '@ui';

// Clave nueva a propósito: quien cerró la promo de 2026-09 la vuelve a ver.
const DISMISS_KEY = 'annual_promo_2026_12_dismissed';
/** El ciclo más largo que no es anual es el trimestral (~92 días). */
const LONGEST_NON_ANNUAL_DAYS = 100;
/** Sin plan superior que comprar: en Planes solo verían "Plan actual". */
const TOP_PLANS = ['avanzado', 'enterprise'];

/**
 * Promo en Inicio de los planes anuales con 50% de descuento. Abre Planes en
 * modo anual (`?period=annual`): Stripe en web, compra in-app en la app.
 * Solo para el dueño y solo si ahí tiene algo que comprar.
 */
@Component({
  selector: 'lib-annual-promo-banner',
  standalone: true,
  imports: [RouterLink, IconComponent, TranslocoPipe],
  template: `
    @if (visible()) {
    <div
      data-testid="annual-promo"
      class="relative flex flex-col gap-3 bg-white border border-slate-200 rounded-xl p-4 shadow-sm -mt-1 sm:flex-row sm:items-center"
    >
      <button
        type="button"
        (click)="dismiss()"
        class="absolute top-2 right-2 inline-flex items-center justify-center w-7 h-7 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer sm:static sm:order-last"
        [attr.aria-label]="'Descartar' | transloco"
      >
        <ui-icon name="x" [size]="16" />
      </button>

      <div class="flex items-center gap-3 flex-1 min-w-0 pr-8 sm:pr-0">
        <div class="shrink-0 w-9 h-9 rounded-lg bg-[#eef2ff] flex items-center justify-center text-lg">🎁</div>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-semibold text-slate-800 leading-tight">
            {{ '¡Planes anuales con 50% de descuento!' | transloco }}
          </p>
          <p class="text-xs text-slate-500 mt-0.5 leading-snug">
            {{ 'Paga el año completo y ahorra la mitad.' | transloco }}
          </p>
        </div>
      </div>

      <a
        routerLink="/admin/plans"
        [queryParams]="{ period: 'annual' }"
        class="shrink-0 self-start sm:self-auto inline-flex items-center gap-1.5 rounded-lg bg-primary-500 hover:bg-primary-600 px-3 py-2 text-sm font-semibold text-white transition-colors"
      >
        {{ 'Ver planes' | transloco }} <ui-icon name="arrow-right" [size]="16" />
      </a>
    </div>
    }
  `,
})
export class AnnualPromoBanner implements OnInit {
  private readonly planStore = inject(PlanStore);
  private readonly permissions = inject(TeamPermissionsStore);
  private readonly dismissed = signal(this.readDismissed());

  public readonly visible = computed(() => {
    const usage = this.planStore.tenantPlanUsage();
    if (this.dismissed() || !usage || !this.permissions.isOwner()) return false;
    // En la app no se puede comprar con una suscripción activa de la web.
    if (isNativeApp() && usage.stripeSubscriptionStatus === 'active') return false;
    if (this.planStore.isFreePlan() || this.planStore.isManualTrial()) return true;
    if (TOP_PLANS.includes(usage.plan.id)) return false;
    // Más de un trimestre por delante = ya pagó el año.
    return (this.planStore.daysUntilExpiration() ?? 0) <= LONGEST_NON_ANNUAL_DAYS;
  });

  public ngOnInit(): void {
    if (!this.planStore.tenantPlanUsage()) this.planStore.loadTenantPlanUsage();
  }

  public dismiss(): void {
    this.dismissed.set(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* no persiste, sin drama */
    }
  }

  private readDismissed(): boolean {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  }
}
