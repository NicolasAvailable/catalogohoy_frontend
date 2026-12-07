import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TenantStore } from '@catalogohoy/tenant';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { LucideAngularModule } from 'lucide-angular';
import { toast } from 'ngx-sonner';
import { CheckoutService } from '../../infrastructure/checkout.service';
import { PlanStore } from '../../infrastructure/plan.store';

@Component({
  selector: 'lib-expiration-banner',
  imports: [LucideAngularModule, TranslocoPipe],
  template: `
    @if (isPaymentFailed() || ((showBanner() || isTrialEnded()) && !dismissed())) {
    <div
      class="expiration-banner"
      data-testid="expiration-banner"
      [class.expiration-banner--grace]="(isGrace() || isTrialEnded()) && !isPaymentFailed()"
      [class.expiration-banner--payment]="isPaymentFailed()"
      [class.expiration-banner--trial]="isTrial() && !isTrialEnding() && !isPaymentFailed()"
      [class.expiration-banner--trial-ending]="isTrialEnding() && !isPaymentFailed()"
    >
      <div class="expiration-banner__content">
        <div class="expiration-banner__text">
          @if (isPaymentFailed()) {
          <span>
            ⚠️ {{ 'No pudimos procesar tu último pago.' | transloco }}
            {{ 'Actualizá tu método de pago para no perder tu plan.' | transloco }}
          </span>
          } @else if (isTrialEnding()) {
          <span data-testid="trial-ending-banner">
            ⏳ {{ 'Tu prueba gratis se está acabando:' | transloco }}
            @if (days() <= 0) {
            {{ 'termina' | transloco }} <strong>{{ 'hoy' | transloco }}</strong>.
            } @else if (days() === 1) {
            {{ 'te queda' | transloco }} <strong>{{ '1 día' | transloco }}</strong>.
            } @else {
            {{ 'te quedan' | transloco }} <strong>{{ '{days} días' | transloco: { days: days() } }}</strong>.
            }
            {{ '¿Quieres adquirir un plan?' | transloco }}
          </span>
          } @else if (isTrial()) {
          <span>
            🎁 {{ 'Estás probando gratis el plan' | transloco }} <strong>{{ planName() }}</strong>.
            @if (days() <= 0) {
            {{ 'Tu prueba termina' | transloco }} <strong>{{ 'hoy' | transloco }}</strong>.
            } @else if (days() === 1) {
            {{ 'Tu prueba termina en' | transloco }} <strong>{{ '1 día' | transloco }}</strong>.
            } @else {
            {{ 'Tu prueba termina en' | transloco }} <strong>{{ '{days} días' | transloco: { days: days() } }}</strong>.
            }
          </span>
          } @else if (isTrialEnded()) {
          <span>
            ⚠️ {{ 'Tu prueba gratis terminó y tu catálogo pasó al plan Gratis.' | transloco }}
            {{ 'Elige un plan para seguir usando todas las funciones.' | transloco }}
          </span>
          } @else if (isGrace()) {
          <span>
            ⚠️ {{ 'Tu plan' | transloco }} <strong>{{ planName() }}</strong> {{ 'venció.' | transloco }}
            @if (graceDays() <= 1) {
            {{ 'Renuévalo' | transloco }} <strong>{{ 'hoy' | transloco }}</strong> {{ 'para no pasar al plan Gratis.' | transloco }}
            } @else {
            {{ 'Tenés' | transloco }} <strong>{{ '{days} días' | transloco: { days: graceDays() } }}</strong>
            {{ 'para renovar antes de pasar al plan Gratis.' | transloco }}
            }
          </span>
          } @else {
          <span>
            ⏳ {{ 'Tu plan' | transloco }} <strong>{{ planName() }}</strong> {{ 'vence' | transloco }}
            @if (days() === 0) {
            <strong>{{ 'hoy' | transloco }}</strong>
            } @else if (days() === 1) { {{ 'en' | transloco }} <strong>{{ '1 día' | transloco }}</strong> } @else { {{ 'en' | transloco }}
            <strong>{{ '{days} días' | transloco: { days: days() } }}</strong>
            }
          </span>
          }
        </div>
        <div class="expiration-banner__actions">
          @if (isPaymentFailed()) {
          <button class="expiration-banner__cta" (click)="openPortal()" [disabled]="isOpeningPortal()">
            {{ 'Actualizar pago' | transloco }}
          </button>
          } @else if (isTrialEnding()) {
          <button class="expiration-banner__cta" data-testid="trial-ending-buy" (click)="goToPlans()">
            {{ 'Comprar plan' | transloco }}
          </button>
          <button class="expiration-banner__close" (click)="dismiss()">
            <lucide-angular name="x" [size]="16" />
          </button>
          } @else if (isTrial() || isTrialEnded()) {
          <button class="expiration-banner__cta" (click)="goToPlans()">
            {{ 'Elegir plan' | transloco }}
          </button>
          <button class="expiration-banner__close" (click)="dismiss()">
            <lucide-angular name="x" [size]="16" />
          </button>
          } @else {
          <button class="expiration-banner__cta" (click)="renewPlan()">
            {{ 'Renovar plan' | transloco }}
          </button>
          <button class="expiration-banner__close" (click)="dismiss()">
            <lucide-angular name="x" [size]="16" />
          </button>
          }
        </div>
      </div>
    </div>
    }
  `,
  styles: `
    .expiration-banner {
      background: #ec5f5f;
      color: white;
      z-index: 40;
      flex-shrink: 0;
    }

    .expiration-banner--grace {
      background: #dc2626;
    }

    .expiration-banner--payment {
      background: #dc2626;
    }
    .expiration-banner--trial {
      background: #7c3aed;
    }
    .expiration-banner--trial .expiration-banner__cta {
      color: #7c3aed;
    }
    .expiration-banner--trial-ending {
      background: #dc2626;
    }
    .expiration-banner--trial-ending .expiration-banner__cta {
      color: #dc2626;
    }

    .expiration-banner__cta:disabled {
      opacity: 0.6;
      cursor: default;
    }

    .expiration-banner__content {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.75rem 1.5rem;
    }

    .expiration-banner__text {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: 0.875rem;
      font-weight: 500;
    }

    .expiration-banner__icon {
      flex-shrink: 0;
    }

    .expiration-banner__actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-shrink: 0;
    }

    .expiration-banner__cta {
      background: white;
      color: #ec5f5f;
      border: none;
      border-radius: 0.375rem;
      padding: 0.375rem 1rem;
      font-size: 0.8125rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.2s;
    }

    .expiration-banner__cta:hover {
      background: #fef2f2;
    }

    .expiration-banner__close {
      background: none;
      border: none;
      color: white;
      cursor: pointer;
      opacity: 0.7;
      display: flex;
      align-items: center;
      padding: 0.25rem;
      transition: opacity 0.2s;
    }

    .expiration-banner__close:hover {
      opacity: 1;
    }

    @media (max-width: 640px) {
      .expiration-banner {
        position: fixed;
        top: 0.5rem;
        left: 0.75rem;
        right: 0.75rem;
        border-radius: 0.5rem;
      }

      .expiration-banner__content {
        padding: 0.625rem 1rem;
      }

      .expiration-banner__cta {
        padding: 0.375rem 0.875rem;
        font-size: 0.8125rem;
      }

      .expiration-banner__close {
        padding: 0.25rem;
      }

      .expiration-banner__text {
        font-size: 0.75rem;
      }
    }
  `,
})
export class ExpirationBannerComponent {
  private static readonly DISMISS_KEY = 'expiration_banner_dismissed_at';

