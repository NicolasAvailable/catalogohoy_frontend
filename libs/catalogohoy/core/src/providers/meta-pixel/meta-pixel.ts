import { inject, Injectable, isDevMode, NgZone } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { environment } from '@catalogohoy/env';
import { filter } from 'rxjs';
import { SupabaseClientProvider } from '../supabase/supabase';

declare global {
  interface Window {
    fbq: (...args: unknown[]) => void;
    _fbq: (...args: unknown[]) => void;
  }
}

@Injectable({ providedIn: 'root' })
export class MetaPixelService {
  private readonly ngZone = inject(NgZone);
  private readonly router = inject(Router);

  /** fbevents.js (stub + script) cargado una sola vez. */
  private scriptLoaded = false;
  /** Pixels ya inicializados con fbq('init'), para no repetir el init. */
  private readonly initedPixels = new Set<string>();
  /** Pixel del catálogo actualmente cargado (storefront). Las vistas disparan
   *  sus eventos con {@link trackActiveTenant} sin tener que conocer el ID. */
  private activeTenantPixelId: string | null = null;

  /** Pixel propio de CatalogoHoy (funnel de la plataforma: signup, planes…). */
  private get globalPixelId(): string | undefined {
    return environment.metaPixelId;
  }

  /** El tracking está activo solo fuera de dev: en local no disparamos eventos
   *  reales a Meta. Aplica tanto al pixel propio como a los de los catálogos. */
  private get enabled(): boolean {
    return !isDevMode();
  }

  constructor() {
    if (!this.enabled || !this.globalPixelId) return;

    // El pixel propio SOLO vive en páginas de CatalogoHoy (auth, admin, POS,
    // onboarding…), NUNCA en los catálogos públicos de los comercios: si no,
    // las visitas de sus compradores ensucian el pixel de las campañas de
    // CatalogoHoy (audiencias y optimización). Por eso ni siquiera se hace el
    // `init` en un storefront (un pixel inicializado también recibe los
    // eventos automáticos de fbevents, p. ej. SubscribedButtonClick).
    // Un PageView por navegación: el primero sale del NavigationEnd inicial
    // (o del URL actual si el router ya navegó antes de crear el servicio).
    const onUrl = (url: string) => {
      if (!isPlatformUrl(url)) return;
      this.ngZone.runOutsideAngular(() => {
        this.ensureGlobalPixel();
        this.trackSingle(this.globalPixelId!, 'PageView');
      });
      if (isOnboardingUrl(url)) this.sendMatchData();
    };
    if (this.router.navigated) onUrl(this.router.url);
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe((e) => onUrl((e as NavigationEnd).urlAfterRedirects));
  }

  /** Carga fbevents.js e inicializa el pixel propio (idempotente). Se llama
   *  recién al entrar a una página de la plataforma o al disparar un evento
   *  del funnel (signup, checkout de planes), nunca en un storefront. */
  private ensureGlobalPixel(): boolean {
    if (!this.enabled || !this.globalPixelId) return false;
    this.ensureScript();
    this.initPixel(this.globalPixelId);
    return true;
  }

  /** Inyecta el stub de fbq + fbevents.js. Idempotente. */
  private ensureScript(): void {
    if (this.scriptLoaded) return;

    /* eslint-disable */
    const f: any = window;
    const n = (f.fbq = function (...args: unknown[]) {
      (n as any).callMethod
        ? (n as any).callMethod.apply(n, args)
        : (n as any).queue.push(args);
    });
    if (!f._fbq) f._fbq = n;
    (n as any).push = n;
    (n as any).loaded = true;
    (n as any).version = '2.0';
    (n as any).queue = [];
    /* eslint-enable */

    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://connect.facebook.net/en_US/fbevents.js';
    document.head.appendChild(script);

    this.scriptLoaded = true;
  }

  private initPixel(pixelId: string): void {
    if (this.initedPixels.has(pixelId)) return;
    window.fbq('init', pixelId);
    this.initedPixels.add(pixelId);
  }

  /** Dispara un evento SOLO al pixel indicado (no a todos los inicializados).
   *  `eventID` permite deduplicar contra el mismo evento enviado por la
   *  Conversions API (server-side) — Meta cuenta una sola conversión. */
  private trackSingle(
    pixelId: string,
    event: string,
    params?: Record<string, unknown>,
    eventID?: string
  ): void {
    if (eventID) {
      window.fbq('trackSingle', pixelId, event, params, { eventID });
    } else {
      window.fbq('trackSingle', pixelId, event, params);
    }
  }

