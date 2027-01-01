import { DatePipe, DecimalPipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogComponent, IconComponent } from '@ui';
import {
  CREDIT_PRICE_USD,
  cycleMonths,
  defaultAmountUsd,
  EXTRA_CATALOG_MONTHLY_USD,
  EXTRA_TEAM_MEMBER_MONTHLY_USD,
  extrasMonthlyUsd,
  PLAN_CYCLES,
  PLAN_TIERS,
  PlanCycle,
  PlanTier,
} from '../../../shared/plan-cycle.model';
import {
  AssignMode,
  AssignPlanPayload,
  PlanExtrasInput,
  Tenant,
  TenantPlanExtras,
} from '../../tenants.model';
import { ReferralContext, TenantsService } from '../../tenants.service';

/** Atajos de duración del free trial. */
const TRIAL_PRESETS = [7, 14, 30];

type ExtraKey = 'catalogs' | 'teamMembers' | 'reports';

const NO_EXTRAS: Record<ExtraKey, number> = {
  catalogs: 0,
  teamMembers: 0,
  reports: 0,
};

/** Topes que también valida `admin_save_tenant_plan`. */
const EXTRA_MAX: Record<ExtraKey, number> = {
  catalogs: 100,
  teamMembers: 100,
  reports: 1000,
};
const CREDITS_MAX = 50_000;

