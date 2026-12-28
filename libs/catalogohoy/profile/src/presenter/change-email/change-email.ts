import { ChangeDetectionStrategy, Component, ViewChild, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ButtonComponent, DialogComponent, IconComponent } from '@ui';
import {
  EmailChangeChannel,
  EmailChangeError,
  EmailChangeOptions,
  EmailChangeService,
} from '../../infrastructure';

const SUPPORT_WA = '584220240947';

type Step = 'loading' | 'choose' | 'code-current' | 'new-email' | 'code-new' | 'done' | 'load-error';

/** Mensajes para los códigos de error de la edge `change-email`. */
const ERROR_MESSAGES: Record<string, string> = {
  invalid_code: 'El código no es correcto.',
  code_expired: 'El código venció. Pide uno nuevo.',
  too_many_attempts: 'Demasiados intentos. Pide un código nuevo.',
  too_many_codes: 'Pediste demasiados códigos. Intenta de nuevo en una hora.',
  wait_before_resend: 'Espera un minuto antes de pedir otro código.',
  send_failed: 'No pudimos enviar el código. Prueba con otro método.',
  channel_unavailable: 'Ese método no está disponible para tu cuenta.',
  invalid_email: 'Escribe un correo válido.',
  same_email: 'Ese ya es tu correo actual.',
  undeliverable_email: 'Ese correo no puede recibir mensajes. Usa otro.',
  email_taken: 'Ya existe una cuenta con ese correo.',
  verification_expired: 'Pasó mucho tiempo desde la verificación. Empieza de nuevo.',
  weak_password: 'La contraseña debe tener al menos 6 caracteres y sin espacios.',
  invalid_token: 'No pudimos verificar tu cuenta de Apple. Intenta de nuevo.',
  apple_account_mismatch: 'Esa cuenta de Apple no es la de este usuario.',
  network_error: 'Sin conexión. Revisa tu internet e intenta de nuevo.',
};

/**
 * Perfil → General → "Cambiar correo". Dos pasos:
 *  1. Verificar que eres el dueño: código al correo actual, o si ese correo no
 *     recibe correos (relay privado de Apple), por WhatsApp, push o Apple.
 *  2. Código al correo nuevo y confirmar (con contraseña opcional para entrar
 *     con el correo nuevo desde cualquier dispositivo).
 * `appleVerifier` (solo app iOS) devuelve un idToken fresco de Apple.
 */