  // ─────────────── Pixel propio de CatalogoHoy ───────────────
  /** `eventID` = el mismo que se manda server-side (Conversions API) para que
   *  Meta cuente una sola conversión. */
  trackEvent(
    event: string,
    params?: Record<string, unknown>,
    eventID?: string
  ): void {
    if (!this.enabled || !this.globalPixelId) return;
    this.ngZone.runOutsideAngular(() => {
      this.ensureGlobalPixel();
      this.trackSingle(this.globalPixelId!, event, params, eventID);
    });
  }

  /** Conversión del funnel de CatalogoHoy por los DOS caminos: pixel del
   *  navegador + Conversions API (edge fn `platform-capi`), con el mismo
   *  eventID para que Meta la cuente una vez. El server sigue llegando aunque
   *  el navegador bloquee fbevents.js (adblock, iOS, webview de la app).
   *  Espera como máximo ~3 s para no demorar la redirección que sigue (con
   *  1.5 s, en conexiones lentas la navegación cortaba el POST tras el
   *  preflight y el evento server-side se perdía). */
  async trackPlatformConversion(
    event: 'CompleteRegistration' | 'Purchase',
    params?: { value?: number; currency?: string; content_name?: string | null; purchase_source?: string },
    /** eventID fijo (p. ej. CompleteRegistration-<auth uuid>, el mismo que
     *  manda el server al crear la cuenta) → Meta cuenta una sola conversión. */
    fixedEventId?: string
  ): Promise<void> {
    if (!this.enabled) return;
    const eventId = fixedEventId ?? `${event}-${
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    }`;
    this.trackEvent(event, params, eventId);
    try {
      const { fbp, fbc } = readMetaMatchCookies();
      const call = SupabaseClientProvider.getInstance().functions.invoke(
        'platform-capi',
        {
          body: {
            eventName: event,
            eventId,
            value: params?.value,
            currency: params?.currency,
            contentName: params?.content_name ?? undefined,
            fbp,
            fbc,
            sourceUrl: window.location.href.split('?')[0],
          },
        }
      );
      await Promise.race([
        call,
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    } catch {
      /* nunca romper el registro por tracking */
    }
  }

  /** Al entrar al onboarding (cuenta recién creada, incluso por Google),
   *  manda al server las cookies de Meta del navegador. platform-capi las
   *  guarda con la IP y el user agent para que el registro server-side (que
   *  sale al crear el primer catálogo) llegue con datos del navegador. Una vez
   *  por sesión; el server ignora cuentas de más de 1 día. */
  private sendMatchData(): void {
    try {
      if (sessionStorage.getItem('ch_meta_match_sent')) return;
      sessionStorage.setItem('ch_meta_match_sent', '1');
    } catch {
      /* sin sessionStorage: igual se manda */
    }
    // Esperar a que fbevents escriba _fbp/_fbc en la cookie.
    setTimeout(() => {
      const { fbp, fbc } = readMetaMatchCookies();
      SupabaseClientProvider.getInstance()
        .functions.invoke('platform-capi', {
          body: {
            eventName: 'MatchData',
            fbp,
            fbc,
            sourceUrl: window.location.href.split('?')[0],
          },
        })
        .catch(() => undefined);
    }, 1500);
  }

  /** Cookies de Meta (_fbp / _fbc) para mandarlas al server y mejorar el
   *  matching de la Conversions API. Si no hay _fbc pero la URL trae fbclid
   *  (clic en un anuncio), lo arma con el formato de Meta. */
  getMatchCookies(): { fbp: string | null; fbc: string | null } {
    return readMetaMatchCookies();
  }

  trackCustomEvent(event: string, params?: Record<string, unknown>): void {
    if (!this.enabled || !this.globalPixelId) return;
    this.ngZone.runOutsideAngular(() => {
      this.ensureGlobalPixel();
      window.fbq('trackSingleCustom', this.globalPixelId, event, params);
    });
  }

  // ─────────────── Pixel del catálogo (per-tenant) ───────────────
  /** Inicializa el pixel del catálogo público y dispara su PageView, y lo deja
   *  como pixel activo para {@link trackActiveTenant}. Idempotente y aislado
   *  del pixel propio. No hace nada en dev ni si el pixelId es vacío. */
  initTenantPixel(pixelId: string | null | undefined): void {
    if (!this.enabled || !pixelId) return;
    this.activeTenantPixelId = pixelId;
    this.ngZone.runOutsideAngular(() => {
      this.ensureScript();
      // Inicializar un SEGUNDO pixel mientras fbevents.js todavía se está
      // cargando es racy: fbevents a veces no registra el pixel del catálogo
      // (medido: fallaba ~3 de 8 cargas). Esperamos a que la librería esté
      // completamente cargada (define fbq.callMethod) antes de init + PageView,
      // así el pixel se registra siempre en vivo (no vía la cola del stub).
      this.whenFbqReady(() => {
        const isNew = !this.initedPixels.has(pixelId);
        this.initPixel(pixelId);
        if (isNew) this.trackSingle(pixelId, 'PageView');
      });
    });
  }

  /** Ejecuta `cb` cuando fbevents.js terminó de cargar. El stub define
   *  `fbq.callMethod` recién cuando la librería real está lista; hasta entonces
   *  las llamadas se encolan. Fallback a ~5s por si el script fue bloqueado. */
  private whenFbqReady(cb: () => void, attempts = 0): void {
    const fbq = (window as unknown as { fbq?: { callMethod?: unknown } }).fbq;
    if (fbq?.callMethod || attempts >= 50) {
      cb();
      return;
    }
    setTimeout(() => this.whenFbqReady(cb, attempts + 1), 100);
  }

  /** Dispara un evento SOLO al pixel del catálogo activo (el del storefront
   *  cargado). No-op si no hay pixel activo (catálogo sin pixel, dev, o plan no
   *  pago porque {@link initTenantPixel} nunca se llamó). `eventID` deduplica
   *  contra el evento equivalente de la Conversions API. */
  trackActiveTenant(
    event: string,
    params?: Record<string, unknown>,
    eventID?: string
  ): void {
    const pixelId = this.activeTenantPixelId;
    if (!this.enabled || !pixelId || !this.initedPixels.has(pixelId)) return;
    this.ngZone.runOutsideAngular(() =>
      this.trackSingle(pixelId, event, params, eventID)
    );
  }
}

/** Rutas de la PLATAFORMA (donde va el pixel propio de CatalogoHoy). Todo lo
 *  demás en la app `catalogohoy` es el storefront público del comercio ('/',
 *  /product/:id, /checkout, /v/:seller, /order/...). Las de auth también son
 *  rutas de la app nativa (login/registro in-app). */
const PLATFORM_ROUTE_PREFIXES = [
  '/admin',
  '/pos',
  '/onboarding',
  '/bienvenida',
  '/no-access',
  '/conectar',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/confirm-email',
  '/accept-invite',
];

/** Onboarding de una cuenta nueva (después del signup web o con Google). */
export function isOnboardingUrl(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return ['/onboarding', '/bienvenida'].some(
    (p) => path === p || path.startsWith(p + '/')
  );
}

/** ¿La URL (path del router) es de la plataforma y no de un catálogo? En
 *  auth.catalogohoy.com todo es plataforma. */
export function isPlatformUrl(url: string): boolean {
  if (
    typeof window !== 'undefined' &&
    window.location.hostname.startsWith('auth.')
  ) {
    return true;
  }
  const path = url.split(/[?#]/)[0];
  return PLATFORM_ROUTE_PREFIXES.some(
    (p) => path === p || path.startsWith(p + '/')
  );
}

/** Lee _fbp / _fbc (o arma fbc desde ?fbclid=). Seguro fuera del navegador. */
export function readMetaMatchCookies(): { fbp: string | null; fbc: string | null } {
  if (typeof document === 'undefined') return { fbp: null, fbc: null };
  const get = (name: string) => {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  };
  let fbc = get('_fbc');
  if (!fbc) {
    try {
      const clid = new URLSearchParams(window.location.search).get('fbclid');
      if (clid) fbc = `fb.1.${Date.now()}.${clid}`;
    } catch {
      /* noop */
    }
  }
  return { fbp: get('_fbp'), fbc };
}
