import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  HostListener,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { flagEmoji, SUPPORTED_COUNTRIES } from '@catalogohoy/ecommerce-config';
import { IconComponent, InputTextComponent, TextareaComponent } from '@ui';
import {
  BuyerOrder,
  buyerAuthErrorText,
  isNitFeatureEnabled,
  splitBuyerPhone,
} from '../../../domain';
import { BuyerAccountStore, CartStore, EcommerceStore } from '../../../infrastructure';
import { TenantPricePipe } from '../../pipes/tenant-price.pipe';

type Step = 'email' | 'code' | 'profile' | 'home';

const STATUS_LABEL: Record<string, string> = {
  pending: 'Recibido',
  completed: 'Completado',
  credit: 'A crédito',
  cancelled: 'Cancelado',
};

/**
 * "Mi cuenta" del comprador en el catálogo público (CAT-239): entrar con un
 * código al correo, completar/editar sus datos y ver sus pedidos.
 * `?volver=checkout` regresa al checkout al terminar de entrar.
 */
@Component({
  selector: 'lib-buyer-account',
  imports: [
    DatePipe,
    FormsModule,
    IconComponent,
    InputTextComponent,
    TextareaComponent,
    TenantPricePipe,
    TranslocoPipe,
  ],
  templateUrl: './account.html',
  styleUrls: ['../checkout/checkout.css', './account.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class BuyerAccount {
  public readonly ecommerceStore = inject(EcommerceStore);
  public readonly buyer = inject(BuyerAccountStore);
  public readonly cartStore = inject(CartStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  public readonly info = this.ecommerceStore.effectiveCatalogInfo;
  public readonly cs = this.ecommerceStore.currencySymbol;
  public readonly enabled = computed(() => this.info()?.customerAccounts === true);
  /** La tienda apagó la verificación: el registro es sin código (CAT-239). */
  public readonly noVerify = computed(() => this.info()?.customerEmailVerification === false);
  /** Sin verificación: formulario de registro (true) o "ya tengo cuenta" con código (false). */
  public readonly signupMode = signal(
    this.route.snapshot.queryParamMap.get('modo') !== 'entrar'
  );
  /** Viene del aviso del carrito / checkout: al terminar sigue a pagar. */
  public readonly fromCheckout =
    this.route.snapshot.queryParamMap.get('volver') === 'checkout';
  /** Aviso arriba del código ("ese correo ya tiene cuenta…"). */
  public readonly notice = signal<string | null>(null);
  private readonly returnToCheckout =
    this.route.snapshot.queryParamMap.get('volver') === 'checkout';

  public readonly step = signal<Step>('email');
  public readonly email = signal('');
  public readonly code = signal('');
  public readonly hint = signal('');
  public readonly error = signal<string | null>(null);
  public readonly busy = signal(false);
  public readonly saved = signal(false);
  /** Seconds left before "Reenviar código" is allowed. */
  public readonly resendIn = signal(0);
  private resendTimer: ReturnType<typeof setInterval> | null = null;

  // --- Profile form ---
  public readonly name = signal('');
  public readonly phone = signal('');
  public readonly address = signal('');
  public readonly document = signal('');
  public readonly countryIso = signal('VE');
  public readonly countryCode = signal('+58');
  public readonly countryDropdownOpen = signal(false);
  public readonly countryCodes = SUPPORTED_COUNTRIES.map((c) => ({
    iso: c.code,
    code: c.dialCode,
    flag: flagEmoji(c.code),
    label: c.label,
  }));
  public readonly selectedCountry = computed(
    () => this.countryCodes.find((c) => c.iso === this.countryIso()) ?? this.countryCodes[0]
  );
  /** La tienda pide cédula / dirección obligatorias al registrarse (Registro de clientes). */
  public readonly requireDocument = computed(() => this.info()?.customerSignupRequireDocument === true);
  public readonly requireAddress = computed(() => this.info()?.customerSignupRequireAddress === true);

  /** Cédula/RIF (VE) o NIT (GT), igual que el checkout. Si la tienda la exige, siempre se pide. */
  public readonly docLabel = computed(() => {
    const info = this.info();
    if (!info) return null;
    if (isNitFeatureEnabled(Number(info.id))) return 'NIT';
    if (this.ecommerceStore.isVenezuela() && (info.customerFields?.document?.visible || this.requireDocument()))
      return 'Cédula / RIF';
    if (this.requireDocument()) return 'Documento de identidad';
    return null;
  });

  public readonly profileValid = computed(
    () =>
      this.name().trim().length > 1 &&
      this.phone().replace(/\D/g, '').length >= 7 &&
      (!this.requireDocument() || this.document().trim().length >= 4) &&
      (!this.requireAddress() || this.address().trim().length >= 5)
  );

  /** Cuenta con todo lo que pide la tienda (nombre, WhatsApp y lo obligatorio). */
  public readonly accountComplete = computed(() => {
    const p = this.buyer.profile();
    if (!this.buyer.profileComplete() || !p) return false;
    if (this.requireDocument() && !(p.document ?? '').trim()) return false;
    if (this.requireAddress() && !(p.address ?? '').trim()) return false;
    return true;
  });
  public readonly emailValid = computed(() =>
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(this.email().trim())
  );

  constructor() {
    // Load the saved session once the catalog (tenant id) is known.
    effect(() => {
      const id = this.info()?.id;
      if (!id || !this.enabled()) return;
      untracked(() => this.buyer.init(Number(id)));
    });

    // Pick the screen from the session state.
    effect(() => {
      if (!this.buyer.ready()) return;
      const logged = this.buyer.isLoggedIn();
      const complete = this.accountComplete();
      untracked(() => {
        // register() decide solo a dónde ir cuando termina de guardar todo.
        if (this.registering) return;
        const s = this.step();
        if (!logged) {
          if (s === 'home' || s === 'profile') this.step.set('email');
          return;
        }
        if (s === 'email' || s === 'code') {
          if (!complete) this.openProfile();
          else this.finishLogin();
        }
      });
    });

    // Default phone country = the catalog's country.
    effect(() => {
      const iso = this.info()?.countryCode;
      const match = this.countryCodes.find((c) => c.iso === iso);
      if (match && !this.phone()) {
        untracked(() => {
          this.countryIso.set(match.iso);
          this.countryCode.set(match.code);
        });
      }
    });
  }

  goBack() {
    if (this.step() === 'code') {
      this.step.set('email');
      this.error.set(null);
      this.notice.set(null);
      return;
    }
    if (this.step() === 'profile' && this.accountComplete()) {
      this.step.set('home');
      return;
    }
    if (window.history.length > 1) window.history.back();
    else this.router.navigate(['/'], { queryParamsHandling: 'preserve' });
  }

  async sendCode() {
    if (!this.emailValid() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const res = await this.buyer.sendCode(this.email().trim().toLowerCase());
    this.busy.set(false);
    res.fold(
      (e) => this.error.set(buyerAuthErrorText(e.message)),
      (r) => {
        this.hint.set(r.hint);
        this.code.set('');
        this.step.set('code');
        this.startResendTimer();
      }
    );
  }

  private registering = false;

  /** Registro sin código. Si el correo ya tiene cuenta, se le manda el código para entrar. */
  async register() {
    if (!this.emailValid() || !this.profileValid() || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const email = this.email().trim().toLowerCase();
    const name = this.name().trim();
    const phone = `${this.countryCode()} ${this.phone().replace(/\D/g, '')}`;
    const address = this.address().trim();
    const document = this.document().trim();
    this.registering = true;
    const res = await this.buyer.register(email, name, phone);
    if (res.isRight()) {
      // Cédula / dirección del registro: se guardan con la sesión recién creada.
      if (address || document) await this.buyer.updateProfile({ name, phone, address, document });
      this.registering = false;
      this.busy.set(false);
      if (this.accountComplete()) this.finishLogin();
      else this.openProfile();
      return;
    }
    this.registering = false;
    this.busy.set(false);
    if (res.value.message === 'needs_code') {
      await this.sendCode();
      if (this.step() === 'code') this.notice.set('Este correo ya tiene una cuenta. Para entrar, escribe el código que te enviamos.');
      return;
    }
    this.error.set(buyerAuthErrorText(res.value.message));
  }

  async verify() {
    const code = this.code().replace(/\D/g, '');
    if (code.length !== 6 || this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const res = await this.buyer.verifyCode(this.email().trim().toLowerCase(), code);
    this.busy.set(false);
    res.mapLeft((e) => this.error.set(buyerAuthErrorText(e.message)));
    // On success the session effect moves to 'profile' or 'home'.
  }

  onCodeInput(value: string) {
    const digits = (value ?? '').replace(/\D/g, '').slice(0, 6);
    this.code.set(digits);
    if (digits.length === 6) this.verify();
  }

  openProfile() {
    const p = this.buyer.profile();
    this.name.set(p?.name ?? '');
    this.address.set(p?.address ?? '');
    this.document.set(p?.document ?? '');
    const split = splitBuyerPhone(p?.phone, this.countryCodes.map((c) => c.code));
    this.phone.set(split.number);
    if (split.code) {
      const match =
        this.countryCodes.find((c) => c.code === split.code && c.iso === this.info()?.countryCode) ??
        this.countryCodes.find((c) => c.code === split.code);
      if (match) {
        this.countryIso.set(match.iso);
        this.countryCode.set(match.code);
      }
    }
    this.saved.set(false);
    this.error.set(null);
    this.step.set('profile');
  }

  async saveProfile() {
    if (!this.profileValid() || this.busy()) return;
    const wasComplete = this.accountComplete();
    this.busy.set(true);
    this.error.set(null);
    const ok = await this.buyer.updateProfile({
      name: this.name().trim(),
      phone: `${this.countryCode()} ${this.phone().replace(/\D/g, '')}`,
      address: this.address().trim(),
      document: this.document().trim(),
    });
    this.busy.set(false);
    if (!ok) {
      this.error.set('No pudimos guardar tus datos. Intenta de nuevo.');
      return;
    }
    if (!wasComplete) this.finishLogin();
    else {
      this.saved.set(true);
      this.step.set('home');
    }
  }

  /** "Ir a pagar" desde Mi cuenta cuando hay productos en el carrito. */
  goToCheckout() {
    this.router.navigate(['/checkout'], {
      queryParams: { volver: null, modo: null },
      queryParamsHandling: 'merge',
    });
  }

  private finishLogin() {
    if (this.returnToCheckout) {
      this.router.navigate(['/checkout'], {
        queryParams: { volver: null, modo: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      return;
    }
    this.step.set('home');
  }

  async logout() {
    await this.buyer.logout();
    this.email.set('');
    this.code.set('');
    this.step.set('email');
  }

  viewOrder(order: BuyerOrder) {
    this.router.navigate(['/order', order.id, 'invoice'], {
      queryParamsHandling: 'preserve',
    });
  }

  goShopping() {
    this.router.navigate(['/'], { queryParamsHandling: 'preserve' });
  }

  statusLabel(o: BuyerOrder): string {
    return o.stageLabel || STATUS_LABEL[o.status] || o.status;
  }

  private startResendTimer() {
    this.resendIn.set(60);
    if (this.resendTimer) clearInterval(this.resendTimer);
    this.resendTimer = setInterval(() => {
      const n = this.resendIn() - 1;
      this.resendIn.set(Math.max(0, n));
      if (n <= 0 && this.resendTimer) {
        clearInterval(this.resendTimer);
        this.resendTimer = null;
      }
    }, 1000);
  }

  // --- Country dropdown ---
  selectCountry(country: { iso: string; code: string }) {
    this.countryIso.set(country.iso);
    this.countryCode.set(country.code);
    this.countryDropdownOpen.set(false);
  }

  toggleCountryDropdown(event: Event) {
    event.stopPropagation();
    this.countryDropdownOpen.update((v) => !v);
  }

  @HostListener('document:click')
  closeCountryDropdown() {
    if (this.countryDropdownOpen()) this.countryDropdownOpen.set(false);
  }
}
