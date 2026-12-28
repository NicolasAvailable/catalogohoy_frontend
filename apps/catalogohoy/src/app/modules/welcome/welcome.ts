import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { PosthogService } from '@catalogohoy/core';
import {
  CheckoutService,
  PLAN_FEATURES_DETAILED,
  PlanStore,
  TrialOffer,
  TrialService,
  resolveCheckoutCurrency,
} from '@catalogohoy/plan';
import { findCountryByCode, TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TenantStore } from '@catalogohoy/tenant';
import { IconComponent } from '@ui';
import { markPlanOfferShown } from '../../mobile/plan-offer/plan-offer.schedule';

/** WhatsApp de soporte de CatalogoHoy (el mismo de plan-checkout / banners). */
const SUPPORT_WHATSAPP = '584220240947';

type View = 'loading' | 'offer' | 'activated';

/** Plataforma nativa de Capacitor (sin depender del paquete JS: la app
 *  inyecta `window.Capacitor`). `null` en navegador. */
const nativePlatform = (): string | null => {
  const cap = (
    window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    }
  ).Capacitor;
  return cap?.isNativePlatform?.() ? (cap.getPlatform?.() ?? 'native') : null;
};

/**
 * Bienvenida post-onboarding (CAT-226). Al cerrar el wizard el comerciante cae
 * acá y elige entre:
 *
 *  1. **Activar mi prueba gratuita**: 7 días del plan Avanzado.
 *     - Venezuela → un botón, sin tarjeta (RPC `start_self_service_trial`).
 *     - Resto de países → pide tarjeta: checkout de Stripe del plan Avanzado
 *       (la edge function ya aplica el trial de 7 días en la 1ª suscripción).
 *       En la app nativa (iOS/Android) va a `/admin/plans`: compra de la tienda.
 *  2. **Hablar con soporte**: abre el WhatsApp de CatalogoHoy.
 *
 * Quién es "Venezuela" y si el catálogo todavía puede probar lo decide el
 * servidor (`get_my_trial_offer`). Si ya no es elegible (usó su prueba, ya
 * tiene plan o ya pagó) se va directo al panel.
 */
