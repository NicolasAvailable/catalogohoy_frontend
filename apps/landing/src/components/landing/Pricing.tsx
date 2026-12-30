import { Check, X, PlusCircle, CreditCard, Smartphone, Gift, Landmark } from "lucide-react";
import { useState } from "react";
import { motion } from "framer-motion";
import { isVenezuela, useVisitorCountry } from "@/hooks/use-visitor-country";
import BolivaresNotice from "@/components/landing/BolivaresNotice";
import PlanComparison from "@/components/landing/PlanComparison";

/* ═══════════════════════════════════════
   TYPES & CONFIG
   ═══════════════════════════════════════ */
type BillingPeriod = "monthly" | "quarterly" | "annual";

// quarterly: 10% de descuento (retirado 2026-09, vuelve 2026-12).
// annual: 50% de descuento (meses gratis por plan, ver ANNUAL_FREE_MONTHS).
const BILLING_CONFIG: Record<BillingPeriod, { months: number; discount: number }> = {
  monthly:   { months: 1,  discount: 0 },
  quarterly: { months: 3,  discount: 0.10 },
  annual:    { months: 12, discount: 0 },
};

// Switch 2026-10: precios con decimales y el Básico vuelve a ofrecerse.
const PLAN_BASE_PRICES: Record<string, number> = {
  basico: 11.99,
  pro: 19.99,
  avanzado: 34.99,
};

// Anual: 50% de descuento — se paga la mitad del año (6 de 12 meses).
const ANNUAL_FREE_MONTHS: Record<string, number> = { basico: 6, pro: 6, avanzado: 6 };
const annualFreeMonthsFor = (planId: string): number => ANNUAL_FREE_MONTHS[planId] ?? 6;

// Trimestral con precio propio en Stripe: Avanzado quedó en $80.97 (creado cuando
// costaba $29.99, se mantiene desde 2026-12-11). Igual al PRICE_MAP del checkout.
const QUARTERLY_PRICE_USD: Record<string, number> = { avanzado: 80.97 };

const CATALOG_ADDON_PRICE = 4.99;

// Mensual, trimestral (−10%) y anual (−50%). El ahorro se renderiza como badge flotante.
const billingOptions: { key: BillingPeriod; label: string; savingsLabel?: string }[] = [
  { key: "monthly",   label: "Mensual" },
  { key: "quarterly", label: "Trimestral", savingsLabel: "-10%" },
  { key: "annual",    label: "Anual", savingsLabel: "-50%" },
];

/* ═══════════════════════════════════════
   PLAN DATA
   ═══════════════════════════════════════ */
type Feature = { label: string; negative?: boolean };

type PlanData = {
  id: string;
  name: string;
  isFree: boolean;
  description: string;
  maxProducts: number;
  productsLabel?: string;
  maxTeamMembers: number;
  features: Feature[];
  buttonLabel: string;
  isPopular: boolean;
  color: string;
};

