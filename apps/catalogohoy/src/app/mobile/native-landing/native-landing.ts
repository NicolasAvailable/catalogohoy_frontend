import { ChangeDetectionStrategy, Component, computed, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LanguageSelectorComponent, SupabaseClientProvider } from '@catalogohoy/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent } from '@ui';
import { FEATURED_STORES, FEATURES, FeaturedStore, STEPS, TESTIMONIALS } from './native-landing.data';

/**
 * Bienvenida de la app (`/inicio`, solo nativo): lo primero que ve quien la
 * descarga y no tiene sesión. Sin precios: en la app los planes se muestran
 * solo en la pantalla de compra de la tienda.
 */
@Component({
  selector: 'app-native-landing',
  imports: [RouterLink, TranslocoPipe, IconComponent, LanguageSelectorComponent],
  templateUrl: './native-landing.html',
  styleUrl: './native-landing.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class NativeLanding implements OnInit {
  readonly features = FEATURES;
  readonly steps = STEPS;
  readonly testimonials = TESTIMONIALS;
  readonly heroStores = ['delineat-ve', 'comercializadora-ds', 'carneando'];

  /** Tiendas que ya no están vigentes (null = todavía no se sabe o sin red). */
  private readonly active = signal<Set<string> | null>(null);
  readonly stores = computed(() => {
    const active = this.active();
    return active ? FEATURED_STORES.filter((s) => active.has(s.slug)) : FEATURED_STORES;
  });

  ngOnInit(): void {
    void this.checkActiveStores();
  }

  async openStore(store: FeaturedStore): Promise<void> {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({ url: `https://${store.slug}.catalogohoy.com/` }).catch(() => undefined);
  }

  /** Las capturas van en la app, así que se confirma que la tienda siga con plan
   *  vigente y visible (mismo criterio que la landing web). Sin red, se muestran. */
  private async checkActiveStores(): Promise<void> {
    const { data } = await SupabaseClientProvider.getInstance()
      .from('tenants')
      .select('slug, tenant_ecommerce_config!inner(is_visible)')
      .in('slug', FEATURED_STORES.map((s) => s.slug))
      .in('plan_id', ['basico', 'pro', 'avanzado', 'enterprise'])
      .is('plan_expired', false)
      .eq('tenant_ecommerce_config.is_visible', true);
    if (data?.length) this.active.set(new Set(data.map((t) => t.slug as string)));
  }
}