@Component({
  selector: 'app-assign-plan-dialog',
  standalone: true,
  imports: [DialogComponent, IconComponent, FormsModule, DecimalPipe, DatePipe],
  template: `
    <ui-dialog
      headerTitle="Ajustar plan"
      styleClass="!w-[32rem] !max-w-[95vw]"
    >
      @if (currentTenant(); as tenant) {
        <div class="flex flex-col gap-5">
          <div
            class="flex items-center gap-3 pb-3 border-b border-grey-50"
          >
            @if (tenant.logo) {
              <img
                [src]="tenant.logo"
                [alt]="tenant.name ?? ''"
                referrerpolicy="no-referrer"
                class="w-12 h-12 rounded-xl object-cover shrink-0 border border-grey-50"
              />
            } @else {
              <div
                class="w-12 h-12 rounded-xl bg-primary-500 flex items-center justify-center shrink-0 text-white text-base font-semibold uppercase"
              >
                {{ initial(tenant) }}
              </div>
            }
            <div class="flex flex-col min-w-0">
              <span class="text-xs text-grey-400 uppercase font-semibold tracking-wide">
                Catálogo
              </span>
              <strong class="text-base font-semibold text-grey-700 truncate">
                {{ tenant.name ?? 'Sin nombre' }}
              </strong>
              @if (tenant.slug) {
                <span class="text-xs text-grey-400 truncate">
                  {{ tenant.slug }}.catalogohoy.com
                </span>
              }
            </div>
          </div>

          @if (referral(); as ref) {
            @if (ref.isReferred) {
              <div class="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-violet-50 border border-violet-100">
                <ui-icon name="gift" size="16" styleClass="text-violet-500 mt-0.5" />
                <div class="flex flex-col text-xs leading-snug">
                  <span class="text-violet-700 font-semibold">
                    Este catálogo fue referido por
                    {{ ref.referrerName ?? ref.referrerSlug ?? '—' }}
                  </span>
                  <span class="text-violet-500">
                    @if (ref.referralStatus === 'pending') {
                      Al confirmar el primer pago, el referente recibirá $5 USD de crédito automáticamente.
                    } @else if (ref.referralStatus === 'rewarded') {
                      Reward ya acreditado.
                    } @else if (ref.referralStatus === 'expired') {
                      Referral expirado / flaggeado: no se acreditará reward.
                    } @else {
                      Status: {{ ref.referralStatus ?? '—' }}
                    }
                  </span>
                </div>
              </div>
            }
            @if (ref.creditAvailableUsd > 0) {
              <label class="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-100 cursor-pointer">
                <input
                  type="checkbox"
                  class="mt-1 accent-emerald-600"
                  [checked]="consumeCredit()"
                  (change)="consumeCredit.set(!consumeCredit())"
                />
                <div class="flex flex-col text-xs leading-snug">
                  <span class="text-emerald-700 font-semibold">
                    Consumir crédito de referidos: \${{ ref.creditAvailableUsd }} disponibles
                  </span>
                  <span class="text-emerald-600">
                    Se descontarán del monto a cobrar. El cliente paga la diferencia.
                  </span>
                </div>
              </label>
            }
          }

          @if (extras(); as ex) {
            @if (ex.sharesPlan) {
              <div
                data-testid="shares-plan"
                class="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-blue-50 border border-blue-100 text-xs leading-snug text-blue-700"
              >
                <ui-icon name="info" size="16" styleClass="text-blue-500 mt-0.5 shrink-0" />
                <span>
                  @if (ex.sharesPlanWith) {
                    Usa el plan de <strong>{{ ex.sharesPlanWith }}</strong>, del mismo dueño.
                  } @else {
                    Comparte el plan de otro catálogo del mismo dueño.
                  }
                  No suma otro plan al MRR.
                </span>
              </div>
            } @else if (ex.internalMrrUsd !== null) {
              <div
                class="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-100 text-xs leading-snug text-amber-700"
              >
                <ui-icon name="info" size="16" styleClass="text-amber-500 mt-0.5 shrink-0" />
                <span>
                  Tiene un precio real fijo de
                  <strong>\${{ ex.internalMrrUsd | number: '1.2-2' }}/mes</strong>. El MRR usa ese
                  valor, no el monto que registres acá. Se cambia en el detalle del catálogo.
                </span>
              </div>
            }
          }

          <div
            class="grid gap-1 p-1 rounded-lg bg-grey-25 border border-grey-50"
            [class.grid-cols-2]="!canEditExtrasOnly()"
            [class.grid-cols-3]="canEditExtrasOnly()"
          >
            <button
              type="button"
              data-testid="mode-paid"
              (click)="mode.set('paid')"
              class="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold transition-colors cursor-pointer"
              [class.bg-white]="mode() === 'paid'"
              [class.shadow-sm]="mode() === 'paid'"
              [class.text-grey-700]="mode() === 'paid'"
              [class.text-grey-400]="mode() !== 'paid'"
            >
              <ui-icon name="credit-card" size="14" />
              Plan pagado
            </button>
            @if (canEditExtrasOnly()) {
              <button
                type="button"
                data-testid="mode-extras"
                (click)="mode.set('extras')"
                class="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold transition-colors cursor-pointer"
                [class.bg-white]="mode() === 'extras'"
                [class.shadow-sm]="mode() === 'extras'"
                [class.text-grey-700]="mode() === 'extras'"
                [class.text-grey-400]="mode() !== 'extras'"
              >
                <ui-icon name="plus" size="14" />
                Adicionales
              </button>
            }
            <button
              type="button"
              data-testid="mode-trial"
              (click)="mode.set('trial')"
              class="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-sm font-semibold transition-colors cursor-pointer"
              [class.bg-white]="mode() === 'trial'"
              [class.shadow-sm]="mode() === 'trial'"
              [class.text-violet-600]="mode() === 'trial'"
              [class.text-grey-400]="mode() !== 'trial'"
            >
              <ui-icon name="gift" size="14" />
              Free trial
            </button>
          </div>

          @if (mode() !== 'extras') {
          <div class="flex flex-col gap-2">
            <span
              class="text-xs text-grey-400 uppercase font-semibold tracking-wide"
            >
              Tipo de plan
            </span>
            <div class="grid grid-cols-1 gap-2">
              @for (tier of tiers; track tier.tier) {
                <button
                  type="button"
                  (click)="selectedTier.set(tier.tier)"
                  class="flex items-center justify-between gap-3 px-4 py-3 rounded-lg border transition-colors text-left cursor-pointer"
                  [class.border-primary-500]="selectedTier() === tier.tier"
                  [class.bg-primary-50]="selectedTier() === tier.tier"
                  [class.border-grey-50]="selectedTier() !== tier.tier"
                  [class.hover:border-grey-100]="selectedTier() !== tier.tier"
                >
                  <div class="flex flex-col">
                    <strong class="text-sm font-semibold text-grey-700">
                      {{ tier.label }}
                    </strong>
                    <span class="text-xs text-grey-400">
                      {{ tier.description }}
                    </span>
                  </div>
                  @if (selectedTier() === tier.tier) {
                    <ui-icon
                      name="check-circle"
                      size="18"
                      styleClass="text-primary-500 shrink-0"
                    />
                  }
                </button>
              }
            </div>
          </div>

          }

          @if (mode() === 'trial') {
          <div class="flex flex-col gap-2">
            <span
              class="text-xs text-grey-400 uppercase font-semibold tracking-wide"
            >
              Días de prueba
            </span>
            <div class="flex items-center gap-2">
              <div
                class="flex items-center gap-2 px-3 py-2 rounded-lg border border-grey-50 focus-within:border-violet-500 transition-colors w-32"
              >
                <input
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  inputmode="numeric"
                  data-testid="trial-days"
                  class="flex-1 min-w-0 outline-none text-sm text-grey-700 bg-transparent"
                  [ngModel]="trialDays() || null"
                  (ngModelChange)="onTrialDaysChange($event)"
                />
                <span class="text-grey-400 text-sm">días</span>
              </div>
              @for (d of trialPresets; track d) {
                <button
                  type="button"
                  (click)="trialDays.set(d)"
                  class="px-2.5 py-1.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer"
                  [class.border-violet-500]="trialDays() === d"
                  [class.text-violet-600]="trialDays() === d"
                  [class.bg-violet-50]="trialDays() === d"
                  [class.border-grey-50]="trialDays() !== d"
                  [class.text-grey-500]="trialDays() !== d"
                >
                  {{ d }}
                </button>
              }
            </div>
            <div class="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-violet-50 border border-violet-100 text-xs leading-snug">
              <ui-icon name="hourglass" size="16" styleClass="text-violet-500 mt-0.5 shrink-0" />
              <span class="text-violet-700">
                @if (trialEndsAt(); as ends) {
                  La prueba termina el <strong>{{ ends | date: "EEEE d 'de' MMMM, h:mm a" }}</strong>
                }
                Al terminar, el catálogo pasa solo a <strong>Gratis</strong> (sin días de gracia)
                y el comerciante ve el aviso para elegir un plan. No cuenta en el MRR/ARR.
              </span>
            </div>
          </div>
          } @else if (mode() === 'paid') {
          <div class="flex flex-col gap-2">
            <span
              class="text-xs text-grey-400 uppercase font-semibold tracking-wide"
            >
              Frecuencia
            </span>
            <div class="grid grid-cols-3 gap-2">
              @for (cycle of cycles; track cycle.cycle) {
                <button
                  type="button"
                  (click)="selectedCycle.set(cycle.cycle)"
                  class="flex flex-col items-center gap-1 px-3 py-3 rounded-lg border transition-colors cursor-pointer"
                  [class.border-primary-500]="selectedCycle() === cycle.cycle"
                  [class.bg-primary-50]="selectedCycle() === cycle.cycle"
                  [class.border-grey-50]="selectedCycle() !== cycle.cycle"
                  [class.hover:border-grey-100]="selectedCycle() !== cycle.cycle"
                >
                  <strong class="text-sm font-semibold text-grey-700">
                    {{ cycle.label }}
                  </strong>
                  <span class="text-[10px] text-grey-400">
                    {{ cycle.description }}
                  </span>
                  @if (cycle.badge) {
                    <span
                      class="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-600 text-[9px] font-bold"
                    >
                      {{ cycle.badge }}
                    </span>
                  }
                </button>
              }
            </div>
          </div>

          }

          @if (mode() !== 'trial') {
            @if (extras(); as ex) {
              <div class="flex flex-col gap-2" data-testid="extras">
                <span class="text-xs text-grey-400 uppercase font-semibold tracking-wide">
                  Adicionales
                </span>
                <div class="flex flex-col rounded-lg border border-grey-50 divide-y divide-grey-50">
                  @for (row of extraRows(); track row.key) {
                    <div class="flex items-center justify-between gap-3 px-4 py-3">
                      <div class="flex flex-col min-w-0">
                        <strong class="text-sm font-semibold text-grey-700">{{ row.label }}</strong>
                        <span class="text-xs text-grey-400 leading-snug">{{ row.hint }}</span>
                      </div>
                      <div class="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          [attr.aria-label]="'Quitar uno: ' + row.label"
                          [disabled]="row.locked || qty()[row.key] <= 0"
                          (click)="setQty(row.key, qty()[row.key] - 1)"
                          class="w-8 h-8 rounded-md border border-grey-50 text-grey-500 font-semibold hover:bg-grey-25 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >−</button>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          inputmode="numeric"
                          [attr.aria-label]="row.label"
                          [attr.data-testid]="'extra-' + row.key"
                          [disabled]="row.locked"
                          class="w-14 h-8 text-center rounded-md border border-grey-50 outline-none focus:border-primary-500 text-sm text-grey-700 bg-transparent disabled:opacity-50"
                          [ngModel]="qty()[row.key]"
                          (ngModelChange)="setQty(row.key, $event)"
                        />
                        <button
                          type="button"
                          [attr.aria-label]="'Sumar uno: ' + row.label"
                          [disabled]="row.locked"
                          (click)="setQty(row.key, qty()[row.key] + 1)"
                          class="w-8 h-8 rounded-md border border-grey-50 text-grey-500 font-semibold hover:bg-grey-25 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >+</button>
                      </div>
                    </div>
                  }
                  <div class="flex items-center justify-between gap-3 px-4 py-3">
                    <div class="flex flex-col min-w-0">
                      <strong class="text-sm font-semibold text-grey-700">Créditos de IA a sumar ahora</strong>
                      <span class="text-xs text-grey-400 leading-snug" data-testid="credits-hint">
                        El dueño tiene {{ ex.creditsBalance | number }}.
                        @if (addCredits() > 0) {
                          Quedará en {{ ex.creditsBalance + addCredits() | number }}.
                          Cobro único sugerido:
                          \${{ addCredits() * creditPrice | number: '1.2-2' }}, aparte del plan.
                        } @else {
                          No vencen y se cobran una sola vez.
                        }
                      </span>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      inputmode="numeric"
                      aria-label="Créditos de IA a sumar ahora"
                      data-testid="extra-credits"
                      class="w-24 h-8 shrink-0 text-center rounded-md border border-grey-50 outline-none focus:border-primary-500 text-sm text-grey-700 bg-transparent"
                      [ngModel]="addCredits()"
                      (ngModelChange)="onCreditsChange($event)"
                    />
                  </div>
                </div>
              </div>
            } @else if (extrasError()) {
              <div class="px-3 py-2.5 rounded-lg bg-amber-50 border border-amber-100 text-xs leading-snug text-amber-700">
                No se pudieron cargar los adicionales ({{ extrasError() }}). Puedes registrar el
                plan; los adicionales quedan como están.
              </div>
            } @else {
              <span class="text-xs text-grey-400">Cargando adicionales…</span>
            }
          }

          @if (mode() === 'extras') {
            <div class="flex flex-col gap-2">
              <span class="text-xs text-grey-400 uppercase font-semibold tracking-wide">
                Cobro mensual por adicionales (USD)
              </span>
              <div
                class="flex items-center gap-2 px-3 py-2 rounded-lg border border-grey-50 focus-within:border-primary-500 transition-colors"
              >
                <span class="text-grey-400 text-sm font-semibold">$</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputmode="decimal"
                  data-testid="extras-monthly"
                  class="flex-1 outline-none text-sm text-grey-700 bg-transparent"
                  [ngModel]="extrasMonthly()"
                  (ngModelChange)="onExtrasMonthlyChange($event)"
                />
                <button
                  type="button"
                  (click)="extrasTouched.set(false)"
                  class="text-[10px] font-semibold text-primary-500 hover:text-primary-600 uppercase tracking-wide cursor-pointer"
                >
                  Sugerido
                </button>
              </div>
              <span class="text-[11px] text-grey-400 leading-tight">
                Se suma al MRR aparte del plan. Pon <strong>0</strong> si es cortesía. No renueva el
                plan ni cambia su vencimiento.
              </span>
            </div>
          }

          @if (mode() === 'paid') {
          <div class="flex flex-col gap-2">
            <span
              class="text-xs text-grey-400 uppercase font-semibold tracking-wide"
            >
              Monto cobrado (USD)
            </span>
            <div
              class="flex items-center gap-2 px-3 py-2 rounded-lg border border-grey-50 focus-within:border-primary-500 transition-colors"
            >
              <span class="text-grey-400 text-sm font-semibold">$</span>
              <input
                type="number"
                min="0"
                step="0.01"
                inputmode="decimal"
                class="flex-1 outline-none text-sm text-grey-700 bg-transparent"
                data-testid="paid-amount"
                [ngModel]="amountUsd()"
                (ngModelChange)="onAmountChange($event)"
              />
              <button
                type="button"
                (click)="resetAmount()"
                class="text-[10px] font-semibold text-primary-500 hover:text-primary-600 uppercase tracking-wide cursor-pointer"
              >
                Sugerido
              </button>
            </div>
            <span class="text-[11px] text-grey-400 leading-tight">
              @if (extrasInAmount() > 0) {
                El sugerido incluye \${{ extrasInAmount() | number: '1.2-2' }} de adicionales.
              }
              Se guarda como monto cobrado de la suscripción. Puede ser
              <strong>0</strong> si es una cuenta de prueba o cortesía.
            </span>
            @if (creditToConsume() > 0) {
              <div class="flex items-center justify-between px-3 py-2 rounded-md bg-emerald-50 text-emerald-700 text-xs font-semibold">
                <span>Crédito a consumir</span>
                <span>−\${{ creditToConsume() | number: '1.2-2' }}</span>
              </div>
              <div class="flex items-center justify-between px-3 py-2 rounded-md bg-grey-25 text-grey-700 text-sm font-bold">
                <span>Neto a cobrar al cliente</span>
                <span>\${{ netAmount() | number: '1.2-2' }}</span>
              </div>
            }
          </div>
          }

          <div
            class="flex items-center justify-end gap-2 pt-3 border-t border-grey-50"
          >
            @if (tenant.plan.tier !== 'gratis') {
              <button
                type="button"
                (click)="onRemove()"
                class="px-4 py-2 rounded-md text-sm font-semibold text-red-500 hover:bg-red-50 transition-colors cursor-pointer"
              >
                Quitar plan
              </button>
            }
            <button
              type="button"
              (click)="hide()"
              class="px-4 py-2 rounded-md text-sm font-semibold text-grey-500 hover:bg-grey-50 transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              data-testid="confirm-plan"
              (click)="onConfirm()"
              [disabled]="!canConfirm()"
              class="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary-500 text-white text-sm font-semibold hover:bg-primary-600 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ui-icon name="check" size="14" styleClass="text-white" />
              {{ confirmLabel() }}
            </button>
          </div>
        </div>
      }
    </ui-dialog>
  `,
})
export class AssignPlanDialog {
  public readonly assign = output<AssignPlanPayload>();
  public readonly remove = output<number>();

