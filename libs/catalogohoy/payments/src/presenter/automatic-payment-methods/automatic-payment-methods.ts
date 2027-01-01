import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  AutomaticProviderLogo,
  ProviderLogoComponent,
} from '../provider-logo/provider-logo';
import { StripeConnectCardComponent } from '../stripe-connect-card/stripe-connect-card';

interface AutomaticProvider {
  id: AutomaticProviderLogo;
  name: string;
  /** Texto corto bajo el nombre (clave de transloco). */
  description: string;
  /** Países ISO-2 donde se puede usar; '*' = todos. */
  countries: readonly string[] | '*';
  /** Dónde está disponible, para la lista de "más opciones" (clave de transloco). */
  availability: string;
  /** live = ya integrada; soon = se muestra como "Próximamente". */
  status: 'live' | 'soon';
}

/** Orden = prioridad. Se agregan acá las próximas pasarelas. */
const AUTOMATIC_PROVIDERS: readonly AutomaticProvider[] = [
  {
    id: 'stripe',
    name: 'Stripe',
    description: 'Tarjeta de crédito o débito. El pedido se marca como pagado solo.',
    countries: ['US', 'MX', 'BR'],
    availability: 'Disponible en Estados Unidos, México y Brasil.',
    status: 'live',
  },
  {
    id: 'payphone',
    name: 'Payphone',
    description: 'Tarjeta de crédito o débito en Ecuador.',
    countries: ['EC'],
    availability: 'Disponible en Ecuador.',
    status: 'soon',
  },
  {
    id: 'binance_pay',
    name: 'Binance Pay',
    description: 'Pagos con criptomonedas desde la app de Binance.',
    countries: '*',
    availability: 'Disponible en todos los países.',
    status: 'soon',
  },
];

const availableIn = (p: AutomaticProvider, country: string | null): boolean =>
  p.countries === '*' || (!!country && p.countries.includes(country.toUpperCase()));

/**
 * "Métodos de pago automáticos" (CAT-163): primero las pasarelas que sirven en
 * el país del catálogo; el resto detrás de "Mostrar más opciones de pago".
 */
@Component({
  selector: 'lib-automatic-payment-methods',
  standalone: true,
  imports: [NgTemplateOutlet, TranslocoPipe, ProviderLogoComponent, StripeConnectCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col gap-2" data-testid="automatic-payment-methods">
      @for (p of recommended(); track p.id) {
        @if (p.id === 'stripe') {
          <lib-stripe-connect-card [tenantId]="tenantId()" [countryCode]="countryCode()"></lib-stripe-connect-card>
        } @else {
          <ng-container *ngTemplateOutlet="soonRow; context: { $implicit: p, other: false }"></ng-container>
        }
      }

      @if (others().length) {
        @if (showOthers()) {
          <span class="mt-2 text-xs font-medium uppercase tracking-wide text-grey-500">
            {{ 'No disponibles en tu país' | transloco }}
          </span>
          @for (p of others(); track p.id) {
            <ng-container *ngTemplateOutlet="soonRow; context: { $implicit: p, other: true }"></ng-container>
          }
        }
        <button
          type="button"
          class="self-start py-1 text-sm font-medium text-blue-600 hover:underline"
          data-testid="automatic-payment-methods-more"
          (click)="showOthers.set(!showOthers())"
        >
          {{ (showOthers() ? 'Ocultar opciones' : 'Mostrar más opciones de pago') | transloco }}
        </button>
      }
    </div>

    <ng-template #soonRow let-p let-other="other">
      <div class="flex items-center gap-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3">
        <lib-provider-logo [provider]="p.id"></lib-provider-logo>
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-[0.95rem] font-medium text-grey-900">{{ p.name }}</span>
          <span class="text-xs text-grey-500">{{ (other ? p.availability : p.description) | transloco }}</span>
        </div>
        @if (p.status === 'soon') {
          <span class="shrink-0 rounded-full bg-[#e2e8f0] px-2 py-0.5 text-xs font-medium text-[#475569]">{{ 'Próximamente' | transloco }}</span>
        }
      </div>
    </ng-template>
  `,
})
export class AutomaticPaymentMethodsComponent {
  public readonly tenantId = input.required<number | null>();
  public readonly countryCode = input<string | null>(null);

  protected readonly showOthers = signal(false);

  /** Primero las que ya funcionan, después las "próximamente". */
  protected readonly recommended = computed(() =>
    AUTOMATIC_PROVIDERS.filter((p) => availableIn(p, this.countryCode())).sort(
      (a, b) => Number(a.status === 'soon') - Number(b.status === 'soon')
    )
  );

  protected readonly others = computed(() =>
    AUTOMATIC_PROVIDERS.filter((p) => !availableIn(p, this.countryCode()))
  );
}
