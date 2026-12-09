export interface PlanFeature {
  text: string;
  /** When true the feature renders with an `x` (unsupported/absent).
   *  Used for plan cards to show what a plan *doesn't* include. */
  negative?: boolean;
  /** Función que por ahora solo se gestiona desde la web. En la app nativa se
   *  muestra con la nota "(app web)" para que no se busque en el teléfono. */
  webOnly?: boolean;
}

export interface Plan {
  id: string;
  name: string;
  description: string;
  price: number;
  maxProducts: number;
  maxCatalogs: number;
  /** Límite EFECTIVO de miembros: el del plan + `extraTeamMembers`. */
  maxTeamMembers: number;
  /** Miembros que trae el plan, sin adicionales (solo en el plan de la tienda). */
  planTeamMembers?: number;
  /** Miembros adicionales comprados (USD 3.99/mes c/u, `tenant_limits`). */
  extraTeamMembers?: number;
  /** Max variants allowed per product on this plan (gratis 1, basico 3, avanzado 15). */
  maxVariants: number;
  /** Max addons (paid extras) allowed per product on this plan
   *  (gratis 2, basico 5, avanzado 15, enterprise 0 = unlimited). */
  maxAddons: number;
  /** Fotos por producto (`plans.max_photos`, o `tenant_limits` de la tienda;
   *  0 = ilimitado). Ausente = valor por defecto del plan (ver photoLimitOf). */
  maxPhotos?: number;
  /** La tienda tiene límites a medida (tenant_limits.is_custom). */
  hasCustomLimits?: boolean;
  isFree: boolean;
  position: number;
}

export interface PlanDisplay extends Plan {
  period: string;
  maxProductsLabel: string;
  teamMembersLabel: string;
  rateType: string;
  features: PlanFeature[];
  additionalCatalogPrice: string;
  buttonLabel: string;
  buttonSeverity: 'primary' | 'secondary';
  isPopular: boolean;
  isCurrent: boolean;
  color: string;
  /** Cantidad de suscriptores para el badge de prueba social ("+N suscriptores").
   *  Opcional: solo los planes que lo definen en la config lo muestran. */
  socialProof?: number;
}

export interface TenantPlanUsage {
  plan: Plan;
  currentProductCount: number;
  canCreateProduct: boolean;
  remainingProducts: number;
  currentCatalogCount: number;
  canCreateCatalog: boolean;
  remainingCatalogs: number;
  extraCatalogs: number;
  planExpired: boolean;
  planStartedAt: string | null;
  planExpiresAt: string | null;
  /** True when the tenant has (or had) a Stripe subscription — used to route
   *  the expired-plan dialog to a Stripe checkout instead of WhatsApp. */
  hasStripeSubscription: boolean;
  /** Estado crudo de la suscripción Stripe (`active`, `past_due`, `unpaid`,
   *  `canceled`…). `past_due`/`unpaid` = el último cobro falló → banner de
   *  "actualizá tu pago". Null para planes sin Stripe (pago manual VE). */
  stripeSubscriptionStatus: string | null;
  /** True cuando la suscripción Stripe está `active`: Stripe cobra la
   *  renovación solo, así que no corresponde pedir renovación manual (eso
   *  aplica únicamente a los planes sin Stripe, p. ej. pago móvil VE). */
  autoRenews: boolean;
  /** Precio mensual (USD) congelado para clientes anteriores a la reestructura
   *  de precios 2026-09: si está seteado, este tenant mantiene ESTE precio en su
   *  plan actual hasta que cancele/cambie (grandfathered). Null = paga el precio
   *  de lista vigente. Alimenta el badge "precio de cliente antiguo". */
  lockedPlanPrice: number | null;
  /** Cuándo consumió su trial de 7 días (lo estampa el stripe-webhook, o a mano
   *  para trials otorgados manualmente). Si está seteado, el checkout NO vuelve
   *  a ofrecer el trial — mismo criterio que create-checkout-session. */
  trialUsedAt: string | null;
  /** Free trial manual (dado desde el interno): fin de la prueba EN CURSO.
   *  Null si no está en prueba manual. Al vencer, el cron `expire-manual-trials`
   *  baja el catálogo a Gratis sin días de gracia. */
  manualTrialEndsAt: string | null;
  /** Cuándo terminó la última prueba manual (se limpia al volver a un plan
   *  pago). Alimenta el aviso "tu prueba gratis terminó, elegí un plan". */
  manualTrialEndedAt: string | null;
}

export interface TenantPlanExpiration {
  planStartedAt: string | null;
  planExpiresAt: string | null;
  planExpired: boolean;
  stripeSubscriptionId: string | null;
  stripeSubscriptionStatus: string | null;
  /** Precio mensual congelado (grandfathered) — ver TenantPlanUsage. */
  lockedPlanPrice: number | null;
  /** Ver TenantPlanUsage.trialUsedAt. */
  trialUsedAt: string | null;
  /** Ver TenantPlanUsage.manualTrialEndsAt / manualTrialEndedAt. */
  manualTrialEndsAt: string | null;
  manualTrialEndedAt: string | null;
}

export interface TenantPlanPublicInfo {
  planExpired: boolean;
  isFreePlan: boolean;
}