@Component({
  selector: 'app-welcome',
  standalone: true,
  imports: [IconComponent, TranslocoPipe],
  templateUrl: './welcome.html',
  styleUrl: './welcome.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class Welcome implements OnInit {
  private readonly router = inject(Router);
  private readonly planStore = inject(PlanStore);
  private readonly trialService = inject(TrialService);
  private readonly checkout = inject(CheckoutService);
  private readonly tenantStore = inject(TenantStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly posthog = inject(PosthogService);

  /** Lista COMPLETA de Avanzado (misma fuente que "Tu plan incluye" en Mi
   *  Perfil): la prueba tiene que mostrar todo lo que se desbloquea. */
  public readonly features = PLAN_FEATURES_DETAILED['avanzado'];
  public readonly view = signal<View>('loading');
  public readonly offer = signal<TrialOffer | null>(null);
  public readonly isWorking = signal(false);
  public readonly error = signal<string | null>(null);
  public readonly expiresAt = signal<Date | null>(null);

  public readonly requiresCard = computed(() => this.offer()?.requiresCard ?? true);
  public readonly trialDays = computed(() => this.offer()?.trialDays ?? 7);

  private tenantId: number | null = null;

  async ngOnInit(): Promise<void> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return this.goToPanel();
    this.tenantId = Number(tenantId);
    // Acá ya ve la oferta: que la app no se la repita al entrar al panel.
    markPlanOfferShown(this.tenantId);
    // La moneda del checkout de Stripe sale del país del catálogo.
    this.tenantCurrency.load(tenantId);

    const result = await this.trialService.getOffer(this.tenantId);
    result
      .mapRight((offer) => {
        // Por ahora solo Venezuela (sin tarjeta) ve la oferta: la prueba con
        // tarjeta para el resto de países está en pausa hasta que Nicolas lo
        // defina (2026-12-05). Fuera de Venezuela se entra al panel como antes.
        if (!offer.eligible || offer.requiresCard) {
          this.goToPanel();
          return;
        }
        this.offer.set(offer);
        this.view.set('offer');
        this.posthog.captureOnboarding('trial_offer_shown', {
          requires_card: offer.requiresCard,
          country_code: offer.countryCode,
          platform: nativePlatform() ?? 'web',
        });
      })
      // Ante un error de red no bloqueamos al usuario: sigue al panel.
      .mapLeft(() => this.goToPanel());
  }

  /** "Activar mi prueba gratuita". */
  public async activate(): Promise<void> {
    if (this.isWorking() || !this.tenantId) return;
    this.isWorking.set(true);
    this.error.set(null);

    if (this.requiresCard()) {
      await this.startCardTrial(this.tenantId);
      return;
    }

    const result = await this.trialService.startWithoutCard(this.tenantId);
    if (result.isLeft()) {
      this.error.set(
        result.value.message.includes('trial_not_available')
          ? 'Este catálogo ya usó su prueba gratuita.'
          : 'No pudimos activar tu prueba. Intenta de nuevo o escríbenos.'
      );
      this.isWorking.set(false);
      return;
    }

    this.expiresAt.set(result.value);
    this.posthog.captureOnboarding('trial_activated', {
      requires_card: false,
      tier: 'avanzado',
      days: this.trialDays(),
      country_code: this.offer()?.countryCode,
      platform: nativePlatform() ?? 'web',
    });
    // El panel tiene que mostrar Avanzado sin recargar.
    await this.planStore.refreshUsage();
    this.view.set('activated');
    this.isWorking.set(false);
  }

  /** Fuera de Venezuela la prueba pide tarjeta. */
  private async startCardTrial(tenantId: number): Promise<void> {
    this.posthog.captureOnboarding('trial_card_checkout_started', {
      tier: 'avanzado',
      country_code: this.offer()?.countryCode,
      platform: nativePlatform() ?? 'web',
    });

    // App nativa (iOS y Android): Apple y Google exigen su propia compra
    // (RevenueCat). /admin/plans muestra ahí la paywall de la tienda, que
    // aplica la oferta de prueba configurada en App Store / Play. Web: Stripe.
    if (nativePlatform()) {
      this.router.navigate(['/admin/plans']);
      return;
    }

    const code = this.tenantCurrency.countryCode();
    const currency = resolveCheckoutCurrency(code, findCountryByCode(code)?.defaultCurrency);
    const origin = window.location.origin;
    const slug = localStorage.getItem('slug') ?? this.tenantStore.tenantSlug() ?? '';

    const result = await this.checkout.createCheckoutSession({
      planId: 'avanzado',
      billingPeriod: 'monthly',
      tenantId,
      successUrl: `${origin}/admin/plans/success?slug=${slug}`,
      cancelUrl: `${origin}/bienvenida`,
      currency,
    });

    result
      .mapRight(({ url }) => {
        window.location.href = url;
      })
      .mapLeft((err) => {
        this.error.set(err.message);
        this.isWorking.set(false);
      });
  }

  /** "Hablar con soporte": WhatsApp de CatalogoHoy. Se queda en Gratis. */
  public talkToSupport(): void {
    this.posthog.captureOnboarding('trial_offer_support_clicked', {
      requires_card: this.requiresCard(),
      country_code: this.offer()?.countryCode,
    });
    const slug = localStorage.getItem('slug') ?? this.tenantStore.tenantSlug() ?? '';
    const text = encodeURIComponent(
      `Hola, acabo de crear mi catálogo en CatalogoHoy (${slug}) y tengo una pregunta sobre la prueba gratuita del plan Avanzado.`
    );
    window.open(`https://wa.me/${SUPPORT_WHATSAPP}?text=${text}`, '_blank');
  }

  /** "Seguir con el plan gratuito" / "Ir a mi panel". */
  public goToPanel(): void {
    this.router.navigate(['/admin']);
  }
}
