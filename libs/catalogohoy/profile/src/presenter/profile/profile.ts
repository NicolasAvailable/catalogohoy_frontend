import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked, ViewChild } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthenticationService } from '@catalogohoy/auth';
import { isIosApp, isNativeApp, RevenueCatService } from '@catalogohoy/core';
import { CheckoutService, PLAN_FEATURES_DETAILED, PlanFeature, PlanStore } from '@catalogohoy/plan';
import { CreditsStore } from '@catalogohoy/product';
import { TenantStore } from '@catalogohoy/tenant';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import {
  confirmPasswordValidator,
  whiteSpacesValidator,
} from '@shared/presenter';
import {
  ButtonComponent,
  CardComponent,
  ConfirmDialogComponent,
  IconComponent,
  InputMessageComponent,
  InputPasswordComponent,
  InputPhoneComponent,
  InputTextComponent,
  ToggleComponent,
} from '@ui';
import { ProfileFacade } from '../../application';
import {
  BillingEntry,
  BillingService,
  ProfileService,
  ProfileStore,
} from '../../infrastructure';
import { ApiAccessComponent } from '../api-access/api-access';
import { DomainShopComponent } from '../domain-shop/domain-shop';
import { CustomerRemindersComponent } from '../customer-reminders/customer-reminders';
import { ChangeEmailComponent } from '../change-email/change-email';

export type ProfileTabId = 'general' | 'subscription' | 'notifications' | 'domain' | 'api' | 'danger';
const VALID_TABS: ProfileTabId[] = ['general', 'subscription', 'notifications', 'domain', 'api', 'danger'];

@Component({
  selector: 'lib-profile',
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    ReactiveFormsModule,
    CardComponent,
    InputTextComponent,
    InputMessageComponent,
    InputPasswordComponent,
    InputPhoneComponent,
    ButtonComponent,
    ConfirmDialogComponent,
    IconComponent,
    ToggleComponent,
    TranslocoPipe,
    ApiAccessComponent,
    DomainShopComponent,
    CustomerRemindersComponent,
    ChangeEmailComponent,
  ],
  templateUrl: './profile.html',
  styleUrl: './profile.css',
})
export class Profile {
  private readonly profileFacade = inject(ProfileFacade);
  private readonly profileStore = inject(ProfileStore);
  private readonly profileService = inject(ProfileService);
  private readonly billingService = inject(BillingService);
  private readonly tenantStore = inject(TenantStore);
  private readonly checkoutService = inject(CheckoutService);
  private readonly toaster = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  public readonly planStore = inject(PlanStore);
  public readonly creditsStore = inject(CreditsStore);
  private readonly transloco = inject(TranslocoService);

  public readonly isCancelling = signal(false);
  public readonly isDeleting = signal(false);
  public readonly isOpeningPortal = signal(false);

  /** Se cancela una sola vez: al confirmar la cancelación ocultamos el botón
   *  (y mostramos hasta cuándo sigue activo) para que no se pueda re-presionar.
   *  Fuente persistida: `stripeSubscriptionStatus === 'canceled'`; este signal
   *  cubre el estado inmediato en la sesión (Stripe deja la sub en 'active'
   *  hasta fin de período cuando se cancela al final del ciclo). */
  public readonly subscriptionCancelled = signal(false);
  public readonly cancelledActiveUntil = signal<string | null>(null);

  /** El botón "Cancelar suscripción" se muestra solo si hay un plan pago vigente
   *  que todavía puede cancelarse: no gratis, no ya cancelada. */
  public readonly canCancelSubscription = computed(() => {
    if (this.planStore.isFreePlan()) return false;
    if (this.subscriptionCancelled()) return false;
    const status = this.planStore.tenantPlanUsage()?.stripeSubscriptionStatus;
    return status !== 'canceled';
  });

  /** Cuenta creada con Google (OAuth): no tiene contraseña propia (la
   *  administra Google). Oculta el cambio de contraseña y muestra una nota.
   *  Se resuelve async al iniciar (lee el provider del auth user). */
  public readonly isGoogleAccount = signal(false);

  /** Compliance IAP (Apple 3.1.1): en nativo la pestaña Suscripción NO muestra
   *  la versión web (portal de Stripe, método de pago, historial de pagos —
   *  lo que App Review capturó en el rechazo del 6-oct). Muestra una versión
   *  propia: plan, estado, vencimiento y, solo si la compra es de la tienda
   *  (Apple / Google Play), el acceso oficial para administrarla o cancelarla. */
  public readonly isNative = isNativeApp();
  private readonly revenueCat = inject(RevenueCatService);
  /** null = aún consultando a la tienda. */
  public readonly storeSubscription = signal<{ fromStore: boolean; managementUrl: string | null } | null>(null);