@Component({
  selector: 'lib-change-email',
  imports: [FormsModule, TranslocoPipe, ButtonComponent, DialogComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog styleClass="max-w-md w-full mx-3" [headerTitle]="'Cambiar correo' | transloco" (close)="onClosed()">
      <div class="flex flex-col gap-4" data-testid="change-email-dialog">
        @switch (step()) {
          @case ('loading') {
            <div class="flex justify-center py-8">
              <ui-icon name="loaderCircle" styleClass="size-6 animate-spin text-primary" />
            </div>
          }

          @case ('load-error') {
            <p class="text-sm text-grey-600">{{ errorMessage() | transloco }}</p>
            <ui-button [label]="'Reintentar' | transloco" (click)="load()" />
          }

          @case ('choose') {
            <p class="text-sm text-grey-600">
              {{ 'Primero confirmamos que eres tú. Tu correo actual es' | transloco }}
              <strong class="text-grey-800 break-all">{{ options()?.email }}</strong>.
            </p>
            @if (options()?.isAppleRelay) {
              <div class="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800" data-testid="apple-relay-note">
                <ui-icon name="info" styleClass="size-4 shrink-0 mt-0.5" />
                <span>{{ 'Es un correo privado de Apple y no recibe nuestros correos. Elige otra forma de recibir el código.' | transloco }}</span>
              </div>
            } @else if (options() && !options()!.emailDeliverable) {
              <div class="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
                <ui-icon name="info" styleClass="size-4 shrink-0 mt-0.5" />
                <span>{{ 'Tu correo actual no puede recibir mensajes. Elige otra forma de recibir el código.' | transloco }}</span>
              </div>
            }

            <div class="flex flex-col gap-2">
              @for (ch of options()?.channels ?? []; track ch.id) {
                <button
                  type="button"
                  class="flex items-center gap-3 rounded-xl border border-grey-200 p-3 text-left hover:border-primary hover:bg-primary-50 transition disabled:opacity-60"
                  [attr.data-testid]="'channel-' + ch.id"
                  [disabled]="busy()"
                  (click)="sendCurrent(ch.id)"
                >
                  <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-primary">
                    <ui-icon [name]="channelIcon(ch.id)" styleClass="size-5" />
                  </span>
                  <span class="flex flex-col">
                    <span class="text-sm font-semibold text-grey-800">{{ channelLabel(ch.id) | transloco }}</span>
                    <span class="text-xs text-grey-500">{{ ch.hint || (channelHint(ch.id) | transloco) }}</span>
                  </span>
                  @if (busy() && pendingChannel() === ch.id) {
                    <ui-icon name="loaderCircle" styleClass="size-4 animate-spin ml-auto text-primary" />
                  }
                </button>
              }
              @if (canUseApple()) {
                <button
                  type="button"
                  class="flex items-center gap-3 rounded-xl border border-grey-200 p-3 text-left hover:border-primary hover:bg-primary-50 transition disabled:opacity-60"
                  data-testid="channel-apple"
                  [disabled]="busy()"
                  (click)="verifyApple()"
                >
                  <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-black text-white">
                    <svg class="size-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.86-.76-1.47.02-2.83.86-3.59 2.17-1.53 2.65-.39 6.57 1.1 8.72.73 1.05 1.6 2.23 2.73 2.19 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.46-.03-.01-2.3-.88-2.3-3.47zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.68-.92 2.67.97.08 1.96-.49 2.56-1.22z"/></svg>
                  </span>
                  <span class="flex flex-col">
                    <span class="text-sm font-semibold text-grey-800">{{ 'Verificar con Apple' | transloco }}</span>
                    <span class="text-xs text-grey-500">{{ 'Vuelve a entrar con tu cuenta de Apple' | transloco }}</span>
                  </span>
                </button>
              }
            </div>

            @if (options() && !hasWhatsApp()) {
              <button
                type="button"
                class="flex items-start gap-2 rounded-lg bg-grey-50 border border-dashed border-grey-300 p-3 text-left text-sm text-grey-600 hover:border-primary"
                data-testid="add-phone-hint"
                (click)="goAddPhone()"
              >
                <ui-icon name="message-circle" styleClass="size-4 shrink-0 mt-0.5 text-primary" />
                <span>
                  {{ '¿Prefieres recibirlo por WhatsApp? Agrega tu teléfono en Datos personales.' | transloco }}
                  <span class="font-semibold text-primary underline">{{ 'Agregar teléfono' | transloco }}</span>
                </span>
              </button>
            }

            @if (!(options()?.channels?.length) && !canUseApple()) {
              <div class="rounded-lg bg-grey-50 border border-grey-200 p-3 text-sm text-grey-600" data-testid="no-channels">
                {{ 'No tenemos otra forma de enviarte el código. Escríbenos y te ayudamos a cambiar tu correo.' | transloco }}
              </div>
              <a class="text-sm font-semibold text-primary underline self-start" [href]="supportUrl()" target="_blank" rel="noopener">
                {{ 'Escribir a soporte por WhatsApp' | transloco }}
              </a>
            }
          }

          @case ('code-current') {
            <p class="text-sm text-grey-600">
              {{ sentToText() | transloco }}
              @if (sentHint()) { <strong class="text-grey-800 break-all">{{ sentHint() }}</strong> }
            </p>
            <input
              class="w-full rounded-lg border border-grey-200 px-3 py-3 text-center text-2xl font-semibold tracking-[0.4em] focus:border-primary focus:outline-none"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              data-testid="code-current"
              [attr.aria-label]="'Código de verificación' | transloco"
              [ngModel]="code()"
              (ngModelChange)="code.set(onlyDigits($event))"
              (keyup.enter)="verifyCurrent()"
            />
            <ui-button [label]="'Verificar' | transloco" [disabled]="code().length !== 6" [isLoading]="busy()" (click)="verifyCurrent()" />
            <div class="flex justify-between text-sm">
              <button type="button" class="text-primary font-medium" (click)="resendCurrent()" [disabled]="busy()">{{ 'Reenviar código' | transloco }}</button>
              <button type="button" class="text-grey-500" (click)="backToChoose()">{{ 'Usar otro método' | transloco }}</button>
            </div>
          }

          @case ('new-email') {
            <div class="flex items-center gap-2 text-sm text-green-700">
              <ui-icon name="circle-check" styleClass="size-4" />
              <span>{{ 'Listo, confirmamos que eres tú.' | transloco }}</span>
            </div>
            <label for="new-email" class="text-sm font-medium text-grey-700">{{ 'Correo nuevo' | transloco }}</label>
            <input
              id="new-email"
              type="email"
              autocomplete="email"
              class="w-full rounded-lg border border-grey-200 px-3 py-2.5 focus:border-primary focus:outline-none"
              data-testid="new-email"
              [ngModel]="newEmail()"
              (ngModelChange)="newEmail.set($event)"
              (keyup.enter)="sendNew()"
            />
            <p class="text-xs text-grey-500">{{ 'Te enviaremos un código a ese correo para confirmarlo.' | transloco }}</p>
            <ui-button [label]="'Enviar código' | transloco" [disabled]="!emailLooksValid()" [isLoading]="busy()" (click)="sendNew()" />
          }

          @case ('code-new') {
            <p class="text-sm text-grey-600">
              {{ 'Escribe el código que enviamos a' | transloco }}
              <strong class="text-grey-800 break-all">{{ newEmail() }}</strong>
            </p>
            <input
              class="w-full rounded-lg border border-grey-200 px-3 py-3 text-center text-2xl font-semibold tracking-[0.4em] focus:border-primary focus:outline-none"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              data-testid="code-new"
              [attr.aria-label]="'Código de verificación' | transloco"
              [ngModel]="code()"
              (ngModelChange)="code.set(onlyDigits($event))"
            />
            @if (!options()?.hasPassword) {
              <div class="flex flex-col gap-2 rounded-lg bg-grey-50 border border-grey-200 p-3">
                <span class="text-sm font-semibold text-grey-800">{{ 'Crea una contraseña (opcional)' | transloco }}</span>
                <span class="text-xs text-grey-500">{{ 'Así podrás entrar con tu correo nuevo y esta contraseña desde cualquier celular o computadora.' | transloco }}</span>
                <input
                  type="password"
                  autocomplete="new-password"
                  class="w-full rounded-lg border border-grey-200 bg-white px-3 py-2.5 focus:border-primary focus:outline-none"
                  data-testid="new-password"
                  [attr.placeholder]="'Contraseña (mínimo 6 caracteres)' | transloco"
                  [ngModel]="password()"
                  (ngModelChange)="password.set($event)"
                />
                <input
                  type="password"
                  autocomplete="new-password"
                  class="w-full rounded-lg border border-grey-200 bg-white px-3 py-2.5 focus:border-primary focus:outline-none"
                  data-testid="new-password-confirm"
                  [attr.placeholder]="'Repite la contraseña' | transloco"
                  [ngModel]="passwordConfirm()"
                  (ngModelChange)="passwordConfirm.set($event)"
                />
                @if (passwordProblem()) {
                  <span class="text-xs text-red-600">{{ passwordProblem()! | transloco }}</span>
                }
              </div>
            }
            <ui-button
              [label]="'Cambiar correo' | transloco"
              [disabled]="code().length !== 6 || !!passwordProblem()"
              [isLoading]="busy()"
              (click)="confirmNew()"
            />
            <div class="flex justify-between text-sm">
              <button type="button" class="text-primary font-medium" (click)="sendNew()" [disabled]="busy()">{{ 'Reenviar código' | transloco }}</button>
              <button type="button" class="text-grey-500" (click)="step.set('new-email'); code.set('')">{{ 'Cambiar el correo' | transloco }}</button>
            </div>
          }

          @case ('done') {
            <div class="flex flex-col items-center text-center gap-3 py-2" data-testid="change-email-done">
              <span class="flex size-14 items-center justify-center rounded-full bg-green-50 text-green-600">
                <ui-icon name="circle-check" styleClass="size-8" />
              </span>
              <p class="text-base font-semibold text-grey-800">{{ 'Tu correo ahora es' | transloco }}</p>
              <p class="text-sm text-grey-700 break-all">{{ newEmail() }}</p>
              @if (passwordWasSet()) {
                <p class="text-xs text-grey-500">{{ 'También puedes entrar con ese correo y tu contraseña nueva.' | transloco }}</p>
              }
            </div>
            <ui-button [label]="'Listo' | transloco" (click)="dialog.hide()" />
          }
        }

        @if (errorMessage() && step() !== 'load-error') {
          <p class="text-sm text-red-600" data-testid="change-email-error">{{ errorMessage() | transloco }}</p>
        }
      </div>
    </ui-dialog>
  `,
})
export class ChangeEmailComponent {
  @ViewChild(DialogComponent, { static: true }) dialog!: DialogComponent;

  private readonly service = inject(EmailChangeService);
  private readonly transloco = inject(TranslocoService);

  /** Solo app iOS: abre "Iniciar sesión con Apple" y devuelve el idToken (null si se cancela). */
  public readonly appleVerifier = input<(() => Promise<string | null>) | null>(null);
  /** Se emite con el correo nuevo cuando el cambio termina. */
  public readonly changed = output<string>();
  /** La persona quiere agregar su teléfono (Datos personales) para recibir el código por WhatsApp. */
  public readonly addPhone = output<void>();

  protected readonly step = signal<Step>('loading');
  protected readonly options = signal<EmailChangeOptions | null>(null);
  protected readonly busy = signal(false);
  protected readonly pendingChannel = signal<EmailChangeChannel | null>(null);
  protected readonly errorMessage = signal('');
  protected readonly requestId = signal('');
  protected readonly sentChannel = signal<EmailChangeChannel | null>(null);
  protected readonly sentHint = signal('');
  protected readonly code = signal('');
  protected readonly newEmail = signal('');
  protected readonly password = signal('');
  protected readonly passwordConfirm = signal('');
  protected readonly passwordWasSet = signal(false);

  protected readonly hasWhatsApp = computed(
    () => !!this.options()?.channels?.some((c) => c.id === 'whatsapp')
  );

  protected goAddPhone(): void {
    this.dialog.hide();
    this.addPhone.emit();
  }

  protected readonly canUseApple = computed(() => !!this.appleVerifier() && !!this.options()?.apple);
  protected readonly emailLooksValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(this.newEmail().trim()));
  protected readonly passwordProblem = computed(() => {
    const p = this.password();
    if (!p && !this.passwordConfirm()) return null;
    if (p.length < 6 || /\s/.test(p)) return 'La contraseña debe tener al menos 6 caracteres y sin espacios.';
    if (p !== this.passwordConfirm()) return 'Las contraseñas no coinciden.';
    return null;
  });
  protected readonly sentToText = computed(() => {
    switch (this.sentChannel()) {
      case 'whatsapp': return 'Escribe el código que te enviamos por WhatsApp al';
      case 'push': return 'Escribe el código que te enviamos en una notificación a la app.';
      default: return 'Escribe el código que enviamos a';
    }
  });

  public open(): void {
    this.reset();
    this.dialog.show();
    void this.load();
  }

  protected async load(): Promise<void> {
    this.step.set('loading');
    this.errorMessage.set('');
    const res = await this.service.options();
    res
      .mapRight((opts) => {
        this.options.set(opts);
        this.step.set('choose');
      })
      .mapLeft((err) => {
        this.errorMessage.set(this.messageFor(err));
        this.step.set('load-error');
      });
  }

  protected async sendCurrent(channel: EmailChangeChannel): Promise<void> {
    this.busy.set(true);
    this.pendingChannel.set(channel);
    this.errorMessage.set('');
    const res = await this.service.sendCurrentCode(channel);
    this.busy.set(false);
    this.pendingChannel.set(null);
    res
      .mapRight((r) => {
        this.requestId.set(r.requestId);
        this.sentChannel.set(r.channel);
        this.sentHint.set(r.hint);
        this.code.set('');
        this.step.set('code-current');
      })
      .mapLeft((err) => this.errorMessage.set(this.messageFor(err)));
  }

  protected resendCurrent(): void {
    const ch = this.sentChannel();
    if (ch) void this.sendCurrent(ch);
  }

  protected async verifyCurrent(): Promise<void> {
    if (this.code().length !== 6 || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    const res = await this.service.verifyCurrentCode(this.requestId(), this.code());
    this.busy.set(false);
    res
      .mapRight(() => {
        this.code.set('');
        this.step.set('new-email');
      })
      .mapLeft((err) => this.errorMessage.set(this.messageFor(err)));
  }

  protected async verifyApple(): Promise<void> {
    const verifier = this.appleVerifier();
    if (!verifier) return;
    this.busy.set(true);
    this.errorMessage.set('');
    try {
      const idToken = await verifier();
      if (!idToken) return;
      const res = await this.service.verifyWithApple(idToken);
      res
        .mapRight((r) => {
          this.requestId.set(r.requestId);
          this.step.set('new-email');
        })
        .mapLeft((err) => this.errorMessage.set(this.messageFor(err)));
    } catch {
      this.errorMessage.set(ERROR_MESSAGES['invalid_token']);
    } finally {
      this.busy.set(false);
    }
  }

  protected async sendNew(): Promise<void> {
    if (!this.emailLooksValid() || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    const email = this.newEmail().trim().toLowerCase();
    this.newEmail.set(email);
    const res = await this.service.sendNewEmailCode(this.requestId(), email);
    this.busy.set(false);
    res
      .mapRight(() => {
        this.code.set('');
        this.step.set('code-new');
      })
      .mapLeft((err) => {
        if (err.code === 'verification_expired' || err.code === 'request_not_found') this.step.set('choose');
        this.errorMessage.set(this.messageFor(err));
      });
  }

  protected async confirmNew(): Promise<void> {
    if (this.code().length !== 6 || this.passwordProblem() || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    const res = await this.service.confirmNewEmail(this.requestId(), this.code(), this.password() || undefined);
    this.busy.set(false);
    res
      .mapRight((r) => {
        this.newEmail.set(r.email);
        this.passwordWasSet.set(r.passwordSet);
        this.step.set('done');
        this.changed.emit(r.email);
      })
      .mapLeft((err) => this.errorMessage.set(this.messageFor(err)));
  }

  protected backToChoose(): void {
    this.code.set('');
    this.errorMessage.set('');
    this.step.set('choose');
  }

  protected onClosed(): void {
    this.reset();
  }

  protected onlyDigits(v: string): string {
    return String(v ?? '').replace(/\D/g, '').slice(0, 6);
  }

  protected channelIcon(id: EmailChangeChannel): string {
    return id === 'email' ? 'mail' : id === 'whatsapp' ? 'message-circle' : 'bell';
  }
  protected channelLabel(id: EmailChangeChannel): string {
    return id === 'email' ? 'Código a mi correo actual' : id === 'whatsapp' ? 'Código por WhatsApp' : 'Notificación en la app';
  }
  protected channelHint(id: EmailChangeChannel): string {
    return id === 'push' ? 'Te llega a tu celular con la app de CatalogoHoy' : '';
  }

  protected supportUrl(): string {
    const text = this.transloco.translate('Hola, quiero cambiar el correo de mi cuenta de CatalogoHoy. Mi correo actual es') +
      ` ${this.options()?.email ?? ''}`;
    return `https://wa.me/${SUPPORT_WA}?text=${encodeURIComponent(text)}`;
  }

  private messageFor(err: EmailChangeError): string {
    if (err.code === 'invalid_code' && typeof err.attemptsLeft === 'number') {
      return err.attemptsLeft > 0
        ? `${this.transloco.translate('El código no es correcto.')} ${this.transloco.translate('Intentos restantes:')} ${err.attemptsLeft}`
        : ERROR_MESSAGES['too_many_attempts'];
    }
    return ERROR_MESSAGES[err.code] ?? 'Algo salió mal. Intenta de nuevo.';
  }

  private reset(): void {
    this.step.set('loading');
    this.options.set(null);
    this.busy.set(false);
    this.pendingChannel.set(null);
    this.errorMessage.set('');
    this.requestId.set('');
    this.sentChannel.set(null);
    this.sentHint.set('');
    this.code.set('');
    this.newEmail.set('');
    this.password.set('');
    this.passwordConfirm.set('');
    this.passwordWasSet.set(false);
  }
}
