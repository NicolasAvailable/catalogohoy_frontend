import { DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, OnInit, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  findCountryByCode,
  TenantCurrencyStore,
} from '@catalogohoy/ecommerce-config';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent } from '@ui';
import {
  BillingPeriod,
  CATALOG_ADDON_PRICE,
  AVANZADO_PLAN_ID,
  ChangePlanPreview,
  CheckoutRequest,
  convertUsdToLocal,
  CURRENCY_SYMBOLS,
  PaymentCurrency,
  Plan,
  PLAN_BASE_PRICES,
  PLAN_CREDITS_MAX,
  PLAN_CREDITS_MIN,
  PLAN_CREDITS_STEP,
  planCreditsDiscount,
  planCreditsPriceUsd,
  PromotionCodeValidation,
  resolveCheckoutCurrency,
} from '../../domain';
import { CheckoutService, PlanStore } from '../../infrastructure';
import { isNativeApp, MetaPixelService, SupabaseClientProvider } from '@catalogohoy/core';
import { TenantStore } from '@catalogohoy/tenant';

type FeatureSection = {
  title: string;
  items: string[];
};

// quarterly: 10% off. annual: meses gratis por plan (ver ANNUAL_FREE_MONTHS).
const BILLING_CONFIG: Record<
  BillingPeriod,
  { label: string; months: number; discount: number }
> = {
  monthly:   { label: 'mes',       months: 1,  discount: 0    },
  quarterly: { label: 'trimestre', months: 3,  discount: 0.10 },
  annual:    { label: 'año',       months: 12, discount: 0    },
};

// Anual: 50% de descuento — se paga la mitad del año (6 de 12 meses) en todos los planes.
const ANNUAL_FREE_MONTHS: Record<string, number> = { basico: 6, pro: 6, avanzado: 6 };
const annualFreeMonthsFor = (planId: string): number => ANNUAL_FREE_MONTHS[planId] ?? 6;

// Trimestral con precio propio en Stripe: el de Avanzado se creó cuando costaba
// $29.99 y se decidió mantenerlo (2026-12-11) → $80.97 cada 3 meses, no 3×34.99−10%.
// Debe coincidir con el PRICE_MAP de create-checkout-session.
const QUARTERLY_PRICE_USD: Record<string, number> = { avanzado: 80.97 };

/** Meses efectivamente pagados. En anual, los meses gratis dependen del plan. */
function paidMonthsFor(period: BillingPeriod, planId: string): number {
  if (period === 'annual') return 12 - annualFreeMonthsFor(planId);
  const fixed = period === 'quarterly' ? QUARTERLY_PRICE_USD[planId] : undefined;
  const base = PLAN_BASE_PRICES[planId];
  if (fixed && base) return fixed / base;
  const { months, discount } = BILLING_CONFIG[period];
  return months * (1 - discount);
}

const CHECKOUT_FEATURES: Record<string, FeatureSection[]> = {
  basico: [
    {
      title: 'Tu catálogo',
      items: [
        '1 catálogo digital',
        'Hasta 100 productos',
        'Órdenes ilimitadas',
        'Diseño personalizable',
        'Código QR descargable',
        'Compartir por WhatsApp',
        'Todos los módulos disponibles',
      ],
    },
    {
      title: 'Equipo',
      items: ['1 miembro de equipo', 'Permisos por módulo'],
    },
    {
      title: 'Analíticas',
      items: ['Visitas al catálogo', 'Analíticas en tiempo real'],
    },
    {
      title: 'Soporte',
      items: ['Soporte prioritario', 'Actualizaciones incluidas'],
    },
  ],
  pro: [
    {
      title: 'Tu catálogo',
      items: [
        '1 catálogo digital',
        'Hasta 500 productos',
        'Órdenes ilimitadas',
        'Todo lo del Plan Básico',
        'Código QR descargable',
        'Compartir por WhatsApp',
        'Todos los módulos disponibles',
      ],
    },
    {
      title: 'Equipo',
      items: ['Hasta 2 miembros de equipo', 'Permisos por módulo'],
    },
    {
      title: 'Analíticas',
      items: [
        'Analíticas avanzadas',
        'Visitas al catálogo',
        'Hasta 20 reportes por mes',
      ],
    },
    {
      title: 'Soporte',
      items: ['Soporte prioritario', 'Actualizaciones incluidas'],
    },
  ],
  avanzado: [
    {
      title: 'Tu catálogo',
      items: [
        '2 catálogos digitales',
        '∞ productos (ilimitados)',
        'Órdenes ilimitadas',
        'Todo lo del Plan Pro',
        'Vinculación de dominio personalizado (el dominio se adquiere por separado)',
        'Código QR descargable',
        'Compartir por WhatsApp',
      ],
    },
    {
      title: 'Equipo',
      items: ['Hasta 3 miembros de equipo', 'Permisos por módulo'],
    },
    {
      title: 'Analíticas',
      items: [
        'Analíticas avanzadas',
        'Visitas al catálogo',
        'Hasta 30 reportes por mes',
      ],
    },
    {
      title: 'Soporte',
      items: ['Soporte dedicado 24/7', 'Actualizaciones incluidas'],
    },
  ],
};

