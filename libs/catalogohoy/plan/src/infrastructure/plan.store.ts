import { computed, inject } from '@angular/core';
import { TenantStore } from '@catalogohoy/tenant';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import { Plan, TenantPlanUsage } from '../domain';
import { CheckoutService } from './checkout.service';
import { PlanService } from './plan.service';

// Per-plan brand palette. Same source of truth for the navbar badge,
// the avatar dropdown summary, and any future plan-aware accent.
const PLAN_PALETTE: Record<string, { color: string; bg: string }> = {
  gratis:     { color: '#64748b', bg: '#f1f5f9' },
  basico:     { color: '#6366f1', bg: '#eef2ff' },
  avanzado:   { color: '#7c3aed', bg: '#f5f3ff' },
  enterprise: { color: '#0f172a', bg: '#f1f5f9' },
};
const DEFAULT_PALETTE = PLAN_PALETTE['basico'];

type PlanState = {
  plans: Plan[];
  tenantPlanUsage: TenantPlanUsage | null;
  isLoading: boolean;
  planExpired: boolean;
  planStartedAt: string | null;
  planExpiresAt: string | null;
  isFreePlan: boolean;
};

const initialState: PlanState = {
  plans: [],
  tenantPlanUsage: null,
  isLoading: false,
  planExpired: false,
  planStartedAt: null,
  planExpiresAt: null,
  isFreePlan: false,
};