  private readonly _planStore = inject(PlanStore);
  private readonly _router = inject(Router);
  private readonly _tenant = inject(TenantStore);
  private readonly _checkout = inject(CheckoutService);
  private readonly _transloco = inject(TranslocoService);
  public readonly dismissed = signal(this.isDismissedRecently());
  public readonly isOpeningPortal = signal(false);

  /** El último cobro de Stripe falló (`past_due`/`unpaid`). Tiene prioridad
   *  sobre el banner de vencimiento y NO es dismissable (es crítico). */
  public readonly isPaymentFailed = computed(() =>
    this._planStore.showPaymentFailedBanner()
  );
  public readonly isGrace = computed(() => this._planStore.inGracePeriod());
  /** Free trial manual en curso / terminado (dado desde el interno). */
  public readonly isTrial = computed(() => this._planStore.isManualTrial());
  public readonly isTrialEnded = computed(() => this._planStore.manualTrialEnded());
  /** Últimos días de la prueba (3, 2, 1 y el día que termina): aviso en rojo
   *  "se está acabando" con "Comprar plan", como el de vencimiento del plan. */
  public readonly isTrialEnding = computed(
    () => this.isTrial() && (this._planStore.daysUntilExpiration() ?? 99) <= 3
  );
  public readonly showBanner = computed(
    () => this._planStore.showExpirationBanner() || this.isGrace()
  );
  public readonly planName = computed(() => this._planStore.currentPlan()?.name ?? '');
  public readonly days = computed(
    () => this._planStore.daysUntilExpiration() ?? 0
  );
  public readonly graceDays = computed(() => this._planStore.graceDaysLeft());

