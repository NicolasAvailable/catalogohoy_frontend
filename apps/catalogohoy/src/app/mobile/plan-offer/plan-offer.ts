import { ChangeDetectionStrategy, Component, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AppUpdateService, PosthogService } from '@catalogohoy/core';
import { PlanStore, TrialService } from '@catalogohoy/plan';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { TenantStore } from '@catalogohoy/tenant';
import { TranslocoPipe } from '@jsverse/transloco';
import { ToastService } from '@shared/infrastructure';
import { ButtonComponent, IconComponent } from '@ui';
import { setLightStatusBarText } from '../status-bar-text';
import { markPlanOfferShown, planOfferDue } from './plan-offer.schedule';

/** offer: nunca probó · trial: está probando · ended: ya probó o ya pagó antes ·
 *  expired: su plan venció y está en los días de gracia. */
type OfferState = 'offer' | 'trial' | 'ended' | 'expired';

/** Con una suscripción web viva no se vende nada en la app (doble cobro). */
const LIVE_STRIPE = ['active', 'trialing', 'past_due', 'unpaid'];

/** Deben coincidir con PLAN_FEATURES_DETAILED (gratis / avanzado). */
const ROWS = [
  { text: 'Catálogo y pedidos por WhatsApp', free: true },
  { text: 'Productos ilimitados', free: false },
  { text: 'Órdenes ilimitadas', free: false },
  { text: 'Punto de venta', free: false },
  { text: 'Analíticas del catálogo', free: false },
  { text: 'Hasta 3 miembros de equipo', free: false },
  { text: 'Catálogo de Meta (Instagram y Facebook)', free: false },
];

/**
 * Pantalla completa que ofrece la prueba gratis o un plan al volver a la app
 * (solo nativo, solo al dueño, solo sobre Inicio). Sale como máximo cada 3 días
 * y nunca a quien ya paga. La elegibilidad de la prueba la decide el servidor.
 */
@Component({
  selector: 'app-plan-offer',
  imports: [TranslocoPipe, ButtonComponent, IconComponent],
  templateUrl: './plan-offer.html',
  styleUrl: './plan-offer.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:visibilitychange)': 'onVisibility()' },
})
export class PlanOffer {
  private readonly router = inject(Router);
  private readonly planStore = inject(PlanStore);
  private readonly permissions = inject(TeamPermissionsStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly trials = inject(TrialService);
  private readonly toast = inject(ToastService);
  private readonly posthog = inject(PosthogService);
  private readonly appUpdate = inject(AppUpdateService);

  readonly rows = ROWS;
  readonly state = signal<OfferState | null>(null);
  readonly trialDays = signal(7);
  readonly isWorking = signal(false);
  readonly daysLeft = this.planStore.daysUntilExpiration;

  private tenantId = 0;
  private checking = false;

  constructor() {
    effect(() => {
      if (this.planStore.tenantPlanUsage() && this.permissions.isOwner()) untracked(() => void this.check());
    });
  }

  onVisibility(): void {
    if (document.visibilityState === 'visible') void this.check();
  }

  close(): void {
    this.state.set(null);
    void setLightStatusBarText(false);
  }

  async accept(): Promise<void> {
    if (this.isWorking()) return;
    this.posthog.captureOnboarding('plan_offer_accepted', { state: this.state() });
    if (this.state() !== 'offer') {
      this.close();
      void this.router.navigate(['/admin/plans']);
      return;
    }
    this.isWorking.set(true);
    const result = await this.trials.startWithoutCard(this.tenantId);
    if (result.isRight()) {
      await this.planStore.refreshUsage();
      this.close();
      this.toast.success('¡Listo! Ya estás probando el plan Avanzado.');
    } else {
      this.toast.error('No pudimos activar tu prueba. Intenta de nuevo o escríbenos.');
    }
    this.isWorking.set(false);
  }

  private async check(): Promise<void> {
    if (this.checking || this.state() || !this.canShow()) return;
    this.checking = true;
    try {
      this.tenantId = Number(await this.tenantStore.getTenantIdAsync());
      if (!this.tenantId || !planOfferDue(this.tenantId)) return;
      const state = await this.resolve();
      // Mientras consultaba pudo haber entrado a otra pantalla.
      if (!state || !this.canShow()) return;
      markPlanOfferShown(this.tenantId);
      this.state.set(state);
      void setLightStatusBarText(true);
      this.posthog.captureOnboarding('plan_offer_shown', { state });
    } finally {
      this.checking = false;
    }
  }

  private canShow(): boolean {
    return !this.appUpdate.prompting() && this.permissions.isOwner() && this.router.url.split('?')[0] === '/admin';
  }

  private async resolve(): Promise<OfferState | null> {
    const usage = this.planStore.tenantPlanUsage();
    if (!usage || LIVE_STRIPE.includes(usage.stripeSubscriptionStatus ?? '')) return null;
    if (this.planStore.isManualTrial()) return 'trial';
    if (!this.planStore.isFreePlan()) return this.planStore.isPlanExpired() ? 'expired' : null;
    const offer = await this.trials.getOffer(this.tenantId);
    if (offer.isLeft()) return null;
    this.trialDays.set(offer.value.trialDays);
    return offer.value.eligible && !offer.value.requiresCard ? 'offer' : 'ended';
  }
}
