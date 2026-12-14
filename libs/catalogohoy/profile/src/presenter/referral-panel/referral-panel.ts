import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TenantStore } from '@catalogohoy/tenant';
import { TranslocoPipe } from '@jsverse/transloco';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import {
  ButtonComponent,
  CardComponent,
  DialogComponent,
  IconComponent,
  InputNumberComponent,
  InputTextComponent,
} from '@ui';
import {
  PayoutMethod,
  PayoutStatus,
  ReferralItem,
  ReferralOverview,
  ReferralService,
} from '../../infrastructure/referral.service';

interface MethodOption {
  value: Exclude<PayoutMethod, 'credit'>;
  label: string;
  hint: string;
  icon: string;
}

/** Campos que pide cada método (deben coincidir con request_referral_payout). */
const METHOD_FIELDS: Record<Exclude<PayoutMethod, 'credit'>, { key: string; label: string; placeholder: string }[]> = {
  pago_movil: [
    { key: 'bank', label: 'Banco', placeholder: 'Ej: Banesco (0134)' },
    { key: 'id_number', label: 'Cédula', placeholder: 'V-12345678' },
    { key: 'phone', label: 'Teléfono', placeholder: '0414-1234567' },
  ],
  binance: [{ key: 'binance_id', label: 'Binance Pay ID o correo', placeholder: 'Ej: 123456789' }],
  zelle: [
    { key: 'zelle_account', label: 'Correo o teléfono de Zelle', placeholder: 'tu@correo.com' },
    { key: 'holder_name', label: 'Nombre del titular', placeholder: 'Como aparece en el banco' },
  ],
};

// Programa de referidos del tenant: link, saldo en efectivo y retiros.
// Por privacidad NO mostramos email ni slug del referido: solo fecha, estado
// y comisión.
@Component({
  selector: 'lib-referral-panel',
  standalone: true,
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    CardComponent,
    IconComponent,
    ButtonComponent,
    DialogComponent,
    InputTextComponent,
    InputNumberComponent,
    TranslocoPipe,
  ],
  templateUrl: './referral-panel.html',
})
export class ReferralPanel implements OnInit {
  private readonly tenantStore = inject(TenantStore);
  private readonly service = inject(ReferralService);
  private readonly toast = inject(ToastService);

  private readonly payoutDialog = viewChild<DialogComponent>('payoutDialog');

  private tenantId: number | null = null;

  public readonly isLoading = signal(true);
  public readonly data = signal<ReferralOverview | null>(null);
  public readonly justCopied = signal(false);

  // Formulario de retiro
  public readonly methods: MethodOption[] = [
    { value: 'pago_movil', label: 'Pago Móvil', hint: 'En bolívares a tasa BCV del día', icon: 'smartphone' },
    { value: 'binance', label: 'Binance (USDT)', hint: 'A tu Binance Pay ID', icon: 'wallet' },
    { value: 'zelle', label: 'Zelle', hint: 'En dólares', icon: 'banknote' },
  ];
  public readonly method = signal<Exclude<PayoutMethod, 'credit'>>('pago_movil');
  public readonly amount = signal<number | null>(null);
  public readonly details = signal<Record<string, string>>({});
  public readonly isSubmitting = signal(false);

  public readonly code = computed(() => this.data()?.code ?? null);
  public readonly wallet = computed(() => this.data()?.wallet ?? null);
  public readonly referrals = computed(() => this.data()?.referrals ?? []);
  public readonly payouts = computed(() => this.data()?.payouts.filter((p) => p.method !== 'credit') ?? []);
  public readonly openPayout = computed(() => this.payouts().find((p) => p.status === 'requested') ?? null);
  public readonly fields = computed(() => METHOD_FIELDS[this.method()]);

  public readonly link = computed(() => {
    const c = this.code();
    return c ? `https://catalogohoy.com/?ref=${c}` : '';
  });

  public readonly counts = computed(() => {
    const list = this.referrals();
    return {
      pending: list.filter((r) => r.status === 'pending').length,
      rewarded: list.filter((r) => r.status === 'rewarded').length,
    };
  });

  /** Ejemplo concreto para el texto: plan Pro mensual ($20) con el descuento del invitado. */
  public readonly exampleCommission = computed(() => {
    const w = this.wallet();
    if (!w) return 5;
    const firstPayment = 20 * (1 - w.referredDiscountPct / 100);
    return Math.max((firstPayment * w.commissionPct) / 100, w.commissionMinUsd);
  });

