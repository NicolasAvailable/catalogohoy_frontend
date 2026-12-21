import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatepickerComponent, IconComponent } from '@ui';
import { cycleLabel, tierLabel } from '../shared/plan-cycle.model';
import { countryLabel } from '../shared/country.util';
import {
  AssignPlanDialog,
} from '../tenants/components/assign-plan-dialog/assign-plan-dialog';
import { AssignPlanPayload, Tenant } from '../tenants/tenants.model';
import { TenantsStore } from '../tenants/tenants.store';
import { ClientDetailDialog } from './components/client-detail-dialog/client-detail-dialog';
import { WinbackMessageDialog } from './components/winback-message-dialog/winback-message-dialog';
import { ImpersonateTenantService } from './impersonate-tenant.service';
import { OriginBadges } from '../shared/origin/origin-badges';
import { OriginStore } from '../shared/origin/origin.store';
import {
  computeStatus,
  PayingClient,
  PayingClientStatus,
} from './paying-clients.model';
import { PayingClientsStore } from './paying-clients.store';

type StatusFilter = 'all' | PayingClientStatus | 'trial';

@Component({
  selector: 'app-paying-clients',
  standalone: true,
  imports: [
    IconComponent,
    DatepickerComponent,
    FormsModule,
    RouterLink,
    DatePipe,
    ClientDetailDialog,
    AssignPlanDialog,
    WinbackMessageDialog,
    OriginBadges,
  ],
  host: { class: 'flex-1 min-h-0 flex flex-col' },
  template: `
    <!-- En pantallas chicas la página scrollea entera: si se fija la altura
      (h-full) las tarjetas de métricas se comen todo el alto y la tabla
      (flex-1) queda en 0px, mostrando solo el encabezado. -->
    <div class="flex flex-col gap-6 lg:h-full lg:min-h-0">
      <header class="flex flex-col gap-1 shrink-0">
        <h1 class="text-2xl font-bold text-grey-700">Catálogos activos</h1>
        <p class="text-sm text-grey-400">
          Catálogos con suscripción activa. Click en uno para ver el historial
          de planes que ha tenido.
        </p>
        <a routerLink="/registros-por-origen" class="text-sm font-semibold text-primary-500 underline self-start">Ver registros por origen</a>
      </header>

      <section class="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-6 gap-4 shrink-0">
        <article class="flex items-center gap-3 p-4 bg-white rounded-xl border border-grey-50">
          <div class="flex items-center justify-center w-10 h-10 rounded-lg bg-blue-50">
            <ui-icon name="store" size="18" styleClass="text-blue-600" />
          </div>
          <div class="flex flex-col">
            <span class="text-xs text-grey-400">Total con plan vigente</span>
            <strong class="text-xl font-bold text-grey-700">{{ store.counts().active + store.counts().expiring + store.counts().grace }}</strong>
            <span class="text-xs text-grey-400">Activos, por vencer y en gracia</span>
          </div>
        </article>
        <article
          class="flex items-center gap-3 p-4 bg-white rounded-xl border border-grey-50"
        >
          <div
            class="flex items-center justify-center w-10 h-10 rounded-lg bg-emerald-50"
          >
            <ui-icon
              name="check-circle"
              size="18"
              styleClass="text-emerald-500"
            />
          </div>
          <div class="flex flex-col">
            <span class="text-xs text-grey-400">Activos</span>
            <strong class="text-xl font-bold text-grey-700">
              {{ store.counts().active }}
            </strong>
          </div>
        </article>
        <article
          class="flex items-center gap-3 p-4 bg-white rounded-xl border border-grey-50"
        >
          <div
            class="flex items-center justify-center w-10 h-10 rounded-lg bg-amber-50"
          >
            <ui-icon name="clock" size="18" styleClass="text-amber-500" />
          </div>
          <div class="flex flex-col">
            <span class="text-xs text-grey-400">Por vencer (≤7 días)</span>
            <strong class="text-xl font-bold text-grey-700">
              {{ store.counts().expiring }}
            </strong>
          </div>
        </article>
        <button
          type="button"
          data-testid="free-trials-card"
          (click)="statusFilter.set('trial')"
          class="flex items-center gap-3 p-4 bg-white rounded-xl border text-left cursor-pointer transition-colors hover:bg-grey-25"
          [class.border-fuchsia-300]="statusFilter() === 'trial'"
          [class.border-grey-50]="statusFilter() !== 'trial'"
        >
          <div
            class="flex items-center justify-center w-10 h-10 rounded-lg bg-fuchsia-50"
          >
            <ui-icon name="gift" size="18" styleClass="text-fuchsia-500" />
          </div>
          <div class="flex flex-col">
            <span class="text-xs text-grey-400">Free trials</span>
            <strong class="text-xl font-bold text-grey-700">
              {{ store.counts().trial }}
            </strong>
            <span class="text-xs text-grey-400">No suman en el total</span>
          </div>
        </button>
        <article
          class="flex items-center gap-3 p-4 bg-white rounded-xl border border-grey-50"
        >
          <div
            class="flex items-center justify-center w-10 h-10 rounded-lg bg-violet-50"
          >
            <ui-icon
              name="hourglass"
              size="18"
              styleClass="text-violet-500"
            />
          </div>
          <div class="flex flex-col">
            <span class="text-xs text-grey-400">En gracia (reintentando cobro)</span>
            <strong class="text-xl font-bold text-grey-700">
              {{ store.counts().grace }}
            </strong>
          </div>
        </article>
        <article
          class="flex items-center gap-3 p-4 bg-white rounded-xl border border-grey-50"
        >
          <div
            class="flex items-center justify-center w-10 h-10 rounded-lg bg-red-50"
          >
            <ui-icon
              name="circle-alert"
              size="18"
              styleClass="text-red-500"
            />
          </div>
          <div class="flex flex-col">
            <span class="text-xs text-grey-400">Vencidos (histórico)</span>
            <strong class="text-xl font-bold text-grey-700">
              {{ store.counts().expired }}
            </strong>
          </div>
        </article>
      </section>

      <section
        class="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0"
      >
        <div
          class="flex items-center gap-2 px-3 py-2 bg-white border border-grey-50 rounded-md flex-1 max-w-md"
        >
          <ui-icon name="search" size="16" styleClass="text-grey-400" />
          <input
            type="text"
            placeholder="Buscar por catálogo, dueño o email..."
            class="flex-1 outline-none text-sm text-grey-700 placeholder:text-grey-300 bg-transparent"
            [ngModel]="searchTerm()"
            (ngModelChange)="searchTerm.set($event)"
          />
        </div>
        <div
          class="flex items-center gap-1 bg-white p-1 rounded-md border border-grey-50 overflow-x-auto"
        >
          @for (filter of statusFilters; track filter.value) {
            <button
              type="button"
              (click)="statusFilter.set(filter.value)"
              class="px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
              [class.bg-primary-500]="statusFilter() === filter.value"
              [class.text-white]="statusFilter() === filter.value"
              [class.text-grey-500]="statusFilter() !== filter.value"
              [class.hover:bg-grey-50]="statusFilter() !== filter.value"
            >
              {{ filter.label }}
            </button>
          }
        </div>
        @if (statusFilter() === 'expired') {
          <ui-datepicker
            mode="range"
            [showClear]="true"
            dateFormat="dd/mm/yy"
            size="small"
            placeholder="Venció entre..."
            styleClass="w-56"
            [(ngModel)]="expiredRange"
          />
        }
        <button
          type="button"
          (click)="store.load()"
          class="inline-flex items-center justify-center w-9 h-9 rounded-md bg-white border border-grey-50 hover:bg-grey-50 transition-colors cursor-pointer"
          aria-label="Recargar"
        >
          <ui-icon name="refresh-cw" size="14" styleClass="text-grey-500" />
        </button>
      </section>

      @if (tenantsStore.error(); as saveError) {
        <div
          class="flex items-center gap-2 px-4 py-3 rounded-md bg-red-50 border border-red-100 shrink-0"
        >
          <ui-icon name="circle-alert" size="16" styleClass="text-red-500" />
          <span class="text-sm text-red-600">No se guardó el plan: {{ saveError }}</span>
        </div>
      }

      @if (store.error()) {
        <div
          class="flex items-center gap-2 px-4 py-3 rounded-md bg-red-50 border border-red-100 shrink-0"
        >
          <ui-icon name="circle-alert" size="16" styleClass="text-red-500" />
          <span class="text-sm text-red-600">{{ store.error() }}</span>
        </div>
      }

      @if (impersonateError()) {
        <div
          class="flex items-center gap-2 px-4 py-3 rounded-md bg-red-50 border border-red-100 shrink-0"
        >
          <ui-icon name="circle-alert" size="16" styleClass="text-red-500" />
          <span class="text-sm text-red-600">{{ impersonateError() }}</span>
        </div>
      }

      <section
        class="shrink-0 lg:shrink lg:flex-1 lg:min-h-0 bg-white rounded-xl border border-grey-50 overflow-hidden flex flex-col"
      >
        <div class="overflow-x-auto lg:flex-1 lg:min-h-0 lg:overflow-auto">
          <table class="w-full text-sm border-separate border-spacing-0">
            <thead>
              <tr>
                <th
                  class="sticky top-0 z-10 text-left text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  Cliente
                </th>
                <th
                  class="sticky top-0 z-10 text-left text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  País
                </th>
                <th
                  class="sticky top-0 z-10 text-left text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  Origen
                </th>
                <th
                  class="sticky top-0 z-10 text-left text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  Plan
                </th>
                <th
                  class="sticky top-0 z-10 text-left text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  Vence
                </th>
                <th
                  class="sticky top-0 z-10 text-left text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  Estado
                </th>
                <th
                  class="sticky top-0 z-10 text-right text-xs uppercase tracking-wide font-semibold text-grey-500 px-4 py-3 bg-white border-b border-grey-100"
                >
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody>
              @if (store.isLoading()) {
                <tr>
                  <td colspan="7" class="px-4 py-12 text-center">
                    <div class="flex flex-col items-center gap-2">
                      <ui-icon
                        name="loader-circle"
                        size="24"
                        styleClass="text-grey-300 animate-spin"
                      />
                      <p class="text-sm text-grey-400">Cargando clientes...</p>
                    </div>
                  </td>
                </tr>
              } @else {
                @for (client of filteredClients(); track client.tenantId) {
                  <tr
                    class="hover:bg-grey-25 transition-colors cursor-pointer"
                    (click)="openDetail(client)"
                  >
                    <td class="px-4 py-3 border-b border-grey-50">
                      <div class="flex items-center gap-3">
                        @if (client.tenantLogo) {
                          <img
                            [src]="client.tenantLogo"
                            [alt]="client.tenantName ?? ''"
                            referrerpolicy="no-referrer"
                            class="w-10 h-10 rounded-lg object-cover shrink-0 border border-grey-50"
                          />
                        } @else {
                          <div
                            class="w-10 h-10 rounded-lg bg-primary-500 flex items-center justify-center shrink-0 text-white text-sm font-semibold uppercase"
                          >
                            {{ initial(client) }}
                          </div>
                        }
                        <div class="flex flex-col min-w-0">
                          <div class="flex items-center gap-1.5 min-w-0">
                            <strong class="font-semibold text-grey-700 truncate">
                              {{ client.tenantName ?? 'Sin nombre' }}
                            </strong>
                            @if (client.tenantSlug) {
                              <button
                                type="button"
                                (click)="copyCatalogUrl(client); $event.stopPropagation()"
                                class="inline-flex items-center justify-center w-6 h-6 rounded-md text-grey-400 hover:text-primary-500 hover:bg-primary-50 transition-colors cursor-pointer shrink-0"
                                [title]="
                                  copiedTenantId() === client.tenantId
                                    ? 'Copiado'
                                    : 'Copiar URL del catálogo'
                                "
                              >
                                <ui-icon
                                  [name]="
                                    copiedTenantId() === client.tenantId
                                      ? 'check'
                                      : 'copy'
                                  "
                                  size="14"
                                  [styleClass]="
                                    copiedTenantId() === client.tenantId
                                      ? 'text-emerald-500'
                                      : ''
                                  "
                                />
                              </button>
                            }
                          </div>
                          <span class="text-xs text-grey-400 truncate">
                            {{ client.ownerName ?? '—' }} ·
                            {{ client.ownerEmail ?? '—' }}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td
                      class="px-4 py-3 text-grey-600 border-b border-grey-50 whitespace-nowrap"
                    >
                      {{ countryLabel(client.countryCode) }}
                    </td>
                    <td class="px-4 py-3 border-b border-grey-50">
                      <app-origin-badges
                        [origin]="origins.origins().get(client.tenantId) ?? null"
                        [compact]="true"
                      />
                    </td>
                    <td class="px-4 py-3 border-b border-grey-50">
                      <div class="flex flex-col">
                        <span class="font-semibold text-grey-700">
                          {{ tierLabel(client.tier) }}
                        </span>
                        @if (client.cycle) {
                          <span class="text-xs text-grey-400">
                            {{ cycleLabel(client.cycle) }}
                          </span>
                        }
                      </div>
                    </td>
                    <td class="px-4 py-3 text-grey-500 border-b border-grey-50">
                      @if (client.expiresAt) {
                        <div class="flex flex-col">
                          <span class="text-grey-700">
                            {{ client.expiresAt | date: 'dd/MM/yyyy' }}
                          </span>
                          @if (client.daysUntilExpiry !== null) {
                            <span class="text-xs text-grey-400">
                              @if (client.daysUntilExpiry < 0) {
                                Hace {{ -client.daysUntilExpiry }}d
                              } @else {
                                En {{ client.daysUntilExpiry }}d
                              }
                            </span>
                          }
                        </div>
                      } @else {
                        —
                      }
                    </td>
                    <td class="px-4 py-3 border-b border-grey-50">
                      <!-- En el tab Vencidos todo el listado histórico es
                        vencido por definición; computeStatus no aplica a los
                        degradados (sus fechas vienen del último período). -->
                      @let status =
                        statusFilter() === 'trial'
                          ? 'trial'
                          : statusFilter() === 'expired'
                          ? 'expired'
                          : computeStatus(
                              client.daysUntilExpiry,
                              client.stripeSubscriptionStatus
                            );
                      <span
                        class="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold"
                        [class.bg-emerald-50]="status === 'active'"
                        [class.text-emerald-600]="status === 'active'"
                        [class.bg-amber-50]="status === 'expiring'"
                        [class.text-amber-600]="status === 'expiring'"
                        [class.bg-red-50]="status === 'expired'"
                        [class.text-red-600]="status === 'expired'"
                        [class.bg-violet-50]="status === 'grace'"
                        [class.text-violet-600]="status === 'grace'"
                        [class.bg-fuchsia-50]="status === 'trial'"
                        [class.text-fuchsia-600]="status === 'trial'"
                        [title]="
                          status === 'grace'
                            ? 'Renovación activada, Stripe está reintentando el cobro'
                            : status === 'trial'
                              ? trialTitle(client)
                              : ''
                        "
                      >
                        @if (status === 'grace') {
                          <ui-icon name="hourglass" size="12" />
                        }
                        @if (status === 'trial') {
                          <ui-icon name="gift" size="12" />
                        }
                        {{ status === 'trial' ? trialLabel(client) : statusLabel(status) }}
                      </span>
                    </td>
                    <td class="px-4 py-3 text-right border-b border-grey-50">
                      <div class="inline-flex items-center gap-2 whitespace-nowrap">
                        @if (statusFilter() === 'expired') {
                          <button
                            type="button"
                            (click)="openWinback(client); $event.stopPropagation()"
                            [title]="client.ownerPhone ? 'Escribirle por WhatsApp' : 'Sin WhatsApp registrado'"
                            class="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-green-50 text-green-700 hover:bg-green-100 transition-colors cursor-pointer text-xs font-semibold"
                          >
                            <ui-icon
                              name="message-circle"
                              size="12"
                              styleClass="text-green-600"
                            />
                            {{ contactedIds().has(client.tenantId) ? 'Escrito' : 'Escribir' }}
                          </button>
                        }
                        <button
                          type="button"
                          (click)="
                            enterAsAdmin(client); $event.stopPropagation()
                          "
                          [disabled]="impersonatingId() === client.tenantId"
                          class="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-emerald-50 text-emerald-600 hover:bg-emerald-100 transition-colors cursor-pointer text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          @if (impersonatingId() === client.tenantId) {
                            <ui-icon
                              name="loader-circle"
                              size="12"
                              styleClass="text-emerald-500 animate-spin"
                            />
                          } @else {
                            <ui-icon
                              name="log-in"
                              size="12"
                              styleClass="text-emerald-500"
                            />
                          }
                          Entrar como admin
                        </button>
                        <button
                          type="button"
                          (click)="openDetail(client); $event.stopPropagation()"
                          class="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-primary-50 text-primary-600 hover:bg-primary-100 transition-colors cursor-pointer text-xs font-semibold"
                        >
                          <ui-icon
                            name="eye"
                            size="12"
                            styleClass="text-primary-500"
                          />
                          Ver detalle
                        </button>
                      </div>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="7" class="px-4 py-12 text-center">
                      <div class="flex flex-col items-center gap-2">
                        <ui-icon
                          name="credit-card"
                          size="28"
                          styleClass="text-grey-300"
                        />
                        <p class="text-sm text-grey-400">
                          @if (statusFilter() === 'expired') {
                            No hay catálogos vencidos en este período.
                          } @else if (statusFilter() === 'trial') {
                            No hay catálogos en free trial ahora mismo.
                          } @else {
                            Todavía no hay catálogos con plan activo. Asigná
                            un plan desde la sección Catálogos.
                          }
                        </p>
                      </div>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <app-client-detail-dialog
      (adjustPlan)="onAdjustPlan($event)"
      (removePlan)="onRemovePlan($event)"
      (banChanged)="onBanChanged()"
    />
    <app-assign-plan-dialog
      (assign)="onAssign($event)"
      (remove)="onRemovePlan($event)"
    />
    <app-winback-message-dialog (sent)="markContacted($event)" />
  `,
})
export class PayingClients implements OnInit {
  protected readonly store = inject(PayingClientsStore);
  private readonly impersonateService = inject(ImpersonateTenantService);
  protected readonly tenantsStore = inject(TenantsStore);
  protected readonly origins = inject(OriginStore);