const plans: PlanData[] = [
  {
    id: "gratis",
    name: "Gratis",
    isFree: true,
    description: "Para empezar a probar tu catálogo.",
    maxProducts: 10,
    maxTeamMembers: 0,
    features: [
      { label: "1 catálogo" },
      { label: "Hasta 25 órdenes por mes" },
      { label: "40 créditos de IA por mes" },
      { label: "1 reporte por mes" },
      { label: "Sin analíticas del catálogo", negative: true },
    ],
    buttonLabel: "Empezar gratis",
    isPopular: false,
    color: "#64748b",
  },
  {
    id: "basico",
    name: "Básico",
    isFree: false,
    description: "Para tiendas que quieren crecer.",
    maxProducts: 100,
    maxTeamMembers: 1,
    features: [
      { label: "Órdenes ilimitadas" },
      { label: "Analíticas del catálogo" },
      { label: "Notificaciones WhatsApp de órdenes" },
      { label: "200 créditos de IA por mes" },
      { label: "Hasta 10 reportes por mes" },
      { label: "3 variantes y 5 adicionales por producto" },
      { label: "Diseño personalizable" },
      { label: "Soporte prioritario" },
    ],
    buttonLabel: "Comenzar ahora",
    isPopular: false,
    color: "#0ea5e9",
  },
  {
    id: "pro",
    name: "Pro",
    isFree: false,
    description: "Para tiendas que venden todos los días.",
    maxProducts: 500,
    maxTeamMembers: 2,
    features: [
      { label: "Órdenes ilimitadas" },
      { label: "Analíticas del catálogo" },
      { label: "Notificaciones WhatsApp de órdenes" },
      { label: "350 créditos de IA por mes" },
      { label: "Hasta 20 reportes por mes" },
      { label: "10 variantes y 10 adicionales por producto" },
      { label: "Diseño personalizable" },
      { label: "Soporte prioritario" },
    ],
    buttonLabel: "Comenzar ahora",
    isPopular: true,
    color: "#6366f1",
  },
  {
    id: "avanzado",
    name: "Avanzado",
    isFree: false,
    description: "Para negocios con muchos productos.",
    maxProducts: 0,
    productsLabel: "Productos ilimitados",
    maxTeamMembers: 3,
    features: [
      { label: "Hasta 2 catálogos (ampliable con extras)" },
      { label: "Todo lo del plan Pro" },
      { label: "Punto de Venta (caja registradora)" },
      { label: "CRM de chats: WhatsApp, Instagram y TikTok" },
      { label: "Catálogo de Meta (Instagram y Facebook)" },
      { label: "500 créditos de IA por mes" },
      { label: "Dominio propio" },
      { label: "Soporte dedicado" },
    ],
    buttonLabel: "Empieza tu prueba de 7 días",
    isPopular: false,
    color: "#7c3aed",
  },
];

/* ═══════════════════════════════════════
   PRICE HELPERS
   ═══════════════════════════════════════ */
function getBasePrice(plan: PlanData): number {
  if (plan.isFree) return 0;
  return PLAN_BASE_PRICES[plan.id] ?? 0;
}

/** Meses que se pagan en el período. En anual, los meses gratis dependen del
 *  plan (2 meses gratis en todos los planes). */
function paidMonthsFor(planId: string, period: BillingPeriod): number {
  if (period === "annual") return 12 - annualFreeMonthsFor(planId);
  const fixed = period === "quarterly" ? QUARTERLY_PRICE_USD[planId] : undefined;
  if (fixed && PLAN_BASE_PRICES[planId]) return fixed / PLAN_BASE_PRICES[planId];
  const { months, discount } = BILLING_CONFIG[period];
  return months * (1 - discount);
}

/** Total que se paga por el período completo (con descuento / mes gratis aplicado). */
function getPeriodTotal(plan: PlanData, period: BillingPeriod): number {
  if (plan.isFree) return 0;
  return Math.round(getBasePrice(plan) * paidMonthsFor(plan.id, period) * 100) / 100;
}

/** Precio mensual efectivo (total del período dividido entre los meses del período). */
function getMonthlyEffective(plan: PlanData, period: BillingPeriod): number {
  if (plan.isFree) return 0;
  const { months } = BILLING_CONFIG[period];
  return Math.round((getPeriodTotal(plan, period) / months) * 100) / 100;
}

function formatPrice(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(2);
}

function getPeriodLabel(period: BillingPeriod, isFree: boolean): string {
  if (isFree) return "por siempre";
  if (period === "monthly") return "/mes";
  if (period === "quarterly") return "/trimestre";
  return "/año";
}

function getTeamLabel(members: number): string {
  if (members === 0) return "Sin equipo de trabajo";
  if (members === 1) return "1 miembro de equipo";
  return `Hasta ${members} miembros de equipo`;
}

// El CTA de precios ("Comenzar ahora") lleva directo al registro en
// auth.catalogohoy.com (antes abría WhatsApp con un mensaje pre-armado).
function handleSelectPlan(): void {
  window.open("https://auth.catalogohoy.com/signup", "_blank");
}

