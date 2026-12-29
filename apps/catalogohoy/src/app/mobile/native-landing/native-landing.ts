import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Router } from '@angular/router';
import { LanguageSelectorComponent, SupabaseClientProvider } from '@catalogohoy/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonComponent, IconComponent } from '@ui';
import { setStatusBar } from '../status-bar';
import { CLIENTS, FEATURED_STORES, KPIS, ORDERS, SALE, SALES_BY_DAY, SHOP_NAME, SLIDES, TIERS } from './native-landing.data';

const SLIDE_MS = 4500;

/**
 * Bienvenida de la app (`/inicio`, solo nativo): lo primero que ve quien la
 * descarga y no tiene sesión. Carrusel a pantalla completa que avanza solo (se
 * detiene cuando la persona lo toca) con los dos botones siempre a la vista. Las
 * secciones de la app se dibujan en HTML, iguales a como se ven adentro. Sin precios:
 * en la app los planes se muestran solo en la pantalla de compra de la tienda.
 */
@Component({
  selector: 'app-native-landing',
  imports: [DecimalPipe, NgTemplateOutlet, TranslocoPipe, IconComponent, ButtonComponent, LanguageSelectorComponent],
  templateUrl: './native-landing.html',
  styleUrl: './native-landing.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class NativeLanding implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');

  readonly slides = SLIDES;
  readonly shopName = SHOP_NAME;
  readonly orders = ORDERS;
  readonly tiers = TIERS;
  readonly sale = SALE;
  readonly saleTotal = SALE.reduce((sum, p) => sum + p.price * p.qty, 0);
  readonly saleItems = SALE.reduce((sum, p) => sum + p.qty, 0);
  readonly kpis = KPIS;
  readonly salesByDay = SALES_BY_DAY;
  readonly clients = CLIENTS;
  readonly index = signal(0);

  /** Tiendas vigentes (null = todavía no se sabe o sin red: se muestran todas). */
  private readonly active = signal<Set<string> | null>(null);
  readonly stores = computed(() => {
    const active = this.active();
    return active ? FEATURED_STORES.filter((s) => active.has(s)) : FEATURED_STORES;
  });

  private timer: ReturnType<typeof setInterval> | null = null;

  ngOnInit(): void {
    void setStatusBar('#D4E2FF'); // azul claro de arriba del fondo
    void this.checkActiveStores();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.timer = setInterval(() => this.goTo((this.index() + 1) % SLIDES.length), SLIDE_MS);
  }

  ngOnDestroy(): void {
    void setStatusBar();
    this.stopAuto();
  }

  onScroll(): void {
    const el = this.track().nativeElement;
    this.index.set(Math.round(el.scrollLeft / el.clientWidth));
  }

  goTo(i: number): void {
    const el = this.track().nativeElement;
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  }

  stopAuto(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  signUp(): void {
    void this.router.navigate(['/login'], { queryParams: { crear: 1 } });
  }

  logIn(): void {
    void this.router.navigate(['/login']);
  }

  /** Las capturas van en la app, así que se confirma que la tienda siga con plan
   *  vigente y visible (mismo criterio que la landing web). Sin red, se muestran. */
  private async checkActiveStores(): Promise<void> {
    const { data } = await SupabaseClientProvider.getInstance()
      .from('tenants')
      .select('slug, tenant_ecommerce_config!inner(is_visible)')
      .in('slug', FEATURED_STORES)
      .in('plan_id', ['basico', 'pro', 'avanzado', 'enterprise'])
      .is('plan_expired', false)
      .eq('tenant_ecommerce_config.is_visible', true);
    if (data?.length) this.active.set(new Set(data.map((t) => t.slug as string)));
  }
}