  /** Pide el origen (pago + registro) de los catálogos que se muestran. */
  private readonly loadOrigins = effect(() => {
    const ids = this.filteredClients().map((c) => c.tenantId);
    if (ids.length) void this.origins.ensure(ids);
  });

  protected readonly searchTerm = signal('');
  protected readonly statusFilter = signal<StatusFilter>('all');
  protected readonly impersonatingId = signal<number | null>(null);
  protected readonly impersonateError = signal<string | null>(null);
  protected readonly copiedTenantId = signal<number | null>(null);
  private copyResetTimeout: ReturnType<typeof setTimeout> | null = null;

  protected readonly statusFilters: { value: StatusFilter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    { value: 'active', label: 'Activos' },
    { value: 'expiring', label: 'Por vencer' },
    { value: 'grace', label: 'En gracia' },
    { value: 'trial', label: 'Free trials' },
    { value: 'expired', label: 'Vencidos' },
  ];

  private readonly detailDialog = viewChild.required(ClientDetailDialog);
  private readonly assignDialog = viewChild.required(AssignPlanDialog);
  private readonly winbackDialog = viewChild.required(WinbackMessageDialog);
  /** Catálogos a los que se abrió WhatsApp en esta sesión. */
  protected readonly contactedIds = signal<Set<number>>(new Set());

