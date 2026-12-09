import { Injectable, signal } from '@angular/core';
import type {
  CustomerInfo,
  PRODUCT_CATEGORY,
  PurchasesOffering,
  PurchasesPackage,
  PurchasesStoreProduct,
} from '@revenuecat/purchases-capacitor';
import { isAndroidApp, isIosApp, isNativeApp } from '../../constants/tenant.constant';
import {
  REVENUECAT_ANDROID_PUBLIC_KEY,
  REVENUECAT_IOS_PUBLIC_KEY,
} from '../../constants/revenuecat.constant';
import { SupabaseClientProvider } from '../supabase/supabase';

/** Resultado de un intento de compra. `cancelled` = el usuario cerró la hoja de
 *  pago de Apple (no es un error que mostrar). */
export interface PurchaseOutcome {
  ok: boolean;
  cancelled: boolean;
  error?: string;
  customerInfo?: CustomerInfo;
}

/**
 * Compras in-app (IAP) de planes vía RevenueCat (`@revenuecat/purchases-capacitor`).
 * iOS (App Store) + Android (Google Play): en web se paga por Stripe. En nativo
 * configura con la key pública según plataforma (appl_ / goog_). Por el import
 * dinámico, el SDK NO entra al bundle web. Espejo de `PushService`: vive en core,
 * `providedIn:'root'`, guardado por `isNativeApp()`, init idempotente.
 *
 * El estado del plan NO se decide acá: RevenueCat manda un webhook a la edge
 * function `revenuecat-webhook`, que escribe `tenants.plan_id` (igual que el
 * stripe-webhook). Tras una compra, la app solo refresca el PlanStore.
 */
/**
 * Paquetes de créditos de IA vendidos como CONSUMIBLES en App Store y Google
 * Play (mismo id en ambas tiendas). La cantidad sale del id (`ch_credits_N`) y
 * la acredita el `revenuecat-webhook` en el servidor; el precio lo pone la
 * tienda (App Store Connect / Play Console), no la app.
 */
export const CREDIT_PRODUCT_IDS = [
  'ch_credits_150',
  'ch_credits_500',
  'ch_credits_1000',
  'ch_credits_2000',
] as const;

/** Paquete de créditos listo para mostrar (precio localizado de la tienda). */
export interface CreditPack {
  id: string;
  credits: number;
  priceString: string;
  product: PurchasesStoreProduct;
}

/** Cantidad de créditos de un id `ch_credits_N` (null si no es de créditos). */
export const creditsFromProductId = (id: string | null | undefined): number | null => {
  const m = /^ch_credits_(\d+)/.exec(id ?? '');
  return m ? Number(m[1]) : null;
};

@Injectable({ providedIn: 'root' })
export class RevenueCatService {
  private configuring: Promise<boolean> | null = null;
  /** true cuando el SDK quedó configurado y se puede comprar/leer ofertas. */
  public readonly ready = signal(false);

  /** Configura el SDK e identifica al usuario logueado (auth UUID como
   *  appUserID, vía logIn). Idempotente; no-op fuera de iOS. Se llama desde el layout del admin
   *  (post-login). Devuelve si quedó listo. */
  async init(): Promise<boolean> {
    if (!isNativeApp()) return false;
    this.configuring ??= this.doConfigure();
    if (!(await this.configuring)) return false;
    // configure() corre una sola vez por carga, pero el SDK nativo sobrevive al
    // logout (Purchases.logOut lo deja anónimo) y a un configure repetido. Por
    // eso en cada entrada confirmamos que esté identificado con el usuario
    // actual. Caso real 2026-12-08 (may-store): compró en anónimo y el webhook
    // no supo a qué tienda darle el plan.
    await this.ensureIdentified();
    return true;
  }

