import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { PosthogService, SupabaseClientProvider } from '@catalogohoy/core';
import { environment } from '@catalogohoy/env';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonComponent, DialogComponent, IconComponent } from '@ui';
import { filter, map, startWith } from 'rxjs';
import { findSectionTour, SectionTour, sectionTourKey } from './section-tours';

/** Cache local de "visto" (por usuario) para no consultar la RPC en cada navegación. */
const localSeenKey = (uid: string, key: string) => `chy_seen_${key}_${uid}`;

/**
 * Modal de bienvenida por sección: la primera vez que el usuario entra a una
 * sección registrada en {@link SECTION_TOURS} le explica en 2-3 pasos cómo
 * funciona, con un clip corto por paso. Vive en el shell del admin (`app-base`)
 * y escucha la navegación.
 *
 * El "visto" es por usuario autenticado y entre dispositivos, con las mismas RPC
 * de los anuncios (`has_seen_announcement` / `mark_announcement_seen`), y se
 * cachea en localStorage. Cerrar con la X, Esc o el fondo también cuenta como visto.
 */
@Component({
  selector: 'app-section-tour',
  imports: [DialogComponent, ButtonComponent, IconComponent, TranslocoPipe],
  template: `
    <ui-dialog
      #dialog
      [showHeader]="false"
      styleClass="section-tour w-[30rem]! max-w-[94vw]!"
      (close)="onClose()"
    >
      @if (tour(); as t) {
        @let s = step();
        <div class="flex flex-col gap-4 pt-5" data-testid="section-tour">
          <div class="flex items-start gap-3">
            <h2 class="flex-1 text-lg font-bold leading-snug text-grey-800" data-testid="section-tour-title">
              {{ s.title | transloco }}
            </h2>
            <button
              type="button"
              class="-mr-1 -mt-1 shrink-0 rounded-lg p-1.5 text-grey-400 hover:bg-grey-50 hover:text-grey-700 focus:outline-none focus-visible:bg-grey-50 focus-visible:text-grey-700"
              [attr.aria-label]="'Cerrar' | transloco"
              (click)="dialog.hide()"
            >
              <ui-icon name="x" styleClass="w-5 h-5" />
            </button>
          </div>

          <div class="relative overflow-hidden rounded-xl border border-grey-100 bg-grey-25 aspect-[16/10]">
            @if (!videoFailed()) {
              <!-- Clip en bucle, sin audio. El key por paso fuerza a recargar el video. -->
              @for (v of [s.video]; track v) {
                <video
                  class="h-full w-full object-cover"
                  [src]="v"
                  autoplay
                  muted
                  [muted]="true"
                  loop
                  playsinline
                  preload="auto"
                  disablepictureinpicture
                  [attr.aria-label]="s.title | transloco"
                  data-testid="section-tour-video"
                  (error)="videoFailed.set(true)"
                  (loadeddata)="play($event)"
                ></video>
              }
            } @else {
              <div class="flex h-full w-full items-center justify-center text-primary-500">
                <ui-icon name="sparkles" styleClass="w-10 h-10" />
              </div>
            }
          </div>

          <div class="flex flex-col gap-1.5">
            <p class="text-sm leading-relaxed text-grey-600" data-testid="section-tour-description">
              {{ s.description | transloco }}
            </p>
            @if (s.helpArticle) {
              <a
                class="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary-600 hover:underline"
                [href]="helpUrl + '/a/' + s.helpArticle"
                target="_blank"
                rel="noopener"
              >
                {{ 'Saber más' | transloco }}
                <ui-icon name="external-link" styleClass="w-3.5 h-3.5" />
              </a>
            }
          </div>

          <div class="flex items-center gap-3 border-t border-grey-100 pt-4">
            <div class="flex flex-1 items-center gap-1.5" aria-hidden="true">
              @for (x of t.steps; track $index) {
                <span
                  class="h-1.5 rounded-full transition-all duration-300"
                  [class]="$index === index() ? 'w-6 bg-primary-500' : 'w-1.5 bg-grey-200'"
                ></span>
              }
            </div>
            @if (index() > 0) {
              <ui-button
                [label]="'Volver' | transloco"
                variant="outlined"
                severity="secondary"
                size="small"
                [fluid]="false"
                (click)="prev()"
              />
            }
            <ui-button
              [label]="(isLast() ? 'Entendido' : 'Siguiente') | transloco"
              size="small"
              [fluid]="false"
              data-testid="section-tour-next"
              (click)="next()"
            />
          </div>
        </div>
      }
    </ui-dialog>
  `,
  styles: `
    :host ::ng-deep .section-tour .p-dialog-content {
      padding-bottom: 1.25rem;
    }
  `,
})
export class SectionTourComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly posthog = inject(PosthogService);
  private readonly supabase = SupabaseClientProvider.getInstance();

  private readonly dialog = viewChild.required<DialogComponent>('dialog');

  protected readonly helpUrl = environment.helpGuideUrl;
  protected readonly tour = signal<SectionTour | null>(null);
  protected readonly index = signal(0);
  protected readonly videoFailed = signal(false);
  protected readonly step = computed(
    () => this.tour()?.steps[this.index()] ?? { title: '', description: '', video: '' }
  );
  protected readonly isLast = computed(
    () => this.index() === (this.tour()?.steps.length ?? 1) - 1
  );

  /** Navegación en curso al chequear: si el usuario ya se fue, no abrir. */
  private checking = 0;
  private finished = false;
  private uid = '';

  ngOnInit(): void {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        map((e) => e.urlAfterRedirects),
        startWith(this.router.url),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((url) => this.maybeShow(url));
  }

  private async maybeShow(url: string): Promise<void> {
    const tour = findSectionTour(url);
    const run = ++this.checking;
    if (!tour || this.dialog().isOpen()) return;
    try {
      const {
        data: { session },
      } = await this.supabase.auth.getSession();
      const uid = session?.user?.id;
      if (!uid) return;
      const key = sectionTourKey(tour);
      if (localStorage.getItem(localSeenKey(uid, key))) return;
      const { data, error } = await this.supabase.rpc('has_seen_announcement', { p_key: key });
      if (error) return; // ante la duda, no molestar
      if (data === true) {
        localStorage.setItem(localSeenKey(uid, key), '1');
        return;
      }
      // Si mientras tanto navegó a otra parte, no abrir sobre otra sección.
      if (run !== this.checking || this.dialog().isOpen()) return;
      this.open(tour, uid);
    } catch {
      /* sin conexión o sesión: no mostrar */
    }
  }

  private open(tour: SectionTour, uid: string): void {
    this.uid = uid;
    this.finished = false;
    this.index.set(0);
    this.videoFailed.set(false);
    this.tour.set(tour);
    this.dialog().show();
    this.posthog.capture('section_tour_shown', { section: tour.id });
  }

  /** Angular crea el <video> por DOM: el atributo `muted` no fija la propiedad, y
   *  sin ella Chrome/Safari bloquean el autoplay si no hubo un toque antes (p. ej.
   *  al entrar a la sección recargando). Se fuerza mudo y se arranca a mano. */
  protected play(event: Event): void {
    const video = event.target as HTMLVideoElement;
    video.muted = true;
    video.play().catch(() => undefined);
  }

  protected next(): void {
    if (this.isLast()) {
      this.finished = true;
      this.dialog().hide();
      return;
    }
    this.videoFailed.set(false);
    this.index.update((i) => i + 1);
  }

  protected prev(): void {
    this.videoFailed.set(false);
    this.index.update((i) => Math.max(0, i - 1));
  }

  /** Se cerró (Entendido, X, Esc o el fondo): queda visto para este usuario. */
  protected onClose(): void {
    const tour = this.tour();
    if (!tour) return;
    const key = sectionTourKey(tour);
    if (this.uid) localStorage.setItem(localSeenKey(this.uid, key), '1');
    this.supabase.rpc('mark_announcement_seen', { p_key: key }).then(
      () => undefined,
      () => undefined
    );
    this.posthog.capture(this.finished ? 'section_tour_completed' : 'section_tour_dismissed', {
      section: tour.id,
      step: this.index() + 1,
      steps: tour.steps.length,
    });
  }
}