  /** Rango [desde, hasta] del datepicker del tab Vencidos; hasta puede venir
   *  null mientras el usuario todavía no eligió la segunda fecha. */
  protected readonly expiredRange = signal<(Date | null)[] | null>(null);

  protected readonly filteredClients = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const status = this.statusFilter();
    // El tab Vencidos muestra el histórico completo (RPC dedicado); el resto
    // de tabs sigue trabajando sobre los planes vigentes.
    // El tab Free trials sale de su propio RPC: esos catálogos no están en
    // `clients` porque no cuentan como plan pagado.
    const source =
      status === 'expired'
        ? this.store.expiredClients()
        : status === 'trial'
          ? this.store.trials()
          : this.store.clients();
    return source.filter((c) => {
      const matchesTerm =
        !term ||
        (c.tenantName ?? '').toLowerCase().includes(term) ||
        (c.tenantSlug ?? '').toLowerCase().includes(term) ||
        (c.ownerName ?? '').toLowerCase().includes(term) ||
        (c.ownerEmail ?? '').toLowerCase().includes(term);
      const matchesStatus =
        status === 'all' ||
        status === 'expired' ||
        status === 'trial' ||
        computeStatus(c.daysUntilExpiry, c.stripeSubscriptionStatus) === status;
      return matchesTerm && matchesStatus && this.matchesExpiredRange(c);
    });
  });

  private matchesExpiredRange(client: PayingClient): boolean {
    if (this.statusFilter() !== 'expired') return true;
    const range = this.expiredRange();
    const from = range?.[0] ?? null;
    if (!from) return true;
    if (!client.expiresAt) return false;
    const expiredAt = new Date(client.expiresAt).getTime();
    const start = new Date(from);
    start.setHours(0, 0, 0, 0);
    // Sin segunda fecha aún, el rango se trata como "solo ese día".
    const end = new Date(range?.[1] ?? from);
    end.setHours(23, 59, 59, 999);
    return expiredAt >= start.getTime() && expiredAt <= end.getTime();
  }

  ngOnInit(): void {
    this.store.load();
  }

  protected async openDetail(client: PayingClient): Promise<void> {
    await this.store.openDetail(client.tenantId);
    this.detailDialog().show();
  }

  protected openWinback(client: PayingClient): void {
    this.winbackDialog().open(client);
  }

  protected markContacted(tenantId: number): void {
    this.contactedIds.update((s) => new Set(s).add(tenantId));
  }

  protected async copyCatalogUrl(client: PayingClient): Promise<void> {
    if (!client.tenantSlug) return;
    const url = `https://${client.tenantSlug}.catalogohoy.com`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for environments without clipboard permission (rare in
      // the internal panel, but cheaper than a try/catch on every call).
      return;
    }
    this.copiedTenantId.set(client.tenantId);
    if (this.copyResetTimeout) clearTimeout(this.copyResetTimeout);
    this.copyResetTimeout = setTimeout(() => this.copiedTenantId.set(null), 1500);
  }

  protected onAdjustPlan(client: PayingClient): void {
    // The detail dialog already hid itself before emitting. AssignPlanDialog
    // expects a Tenant; we adapt from PayingClient (the only field it does
    // not have is country_code, which the dialog ignores).
    const tenant: Tenant = {
      id: client.tenantId,
      name: client.tenantName,
      slug: client.tenantSlug,
      countryCode: client.countryCode,
      logo: client.tenantLogo,
      ownerName: client.ownerName,
      ownerEmail: client.ownerEmail,
      createdAt: client.startedAt,
      plan: {
        tier: client.tier,
        cycle: client.cycle,
        startedAt: client.startedAt,
        expiresAt: client.expiresAt,
        expired:
          client.daysUntilExpiry !== null && client.daysUntilExpiry < 0,
      },
    };
    this.assignDialog().show(tenant);
  }

  protected async onAssign(payload: AssignPlanPayload): Promise<void> {
    await this.tenantsStore.savePlan(payload);
    await this.store.load();
  }

  protected async onRemovePlan(tenantId: number): Promise<void> {
    await this.tenantsStore.removePlan(tenantId);
    await this.store.load();
  }

  protected onBanChanged(): void {
    // El ban se guarda en auth.users.banned_until; refrescamos para que la UI
    // quede consistente (mismo criterio que paying-accounts).
    this.store.load();
  }

  protected async enterAsAdmin(client: PayingClient): Promise<void> {
    if (this.impersonatingId() !== null) return;
    this.impersonatingId.set(client.tenantId);
    this.impersonateError.set(null);

    // Open the new tab synchronously inside the click handler. Safari (and
    // strict Chrome) block window.open() that runs after an await because the
    // user-gesture chain is broken, which is what caused this button to fail
    // in Safari. We can't pass noopener here or the returned reference would
    // be null and we couldn't navigate it later; opener is severed manually
    // after navigation, and the target domain is ours so the exposure window
    // is negligible.
    const newWindow = window.open('about:blank', '_blank');

    const result = await this.impersonateService.getImpersonationLink(
      client.tenantId
    );
    this.impersonatingId.set(null);
    result.fold(
      (err) => {
        this.impersonateError.set(err.message);
        newWindow?.close();
      },
      (data) => {
        if (newWindow && !newWindow.closed) {
          newWindow.opener = null;
          newWindow.location.replace(data.actionLink);
        } else {
          this.impersonateError.set(
            'Tu navegador bloqueó la ventana. Permití los popups para este sitio e intentá de nuevo.'
          );
        }
      }
    );
  }

  protected computeStatus = computeStatus;

  protected initial(client: PayingClient): string {
    const source = client.tenantName ?? client.tenantSlug ?? '?';
    return source.trim().charAt(0).toUpperCase() || '?';
  }

  protected tierLabel = tierLabel;
  protected cycleLabel = cycleLabel;
  protected countryLabel = countryLabel;

  protected trialLabel(client: PayingClient): string {
    return client.trialSource === 'stripe' ? 'Free trial · Stripe' : 'Free trial';
  }

  protected trialTitle(client: PayingClient): string {
    return client.trialSource === 'stripe'
      ? 'Prueba con tarjeta: Stripe cobra solo al vencer'
      : 'Prueba manual: al vencer baja a Gratis';
  }

  protected statusLabel(status: PayingClientStatus): string {
    switch (status) {
      case 'active':
        return 'Activo';
      case 'expiring':
        return 'Por vencer';
      case 'grace':
        return 'En gracia';
      case 'expired':
        return 'Vencido';
    }
  }
}