  private readonly tenantsService = inject(TenantsService);

  protected readonly tiers = PLAN_TIERS;
  protected readonly cycles = PLAN_CYCLES;

  protected readonly trialPresets = TRIAL_PRESETS;

  protected readonly currentTenant = signal<Tenant | null>(null);
  protected readonly mode = signal<AssignMode>('paid');
  protected readonly trialDays = signal<number>(7);
  /** Fecha estimada de fin (ahora + N días), solo para mostrar. */
  protected readonly trialEndsAt = computed(() => {
    const days = this.trialDays();
    if (!this.isValidTrialDays(days)) return null;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  });
  protected readonly selectedTier = signal<PlanTier>('basico');
  protected readonly selectedCycle = signal<PlanCycle>('monthly');
  protected readonly amountUsd = signal<number>(0);
  /** Tracks whether the user has manually edited the amount. */
  private readonly amountTouched = signal<boolean>(false);

  /** Contexto de referidos del tenant. Se carga cada vez que abre el dialog. */
  protected readonly referral = signal<ReferralContext | null>(null);
  /** Si el admin tildó "consumir crédito" — solo aplicable cuando este
   *  tenant es referrer con creditAvailableUsd > 0. */
  protected readonly consumeCredit = signal<boolean>(false);

  /** Adicionales actuales; null mientras cargan o si fallaron. */
  protected readonly extras = signal<TenantPlanExtras | null>(null);
  protected readonly extrasError = signal<string | null>(null);
  /** Cantidades finales que se van a guardar. */
  protected readonly qty = signal<Record<ExtraKey, number>>(NO_EXTRAS);
  protected readonly addCredits = signal<number>(0);
  protected readonly creditPrice = CREDIT_PRICE_USD;
  private readonly extrasMonthlyEdit = signal<number>(0);
  protected readonly extrasTouched = signal<boolean>(false);

