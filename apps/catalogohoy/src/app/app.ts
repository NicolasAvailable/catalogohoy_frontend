import { Component, inject, OnInit } from '@angular/core';
import { RouterModule } from '@angular/router';
import {
  MetaPixelService,
  PosthogService,
  SupabaseClientProvider,
} from '@catalogohoy/core';
import { NgxSonnerToaster } from 'ngx-sonner';
import { AppSubscriber } from './app.subscriber';

@Component({
  imports: [RouterModule, NgxSonnerToaster],
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly subscriber = inject(AppSubscriber);
  // La inyección del servicio dispara su constructor (init + router tracking)
  readonly posthog = inject(PosthogService);
  readonly metaPixel = inject(MetaPixelService);

  constructor() {
    this.captureQueryParametersToLocalStorage();
    SupabaseClientProvider.create();
    this.subscriber.init();
  }

  protected title = 'catalogohoy';

  ngOnInit(): void {}

  /** Keys que NO se mueven a localStorage al inicio: tienen que quedar
   *  visibles en la URL porque otras partes de la app los leen vía
   *  `route.snapshot.queryParamMap` (deep-links). El resto sigue el
   *  comportamiento original — se persiste en localStorage para futuras
   *  navegaciones internas y se limpia de la URL. */
  private static readonly QUERY_PARAMS_KEEP_IN_URL = new Set([
    'product',
    // Pestaña / sección del editor de catálogo: si se movían a localStorage,
    // recargar la página volvía siempre a General.
    'tab',
    'seccion',
    // `category` is a deep-link (shared from the admin category list) read by
    // the e-commerce component from the URL. Like `product`, it must survive
    // bootstrap instead of being moved to localStorage and stripped.
    'category',
    // `preview` must stay in the URL so the public checkout can detect it
    // synchronously (the catalog-editor preview iframe loads
    // /checkout?preview=true). Persisting it to localStorage would make it
    // sticky and wrongly flag a real customer's checkout as a preview.
    'preview',
    // `order` is the deep-link of the order detail modal (/admin/orders?order=ID,
    // target of the "Ver pedido" button in WhatsApp notifications). The order
    // list reads it from the URL on load; moving it to localStorage would make
    // the button land on the bare list.
    'order',
    // Retorno de Stripe al comprar créditos (?credits_session=cs_...): el
    // CreditsWidget lo lee de la URL para confirmar y acreditar la compra. Si
    // se mueve a localStorage la confirmación nunca corre y los créditos
    // pagados no aparecen hasta la reconciliación.
    'credits_session',
    'credits',
    // Retorno del Checkout de Stripe Connect (pago con tarjeta de una orden del
    // catálogo, CAT-163) y del onboarding de la tienda: el checkout y la card
    // de Stripe los leen de la URL al cargar y después los limpian ellos.
    'stripe_order',
    'stripe_result',
    'stripe_connect',
  ]);

  private captureQueryParametersToLocalStorage(): void {
    // El puente de conexión de WhatsApp vive de sus query params firmados
    // (?state=&mode=&return=, los mintea wa-onboard): si se mueven a
    // localStorage el puente queda muerto con "state faltante". No tocarlos.
    if (window.location.pathname.startsWith('/conectar/')) return;

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.toString() === '') return;

    const keepInUrl = new URLSearchParams();

    urlParams.forEach((value, key) => {
      if (App.QUERY_PARAMS_KEEP_IN_URL.has(key)) {
        keepInUrl.append(key, value);
      } else {
        localStorage.setItem(key, value);
      }
    });

    const currentSearch = window.location.search.replace(/^\?/, '');
    const newSearch = keepInUrl.toString();
    if (currentSearch !== newSearch) {
      const url = new URL(window.location.href);
      url.search = newSearch;
      window.history.replaceState({}, '', url.toString());
    }
  }
}