  public dismiss(): void {
    localStorage.setItem(
      ExpirationBannerComponent.DISMISS_KEY,
      new Date().toISOString()
    );
    this.dismissed.set(true);
  }

  private isDismissedRecently(): boolean {
    const dismissedAt = localStorage.getItem(
      ExpirationBannerComponent.DISMISS_KEY
    );
    if (!dismissedAt) return false;
    const diff = Date.now() - new Date(dismissedAt).getTime();
    const oneDayMs = 24 * 60 * 60 * 1000;
    return diff < oneDayMs;
  }

  public goToPlans(): void {
    this._router.navigate(['/admin/plans']);
  }

  public renewPlan(): void {
    // Los catálogos con suscripción de Stripe (los que NO son de Venezuela /
    // pago móvil) renuevan por el checkout de Stripe in-app: el edge function
    // manda `previous_subscription_id`, así el webhook extiende el plan y
    // cancela la suscripción anterior (sin cobro doble). El resto (pago móvil
    // VE / sin Stripe) sigue yendo a WhatsApp para coordinar el pago manual.
    const hasStripe = this._planStore.tenantPlanUsage()?.hasStripeSubscription ?? false;
    const planId = this._planStore.currentPlan()?.id;
    if (hasStripe && planId && planId !== 'gratis') {
      this._router.navigate(['/admin/plans/checkout', planId], {
        queryParams: { period: 'monthly' },
      });
      return;
    }

    const planName = this.planName() || 'mi plan';
    const message = encodeURIComponent(
      `Hola, quiero renovar mi plan ${planName} en CatalogoHoy.`
    );
    window.open(`https://wa.me/584220240947?text=${message}`, '_blank');
  }

  /** Abre el Stripe Billing Portal para actualizar la tarjeta. Redirige en la
   *  misma pestaña; el portal vuelve a la app con su return_url. */
  public async openPortal(): Promise<void> {
    if (this.isOpeningPortal()) return;
    const tenantId = await this._tenant.getTenantIdAsync();
    if (!tenantId) return;
    this.isOpeningPortal.set(true);
    const result = await this._checkout.createBillingPortalSession(
      tenantId,
      this._transloco.getActiveLang()
    );
    result
      .mapRight((url) => {
        // La página entera navega al portal — se mantiene el spinner.
        window.location.href = url;
      })
      .mapLeft((err) => {
        this.isOpeningPortal.set(false);
        toast.error(err.message || 'No se pudo abrir el portal de pago');
      });
  }
}