  protected readonly canEditExtrasOnly = computed(
    () => !!this.extras() && this.currentTenant()?.plan.tier !== 'gratis'
  );

  protected readonly confirmLabel = computed(
    () =>
      ({ paid: 'Asignar', extras: 'Guardar adicionales', trial: 'Dar free trial' })[
        this.mode()
      ]
  );

  protected readonly extraRows = computed(() => {
    const ex = this.extras();
    const tenant = this.currentTenant();
    if (!ex || !tenant) return [];
    const q = this.qty();
    const tier =
      this.mode() === 'extras' ? tenant.plan.tier : this.selectedTier();
    const limits = ex.planLimits[tier];
    const otherExtras = ex.accountExtraCatalogs - ex.catalogs;
    const catalogTotal =
      limits?.catalogs == null
        ? null
        : limits.catalogs + otherExtras + q.catalogs;
    const memberTotal =
      limits?.teamMembers == null ? null : limits.teamMembers + q.teamMembers;
    const rows: { key: ExtraKey; label: string; hint: string; locked: boolean }[] = [
      {
        key: 'catalogs',
        label: 'Catálogos',
        locked: ex.stripeManaged,
        hint: ex.stripeManaged
          ? 'Paga con Stripe: los compra desde su panel.'
          : `$${EXTRA_CATALOG_MONTHLY_USD}/mes c/u. ` +
            (catalogTotal === null
              ? ''
              : `La cuenta usa ${ex.ownedCatalogs} de ${catalogTotal}.`),
      },
      {
        key: 'teamMembers',
        label: 'Miembros de equipo',
        locked: false,
        hint:
          `$${EXTRA_TEAM_MEMBER_MONTHLY_USD}/mes c/u. ` +
          (memberTotal === null ? '' : `Podrá tener ${memberTotal} en total.`),
      },
      {
        key: 'reports',
        label: 'Reportes por mes',
        locked: false,
        hint: 'Se suman a los del plan. Sin precio definido.',
      },
    ];
    return rows;
  });

