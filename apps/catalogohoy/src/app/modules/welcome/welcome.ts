import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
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

/** WhatsApp del asesor (Customer Success, Nicolás). El cliente escribe primero:
 *  la conversación no paga plantilla de marketing. Se suma a la bienvenida
 *  automática de `cs-followups`, que no sale si el cliente ya escribió. */
const ADVISOR_WHATSAPP = '584144893123';

/** `ready`: catálogo sin oferta de prueba (ya la usó, tiene plan o requiere tarjeta). */
type View = 'loading' | 'offer' | 'activated' | 'ready';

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
 *  2. **Escribir a mi asesor**: abre el WhatsApp del asesor con un mensaje listo.
 *
 * Quién es "Venezuela" y si el catálogo todavía puede probar lo decide el
 * servidor (`get_my_trial_offer`). Si no hay oferta (usó su prueba, ya tiene
 * plan, ya pagó o es de un país con tarjeta) ve solo el botón del asesor y el
 * acceso al panel.
 */
@Component({
  selector: 'app-welcome',
  standalone: true,
  imports: [IconComponent, NgTemplateOutlet, TranslocoPipe],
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
    // La moneda del checkout de Stripe sale del país del catálogo.
    this.tenantCurrency.load(tenantId);

    const result = await this.trialService.getOffer(this.tenantId);
    result
      .mapRight((offer) => {
        // Por ahora solo Venezuela (sin tarjeta) ve la oferta: la prueba con
        // tarjeta para el resto de países está en pausa hasta que Nicolas lo
        // defina (2026-12-05). Sin oferta se muestra solo el botón del asesor.
        if (!offer.eligible || offer.requiresCard) {
          this.view.set('ready');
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

  /** "Escribir a mi asesor": abre WhatsApp con el mensaje escrito. */
  public writeToAdvisor(): void {
    this.posthog.captureOnboarding('advisor_whatsapp_clicked', {
      view: this.view(),
      country_code: this.offer()?.countryCode,
      platform: nativePlatform() ?? 'web',
    });
    const slug = localStorage.getItem('slug') ?? this.tenantStore.tenantSlug() ?? '';
    const text = encodeURIComponent(
      `Hola Nicolás, acabo de crear mi catálogo en CatalogoHoy (${slug}) y quiero que me ayudes a dejarlo listo.`
    );
    window.open(`https://wa.me/${ADVISOR_WHATSAPP}?text=${text}`, '_blank');
  }

  /** "Seguir con el plan gratuito" / "Ir a mi panel". */
  public goToPanel(): void {
    this.router.navigate(['/admin']);
  }
}