const WHATSAPP_NUMBER = '584220240947';

@Component({
  selector: 'lib-plan-checkout',
  imports: [IconComponent, DecimalPipe, FormsModule, TranslocoPipe],
  templateUrl: './plan-checkout.html',
  styleUrl: './plan-checkout.css',
  host: { class: 'flex-1 flex flex-col min-h-0' },
})
export class PlanCheckout implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly planStore = inject(PlanStore);
  private readonly checkoutService = inject(CheckoutService);
  private readonly tenantStore = inject(TenantStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly metaPixel = inject(MetaPixelService);
  private readonly supabase = SupabaseClientProvider.getInstance();

  // Mensual, trimestral (−10%, vuelve 2026-12) y anual (−50%).
  public readonly billingOptions: { key: BillingPeriod; label: string; savingsLabel?: string }[] = [
    { key: 'monthly',   label: 'Mensual' },
    { key: 'quarterly', label: 'Trimestral', savingsLabel: '-10%' },
    { key: 'annual',    label: 'Anual', savingsLabel: '-50%' },
  ];

  public readonly planId               = signal<string>('');
  public readonly billingPeriod        = signal<BillingPeriod>('monthly');
  public readonly paymentMethod        = signal<'card' | 'mobile'>('card');
  public readonly isLoading            = signal(false);
  public readonly termsAccepted        = signal(false);
  public readonly catalogAddonQuantity = signal(0);
  /** Créditos de IA extra que se cobran en el mismo pago (0 = ninguno). */
  public readonly creditsQuantity      = signal(0);
  public readonly error                = signal<string | null>(null);

  /** Tasa BCV USD (directo de bcv_rates, independiente del módulo "Tasas del día") */
  public readonly bcvUsdRate = signal<number | null>(null);
  public readonly isFetchingRate = signal(false);

  /** Coupon UI state. The user types the code, hits "Aplicar", we validate
   *  against Stripe via `validate-promotion-code` edge function, then store
   *  the resolved promo so the totals recalc and the Pay button forwards it
   *  to `create-checkout-session`. */
  public readonly couponInput      = signal('');
  public readonly appliedCoupon    = signal<PromotionCodeValidation | null>(null);
  public readonly couponError      = signal<string | null>(null);
  public readonly isApplyingCoupon = signal(false);

  /** Datos del referido pendiente del tenant, si entró por programa de
   *  Afiliados. El descuento se aplica automáticamente al total — tanto en
   *  el flujo Stripe (vía create-checkout-session) como en el de Pago Móvil
   *  (cálculo local + leyenda en el mensaje de WhatsApp). */
  public readonly referralInfo = signal<{
    referrerSlug: string | null;
    referrerName: string | null;
    discountPct: number;
  } | null>(null);

  /** Crédito de referidos acumulado por este tenant (siendo referrer).
   *  Si > 0 se ofrece la opción de aplicarlo en este pago — flujo Pago Móvil
   *  por ahora; en Stripe se aplica vía dashboard interno al confirmar. */
  public readonly availableCreditUsd = signal<number>(0);
  public readonly useReferralCredit = signal<boolean>(false);

  // Currency Stripe will actually charge in. Drives the on-screen totals +
  // the `currency` sent to the checkout edge function. VE → USD always.
  public readonly chargeCurrency = computed<PaymentCurrency>(() => {
    const code = this.tenantCurrency.countryCode();
    const country = findCountryByCode(code);
    return resolveCheckoutCurrency(code, country?.defaultCurrency);
  });

  public readonly currencySymbol = computed(
    () => CURRENCY_SYMBOLS[this.chargeCurrency()] ?? '$'
  );

  public readonly currencyCode = computed(
    () => this.chargeCurrency().toUpperCase()
  );

  public readonly isZeroDecimalCurrency = computed(() => {
    const c = this.chargeCurrency();
    return c === 'clp' || c === 'pyg';
  });

  public readonly plan = computed<Plan | null>(
    () => this.planStore.plans().find((p) => p.id === this.planId()) ?? null
  );

  public readonly planSections = computed<FeatureSection[]>(
    () => CHECKOUT_FEATURES[this.planId()] ?? []
  );

  public readonly maxProductsLabel = computed(() => {
    const plan = this.plan();
    if (!plan) return '';
    if (plan.maxProducts <= 0) return '∞ productos';
    return `Hasta ${plan.maxProducts} productos`;
  });

  /** El prorrateo del upgrade ("solo pagás la diferencia") aplica SOLO si al
   *  plan actual le quedan MÁS de 20 días de vigencia. Cerca del vencimiento no
   *  hay saldo relevante que acreditar, así que se cobra el plan nuevo completo
   *  (con su descuento anual). */
  public readonly prorationEligible = computed(() => {
    const expiresAt = this.planStore.tenantPlanUsage()?.planExpiresAt;
    if (!expiresAt) return false;
    const daysLeft = (new Date(expiresAt).getTime() - Date.now()) / 86_400_000;
    return daysLeft > 20;
  });

  /** Posible upgrade con prorrateo: plan pago con suscripción de Stripe y
   *  destino igual o más caro (el mismo plan cuenta si pasa a un período más
   *  largo, ej. mensual → anual). Si de verdad aplica lo decide `change-plan`
   *  en modo preview, que además devuelve el monto EXACTO de Stripe (con
   *  cambio de período: período nuevo completo − lo no usado del actual). */
  private readonly upgradeCandidate = computed(() => {
    const current = this.planStore.currentPlan();
    if (!current || current.isFree) return false;
    if (!(this.planStore.tenantPlanUsage()?.hasStripeSubscription ?? false)) return false;
    const currentPrice = PLAN_BASE_PRICES[current.id] ?? 0;
    const targetPrice = PLAN_BASE_PRICES[this.planId()] ?? 0;
    return (
      currentPrice > 0 &&
      targetPrice >= currentPrice &&
      this.prorationEligible() &&
      this.paymentMethod() === 'card' &&
      this.catalogAddonQuantity() === 0
    );
  });

  public readonly upgradePreview        = signal<ChangePlanPreview | null>(null);
  public readonly isLoadingUpgrade      = signal(false);
  private upgradePreviewRequest = 0;

  public readonly isUpgrade = computed(
    () => this.upgradeCandidate() && this.upgradePreview() !== null
  );

  public readonly upgradeCurrencySymbol = computed(() => {
    const c = this.upgradePreview()?.currency ?? 'usd';
    return CURRENCY_SYMBOLS[c as PaymentCurrency] ?? '$';
  });

  public readonly upgradeCurrencyCode = computed(() =>
    (this.upgradePreview()?.currency ?? 'usd').toUpperCase()
  );

  public readonly upgradeIsZeroDecimal = computed(() => {
    const c = this.upgradePreview()?.currency;
    return c === 'clp' || c === 'pyg';
  });

  private readonly loadUpgradePreview = effect(() => {
    const candidate = this.upgradeCandidate();
    const planId = this.planId();
    const billingPeriod = this.billingPeriod();
    const requestId = ++this.upgradePreviewRequest;
    untracked(() => {
      this.upgradePreview.set(null);
      if (!candidate || !planId) {
        this.isLoadingUpgrade.set(false);
        return;
      }
      this.isLoadingUpgrade.set(true);
      void (async () => {
        const tenantId = await this.tenantStore.getTenantIdAsync();
        if (!tenantId || requestId !== this.upgradePreviewRequest) return;
        const result = await this.checkoutService.previewChangePlan({
          tenantId,
          planId,
          billingPeriod,
        });
        if (requestId !== this.upgradePreviewRequest) return;
        // Si no es un upgrade prorrateable (o falla), queda el checkout normal.
        result
          .mapRight((preview) => this.upgradePreview.set(preview))
          .mapLeft(() => this.upgradePreview.set(null));
        this.isLoadingUpgrade.set(false);
      })();
    });
  });

  public readonly currentPlanName = computed(
    () => this.planStore.currentPlan()?.name ?? ''
  );

  /** Renovación: el tenant ya tiene ESTE mismo plan con una suscripción de
   *  Stripe. El checkout cobra el plan completo y el webhook cancela la
   *  suscripción anterior (previous_subscription_id). Sirve para mostrar copy
   *  de "renovación" en vez de "compra". */
  public readonly isRenewal = computed(() => {
    const current = this.planStore.currentPlan();
    const hasStripe = this.planStore.tenantPlanUsage()?.hasStripeSubscription ?? false;
    return hasStripe && !!current && !current.isFree && current.id === this.planId();
  });

  /** Fin de la prueba gratis en curso (prueba de 7 días o free trial manual).
   *  Null si el catálogo no está en prueba. */
  public readonly trialEndsAt = computed(() => {
    if (!this.planStore.isManualTrial()) return null;
    const iso = this.planStore.tenantPlanUsage()?.manualTrialEndsAt;
    return iso ? new Date(iso) : null;
  });

  /** Paga el MISMO plan que está probando: el plan pagado arranca cuando
   *  termina la prueba (no pierde días). Con tarjeta, Stripe pide al menos 48 h
   *  de margen para diferir el cobro (create-checkout-session aplica la misma
   *  regla) y no aplica con catálogos o créditos extra; Pago Móvil lo extiende
   *  el panel interno desde el fin de la prueba (mismo plan = renovación). */
  public readonly paysAfterTrial = computed(() => {
    const ends = this.trialEndsAt();
    if (!ends || this.planStore.currentPlan()?.id !== this.planId()) return false;
    if (this.paymentMethod() === 'mobile') return true;
    return (
      ends.getTime() - Date.now() >= 48 * 60 * 60 * 1000 &&
      this.catalogAddonQuantity() === 0 &&
      this.creditsQuantity() === 0
    );
  });

  public readonly trialEndsLabel = computed(() =>
    this.trialEndsAt()?.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) ?? ''
  );

  /** Trial de 7 días: solo en la PRIMERA suscripción del tenant (aún en Gratis,
   *  sin suscripción de Stripe) y SOLO para el plan Avanzado — Básico y Pro se
   *  cobran de una (decisión 2026-10-16). El server (create-checkout-session)
   *  es la autoridad: aplica `trial_period_days` con las mismas reglas. Acá lo
   *  reflejamos para mostrar el gancho y cambiar el copy. */
  public readonly eligibleForTrial = computed(() => {
    const current = this.planStore.currentPlan();
    const usage = this.planStore.tenantPlanUsage();
    const hasPaid = !!current && !current.isFree;
    const hasStripe = usage?.hasStripeSubscription ?? false;
    // trialUsedAt también cubre trials otorgados A MANO (sin sub de Stripe):
    // se estampa tenants.trial_used_at y el checkout deja de ofrecerlo, igual
    // que hace el server.
    const trialUsed = !!usage?.trialUsedAt;
    return !hasPaid && !hasStripe && !trialUsed && this.planId() === AVANZADO_PLAN_ID;
  });

  /** Mostramos el flujo "Activar 7 días de prueba" solo cuando el server
   *  efectivamente dará el trial: tarjeta (no Pago Móvil) y sin catálogos
   *  extra (con addons el server no aplica trial). */
  public readonly showTrial = computed(() =>
    this.eligibleForTrial() &&
    this.paymentMethod() === 'card' &&
    this.catalogAddonQuantity() === 0 &&
    this.creditsQuantity() === 0
  );

  public readonly currentPlanPrice = computed(() => {
    const current = this.planStore.currentPlan();
    if (!current) return 0;
    return PLAN_BASE_PRICES[current.id] ?? 0;
  });

  private readonly monthlyBasePriceUsd = computed(
    () => PLAN_BASE_PRICES[this.planId()] ?? 0
  );

  public readonly baseCost = computed(() => {
    const { months } = BILLING_CONFIG[this.billingPeriod()];
    return convertUsdToLocal(this.monthlyBasePriceUsd() * months, this.chargeCurrency());
  });

  public readonly discountAmount = computed(() => {
    const period = this.billingPeriod();
    const { months } = BILLING_CONFIG[period];
    const savedMonths = months - paidMonthsFor(period, this.planId()); // trimestral: 0.3 · anual: 1 o 2 meses gratis
    return convertUsdToLocal(this.monthlyBasePriceUsd() * savedMonths, this.chargeCurrency());
  });

  public readonly catalogAddonDisplayCost = computed(() => {
    const { months } = BILLING_CONFIG[this.billingPeriod()];
    return convertUsdToLocal(CATALOG_ADDON_PRICE * months, this.chargeCurrency());
  });

  public readonly catalogAddonCost = computed(() =>
    convertUsdToLocal(
      CATALOG_ADDON_PRICE *
        BILLING_CONFIG[this.billingPeriod()].months *
        this.catalogAddonQuantity(),
      this.chargeCurrency()
    )
  );

  // ── Créditos de IA extra ─────────────────────────────────────────────
  public readonly creditsUsd = computed(() => planCreditsPriceUsd(this.creditsQuantity()));
  public readonly creditsCost = computed(() =>
    convertUsdToLocal(this.creditsUsd(), this.chargeCurrency())
  );
  public readonly creditsDiscountPct = computed(() =>
    Math.round(planCreditsDiscount(this.creditsQuantity()) * 100)
  );
  /** Créditos en la moneda de la suscripción (upgrade con prorrateo). */
  public readonly upgradeCreditsCost = computed(() => {
    const currency = (this.upgradePreview()?.currency ?? 'usd') as PaymentCurrency;
    return convertUsdToLocal(this.creditsUsd(), currency);
  });
  public readonly upgradeTotal = computed(() => {
    const up = this.upgradePreview();
    if (!up) return 0;
    return Math.round((up.amountDue + this.upgradeCreditsCost()) * 100) / 100;
  });

  public increaseCredits(): void {
    const next = this.creditsQuantity() === 0 ? PLAN_CREDITS_MIN : this.creditsQuantity() + PLAN_CREDITS_STEP;
    this.creditsQuantity.set(Math.min(PLAN_CREDITS_MAX, next));
  }

  public decreaseCredits(): void {
    const next = this.creditsQuantity() - PLAN_CREDITS_STEP;
    this.creditsQuantity.set(next < PLAN_CREDITS_MIN ? 0 : next);
  }

  /** Subtotal in USD before applying the coupon (plan + addon, with the
   *  billing-period discount baked in). Used as the base for both the visual
   *  coupon-discount line and the final totals. */
  private readonly preCouponTotalUsd = computed(() => {
    const period = this.billingPeriod();
    const { months } = BILLING_CONFIG[period];
    const baseUsd = this.monthlyBasePriceUsd() * paidMonthsFor(period, this.planId());
    const addonUsd =
      CATALOG_ADDON_PRICE * months * this.catalogAddonQuantity();
    return baseUsd + addonUsd + this.creditsUsd();
  });

  /** Descuento del programa de referidos (USD), aplicado sobre el subtotal
   *  pre-cupón. Solo aplica si el tenant tiene un referral pending. */
  private readonly referralDiscountUsd = computed(() => {
    const info = this.referralInfo();
    if (!info) return 0;
    // Los créditos no entran en la base del descuento (si el cupón de Stripe
    // también los cubre, el cliente paga un poco menos de lo mostrado, nunca más).
    return (this.preCouponTotalUsd() - this.creditsUsd()) * (info.discountPct / 100);
  });

  public readonly referralDiscountAmount = computed(() =>
    convertUsdToLocal(this.referralDiscountUsd(), this.chargeCurrency())
  );

  /** Discount the applied coupon contributes (USD). `amount_off` from Stripe
   *  comes in minor units (cents). */
  private readonly couponDiscountUsd = computed(() => {
    const coupon = this.appliedCoupon();
    if (!coupon) return 0;
    if (coupon.percentOff != null) {
      return (this.preCouponTotalUsd() - this.creditsUsd()) * (coupon.percentOff / 100);
    }
    if (coupon.amountOff != null) {
      // Stripe `amount_off` is in the coupon's currency in minor units. We
      // only have a USD pipeline here, so we treat amount-off coupons as USD.
      return coupon.amountOff / 100;
    }
    return 0;
  });

  public readonly couponDiscountAmount = computed(() =>
    convertUsdToLocal(this.couponDiscountUsd(), this.chargeCurrency())
  );

  /** Crédito a consumir en este pago (capado al saldo disponible + al monto
   *  restante luego de los descuentos por cupón y referido). */
  public readonly creditUsedUsd = computed(() => {
    if (!this.useReferralCredit()) return 0;
    const remainingAfterDiscounts = Math.max(
      0,
      this.preCouponTotalUsd() - this.couponDiscountUsd() - this.referralDiscountUsd()
    );
    return Math.min(this.availableCreditUsd(), remainingAfterDiscounts);
  });

  public readonly creditUsedAmount = computed(() =>
    convertUsdToLocal(this.creditUsedUsd(), this.chargeCurrency())
  );

  public readonly couponDiscountPercent = computed(
    () => this.appliedCoupon()?.percentOff ?? null
  );

  // Total the user will be charged, in the charge currency. Los créditos se
  // convierten aparte (igual que el server los cobra: su propio ítem en moneda
  // local) para que el total cuadre al centavo con Stripe.
  public readonly total = computed(() => {
    const final = Math.max(
      0,
      this.preCouponTotalUsd() - this.creditsUsd() - this.couponDiscountUsd() - this.referralDiscountUsd() - this.creditUsedUsd()
    );
    const local = convertUsdToLocal(final, this.chargeCurrency()) + this.creditsCost();
    return this.isZeroDecimalCurrency() ? local : Math.round(local * 100) / 100;
  });

  // Pure USD total — used for the Venezuela Bs. approximation line and the
  // WhatsApp message (Pago Móvil is a VE-only flow, priced in USD + BCV).
  public readonly totalUsd = computed(() => {
    const final = Math.max(
      0,
      this.preCouponTotalUsd() - this.couponDiscountUsd() - this.referralDiscountUsd() - this.creditUsedUsd()
    );
    return Math.round(final * 100) / 100;
  });

  public readonly totalVes = computed(() => {
    const rate = this.bcvUsdRate();
    if (!rate) return null;
    return Math.round(this.totalUsd() * rate);
  });

  public readonly isVenezuela = computed(() => this.tenantCurrency.isVenezuela());

  public readonly monthsLabel = computed(() => {
    const { months } = BILLING_CONFIG[this.billingPeriod()];
    if (months === 1)  return '1 mes';
    if (months === 3)  return '3 meses';
    return '12 meses';
  });

  public readonly periodLabel = computed(() => {
    const period = this.billingPeriod();
    if (period === 'monthly')   return 'mes';
    if (period === 'quarterly') return 'trimestre';
    return 'año';
  });

  public readonly discountPercent = computed(() => {
    const period = this.billingPeriod();
    const { months } = BILLING_CONFIG[period];
    return Math.round((1 - paidMonthsFor(period, this.planId()) / months) * 100);
  });

  /** El anual no es "% off" sino "N meses gratis" → el desglose usa otro label. */
  public readonly isAnnual = computed(() => this.billingPeriod() === 'annual');

  /** Gancho anual: 50% de descuento (equivale a 6 meses pagos de 12). */
  public readonly annualFreeLabel = computed(() => '50% de descuento');

  async ngOnInit(): Promise<void> {
    // Compliance IAP: en la app nativa no se permite el checkout de suscripción
    // (Apple/Google exigen su facturación). El plan se gestiona desde la web.
    if (isNativeApp()) {
      this.router.navigate(['/admin/plans']);
      return;
    }

    const planId = this.route.snapshot.paramMap.get('planId') ?? '';
    const rawPeriod = this.route.snapshot.queryParamMap.get('period');
    const period: BillingPeriod =
      rawPeriod === 'annual' || rawPeriod === 'quarterly' ? rawPeriod : 'monthly';

    // Solo los planes con precio tienen checkout self-service (cubre
    // 'gratis' y 'enterprise', que se contrata vía ventas).
    if (!PLAN_BASE_PRICES[planId]) {
      this.router.navigate(['/admin/plans']);
      return;
    }

    this.planId.set(planId);
    this.billingPeriod.set(period);

    this.planStore.loadPlans();
    this.planStore.loadTenantPlanUsage();
    this.loadBcvRate();
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (tenantId) {
      this.tenantCurrency.load(tenantId);
      this.loadReferralInfo(tenantId);
      this.loadAvailableCredit(tenantId);
    }
  }

  /** Carga el crédito de referidos acumulado por este tenant (siendo referrer
   *  de otros que pagaron). Si tiene > 0 mostramos la opción de aplicarlo. */
  private async loadAvailableCredit(tenantId: number): Promise<void> {
    const { data } = await this.supabase
      .from('tenants')
      .select('referral_credit_usd')
      .eq('id', tenantId)
      .maybeSingle();

    if (data?.referral_credit_usd != null) {
      this.availableCreditUsd.set(Number(data.referral_credit_usd));
    }
  }

  /** Si el tenant entró por programa de Afiliados y tiene un referral pending,
   *  cargar los datos para mostrar y aplicar el descuento. RLS permite al
   *  owner leer su propia fila en `referrals`. */
  private async loadReferralInfo(tenantId: number): Promise<void> {
    const { data } = await this.supabase
      .from('referrals')
      .select('referrer_tenant_id, status')
      .eq('referred_tenant_id', tenantId)
      .eq('status', 'pending')
      .maybeSingle();

    if (!data) return;

    const [referrerResp, configResp] = await Promise.all([
      this.supabase
        .from('tenants')
        .select('slug, name')
        .eq('id', data.referrer_tenant_id)
        .maybeSingle(),
      this.supabase
        .from('referral_config')
        .select('referred_discount_pct')
        .eq('id', 1)
        .maybeSingle(),
    ]);

    this.referralInfo.set({
      referrerSlug: referrerResp.data?.slug ?? null,
      referrerName: referrerResp.data?.name ?? null,
      discountPct: (configResp.data?.referred_discount_pct as number | undefined) ?? 20,
    });
  }

  private async loadBcvRate(): Promise<void> {
    this.isFetchingRate.set(true);
    const { data } = await this.supabase
      .from('bcv_rates')
      .select('usd')
      .order('fetched_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (data?.usd) {
      this.bcvUsdRate.set(data.usd);
    }
    this.isFetchingRate.set(false);
  }

  public toggleTerms(): void {
    this.termsAccepted.set(!this.termsAccepted());
  }

  public async applyCoupon(): Promise<void> {
    const code = this.couponInput().trim();
    if (!code || this.isApplyingCoupon()) return;

    this.isApplyingCoupon.set(true);
    this.couponError.set(null);

    // 1) Si todavía no tenemos referral aplicado, probar como código de
    //    referido. register_referral devuelve `registered` la primera vez
    //    o `already_registered` si ya estaba seteado en signup.
    if (!this.referralInfo()) {
      const tenantId = await this.tenantStore.getTenantIdAsync();
      if (tenantId) {
        const { data: refData, error: refError } = await this.supabase.rpc(
          'register_referral',
          { p_code: code, p_referred_tenant_id: tenantId }
        );

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const status = (refData as any)?.status as string | undefined;

        if (!refError && (status === 'registered' || status === 'already_registered')) {
          await this.loadReferralInfo(tenantId);
          this.couponInput.set('');
          this.isApplyingCoupon.set(false);
          return;
        }
        if (status === 'self_referral_email' || status === 'self_referral_tenant') {
          this.couponError.set('No podés usar tu propio código de referido.');
          this.isApplyingCoupon.set(false);
          return;
        }
        if (status === 'disposable_email') {
          this.couponError.set('Tu email no califica para el programa de referidos.');
          this.isApplyingCoupon.set(false);
          return;
        }
        // status === 'invalid_code' o 'no_code' → caemos al Stripe promo.
      }
    }

    // 2) Validar como Stripe promotion_code (cupón clásico).
    const result = await this.checkoutService.validatePromotionCode(code, this.planId());

    result
      .mapRight((promo) => {
        this.appliedCoupon.set(promo);
        this.couponInput.set(promo.code);
      })
      .mapLeft((err) => {
        this.appliedCoupon.set(null);
        this.couponError.set(err.message);
      });

    this.isApplyingCoupon.set(false);
  }

  public removeCoupon(): void {
    this.appliedCoupon.set(null);
    this.couponInput.set('');
    this.couponError.set(null);
  }

  public payMobile(): void {
    if (!this.termsAccepted()) return;

    const plan        = this.plan();
    const planName    = plan ? `Plan ${plan.name}` : 'Plan';
    const periodNames: Record<BillingPeriod, string> = {
      monthly:   'Mensual',
      quarterly: 'Trimestral',
      annual:    'Anual',
    };
    const periodStr = periodNames[this.billingPeriod()];
    const totalUsd  = this.totalUsd();
    const totalBs   = this.totalVes();
    const slug      = localStorage.getItem('slug') ?? '';
    const catalogs  = this.catalogAddonQuantity();

    const tenantSlug = this.tenantStore.tenantSlug() ?? slug;

    const referral = this.referralInfo();

    let msg = `Hola! Quiero adquirir el *${planName}* en CatalogoHoy\n\n`;
    msg += `- *Plan:* ${planName}\n`;
    msg += `- *Periodo:* ${periodStr}\n`;
    if (catalogs > 0) {
      msg += `- *Catálogos adicionales:* ${catalogs}\n`;
    }
    if (this.creditsQuantity() > 0) {
      msg += `- *Créditos de IA:* ${this.creditsQuantity()}\n`;
    }
    if (referral) {
      const refLabel = referral.referrerName ?? referral.referrerSlug ?? '-';
      msg += `- *🎁 Código referido aplicado:* ${refLabel} (-${referral.discountPct}% descuento)\n`;
    }
    const credit = this.creditUsedUsd();
    if (credit > 0) {
      msg += `- *💰 Crédito de referidos a consumir:* $${credit.toFixed(2)} USD\n`;
    }
    msg += `- *Total:* $${totalUsd} USD`;
    if (totalBs) {
      msg += ` (= Bs. ${totalBs.toLocaleString('es-VE')})`;
    }
    msg += `\n- *Negocio:* ${tenantSlug}`;

    const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
    const pixelData = {
      content_name: this.planId(),
      currency: 'USD', // el value es el total en USD (antes decía VES por error)
      value: Number(totalUsd),
    };
    // Navegador + Conversions API (con email/teléfono/nombre del dueño).
    void this.metaPixel.trackPlatformConversion('InitiateCheckout', pixelData);
    // Pago móvil por WhatsApp = compra del plan para el píxel de CatalogoHoy
    // (navegador + Conversions API, mismo eventID). Sin await: window.open
    // tiene que salir en el mismo tick del clic o el navegador lo bloquea.
    void this.metaPixel.trackPlatformConversion('Purchase', { ...pixelData, purchase_source: 'pago_movil_whatsapp' });
    window.open(url, '_blank');
  }

  /** Códigos que devuelve `change-plan` cuando el caso NO es un upgrade
   *  prorrateable (sin suscripción de Stripe, no es upgrade, sub inactiva…) →
   *  caemos al checkout normal en vez de mostrar un error. */
  private static readonly CHECKOUT_FALLBACK_CODES = new Set([
    'no_active_subscription',
    'not_an_upgrade',
    'subscription_not_active',
    'plan_item_not_found',
  ]);

  public async pay(): Promise<void> {
    if (!this.termsAccepted() || this.isLoading()) return;

    if (this.paymentMethod() === 'mobile') {
      this.payMobile();
      return;
    }

    this.isLoading.set(true);
    this.error.set(null);

    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) {
      this.error.set('No se pudo obtener información del negocio.');
      this.isLoading.set(false);
      return;
    }

    // Upgrade de un plan pago a otro más caro → cobrar SOLO la diferencia
    // prorrateada sobre la suscripción existente (con la tarjeta guardada, sin
    // redirect a Stripe). Antes esto creaba una suscripción nueva a precio
    // completo: la pantalla mostraba la diferencia pero el cobro era el plan
    // entero (bug de sobrecobro). Los adicionales de catálogo siguen por el
    // checkout normal, así que si hay addons no tomamos este atajo.
    if (this.isUpgrade() && this.catalogAddonQuantity() === 0) {
      const changed = await this.checkoutService.changePlan({
        tenantId,
        planId:        this.planId(),
        billingPeriod: this.billingPeriod(),
        credits:       this.creditsQuantity() || undefined,
      });

      let fallBackToCheckout = false;
      changed
        .mapRight(() => {
          void this.metaPixel.trackPlatformConversion('InitiateCheckout', {
            content_name: this.planId(),
            currency: this.currencyCode(),
            value: this.upgradeTotal(),
          });
          const slug = localStorage.getItem('slug') ?? '';
          this.router.navigate(['/admin/plans/success'], { queryParams: { slug } });
        })
        .mapLeft((err) => {
          if (PlanCheckout.CHECKOUT_FALLBACK_CODES.has(err.message)) {
            fallBackToCheckout = true;
            return;
          }
          this.error.set(err.message);
          this.isLoading.set(false);
        });

      if (!fallBackToCheckout) return;
    }

    await this.startCheckoutSession(tenantId);
  }

  /** Flujo de checkout hospedado de Stripe (primera compra, renovación,
   *  downgrade, o fallback del upgrade prorrateado). Redirige a la URL de pago. */
  private async startCheckoutSession(tenantId: number): Promise<void> {
    const origin = window.location.origin;
    const slug   = localStorage.getItem('slug') ?? '';
    const request: CheckoutRequest = {
      planId:               this.planId(),
      billingPeriod:        this.billingPeriod(),
      tenantId,
      successUrl:  `${origin}/admin/plans/success?slug=${slug}`,
      cancelUrl:   `${origin}/admin/plans/checkout/${this.planId()}?period=${this.billingPeriod()}&slug=${slug}`,
      catalogAddonQuantity: this.catalogAddonQuantity(),
      currency:             this.chargeCurrency(),
      promotionCode:        this.appliedCoupon()?.code,
      credits:              this.creditsQuantity() || undefined,
    };

    const result = await this.checkoutService.createCheckoutSession(request);

    result
      .mapRight(async ({ url }) => {
        // Esperamos un poco el envío server-side (máx 1.5 s) antes de salir a
        // Stripe: la navegación cortaría el POST.
        await this.metaPixel.trackPlatformConversion(
          'InitiateCheckout',
          {
            content_name: this.planId(),
            currency: this.currencyCode(),
            value: this.total(),
          },
          undefined,
          1500
        );
        window.location.href = url;
      })
      .mapLeft((err) => {
        this.error.set(err.message);
        this.isLoading.set(false);
      });
  }

  public cancel(): void {
    this.router.navigate(['/admin/plans']);
  }
}