  /** Parte del monto sugerido que corresponde a los adicionales. Con Stripe los
   *  catálogos extra ya se cobran en la suscripción. */
  protected readonly extrasInAmount = computed(() => {
    const q = this.qty();
    const catalogs = this.extras()?.stripeManaged ? 0 : q.catalogs;
    const monthly = extrasMonthlyUsd(catalogs, q.teamMembers);
    return this.round(monthly * cycleMonths(this.selectedCycle()));
  });

  private readonly suggestedAmount = computed(() =>
    this.round(
      defaultAmountUsd(this.selectedTier(), this.selectedCycle()) +
        this.extrasInAmount()
    )
  );

  /** Lo que ya se cobra aparte ± lo que cambia ahora: así no se vuelve a cobrar
   *  lo que ya venía incluido en el pago del plan. */
  protected readonly extrasMonthly = computed(() => {
    if (this.extrasTouched()) return this.extrasMonthlyEdit();
    const ex = this.extras();
    if (!ex) return 0;
    const q = this.qty();
    const delta =
      extrasMonthlyUsd(q.catalogs, q.teamMembers) -
      extrasMonthlyUsd(ex.catalogs, ex.teamMembers);
    return Math.max(0, this.round(ex.extrasMrrUsd + delta));
  });

  protected readonly creditToConsume = computed(() => {
    const ref = this.referral();
    if (!ref || !this.consumeCredit()) return 0;
    return Math.min(ref.creditAvailableUsd, Number(this.amountUsd()) || 0);
  });

