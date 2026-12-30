import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonComponent, InputTextComponent } from '@ui';
import { toast } from 'ngx-sonner';
import {
  AdminPayout,
  AdminReferrer,
  PayoutStatus,
  ReferralPayoutsService,
} from './referral-payouts.service';

const METHOD_LABEL: Record<AdminPayout['method'], string> = {
  pago_movil: 'Pago Móvil',
  binance: 'Binance (USDT)',
  zelle: 'Zelle',
};

const DETAIL_LABEL: Record<string, string> = {
  bank: 'Banco',
  id_number: 'Cédula',
  phone: 'Teléfono',
  binance_id: 'Binance Pay ID',
  zelle_account: 'Zelle',
  holder_name: 'Titular',
};

@Component({
  selector: 'app-referral-payouts',
  standalone: true,
  imports: [FormsModule, DatePipe, DecimalPipe, ButtonComponent, InputTextComponent],
  host: { class: 'flex-1 min-h-0 flex flex-col' },
  template: `
    <div class="flex flex-col gap-6 h-full min-h-0 p-1 overflow-y-auto">
      <header class="flex flex-col gap-1 shrink-0">
        <h1 class="text-2xl font-bold text-grey-700">Referidos y retiros</h1>
        <p class="text-sm text-grey-400">
          Comisión: 15% de cada pago del referido mientras siga pagando, cada una retenida 30 días. Paga el retiro por
          el método que eligió y márcalo como pagado con la referencia. Se paga una vez por semana, los viernes; lo pedido
          hasta el lunes (hora de Caracas) entra en el viernes de esa semana. Cada solicitud avisa en Slack #referidos.
        </p>
      </header>

      <section class="bg-white border border-grey-100 rounded-xl p-5 flex flex-col gap-4">
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-bold text-grey-700">
            Retiros por pagar
            <span class="ml-1 px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-700">{{ pending().length }}</span>
            @if (dueNow().length) {
              <span class="ml-1 px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-700" data-testid="due-now">
                {{ dueNow().length }} para pagar hoy · \${{ dueNowTotal() | number: '1.2-2' }}
              </span>
            }
          </h2>
          <div class="flex gap-1 text-xs">
            @for (f of filters; track f.value) {
              <button
                type="button"
                class="px-2.5 py-1 rounded-md cursor-pointer"
                [class]="filter() === f.value ? 'bg-primary-50 text-primary-700 font-semibold' : 'text-grey-500 hover:bg-grey-25'"
                (click)="filter.set(f.value)"
              >{{ f.label }}</button>
            }
          </div>
        </div>

        @if (loading()) {
          <p class="text-sm text-grey-400">Cargando…</p>
        } @else if (visible().length === 0) {
          <p class="text-sm text-grey-400 py-4 text-center">No hay retiros en esta vista.</p>
        } @else {
          <div class="flex flex-col gap-3">
            @for (p of visible(); track p.id) {
              <div class="border border-grey-100 rounded-lg p-4 flex flex-col gap-3" [attr.data-testid]="'payout-' + p.id">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="flex flex-col">
                    <span class="font-semibold text-grey-700">{{ p.tenantName }} <span class="text-xs text-grey-400">/{{ p.tenantSlug }}</span></span>
                    <span class="text-xs text-grey-400">{{ p.ownerEmail ?? '—' }} · {{ p.ownerPhone ?? 'sin teléfono' }}</span>
                    <span class="text-xs text-grey-400">Pedido el {{ p.requestedAt | date: 'd MMM yyyy, HH:mm' }}</span>
                    @if (p.status === 'requested' && p.scheduledFor) {
                      <span class="text-xs font-semibold mt-0.5" [class]="p.scheduledFor <= today ? 'text-red-600' : 'text-grey-600'" data-testid="scheduled-for">
                        {{ p.scheduledFor < today ? 'Atrasado: tocaba el' : p.scheduledFor === today ? 'Toca pagar hoy,' : 'Se paga el' }}
                        {{ p.scheduledFor | date: 'EEEE d MMM' : 'UTC' }}
                      </span>
                    }
                  </div>
                  <div class="flex flex-col items-end">
                    <span class="text-2xl font-bold text-grey-700">\${{ p.amountUsd | number: '1.2-2' }}</span>
                    <span class="text-xs font-semibold text-grey-500">{{ methodLabel(p.method) }}</span>
                    <span class="mt-1 px-2 py-0.5 rounded-full text-[11px] font-semibold" [class]="statusClass(p.status)">{{ statusLabel(p.status) }}</span>
                  </div>
                </div>

                <dl class="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-sm bg-grey-25 rounded-md p-3">
                  @for (d of detailRows(p); track d.key) {
                    <div class="flex flex-col">
                      <dt class="text-[11px] uppercase text-grey-400">{{ d.label }}</dt>
                      <dd class="font-mono text-grey-700 break-all">{{ d.value }}</dd>
                    </div>
                  }
                </dl>

                @if (p.status === 'requested') {
                  <div class="flex flex-col sm:flex-row gap-2 sm:items-end">
                    <div class="flex-1 flex flex-col gap-1">
                      <label class="text-xs font-semibold text-grey-500">Referencia del pago</label>
                      <ui-input-text [ngModel]="refs()[p.id] ?? ''" (ngModelChange)="setRef(p.id, $event)" placeholder="N° de referencia / hash" />
                    </div>
                    <div class="flex-1 flex flex-col gap-1">
                      <label class="text-xs font-semibold text-grey-500">Nota (opcional; se le muestra si lo rechazas)</label>
                      <ui-input-text [ngModel]="notes()[p.id] ?? ''" (ngModelChange)="setNote(p.id, $event)" placeholder="" />
                    </div>
                    <ui-button label="Marcar pagado" severity="primary" [fluid]="false" [disabled]="!(refs()[p.id] ?? '').trim() || busy() === p.id" (click)="process(p, 'paid')" />
                    <ui-button label="Rechazar" severity="danger" variant="outlined" [fluid]="false" [disabled]="busy() === p.id" (click)="process(p, 'rejected')" />
                  </div>
                } @else {
                  <p class="text-xs text-grey-500">
                    {{ p.status === 'paid' ? 'Pagado' : 'Rechazado' }} el {{ p.processedAt | date: 'd MMM yyyy' }}
                    @if (p.reference) { · Ref. {{ p.reference }} }
                    @if (p.adminNotes) { · {{ p.adminNotes }} }
                  </p>
                }
              </div>
            }
          </div>
        }
      </section>

      <section class="bg-white border border-grey-100 rounded-xl p-5 flex flex-col gap-3">
        <h2 class="text-lg font-bold text-grey-700">Quién está trayendo clientes</h2>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs uppercase text-grey-400 border-b border-grey-100">
                <th class="py-2 pr-3">Catálogo</th>
                <th class="py-2 pr-3 text-right">Registrados</th>
                <th class="py-2 pr-3 text-right">Pagaron</th>
                <th class="py-2 pr-3 text-right">Ganado</th>
                <th class="py-2 pr-3 text-right">Retenido</th>
                <th class="py-2 pr-3 text-right">Disponible</th>
                <th class="py-2 text-right">Retirado</th>
              </tr>
            </thead>
            <tbody>
              @for (r of referrers(); track r.tenantId) {
                <tr class="border-b border-grey-25">
                  <td class="py-2 pr-3">{{ r.tenantName }} <span class="text-xs text-grey-400">/{{ r.tenantSlug }}</span></td>
                  <td class="py-2 pr-3 text-right">{{ r.total }}</td>
                  <td class="py-2 pr-3 text-right">{{ r.rewarded }}</td>
                  <td class="py-2 pr-3 text-right">\${{ r.earnedUsd | number: '1.2-2' }}</td>
                  <td class="py-2 pr-3 text-right">\${{ r.onHoldUsd | number: '1.2-2' }}</td>
                  <td class="py-2 pr-3 text-right font-semibold text-emerald-600">\${{ r.availableUsd | number: '1.2-2' }}</td>
                  <td class="py-2 text-right">\${{ r.withdrawnUsd | number: '1.2-2' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class ReferralPayouts implements OnInit {
  private readonly service = inject(ReferralPayoutsService);

  protected readonly loading = signal(true);
  protected readonly payouts = signal<AdminPayout[]>([]);
  protected readonly referrers = signal<AdminReferrer[]>([]);
  protected readonly filter = signal<PayoutStatus | 'all'>('requested');
  protected readonly refs = signal<Record<number, string>>({});
  protected readonly notes = signal<Record<number, string>>({});
  protected readonly busy = signal<number | null>(null);

  protected readonly filters: { value: PayoutStatus | 'all'; label: string }[] = [
    { value: 'requested', label: 'Por pagar' },
    { value: 'paid', label: 'Pagados' },
    { value: 'rejected', label: 'Rechazados' },
    { value: 'all', label: 'Todos' },
  ];

  protected readonly pending = computed(() => this.payouts().filter((p) => p.status === 'requested'));
  /** Hoy en Caracas (YYYY-MM-DD), para comparar con scheduledFor. */
  protected readonly today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(new Date());
  protected readonly dueNow = computed(() =>
    this.pending().filter((p) => !!p.scheduledFor && p.scheduledFor <= this.today)
  );
  protected readonly dueNowTotal = computed(() => this.dueNow().reduce((s, p) => s + p.amountUsd, 0));
  protected readonly visible = computed(() => {
    const f = this.filter();
    return f === 'all' ? this.payouts() : this.payouts().filter((p) => p.status === f);
  });

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  private async load(): Promise<void> {
    const [payouts, referrers] = await Promise.all([this.service.listPayouts(), this.service.listReferrers()]);
    payouts.mapRight((v) => this.payouts.set(v)).mapLeft((e) => toast.error(e.message));
    referrers.mapRight((v) => this.referrers.set(v)).mapLeft((e) => toast.error(e.message));
    this.loading.set(false);
  }

  protected setRef(id: number, v: string): void {
    this.refs.update((m) => ({ ...m, [id]: v ?? '' }));
  }

  protected setNote(id: number, v: string): void {
    this.notes.update((m) => ({ ...m, [id]: v ?? '' }));
  }

  protected async process(p: AdminPayout, action: 'paid' | 'rejected'): Promise<void> {
    this.busy.set(p.id);
    const res = await this.service.process(p.id, action, this.refs()[p.id] ?? null, this.notes()[p.id] ?? null);
    this.busy.set(null);
    res
      .mapRight(() => toast.success(action === 'paid' ? 'Retiro marcado como pagado' : 'Retiro rechazado; el saldo vuelve a estar disponible'))
      .mapLeft((e) => toast.error(e.message));
    if (res.isRight()) await this.load();
  }

  protected methodLabel(m: AdminPayout['method']): string {
    return METHOD_LABEL[m] ?? m;
  }

  protected detailRows(p: AdminPayout): { key: string; label: string; value: string }[] {
    return Object.entries(p.details ?? {}).map(([key, value]) => ({ key, label: DETAIL_LABEL[key] ?? key, value: String(value) }));
  }

  protected statusLabel(s: PayoutStatus): string {
    return { requested: 'Por pagar', paid: 'Pagado', rejected: 'Rechazado' }[s];
  }

  protected statusClass(s: PayoutStatus): string {
    return {
      requested: 'bg-amber-100 text-amber-700',
      paid: 'bg-emerald-100 text-emerald-700',
      rejected: 'bg-grey-100 text-grey-500',
    }[s];
  }
}
