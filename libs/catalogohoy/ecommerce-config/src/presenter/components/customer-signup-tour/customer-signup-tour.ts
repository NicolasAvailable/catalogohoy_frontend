import { Component, computed, input, output, signal, viewChild } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonComponent, DialogComponent, IconComponent } from '@ui';

interface SignupTourStep {
  title: string;
  description: string;
  video: string;
}

const STEPS: SignupTourStep[] = [
  {
    title: 'Tus clientes se registran en tu catálogo',
    description:
      'Aparece el botón "Mi cuenta" arriba. Tu cliente escribe su correo, le llega un código y listo: sin contraseñas.',
    video: '/tours/customer-signup/1.mp4',
  },
  {
    title: 'Compran más rápido',
    description:
      'La próxima vez el checkout se llena solo con sus datos, y puede ver sus pedidos y en qué estado van.',
    video: '/tours/customer-signup/2.mp4',
  },
  {
    title: 'Arma tu base de clientes',
    description:
      'Cada persona que se registra queda en Clientes con su correo y WhatsApp, marcada "Con cuenta". Apagado, tu catálogo funciona igual que hoy.',
    video: '/tours/customer-signup/3.mp4',
  },
];

/** localStorage: el dueño ya vio el paso a paso (después solo queda el switch). */
const SEEN_KEY = 'chy_customer_signup_tour_seen';

/**
 * Paso a paso para activar el registro de clientes (CAT-239): 3 pantallas con un
 * clip cada una, la última termina en "Activar registro". Mismo estilo que los
 * modales de bienvenida por sección. Se usa en Clientes y en Editar catálogo.
 */
@Component({
  selector: 'app-customer-signup-tour',
  imports: [DialogComponent, ButtonComponent, IconComponent, TranslocoPipe],
  template: `
    <ui-dialog
      #dialog
      [showHeader]="false"
      styleClass="signup-tour w-[30rem]! max-w-[94vw]!"
      (close)="onClose()"
    >
      @let s = step();
      <div class="flex flex-col gap-4 pt-5" data-testid="signup-tour">
        <div class="flex items-start gap-3">
          <h2 class="flex-1 text-lg font-bold leading-snug text-grey-800" data-testid="signup-tour-title">
            {{ s.title | transloco }}
          </h2>
          <button
            type="button"
            class="-mr-1 -mt-1 shrink-0 rounded-lg p-1.5 text-grey-400 hover:bg-grey-50 hover:text-grey-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-300"
            [attr.aria-label]="'Cerrar' | transloco"
            (click)="dialog.hide()"
          >
            <ui-icon name="x" styleClass="w-5 h-5" />
          </button>
        </div>

        <div class="relative overflow-hidden rounded-xl border border-grey-100 bg-grey-25 aspect-[16/10]">
          @if (!videoFailed()) {
            @for (v of [s.video]; track v) {
              <video
                class="h-full w-full object-cover"
                [src]="v"
                autoplay
                muted
                loop
                playsinline
                preload="auto"
                disablepictureinpicture
                [attr.aria-label]="s.title | transloco"
                data-testid="signup-tour-video"
                (error)="videoFailed.set(true)"
              ></video>
            }
          } @else {
            <div class="flex h-full w-full items-center justify-center text-primary-500">
              <ui-icon name="user-round" styleClass="w-10 h-10" />
            </div>
          }
        </div>

        <p class="text-sm leading-relaxed text-grey-600" data-testid="signup-tour-description">
          {{ s.description | transloco }}
        </p>

        <div class="flex items-center gap-3 border-t border-grey-100 pt-4">
          <div class="flex flex-1 items-center gap-1.5" aria-hidden="true">
            @for (x of steps; track $index) {
              <span
                class="h-1.5 rounded-full transition-all duration-300"
                [class]="$index === index() ? 'w-6 bg-primary-500' : 'w-1.5 bg-grey-200'"
              ></span>
            }
          </div>
          @if (isLast()) {
            <ui-button
              [label]="'Ahora no' | transloco"
              variant="outlined"
              severity="secondary"
              size="small"
              [fluid]="false"
              data-testid="signup-tour-later"
              (click)="dialog.hide()"
            />
            <ui-button
              [label]="(locked() ? 'Mejorar plan' : 'Activar registro') | transloco"
              size="small"
              [fluid]="false"
              [isLoading]="activating()"
              data-testid="signup-tour-activate"
              (click)="activate.emit()"
            />
          } @else {
            @if (index() > 0) {
              <ui-button
                [label]="'Volver' | transloco"
                variant="outlined"
                severity="secondary"
                size="small"
                [fluid]="false"
                (click)="go(-1)"
              />
            }
            <ui-button
              [label]="'Siguiente' | transloco"
              size="small"
              [fluid]="false"
              data-testid="signup-tour-next"
              (click)="go(1)"
            />
          }
        </div>
      </div>
    </ui-dialog>
  `,
  styles: `
    :host ::ng-deep .signup-tour .p-dialog-content {
      padding-bottom: 1.25rem;
    }
  `,
})
export class CustomerSignupTourComponent {
  /** Muestra el spinner en "Activar registro" mientras se guarda. */
  public readonly activating = input(false);
  /** El plan no lo incluye: el botón final dice "Mejorar plan". */
  public readonly locked = input(false);
  /** El dueño tocó el botón de la última pantalla (activar o mejorar plan). */
  public readonly activate = output<void>();

  private readonly dialog = viewChild.required<DialogComponent>('dialog');

  protected readonly steps = STEPS;
  protected readonly index = signal(0);
  protected readonly videoFailed = signal(false);
  protected readonly step = computed(() => STEPS[this.index()]);
  protected readonly isLast = computed(() => this.index() === STEPS.length - 1);

  /** true si el dueño ya pasó por el paso a paso en este navegador. */
  static wasSeen(): boolean {
    try {
      return localStorage.getItem(SEEN_KEY) === '1';
    } catch {
      return false;
    }
  }

  show(): void {
    this.index.set(0);
    this.videoFailed.set(false);
    this.dialog().show();
  }

  hide(): void {
    this.dialog().hide();
  }

  protected go(delta: number): void {
    this.videoFailed.set(false);
    this.index.update((i) => Math.min(STEPS.length - 1, Math.max(0, i + delta)));
  }

  protected onClose(): void {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* modo privado: no pasa nada, se vuelve a mostrar */
    }
  }
}