  protected readonly netAmount = computed(
    () => Math.max(0, (Number(this.amountUsd()) || 0) - this.creditToConsume())
  );

  protected readonly canConfirm = computed(() =>
    this.mode() === 'trial'
      ? !!this.selectedTier() && this.isValidTrialDays(this.trialDays())
      : this.mode() === 'extras'
      ? !!this.extras()
      : (!!this.extras() || !!this.extrasError()) &&
        !!this.selectedTier() &&
        !!this.selectedCycle() &&
        this.amountUsd() !== null &&
        this.amountUsd() !== undefined &&
        Number(this.amountUsd()) >= 0
  );

  private readonly dialog = viewChild.required(DialogComponent);

  constructor() {
    // Auto-update suggested amount when tier/cycle/extras change and the user
    // hasn't manually edited the field.
    effect(() => {
      const suggested = this.suggestedAmount();
      if (!this.amountTouched()) this.amountUsd.set(suggested);
    });
  }

  public show(tenant: Tenant): void {
    this.currentTenant.set(tenant);
    const tier =
      tenant.plan.tier === 'gratis' ? 'basico' : tenant.plan.tier;
    const cycle = tenant.plan.cycle ?? 'monthly';
    this.amountTouched.set(false);
    this.selectedTier.set(tier);
    this.selectedCycle.set(cycle);
    this.extras.set(null);
    this.extrasError.set(null);
    this.qty.set(NO_EXTRAS);
    this.addCredits.set(0);
    this.extrasTouched.set(false);
    this.referral.set(null);
    this.consumeCredit.set(false);
    this.mode.set('paid');
    this.trialDays.set(7);
    this.dialog().show();
    // Fire-and-forget: si tiene contexto de referidos lo mostramos.
    this.tenantsService.getReferralContext(tenant.id).then((res) => {
      res.mapRight((ctx) => this.referral.set(ctx));
    });
    void this.loadExtras(tenant);
  }

