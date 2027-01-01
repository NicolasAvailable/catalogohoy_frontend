import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonComponent, IconComponent, ToggleComponent } from '@ui';
import { isStripeConnectCountry } from '../../domain/stripe-connect';
import { StripeConnectStore } from '../../infrastructure/stripe-connect.store';
import { ProviderLogoComponent } from '../provider-logo/provider-logo';

/**
 * Card "Cobros con tarjeta (Stripe)" del tab Pagos de Editar catálogo
 * (CAT-163, fase 1). La tienda conecta su propia cuenta de Stripe con el
 * onboarding hospedado por Stripe; el estado llega por el webhook de Connect
 * (account.updated) y se relee al volver del onboarding.
 */
@Component({
  selector: 'lib-stripe-connect-card',
  standalone: true,
  imports: [FormsModule, TranslocoPipe, ButtonComponent, IconComponent, ToggleComponent, ProviderLogoComponent],
  templateUrl: './stripe-connect-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StripeConnectCardComponent {
  public readonly tenantId = input.required<number | null>();
  public readonly countryCode = input<string | null>(null);

  protected readonly store = inject(StripeConnectStore);

  protected readonly countrySupported = computed(() =>
    isStripeConnectCountry(this.countryCode())
  );

  /** Estado que ve la tienda. */
  protected readonly view = computed<
    'not_connected' | 'pending' | 'in_review' | 'active' | 'restricted' | 'revoked'
  >(() => {
    const account = this.store.account();
    if (!account?.externalAccountId) return 'not_connected';
    return account.status;
  });

  constructor() {
    effect(() => {
      const tenantId = this.tenantId();
      if (!tenantId) return;
      untracked(() => void this.init(tenantId));
    });
  }

  private async init(tenantId: number): Promise<void> {
    const params = new URLSearchParams(window.location.search);
    const back = params.get('stripe_connect');
    if (back === 'return' || back === 'refresh') {
      // Volvió del onboarding: limpiar el parámetro y releer en Stripe.
      params.delete('stripe_connect');
      const qs = params.toString();
      history.replaceState(
        history.state,
        '',
        `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
      );
      await this.store.load(tenantId);
      if (back === 'refresh') {
        // El link venció: abrir uno nuevo.
        await this.connect();
        return;
      }
      await this.store.sync(tenantId);
      return;
    }
    await this.store.load(tenantId);
  }

  protected async connect(): Promise<void> {
    const tenantId = this.tenantId();
    if (!tenantId) return;
    const url = await this.store.startOnboarding(tenantId, window.location.href);
    if (url) window.location.assign(url);
  }

  protected async refresh(): Promise<void> {
    const tenantId = this.tenantId();
    if (tenantId) await this.store.sync(tenantId);
  }

  protected async toggle(enabled: boolean): Promise<void> {
    const tenantId = this.tenantId();
    if (tenantId) await this.store.setEnabled(tenantId, enabled);
  }

  protected openDashboard(): void {
    window.open('https://dashboard.stripe.com', '_blank', 'noopener');
  }
}