/* ═══════════════════════════════════════
   ANIMATION VARIANTS
   ═══════════════════════════════════════ */
const containerVariants = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.15 } },
};

const cardVariants = {
  hidden: { opacity: 0, y: 40, scale: 0.95 },
  visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: "easeOut" as const } },
};

/* ═══════════════════════════════════════
   COMPONENT
   ═══════════════════════════════════════ */
const Pricing = ({ embedded = false }: { embedded?: boolean }) => {
  const [billingPeriod, setBillingPeriod] = useState<BillingPeriod>("monthly");
  // Mostramos "a tasa BCV" solo cuando el visitante (por geo-IP) está en
  // Venezuela. Si está en otro país — directo o vía VPN — no aplica.
  const { country } = useVisitorCountry();
  const showBcv = isVenezuela(country);

  return (
    <section
      id="pricing"
      aria-labelledby={embedded ? undefined : "pricing-heading"}
      aria-label={embedded ? "Planes y precios" : undefined}
      className={`relative overflow-hidden ${
        embedded ? "pt-4 pb-20 md:pb-24" : "py-24 md:py-32"
      }`}
      style={
        embedded
          ? undefined
          : {
              background:
                "linear-gradient(135deg, #4f46e5 0%, #6366f1 50%, #7c3aed 100%)",
            }
      }
    >
      {/* Orbes decorativos: solo en modo standalone (home), sobre el morado */}
      {!embedded && (
        <>
          <div className="absolute top-10 left-10 w-72 h-72 bg-white/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-10 right-10 w-96 h-96 bg-indigo-300/20 rounded-full blur-3xl pointer-events-none" />
        </>
      )}

      <div className="mx-auto px-4 sm:px-6 max-w-[84rem] relative z-10">

        {/* ═══ HEADER ═══ */}
        <motion.header
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.6 }}
          className="text-center mb-10"
        >
          {/* Header propio: solo en el home. En /precios el título lo pone la
              página (hero), así no se duplica. */}
          {!embedded && (
            <>
              <h2 id="pricing-heading" className="text-[2rem] font-extrabold text-white leading-tight">
                Planes y precios
              </h2>
              <p className="text-white/80 mt-2 text-[0.95rem] max-w-[480px] mx-auto">
                Compara las funciones y elige cómo quieres pagar.
              </p>
            </>
          )}

          {/* Billing period toggle */}
          <div className="flex items-center justify-center mt-6">
            <div className="inline-flex items-center gap-0.5 bg-[#f1f5f9] rounded-full p-[0.25rem]">
              {billingOptions.map((opt) => (
                <button
                  key={opt.key}
                  onClick={() => setBillingPeriod(opt.key)}
                  className={`relative inline-flex items-center justify-center px-2.5 sm:px-[1.1rem] py-1.5 sm:py-[0.45rem] rounded-full text-xs sm:text-sm font-medium border-none cursor-pointer transition-all duration-200 whitespace-nowrap ${
                    billingPeriod === opt.key
                      ? "bg-white text-[#1e293b] font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.08)]"
                      : "bg-transparent text-[#64748b]"
                  }`}
                >
                  {opt.label}
                  {/* Badge de ahorro sobrepuesto (flotante) sobre cada tab. El
                      del anual se ancla a la derecha para no pisar el "10% off". */}
                  {opt.savingsLabel && (
                    <span
                      className={`absolute -top-4 z-10 bg-[#dcfce7] text-[#16a34a] text-[0.6rem] sm:text-[0.65rem] font-bold px-1.5 sm:px-2 py-[0.1rem] rounded-full shadow-sm whitespace-nowrap pointer-events-none ${
                        opt.key === "annual" ? "right-0 translate-x-[30%]" : "left-1/2 -translate-x-1/2"
                      }`}
                    >
                      {opt.savingsLabel}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        </motion.header>

        {/* Venezuela: se paga en bolívares */}
        <BolivaresNotice variant="pricing" />

        {/* ═══ GRID ═══ */}
        <motion.div
          variants={containerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: "-80px" }}
          className="flex snap-x snap-mandatory overflow-x-auto pb-4 -mx-4 px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:grid sm:grid-cols-2 sm:overflow-visible sm:mx-auto sm:px-0 sm:pb-0 lg:grid-cols-4 gap-6 lg:gap-4 xl:gap-6 max-w-none sm:max-w-[56rem] lg:max-w-none mx-auto items-stretch"
        >
          {plans.map((plan) => (
            <motion.div
              key={plan.id}
              variants={cardVariants}
              className={`relative snap-center shrink-0 basis-[90%] sm:basis-auto sm:shrink bg-white rounded-[1.25rem] flex flex-col transition-all duration-200 hover:-translate-y-[3px] hover:shadow-[0_12px_30px_-8px_rgba(0,0,0,0.1)] ${
                plan.isPopular
                  ? "border-2 border-[#6366f1] shadow-[0_8px_30px_-6px_rgba(99,102,241,0.25)]"
                  : "border border-[#e2e8f0]"
              }`}
            >
              <div className="p-7 lg:p-5 xl:p-6 flex flex-col gap-4 flex-1">

                {/* ── Header ── */}
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className={`text-[1.2rem] font-bold ${plan.isPopular ? "text-[#6366f1]" : "text-[#1e293b]"}`}>
                      {plan.name}
                    </h3>
                    {plan.isPopular && (
                      <span className="inline-flex items-center px-3 py-[0.2rem] rounded-full text-[0.72rem] font-semibold whitespace-nowrap bg-[#eef2ff] text-[#6366f1] border border-[#c7d2fe]">
                        Más popular
                      </span>
                    )}
                  </div>
                  <p className="text-[#64748b] text-[0.85rem] leading-relaxed">{plan.description}</p>
                </div>

                {/* ── Price ── */}
                <div>
                  <div className="flex items-baseline flex-wrap gap-[0.25rem]">
                    {plan.isFree ? (
                      <>
                        <span className="text-[2.75rem] lg:text-[2.25rem] xl:text-[2.5rem] font-extrabold text-[#0f172a] leading-none">$0</span>
                        <span className="text-[0.9rem] text-[#94a3b8] ml-1">por siempre</span>
                      </>
                    ) : (
                      <>
                        <div className="flex items-baseline gap-[0.1rem]">
                          <span className="text-[1.5rem] lg:text-[1.25rem] font-bold text-[#0f172a]">$</span>
                          <span className="text-[2.75rem] lg:text-[2.25rem] xl:text-[2.5rem] font-extrabold text-[#0f172a] leading-none">
                            {formatPrice(getMonthlyEffective(plan, billingPeriod))}
                          </span>
                        </div>
                        <span className="text-[0.9rem] text-[#94a3b8] ml-1">/mes · USD</span>
                      </>
                    )}
                  </div>

                  {/* Total del período + gancho de ahorro (trimestral / anual) */}
                  {!plan.isFree && billingPeriod !== "monthly" && (
                    <div className="mt-1 flex flex-col gap-[0.15rem]">
                      <p className="text-[0.78rem] text-[#94a3b8]">
                        Facturado ${formatPrice(getPeriodTotal(plan, billingPeriod))}
                        {getPeriodLabel(billingPeriod, false)}
                      </p>
                      <p className="inline-flex items-center gap-1 text-[0.78rem] font-semibold text-[#16a34a]">
                        <Gift className="h-3.5 w-3.5 shrink-0" />
                        {billingPeriod === "quarterly"
                          ? `${Math.round((1 - paidMonthsFor(plan.id, "quarterly") / 3) * 100)}% de descuento`
                          : "50% de descuento"}
                      </p>
                    </div>
                  )}

                  {!plan.isFree && showBcv && (
                    <p className="text-sm font-bold text-green-700 mt-1">Págalo en bolívares a tasa BCV</p>
                  )}
                </div>

                {/* ── CTA Button ── */}
                <button
                  onClick={() => handleSelectPlan()}
                  className={`flex items-center justify-center gap-1.5 w-full py-[0.65rem] px-4 rounded-xl text-sm font-semibold cursor-pointer transition-all duration-200 ${
                    plan.isPopular
                      ? "bg-[#6366f1] text-white border-none hover:bg-[#4f46e5]"
                      : "bg-[#f8fafc] text-[#1e293b] border border-[#e2e8f0] hover:bg-[#f1f5f9] hover:border-[#cbd5e1]"
                  }`}
                >
                  {plan.buttonLabel}
                </button>

                {/* Nota bajo el CTA de prueba: sin compromiso. Solo el plan
                    Avanzado tiene trial — Básico y Pro se cobran de una. */}
                {plan.id === "avanzado" && (
                  <p className="flex items-center justify-center gap-1.5 -mt-1 text-[0.72rem] text-[#94a3b8]">
                    <Gift className="h-3.5 w-3.5 shrink-0 text-[#6366f1]" />
                    7 días gratis, sin compromiso
                  </p>
                )}

                {/* ── Divider ── */}
                <hr className="border-0 h-px bg-[#f1f5f9] m-0" />

                {/* ── Features ── */}
                <ul className="flex flex-col gap-[0.55rem] flex-1 list-none p-0 m-0">
                  <li className="flex items-center gap-[0.6rem] text-sm text-[#334155]">
                    <Check className="h-4 w-4 shrink-0 text-green-500" />
                    <span>{plan.productsLabel ?? `Hasta ${plan.maxProducts} productos`}</span>
                  </li>
                  <li className="flex items-center gap-[0.6rem] text-sm text-[#334155]">
                    {plan.maxTeamMembers > 0 ? (
                      <Check className="h-4 w-4 shrink-0 text-green-500" />
                    ) : (
                      <X className="h-4 w-4 shrink-0 text-gray-300" />
                    )}
                    <span>{getTeamLabel(plan.maxTeamMembers)}</span>
                  </li>
                  {plan.features.map((feature, j) => (
                    <li key={j} className="flex items-center gap-[0.6rem] text-sm text-[#334155]">
                      {feature.negative ? (
                        <X className="h-4 w-4 shrink-0 text-gray-300" />
                      ) : (
                        <Check className="h-4 w-4 shrink-0 text-green-500" />
                      )}
                      <span>{feature.label}</span>
                    </li>
                  ))}
                </ul>

                {/* ── Footer ── */}
                {!plan.isFree && (
                  <div className="flex flex-col gap-2">
                    {/* Métodos de pago: solo se muestran cuando el visitante está
                        en Venezuela (geo-IP). Fuera de VE no aplican. */}
                    {showBcv && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-[0.7rem] py-1 rounded-full text-xs font-medium border bg-[#eff6ff] text-[#1d4ed8] border-[#bfdbfe]">
                          <CreditCard className="h-3.5 w-3.5 shrink-0" />
                          Tarjeta internacional
                        </span>
                        <span className="inline-flex items-center gap-1 px-[0.7rem] py-1 rounded-full text-xs font-medium border bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]">
                          <Smartphone className="h-3.5 w-3.5 shrink-0" />
                          Pago móvil
                        </span>
                        <span className="inline-flex items-center gap-1 px-[0.7rem] py-1 rounded-full text-xs font-medium border bg-[#f0fdf4] text-[#15803d] border-[#bbf7d0]">
                          <Landmark className="h-3.5 w-3.5 shrink-0" />
                          Transferencia en Bs.
                        </span>
                      </div>
                    )}
                    <p className="flex items-center gap-[0.35rem] text-xs text-[#94a3b8]">
                      <PlusCircle className="h-3.5 w-3.5 shrink-0" />
                      Catálogo adicional ${CATALOG_ADDON_PRICE}/mes
                    </p>
                  </div>
                )}
              </div>
            </motion.div>
          ))}
        </motion.div>

        {/* ═══ COMPARISON TABLE ═══ */}
        <PlanComparison embedded={embedded} />
      </div>
    </section>
  );
};

export default Pricing;