  private async loadExtras(tenant: Tenant): Promise<void> {
    const res = await this.tenantsService.getPlanExtras(tenant.id);
    // Se abrió otro catálogo mientras cargaba.
    if (this.currentTenant() !== tenant) return;
    res.fold(
      (err) => this.extrasError.set(err.message),
      (ex) => {
        this.extras.set(ex);
        this.qty.set({
          catalogs: ex.catalogs,
          teamMembers: ex.teamMembers,
          reports: ex.reports,
        });
      }
    );
  }

  public hide(): void {
    this.dialog().hide();
  }

  protected resetAmount(): void {
    this.amountUsd.set(this.suggestedAmount());
    this.amountTouched.set(false);
  }

  protected onAmountChange(value: number | string | null): void {
    const parsed = value === null || value === undefined || value === '' ? 0 : Number(value);
    this.amountUsd.set(Number.isFinite(parsed) ? parsed : 0);
    this.amountTouched.set(true);
  }

  protected setQty(key: ExtraKey, value: number | string | null): void {
    const next = this.clampInt(value, EXTRA_MAX[key]);
    this.qty.update((q) => ({ ...q, [key]: next }));
  }

  protected onCreditsChange(value: number | string | null): void {
    this.addCredits.set(this.clampInt(value, CREDITS_MAX));
  }

  protected onExtrasMonthlyChange(value: number | string | null): void {
    const parsed = Number(value ?? 0);
    this.extrasMonthlyEdit.set(Number.isFinite(parsed) ? Math.max(0, parsed) : 0);
    this.extrasTouched.set(true);
  }

  private clampInt(value: number | string | null, max: number): number {
    const parsed = Math.trunc(Number(value ?? 0));
    return Number.isFinite(parsed) ? Math.min(max, Math.max(0, parsed)) : 0;
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }

  protected onTrialDaysChange(value: number | string | null): void {
    const parsed = value === null || value === undefined || value === '' ? 0 : Number(value);
    this.trialDays.set(Number.isFinite(parsed) ? Math.trunc(parsed) : 0);
  }

  private isValidTrialDays(days: number): boolean {
    return Number.isInteger(days) && days >= 1 && days <= 365;
  }

  protected onConfirm(): void {
    const tenant = this.currentTenant();
    if (!tenant) return;
    const mode = this.mode();
    const isPaid = mode === 'paid';
    const consume = isPaid ? this.creditToConsume() : 0;
    const extras: PlanExtrasInput | null = this.extras()
      ? {
          ...this.qty(),
          addCredits: this.addCredits(),
          monthlyUsd: this.extrasMonthly(),
        }
      : null;
    this.assign.emit({
      mode,
      tenantId: tenant.id,
      tier: this.selectedTier(),
      cycle: isPaid ? this.selectedCycle() : 'monthly',
      amountUsd: isPaid ? Number(this.amountUsd()) || 0 : 0,
      consumeCreditUsd: consume > 0 ? consume : null,
      trialDays: mode === 'trial' ? this.trialDays() : null,
      extras: mode === 'trial' ? null : extras,
    });
    this.hide();
  }

  protected onRemove(): void {
    const tenant = this.currentTenant();
    if (!tenant) return;
    this.remove.emit(tenant.id);
    this.hide();
  }

  protected initial(tenant: Tenant): string {
    const source = tenant.name ?? tenant.slug ?? '?';
    return source.trim().charAt(0).toUpperCase() || '?';
  }
}