  /** Paywall de compra dentro de la app (IAP). */
  public goToPlans(): void {
    void this.router.navigate(['/admin/plans']);
  }

  /** Abre la pantalla oficial de suscripciones de la tienda del dispositivo. */
  public openStoreSubscriptions(): void {
    const fallback = isIosApp()
      ? 'https://apps.apple.com/account/subscriptions'
      : 'https://play.google.com/store/account/subscriptions';
    window.open(this.storeSubscription()?.managementUrl || fallback, '_system');
  }

  // ── Tabs ──────────────────────────────────────────────────────────────
  public readonly tabs: { id: ProfileTabId; label: string; icon: string }[] = [
    { id: 'general',       label: 'General',          icon: 'user' },
    { id: 'subscription',  label: 'Suscripción',      icon: 'credit-card' },
    { id: 'notifications', label: 'Notificaciones',   icon: 'mail' },
    { id: 'domain',        label: 'Dominio',          icon: 'globe' },
    { id: 'api',           label: 'API',              icon: 'key-round' },
    { id: 'danger',        label: 'Zona de peligro',  icon: 'triangle-alert' },
  ] as {
    id: ProfileTabId;
    label: string;
    icon: string;
  }[];
  public readonly activeTab = signal<ProfileTabId>('general');

  setActiveTab(tab: ProfileTabId): void {
    this.activeTab.set(tab);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  // ── Billing history ────────────────────────────────────────────────
  /** null while not yet loaded, [] once loaded with no entries. Lazily
   *  fetched the first time the user clicks the Suscripción tab so we don't
   *  hit Stripe on every profile load. */
  public readonly billingEntries = signal<BillingEntry[] | null>(null);
  public readonly isLoadingBilling = signal(false);
  public readonly billingError = signal<string | null>(null);
  public readonly hasBillingHistory = computed(
    () => (this.billingEntries() ?? []).length > 0
  );

  // ── Plan summary card (Suscripción tab) ────────────────────────────
  /** Most recent successful payment — drives the "Método de pago" and
   *  "Última factura" fields. Falls back to the latest entry of any
   *  status when no paid entry exists yet. */
  public readonly latestBillingEntry = computed<BillingEntry | null>(() => {
    const entries = this.billingEntries() ?? [];
    if (entries.length === 0) return null;
    return entries.find((e) => e.status === 'paid') ?? entries[0];
  });

  /** Active|expired|expiring|free — drives the status pill in the plan card. */
  public readonly planStatus = computed<'active' | 'expired' | 'expiring' | 'free' | 'trial'>(() => {
    if (this.planStore.isFreePlan()) return 'free';
    // Prueba gratis (sin tarjeta): siempre se nombra como prueba, no como plan pagado.
    if (this.planStore.isManualTrial()) return 'trial';
    if (this.planStore.isPlanExpired()) return 'expired';
    const days = this.planStore.daysUntilExpiration();
    if (days !== null && days <= 6) return 'expiring';
    return 'active';
  });

  // ── "Tu plan" — uso y features (Suscripción tab) ────────────────────
  /** Solo los suscriptores Stripe tienen tarjeta que cambiar; los de pago
   *  manual (pago móvil/transferencia) no ven el botón del portal. */
  public readonly hasStripeSubscription = computed(
    () => this.planStore.tenantPlanUsage()?.hasStripeSubscription ?? false
  );

  /** Tope real de catálogos = límite del plan + slots extra comprados. */
  public readonly totalCatalogSlots = computed(
    () => this.planStore.maxCatalogs() + this.planStore.extraCatalogs()
  );

  /** Features del plan actual, versión detallada (cada límite con su número,
   *  sin atajos "Todo del plan X"). Fallback a gratis mientras carga. */
  public readonly planFeatures = computed<PlanFeature[]>(() => {
    const id = this.planStore.currentPlan()?.id ?? 'gratis';
    return PLAN_FEATURES_DETAILED[id] ?? PLAN_FEATURES_DETAILED['gratis'];
  });

  public readonly planIncludesOpen = signal(false);

  /** % de una barra de uso, clampeado para no desbordar el track. */
  public usagePct(current: number, max: number): number {
    if (max <= 0) return 0;
    return Math.min(100, Math.round((current / max) * 100));
  }

  // ── Notifications draft (Phase 3) ──────────────────────────────────
  // Mirrors the column we'll add to `users.notify_plan_expiry`. Persisted
  // through `ProfileFacade.updateNotificationPreferences` (added below).
  public readonly draftNotifyPlanExpiry = signal<boolean>(true);
  // Avisos a nivel CUENTA (llegan al correo/panel de la persona, no del catálogo).
  public readonly draftNotifyOrdersInapp = signal<boolean>(true);
  public readonly draftNotifyNewOrdersEmail = signal<boolean>(true);
  public readonly draftNotifyWeeklyReportEmail = signal<boolean>(true);
  // Aviso de stock bajo/agotado (email) + umbral configurable por la tienda.
  public readonly draftNotifyLowStock = signal<boolean>(true);
  public readonly draftLowStockThreshold = signal<number>(5);
  // Recordatorios de cobranza de órdenes a crédito (CAT-79) + umbral de días.
  public readonly draftNotifyCreditReminders = signal<boolean>(true);
  public readonly draftCreditReminderDays = signal<number>(7);
  public readonly draftNotifyExpenseReminders = signal<boolean>(true);
  public readonly isSavingNotifications = signal(false);

  @ViewChild('cancelDialog')
  public cancelDialog!: ConfirmDialogComponent;

  @ViewChild('deleteDialog')
  public deleteDialog!: ConfirmDialogComponent;

  public readonly profileForm = inject(FormBuilder).group({
    name: [
      '',
      [Validators.required, Validators.minLength(4), whiteSpacesValidator()],
    ],
    email: [{ value: '', disabled: true }],
    // Mismo WhatsApp (con código de país) que se pide obligatorio al
    // registrarse. Vacío se permite para no trabar a cuentas viejas sin número.
    phone: ['', [Validators.pattern(/^(\+\d{8,15})?$/)]],
  });

  public readonly passwordForm = inject(FormBuilder).group(
    {
      password: [
        '',
        [Validators.required, Validators.minLength(6), whiteSpacesValidator()],
      ],
      passwordConfirmed: [
        '',
        [Validators.required, Validators.minLength(6), whiteSpacesValidator()],
      ],
    },
    {
      validators: confirmPasswordValidator,
    }
  );

  constructor() {
    // Restore active tab from query param (?tab=general|subscription|notifications|danger).
    // One-way bootstrap from URL — afterwards the signal is the source of truth.
    const initialTab = this.route.snapshot.queryParamMap.get('tab') as ProfileTabId | null;
    if (
      initialTab &&
      VALID_TABS.includes(initialTab)
    ) {
      this.activeTab.set(initialTab);
    }

    effect(() => {
      const profile = this.profileStore.profile();
      this.profileForm.get('name')?.setValue(profile.name);
      this.profileForm.get('email')?.setValue(profile.email);
      this.profileForm.get('phone')?.setValue(profile.phone ?? '');
      // Sync notifications draft from server state. ProfileStore exposes
      // notifyPlanExpiry; default true so existing rows that never had the
      // column read true.
      const pref = (profile as { notifyPlanExpiry?: boolean }).notifyPlanExpiry;
      this.draftNotifyPlanExpiry.set(pref ?? true);
      const p = profile as {
        notifyOrdersInapp?: boolean;
        notifyNewOrdersEmail?: boolean;
        notifyWeeklyReportEmail?: boolean;
      };
      this.draftNotifyOrdersInapp.set(p.notifyOrdersInapp ?? true);
      this.draftNotifyNewOrdersEmail.set(p.notifyNewOrdersEmail ?? true);
      this.draftNotifyWeeklyReportEmail.set(p.notifyWeeklyReportEmail ?? true);
      const ls = profile as {
        notifyLowStock?: boolean;
        lowStockThreshold?: number;
        notifyCreditReminders?: boolean;
        creditReminderDays?: number;
        notifyExpenseReminders?: boolean;
      };
      this.draftNotifyLowStock.set(ls.notifyLowStock ?? true);
      this.draftLowStockThreshold.set(ls.lowStockThreshold ?? 5);
      this.draftNotifyCreditReminders.set(ls.notifyCreditReminders ?? true);
      this.draftCreditReminderDays.set(ls.creditReminderDays ?? 7);
      this.draftNotifyExpenseReminders.set(ls.notifyExpenseReminders ?? true);
    });

    // Lazy-load billing history the first time the user opens the tab.
    // Nativo: en vez del historial de pagos (web), preguntamos a la tienda si
    // la suscripción es una compra de Apple / Google Play.
    effect(() => {
      if (!this.isNative || this.activeTab() !== 'subscription') return;
      if (untracked(this.storeSubscription) !== null) return;
      void this.revenueCat.storeSubscription().then((r) => this.storeSubscription.set(r));
    });

    effect(() => {
      if (this.isNative) return; // sin historial de pagos en la app (3.1.1)
      if (this.activeTab() !== 'subscription') return;
      if (this.billingEntries() !== null) return; // already loaded
      if (this.isLoadingBilling()) return;
      this.loadBillingHistory();
    });

    // La sección "Tu plan" necesita el uso del plan y el saldo de créditos.
    // Ambas cargas son no-op si ya están en memoria.
    effect(() => {
      if (this.activeTab() !== 'subscription') return;
      this.planStore.loadTenantPlanUsage();
      if (this.creditsStore.balance() === null && !this.creditsStore.loading()) {
        this.creditsStore.load();
      }
    });

    // Las cuentas de Google no tienen contraseña editable (la administra
    // Google) — resolvemos el provider para ocultar el cambio de contraseña.
    void this.profileService
      .isGoogleAccount()
      .then((isGoogle) => this.isGoogleAccount.set(isGoogle));
  }

  public async loadBillingHistory(): Promise<void> {
    const tenantId = this.tenantStore.tenant().tenantId;
    if (!tenantId) {
      this.billingEntries.set([]);
      return;
    }
    this.isLoadingBilling.set(true);
    this.billingError.set(null);
    const result = await this.billingService.getPaymentHistory(tenantId);
    result.fold(
      (err) => {
        this.billingError.set(err.message);
        this.billingEntries.set([]);
      },
      (entries) => this.billingEntries.set(entries)
    );
    this.isLoadingBilling.set(false);
  }

  /** Track in-flight invoice fetches by entry id so we can show a per-row
   *  loader without flickering the whole table. */
  public readonly busyInvoiceId = signal<string | null>(null);

  public async downloadPdf(entry: BillingEntry): Promise<void> {
    if (entry.source === 'stripe') {
      // Stripe has a hosted PDF; just trigger the browser to fetch it.
      const url = entry.invoicePdfUrl ?? entry.receiptUrl;
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (!entry.invoiceNumber) return;
    this.busyInvoiceId.set(entry.id);
    const result = await this.billingService.downloadInvoicePdf(entry.invoiceNumber);
    result.mapLeft((err) =>
      this.toaster.error(new Exception('No se pudo descargar el PDF: ' + err.message))
    );
    this.busyInvoiceId.set(null);
  }

  public async updateName(): Promise<void> {
    const name = this.profileForm.get('name')?.value;
    const phone = this.profileForm.get('phone')?.value ?? '';
    if (this.profileForm.valid && name) {
      await this.profileFacade.updatePersonalData({ name, phone });
      this.profileStore.$profile();
    }
  }

  /** App iOS: "Verificar con Apple" en Cambiar correo (idToken fresco de Apple). */
  private readonly authService = inject(AuthenticationService);
  public readonly appleVerifier = isIosApp() ? () => this.authService.getAppleIdToken() : null;

  /** Desde "Cambiar correo": llevar a la persona al campo Teléfono. */
  public focusPhone(): void {
    const el = document.getElementById('profile-phone');
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => (el?.querySelector('input') as HTMLInputElement | null)?.focus(), 300);
  }

  /** Tras cambiar el correo: recargar el perfil para mostrar el nuevo. */
  public onEmailChanged(): void {
    this.profileStore.$profile();
  }

  public async updatePassword(): Promise<void> {
    const password = this.passwordForm.get('password')?.value;
    if (this.passwordForm.valid && password) {
      await this.profileFacade.updatePassword(password);
      this.passwordForm.reset();
    }
  }

  public async saveNotificationPreferences(): Promise<void> {
    this.isSavingNotifications.set(true);
    const rawThreshold = Math.floor(Number(this.draftLowStockThreshold()));
    const lowStockThreshold =
      Number.isFinite(rawThreshold) && rawThreshold >= 0 ? rawThreshold : 5;
    const rawDays = Math.floor(Number(this.draftCreditReminderDays()));
    const creditReminderDays =
      Number.isFinite(rawDays) && rawDays >= 1 ? rawDays : 7;
    const result = await this.profileService.updateNotificationPreferences({
      notifyPlanExpiry: this.draftNotifyPlanExpiry(),
      notifyOrdersInapp: this.draftNotifyOrdersInapp(),
      notifyNewOrdersEmail: this.draftNotifyNewOrdersEmail(),
      notifyWeeklyReportEmail: this.draftNotifyWeeklyReportEmail(),
      notifyLowStock: this.draftNotifyLowStock(),
      lowStockThreshold,
      notifyCreditReminders: this.draftNotifyCreditReminders(),
      creditReminderDays,
      notifyExpenseReminders: this.draftNotifyExpenseReminders(),
    });
    result.fold(
      (err) => {
        this.toaster.error(
          new Exception('No se pudo guardar tus preferencias: ' + (err.message || ''))
        );
      },
      () => {
        this.profileStore.$profile();
      }
    );
    this.isSavingNotifications.set(false);
  }

  /** Abre el Stripe Billing Portal para actualizar la tarjeta. Redirige en la
   *  misma pestaña; el portal vuelve al perfil con su return_url. */
  public async onChangeCard(): Promise<void> {
    const tenantId = this.tenantStore.tenant().tenantId;
    if (!tenantId || this.isOpeningPortal()) return;

    this.isOpeningPortal.set(true);
    const result = await this.billingService.createBillingPortalSession(
      tenantId,
      this.transloco.getActiveLang()
    );
    result.fold(
      (err) => {
        this.isOpeningPortal.set(false);
        this.toaster.error(
          new Exception('No se pudo abrir el portal de pago: ' + (err.message || ''))
        );
      },
      (url) => {
        // Se mantiene el spinner: la página entera navega al portal.
        window.location.href = url;
      }
    );
  }

  public onCancelSubscription(): void {
    this.cancelDialog.warning();
  }

  public async onConfirmCancel(): Promise<void> {
    const tenantId = this.tenantStore.tenant().tenantId;
    if (!tenantId) return;

    this.isCancelling.set(true);
    const result = await this.checkoutService.cancelSubscription(tenantId);
    this.isCancelling.set(false);

    // Antes el resultado se descartaba: si fallaba, el usuario solo veía el
    // spinner parar y creía que "no lo dejó cancelar" (mismo bug que tenía
    // eliminar cuenta). Ahora se le confirma el resultado y se refresca el plan.
    result.fold(
      (err) => {
        this.toaster.error(
          new Exception(
            'No se pudo cancelar la suscripción: ' + (err.message || '')
          )
        );
      },
      (info) => {
        const until = info.activeUntil
          ? new Date(info.activeUntil).toLocaleDateString('es-ES')
          : null;
        // Ocultar el botón ya: no se puede volver a cancelar lo ya cancelado.
        this.subscriptionCancelled.set(true);
        this.cancelledActiveUntil.set(until);
        this.toaster.success(
          info.immediate || !until
            ? 'Tu suscripción fue cancelada.'
            : `Tu suscripción se canceló. Tu plan sigue activo hasta el ${until}.`
        );
        // Refrescar el estado del plan (force: loadTenantPlanUsage hace
        // early-return si ya está cargado) para que la UI quede consistente.
        this.planStore.refreshUsage();
      }
    );
  }

  public onDeleteAccount(): void {
    this.deleteDialog.warning();
  }

  public async onConfirmDelete(): Promise<void> {
    this.isDeleting.set(true);
    const result = await this.profileService.deleteAccount();
    // Previously the result was discarded: if the `delete-account` edge
    // function isn't deployed or returns 4xx/5xx, the user saw nothing —
    // just the loading spinner stopping — and thought "no me deja eliminar
    // cuenta". Surface the failure instead of swallowing it.
    result.mapLeft((err) => {
      this.toaster.error(
        new Exception('No se pudo eliminar la cuenta: ' + (err.message || 'error desconocido'))
      );
    });
    this.isDeleting.set(false);
  }

  /** Render helper for the billing table — labels match the entry status
   *  union so we can colour-code without polluting the template. */
  public statusLabel(status: BillingEntry['status']): string {
    switch (status) {
      case 'paid': return 'Pagado';
      case 'open': return 'Pendiente';
      case 'pending': return 'Pendiente';
      case 'failed': return 'Fallido';
      case 'refunded': return 'Reembolsado';
      case 'void': return 'Anulado';
    }
  }

  public statusBadgeClass(status: BillingEntry['status']): string {
    switch (status) {
      case 'paid': return 'bg-emerald-50 text-emerald-700';
      case 'open':
      case 'pending': return 'bg-amber-50 text-amber-700';
      case 'failed': return 'bg-red-50 text-red-700';
      case 'refunded': return 'bg-sky-50 text-sky-700';
      case 'void': return 'bg-grey-50 text-grey-500';
    }
  }
}