export const PlanStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    canCreateProduct: computed(
      () => store.tenantPlanUsage()?.canCreateProduct ?? true
    ),
    currentProductCount: computed(
      () => store.tenantPlanUsage()?.currentProductCount ?? 0
    ),
    maxProducts: computed(() => store.tenantPlanUsage()?.plan.maxProducts ?? 0),
    /** Variants allowed per product on the current plan. Defaults to 1 until
     *  the tenant plan usage loads (gratis floor). */
    maxVariants: computed(() => store.tenantPlanUsage()?.plan.maxVariants ?? 1),
    /** Addons (paid extras) allowed per product on the current plan. Defaults
     *  to 2 until the tenant plan usage loads (gratis floor). */
    maxAddons: computed(() => store.tenantPlanUsage()?.plan.maxAddons ?? 2),
    remainingProducts: computed(
      () => store.tenantPlanUsage()?.remainingProducts ?? 0
    ),
    currentPlan: computed(() => store.tenantPlanUsage()?.plan ?? null),
    canCreateCatalog: computed(
      () => store.tenantPlanUsage()?.canCreateCatalog ?? false
    ),
    remainingCatalogs: computed(
      () => store.tenantPlanUsage()?.remainingCatalogs ?? 0
    ),
    currentCatalogCount: computed(
      () => store.tenantPlanUsage()?.currentCatalogCount ?? 0
    ),
    maxCatalogs: computed(() => store.tenantPlanUsage()?.plan.maxCatalogs ?? 1),
    extraCatalogs: computed(() => store.tenantPlanUsage()?.extraCatalogs ?? 0),
    /** Límite efectivo de miembros (plan + adicionales comprados). */
    maxTeamMembers: computed(
      () => store.tenantPlanUsage()?.plan.maxTeamMembers ?? 0
    ),
    /** Miembros adicionales comprados (USD 4.99/mes c/u). */
    extraTeamMembers: computed(
      () => store.tenantPlanUsage()?.plan.extraTeamMembers ?? 0
    ),
    usagePercentage: computed(() => {
      const usage = store.tenantPlanUsage();
      if (!usage) return 0;
      // `maxProducts <= 0` is the unlimited sentinel — there's no meaningful
      // usage % to render, so we collapse to 0 and let the UI hide the bar.
      if (usage.plan.maxProducts <= 0) return 0;
      return Math.round(
        (usage.currentProductCount / usage.plan.maxProducts) * 100
      );
    }),
    isPlanExpired: computed(() => store.planExpired()),
    // El último cobro de Stripe falló (`past_due`/`unpaid`): Stripe reintenta
    // ~2 semanas antes de cancelar. Avisamos para que actualicen la tarjeta
    // antes de perder el plan. Solo aplica a suscripciones Stripe (los planes
    // manuales VE no tienen estos estados) y nunca en plan gratis.
    showPaymentFailedBanner: computed(() => {
      const status = store.tenantPlanUsage()?.stripeSubscriptionStatus;
      const isFree =
        store.isFreePlan() || (store.tenantPlanUsage()?.plan.isFree ?? false);
      return !isFree && (status === 'past_due' || status === 'unpaid');
    }),
    // Covers both the public-catalog flow (sets the `isFreePlan` state flag
    // via checkExpiredBySlug) and the admin flow (loads tenantPlanUsage.plan).
    isFreePlan: computed(
      () => store.isFreePlan() || (store.tenantPlanUsage()?.plan.isFree ?? false)
    ),
    planExpiresAtDate: computed(() =>
      store.planExpiresAt() ? new Date(store.planExpiresAt()!) : null
    ),
    planStartedAtDate: computed(() =>
      store.planStartedAt() ? new Date(store.planStartedAt()!) : null
    ),
    currentPlanPalette: computed(() => {
      const id = store.tenantPlanUsage()?.plan.id ?? '';
      return PLAN_PALETTE[id] ?? DEFAULT_PALETTE;
    }),
    daysUntilExpiration: computed(() => {
      const expiresAt = store.planExpiresAt();
      if (!expiresAt || store.isFreePlan()) return null;
      const diff = new Date(expiresAt).getTime() - Date.now();
      return Math.ceil(diff / (1000 * 60 * 60 * 24));
    }),
    /** Free trial manual en curso (dado desde el interno, sin tarjeta). */
    isManualTrial: computed(() => {
      const usage = store.tenantPlanUsage();
      const isFree = store.isFreePlan() || (usage?.plan.isFree ?? false);
      return !isFree && !!usage?.manualTrialEndsAt;
    }),
    /** La prueba manual terminó y el catálogo quedó en Gratis: mostramos el
     *  aviso "elegí un plan" durante 30 días (o hasta que compre). */
    manualTrialEnded: computed(() => {
      const usage = store.tenantPlanUsage();
      const isFree = store.isFreePlan() || (usage?.plan.isFree ?? false);
      const endedAt = usage?.manualTrialEndedAt;
      if (!isFree || !endedAt) return false;
      const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
      return Date.now() - new Date(endedAt).getTime() < thirtyDaysMs;
    }),
    showExpirationBanner: computed(() => {
      const expiresAt = store.planExpiresAt();
      if (!expiresAt || store.isFreePlan() || store.planExpired()) return false;
      // Free trial manual: avisamos durante toda la prueba cuántos días le
      // quedan (al vencer baja a Gratis, no hay renovación).
      if (store.tenantPlanUsage()?.manualTrialEndsAt) return true;
      // Durante el free trial la sub tiene tarjeta y se cobra sola al terminar
      // (status 'trialing', que NO es 'active' → autoRenews false). No hay que
      // mostrarle "tu plan vence / renová": no es una renovación manual.
      if (store.tenantPlanUsage()?.stripeSubscriptionStatus === 'trialing') return false;
      // Una suscripción Stripe activa se renueva sola: pedir "Renovar plan"
      // lleva a un checkout que crea una suscripción duplicada. El banner de
      // vencimiento es solo para renovación manual (pago móvil VE / WhatsApp).
      if (store.tenantPlanUsage()?.autoRenews) return false;
      const diff = new Date(expiresAt).getTime() - Date.now();
      const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
      return days >= 0 && days <= 6;
    }),
    // Grace window: the paid plan already lapsed (plan_expired) but hasn't been
    // downgraded to free yet. Instead of blocking, we keep the plan usable and
    // warn the owner that they have a few days to renew before dropping to Gratis.
    // Once the daily cron downgrades them, plan becomes free → this turns false.
    inGracePeriod: computed(() => {
      const isFree =
        store.isFreePlan() || (store.tenantPlanUsage()?.plan.isFree ?? false);
      // Las pruebas manuales no tienen gracia: el cron las baja a Gratis.
      if (store.tenantPlanUsage()?.manualTrialEndsAt) return false;
      return store.planExpired() && !isFree && store.planExpiresAt() !== null;
    }),
    graceDaysLeft: computed(() => {
      const expiresAt = store.planExpiresAt();
      if (!expiresAt) return 0;
      const dayMs = 1000 * 60 * 60 * 24;
      const graceEnd = new Date(expiresAt).getTime() + 3 * dayMs;
      return Math.max(0, Math.ceil((graceEnd - Date.now()) / dayMs));
    }),
  })),
  withMethods(
    (
      store,
      planService = inject(PlanService),
      checkoutService = inject(CheckoutService),
      tenantStore = inject(TenantStore)
    ) => ({
      async loadPlans() {
        patchState(store, { isLoading: true });
        const result = await planService.getAll();
        result
          .mapRight((plans) => patchState(store, { plans, isLoading: false }))
          .mapLeft(() => patchState(store, { isLoading: false }));
      },

      async loadTenantPlanUsage() {
        // Skip if already loaded — store is a singleton, data persists across navigation
        if (store.tenantPlanUsage() !== null) return;

        const tenantId = await tenantStore.getTenantIdAsync();
        const userId = tenantStore.userId();
        if (!tenantId || !userId) return;

        patchState(store, { isLoading: true });
        const result = await planService.getTenantPlanUsage(tenantId, userId);
        result
          .mapRight((tenantPlanUsage) =>
            patchState(store, {
              tenantPlanUsage,
              isLoading: false,
              planExpired: tenantPlanUsage.planExpired,
              planStartedAt: tenantPlanUsage.planStartedAt,
              planExpiresAt: tenantPlanUsage.planExpiresAt,
            })
          )
          .mapLeft(() => patchState(store, { isLoading: false }));
      },

      async refreshUsage() {
        const tenantId = await tenantStore.getTenantIdAsync();
        const userId = tenantStore.userId();
        if (!tenantId || !userId) return;

        const result = await planService.getTenantPlanUsage(tenantId, userId);
        result.mapRight((tenantPlanUsage) =>
          patchState(store, {
            tenantPlanUsage,
            planExpired: tenantPlanUsage.planExpired,
            planStartedAt: tenantPlanUsage.planStartedAt,
            planExpiresAt: tenantPlanUsage.planExpiresAt,
          })
        );
      },

      async checkExpiredBySlug(slug: string) {
        const result = await planService.getTenantExpiredBySlug(slug);
        result.mapRight((info) =>
          patchState(store, {
            planExpired: info.planExpired,
            isFreePlan: info.isFreePlan,
          })
        );
      },

      setPlanPublicStatus(planExpired: boolean, isFreePlan: boolean) {
        patchState(store, { planExpired, isFreePlan });
      },

      /** Add extra catalog slots to the active subscription. Returns error message or null. */
      async addCatalogSlots(
        additionalQuantity: number
      ): Promise<string | null> {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return 'No se pudo obtener información del negocio.';

        const result = await checkoutService.updateCatalogSlots({
          tenantId,
          additionalQuantity,
        });

        return result
          .mapRight(({ extraCatalogs }) => {
            const current = store.tenantPlanUsage();
            if (current) {
              patchState(store, {
                tenantPlanUsage: { ...current, extraCatalogs },
              });
            }
            return null as string | null;
          })
          .mapLeft((err) => err.message).value as string | null;
      },
    })
  )
);
