import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type AutomaticProviderLogo = 'stripe' | 'payphone' | 'binance_pay';

/**
 * Logo chico (ícono de app) de cada pasarela automática, del mismo tamaño que
 * los íconos de los métodos manuales. Stripe: la "S" de su ícono oficial.
 */
@Component({
  selector: 'lib-provider-logo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0' },
  template: `
    @switch (provider()) {
      @case ('stripe') {
        <span class="flex size-8 items-center justify-center rounded-lg bg-[#635BFF]" aria-label="Stripe">
          <svg viewBox="-2.2 3.3 15 18.6" class="size-[18px]" aria-hidden="true">
            <path
              fill="#fff"
              d="M10.46 15.64c0 2.97-2.31 4.66-5.73 4.66a11.2 11.2 0 0 1-4.46-.93v-3.93c1.38.75 3.1 1.31 4.46 1.31.92 0 1.53-.24 1.53-1C6.26 13.77 0 14.51 0 9.95 0 7.04 2.28 5.3 5.62 5.3c1.36 0 2.72.2 4.09.75v3.88a9.23 9.23 0 0 0-4.1-1.06c-.86 0-1.44.25-1.44.9 0 1.85 6.29.97 6.29 5.88z"
            />
          </svg>
        </span>
      }
      @case ('payphone') {
        <span class="flex size-8 items-center justify-center rounded-lg bg-[#FF6B00] text-[15px] font-extrabold leading-none text-white" aria-label="Payphone">p</span>
      }
      @case ('binance_pay') {
        <span class="flex size-8 items-center justify-center rounded-lg bg-[#1E2026]" aria-label="Binance Pay">
          <svg viewBox="0 0 32 32" class="size-[18px]" aria-hidden="true">
            <g fill="#F0B90B">
              <rect x="12.6" y="12.6" width="6.8" height="6.8" transform="rotate(45 16 16)" />
              <rect x="13.4" y="4.4" width="5.2" height="5.2" transform="rotate(45 16 7)" />
              <rect x="13.4" y="22.4" width="5.2" height="5.2" transform="rotate(45 16 25)" />
              <rect x="4.4" y="13.4" width="5.2" height="5.2" transform="rotate(45 7 16)" />
              <rect x="22.4" y="13.4" width="5.2" height="5.2" transform="rotate(45 25 16)" />
            </g>
          </svg>
        </span>
      }
    }
  `,
})
export class ProviderLogoComponent {
  public readonly provider = input.required<AutomaticProviderLogo>();
}