  /**
   * Garantiza que RevenueCat tenga como appUserID el auth UUID del usuario
   * logueado; si el SDK está anónimo o con otra cuenta, hace `logIn` (que
   * además traspasa las compras anónimas a este usuario). Devuelve el id
   * identificado, o null si no hay sesión o falló (en ese caso NO se debe
   * comprar: el webhook no podría asignar la compra a una tienda).
   */
  private async ensureIdentified(): Promise<string | null> {
    const authId = await this.resolveAppUserId();
    if (!authId) return null;
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { appUserID } = await Purchases.getAppUserID();
      if (appUserID !== authId) {
        await Purchases.logIn({ appUserID: authId });
        this.reportIdentity('relogin', { previous: appUserID });
      }
      return authId;
    } catch (err) {
      console.error('[revenuecat] logIn failed', err);
      this.reportIdentity('login_failed', { error: this.describeError(err) });
      return null;
    }
  }

  /** Telemetría a Sentry de la identidad del SDK (best-effort). */
  private reportIdentity(stage: 'relogin' | 'login_failed' | 'purchase_blocked', extra: Record<string, unknown>): void {
    void import('@sentry/angular')
      .then((Sentry) =>
        Sentry.captureMessage(`revenuecat_identity [${stage}]`, {
          level: stage === 'relogin' ? 'info' : 'warning',
          tags: { area: 'revenuecat-identity', stage },
          extra,
        })
      )
      .catch(() => {
        /* best-effort */
      });
  }

  private async doConfigure(): Promise<boolean> {
    try {
      const { Purchases, LOG_LEVEL } = await import(
        '@revenuecat/purchases-capacitor'
      );
      await Purchases.setLogLevel({ level: LOG_LEVEL.ERROR });
      // Se configura SIN appUserID (usa el id cacheado del dispositivo) y la
      // identidad la fija `ensureIdentified()` con `logIn`. Si se pasa el
      // appUserID acá y difiere del cacheado, RevenueCat solo cambia de
      // usuario: NO hace logIn ni traspasa lo comprado con el id anónimo
      // (lo avisa en el log: "differs from the cached App User ID"). `logIn`
      // desde un anónimo sí traspasa esas compras al usuario real.
      await Purchases.configure({
        apiKey: isAndroidApp()
          ? REVENUECAT_ANDROID_PUBLIC_KEY
          : REVENUECAT_IOS_PUBLIC_KEY,
      });
      // Atribución de Apple Ads (AdServices, iOS 14.3+): RevenueCat guarda la
      // campaña / palabra clave de cada instalación que vino de un anuncio y
      // la cruza con sus compras. Requiere activar la integración "Apple Ads"
      // en el dashboard de RevenueCat. Nunca bloquea la configuración.
      if (!isAndroidApp()) {
        Purchases.enableAdServicesAttributionTokenCollection().catch((err) =>
          console.warn('[revenuecat] adservices attribution', err)
        );
      }
      this.ready.set(true);
      return true;
    } catch (err) {
      console.error('[revenuecat] configure failed', err);
      this.configuring = null; // permite reintentar en la próxima entrada
      return false;
    }
  }

  private async resolveAppUserId(): Promise<string | undefined> {
    try {
      const {
        data: { user },
      } = await SupabaseClientProvider.getInstance().auth.getUser();
      return user?.id;
    } catch {
      return undefined;
    }
  }

  /** Oferta vigente (`offering.current`) con sus packages (basico/pro/avanzado ×
   *  mensual/anual). Devuelve null si no hay oferta o el SDK no está listo. */
  async getCurrentOffering(): Promise<PurchasesOffering | null> {
    if (!(await this.init())) {
      this.reportOfferingsDiag('init_failed', null, null, null);
      return null;
    }
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const offerings = await Purchases.getOfferings();
      // Sonda directa a la tienda: qué productos encuentra BillingClient/StoreKit
      // para los IDs de suscripción. Si esto viene vacío, el problema es que la
      // tienda no devuelve los productos (no el mapeo de la oferta).
      let probeIds: string[] = [];
      try {
        const probe = await Purchases.getProducts({
          productIdentifiers: ['ch_basico', 'ch_pro', 'ch_avanzado'],
        });
        probeIds = (probe.products ?? []).map((p) => p.identifier);
      } catch {
        /* la sonda es best-effort; no bloquea */
      }
      this.reportOfferingsDiag('ok', offerings, probeIds, null);
      return offerings.current ?? null;
    } catch (err) {
      console.error('[revenuecat] getOfferings failed', err);
      this.reportOfferingsDiag('error', null, null, err);
      return null;
    }
  }

  /** Telemetría de diagnóstico de la oferta a Sentry (los problemas de IAP en
   *  Android no dan error visible: la paywall simplemente sale vacía). Reporta
   *  si la oferta vino null / con 0 paquetes, los identifiers de los productos
   *  que SÍ llegaron y lo que la tienda devolvió en la sonda directa. Solo
   *  nativo, best-effort. */
  private reportOfferingsDiag(
    stage: 'init_failed' | 'ok' | 'error',
    offerings: { all?: Record<string, unknown>; current?: PurchasesOffering | null } | null,
    probeIds: string[] | null,
    err: unknown
  ): void {
    if (!isNativeApp()) return;
    try {
      const current = offerings?.current ?? null;
      const pkgs = current?.availablePackages ?? [];
      const diag = {
        stage,
        nativePlatform: isAndroidApp() ? 'android' : 'ios',
        allOfferingIds: offerings?.all ? Object.keys(offerings.all) : [],
        currentId: current?.identifier ?? null,
        availableCount: pkgs.length,
        packageProductIds: pkgs.map((p) => p.product?.identifier),
        storeProbeIds: probeIds,
        error: this.describeError(err),
      };
      void import('@sentry/angular')
        .then((Sentry) => {
          Sentry.captureMessage(
            `revenuecat_offerings [${stage}] avail=${diag.availableCount} probe=${probeIds?.length ?? 'n/a'}`,
            {
              level: diag.availableCount > 0 ? 'info' : 'warning',
              tags: {
                area: 'revenuecat-offerings',
                nativePlatform: diag.nativePlatform,
                stage,
              },
              extra: diag,
            }
          );
        })
        .catch(() => {
          /* best-effort */
        });
    } catch {
      /* nunca romper el flujo por telemetría */
    }
  }

  /** Extrae TODO lo útil del error de RevenueCat, en especial el
   *  `underlyingErrorMessage` (el "check the underlying error" que trae la causa
   *  real: producto no encontrado, billing no disponible, etc.) + el código. */
  private describeError(err: unknown): Record<string, unknown> | null {
    if (!err) return null;
    const e = err as Record<string, unknown>;
    let raw: string;
    try {
      raw = JSON.stringify(err, Object.getOwnPropertyNames(e));
    } catch {
      raw = String(err);
    }
    return {
      message: e['message'] ?? String(err),
      code: e['code'] ?? null,
      readableErrorCode: e['readableErrorCode'] ?? null,
      underlyingErrorMessage: e['underlyingErrorMessage'] ?? null,
      raw,
    };
  }

  /** Compra un package. Distingue la cancelación del usuario de un error real. */
  async purchase(pkg: PurchasesPackage): Promise<PurchaseOutcome> {
    if (!(await this.init())) {
      return { ok: false, cancelled: false, error: 'not_ready' };
    }
    // Nunca comprar en anónimo: Apple cobraría pero la compra no llegaría a
    // ninguna tienda (el webhook resuelve la tienda por el appUserID).
    if (!(await this.ensureIdentified())) {
      this.reportIdentity('purchase_blocked', { product: pkg.product?.identifier });
      return { ok: false, cancelled: false, error: 'not_identified' };
    }
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { customerInfo } = await Purchases.purchasePackage({
        aPackage: pkg,
      });
      return { ok: true, cancelled: false, customerInfo };
    } catch (err: unknown) {
      const e = err as { userCancelled?: boolean; message?: string };
      if (e?.userCancelled) return { ok: false, cancelled: true };
      console.error('[revenuecat] purchase failed', err);
      return { ok: false, cancelled: false, error: e?.message ?? 'purchase_failed' };
    }
  }

  /** Paquetes de créditos que la tienda devuelve, ordenados por cantidad.
   *  Vacío si el SDK no está listo o los productos aún no existen en la tienda. */
  async getCreditPacks(): Promise<CreditPack[]> {
    if (!(await this.init())) return [];
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { products } = await Purchases.getProducts({
        productIdentifiers: [...CREDIT_PRODUCT_IDS],
        // Android: los consumibles son "in-app products" (no suscripciones).
        type: 'NON_SUBSCRIPTION' as PRODUCT_CATEGORY,
      });
      return (products ?? [])
        .map((product) => ({
          id: product.identifier,
          credits: creditsFromProductId(product.identifier) ?? 0,
          priceString: product.priceString,
          product,
        }))
        .filter((p) => p.credits > 0)
        .sort((a, b) => a.credits - b.credits);
    } catch (err) {
      console.error('[revenuecat] getCreditPacks failed', err);
      return [];
    }
  }

  /** Compra un paquete de créditos (consumible). El saldo lo suma el webhook;
   *  la app solo refresca después. */
  async purchaseCreditPack(pack: CreditPack): Promise<PurchaseOutcome> {
    if (!(await this.init())) {
      return { ok: false, cancelled: false, error: 'not_ready' };
    }
    if (!(await this.ensureIdentified())) {
      this.reportIdentity('purchase_blocked', { product: pack.id });
      return { ok: false, cancelled: false, error: 'not_identified' };
    }
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { customerInfo } = await Purchases.purchaseStoreProduct({
        product: pack.product,
      });
      return { ok: true, cancelled: false, customerInfo };
    } catch (err: unknown) {
      const e = err as { userCancelled?: boolean; message?: string };
      if (e?.userCancelled) return { ok: false, cancelled: true };
      console.error('[revenuecat] credit purchase failed', err);
      return { ok: false, cancelled: false, error: e?.message ?? 'purchase_failed' };
    }
  }

  /** Restaura compras previas (requisito de Apple). Devuelve el CustomerInfo. */
  async restore(): Promise<CustomerInfo | null> {
    if (!(await this.init())) return null;
    if (!(await this.ensureIdentified())) return null;
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { customerInfo } = await Purchases.restorePurchases();
      return customerInfo;
    } catch (err) {
      console.error('[revenuecat] restore failed', err);
      return null;
    }
  }

  /** Identificadores de los entitlements activos (basico/pro/avanzado). */
  async activeEntitlements(): Promise<string[]> {
    if (!(await this.init())) return [];
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { customerInfo } = await Purchases.getCustomerInfo();
      return Object.keys(customerInfo.entitlements.active);
    } catch {
      return [];
    }
  }

  /** ¿La suscripción activa se compró en la tienda de este dispositivo (Apple /
   *  Google Play)? Devuelve además la URL oficial para administrarla o
   *  cancelarla. `fromStore: false` = no hay compra de tienda (plan gratis o
   *  suscripción hecha por la web). */
  async storeSubscription(): Promise<{ fromStore: boolean; managementUrl: string | null }> {
    if (!(await this.init())) return { fromStore: false, managementUrl: null };
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      const { customerInfo } = await Purchases.getCustomerInfo();
      const fromStore = Object.keys(customerInfo.entitlements.active).length > 0;
      return { fromStore, managementUrl: fromStore ? customerInfo.managementURL ?? null : null };
    } catch {
      return { fromStore: false, managementUrl: null };
    }
  }

  /** Desvincula al usuario del SDK al cerrar sesión (evita mezclar compras entre
   *  cuentas en el mismo dispositivo). No-op fuera de iOS. */
  async logOut(): Promise<void> {
    if (!isNativeApp() || !this.ready()) return;
    try {
      const { Purchases } = await import('@revenuecat/purchases-capacitor');
      await Purchases.logOut();
    } catch (err) {
      console.error('[revenuecat] logOut failed', err);
    }
  }
}