  public readonly canWithdraw = computed(() => {
    const w = this.wallet();
    return !!w && w.availableUsd >= w.payoutMinUsd && !this.openPayout();
  });

  public readonly formValid = computed(() => {
    const w = this.wallet();
    const a = this.amount() ?? 0;
    if (!w || a < w.payoutMinUsd || a > w.availableUsd) return false;
    const d = this.details();
    return this.fields().every((f) => (d[f.key] ?? '').trim().length > 0);
  });

  async ngOnInit(): Promise<void> {
    this.tenantId = await this.tenantStore.getTenantIdAsync();
    await this.load();
  }

  private async load(): Promise<void> {
    if (!this.tenantId) {
      this.isLoading.set(false);
      return;
    }
    const res = await this.service.getOverview(this.tenantId);
    res
      .mapRight((d) => this.data.set(d))
      .mapLeft(() => this.toast.error(new Exception('No pudimos cargar tus referidos.')));
    this.isLoading.set(false);
  }

  public async copyLink(): Promise<void> {
    const link = this.link();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      this.justCopied.set(true);
      setTimeout(() => this.justCopied.set(false), 1800);
    } catch {
      /* clipboard puede no estar disponible (browser viejo o iframe) */
    }
  }

  public openWithdraw(): void {
    const w = this.wallet();
    this.amount.set(w ? w.availableUsd : null);
    this.details.set({});
    this.payoutDialog()?.show();
  }

  public setDetail(key: string, value: string): void {
    this.details.update((d) => ({ ...d, [key]: value ?? '' }));
  }

  public async submitPayout(): Promise<void> {
    if (!this.tenantId || !this.formValid() || this.isSubmitting()) return;
    this.isSubmitting.set(true);
    const res = await this.service.requestPayout(
      this.tenantId,
      this.amount() ?? 0,
      this.method(),
      this.details()
    );
    this.isSubmitting.set(false);
    res
      .mapRight(() => {
        this.payoutDialog()?.hide();
        this.toast.success('Listo, recibimos tu solicitud de retiro. Te pagamos en un máximo de 3 días hábiles.');
      })
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
    if (res.isRight()) await this.load();
  }

  public async moveToCredit(): Promise<void> {
    const w = this.wallet();
    if (!this.tenantId || !w || w.availableUsd <= 0 || this.isSubmitting()) return;
    this.isSubmitting.set(true);
    const res = await this.service.requestPayout(this.tenantId, w.availableUsd, 'credit', {});
    this.isSubmitting.set(false);
    res
      .mapRight(() => this.toast.success('Pasamos tu saldo a crédito. Se descuenta en tu próximo pago del plan.'))
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
    if (res.isRight()) await this.load();
  }

  public methodLabel(m: PayoutMethod): string {
    return { pago_movil: 'Pago Móvil', binance: 'Binance (USDT)', zelle: 'Zelle', credit: 'Crédito del plan' }[m];
  }

  public payoutStatusLabel(s: PayoutStatus): string {
    return { requested: 'En proceso', paid: 'Pagado', rejected: 'Rechazado' }[s];
  }

  public payoutStatusClass(s: PayoutStatus): string {
    return {
      requested: 'bg-amber-100 text-amber-700',
      paid: 'bg-emerald-100 text-emerald-700',
      rejected: 'bg-grey-100 text-grey-500',
    }[s];
  }

  public referralLabel(r: ReferralItem): string {
    if (r.status === 'pending') return 'Esperando su primer pago';
    if (r.status === 'expired') return 'No calificó';
    if (r.commissionCancelled) return 'Comisión anulada';
    if (r.commissionUsd == null) return 'Acreditado como crédito';
    if (r.commissionAvailableAt && new Date(r.commissionAvailableAt) > new Date()) return 'Retenida';
    return 'Disponible';
  }

  public referralClass(r: ReferralItem): string {
    const label = this.referralLabel(r);
    if (label === 'Disponible' || label === 'Acreditado como crédito') return 'bg-emerald-100 text-emerald-700';
    if (label === 'Retenida') return 'bg-blue-100 text-blue-700';
    if (label === 'Esperando su primer pago') return 'bg-amber-100 text-amber-700';
    return 'bg-grey-100 text-grey-500';
  }

  public isOnHold(r: ReferralItem): boolean {
    return this.referralLabel(r) === 'Retenida';
  }
}
