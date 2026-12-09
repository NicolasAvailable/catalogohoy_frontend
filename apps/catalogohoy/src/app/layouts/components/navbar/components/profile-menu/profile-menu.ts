import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  inject,
  output,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthenticationService } from '@catalogohoy/auth';
import {
  clearNativeSlug,
  isNativeApp,
  PosthogService,
  RevenueCatService,
} from '@catalogohoy/core';
import { PlanStore } from '@catalogohoy/plan';
import { CreditsStore } from '@catalogohoy/product';
import { ProfileStore } from '@catalogohoy/profile';
import {
  ConfirmDialogService,
  IconComponent,
  MenuComponent,
} from '@ui';

@Component({
  selector: 'app-profile-menu',
  imports: [DatePipe, RouterLink, MenuComponent, IconComponent, TranslocoPipe],
  templateUrl: './profile-menu.html',
  styleUrl: './profile-menu.css',
})
export class ProfileMenu {
  public readonly menu = viewChild<MenuComponent>('profileMenu');
  protected readonly planStore = inject(PlanStore);
  protected readonly palette = this.planStore.currentPlanPalette;
  /** Saldo de créditos de IA (para mostrarlo en el dropdown en móvil). */
  protected readonly credits = inject(CreditsStore);
  /** Datos del usuario (nombre, email, foto) para el bloque de identidad. */
  protected readonly profileStore = inject(ProfileStore);
  private readonly auth = inject(AuthenticationService);
  private readonly posthog = inject(PosthogService);
  private readonly confirm = inject(ConfirmDialogService);
  private readonly revenueCat = inject(RevenueCatService);
  /** El navbar conecta esto con el diálogo de compra del CreditsWidget. */
  public readonly buyCredits = output<void>();

  protected readonly summary = computed(() => {
    const plan = this.planStore.currentPlan();
    const isFree = this.planStore.isFreePlan();
    const expired = this.planStore.isPlanExpired();
    const days = this.planStore.daysUntilExpiration();
    const expiresAt = this.planStore.planExpiresAt();

    if (!plan) return null;
    // El label/sub son keys de transloco (convención key-as-text); el template
    // las traduce con `| transloco: params` — las partes dinámicas van en params.
    const label = 'Plan {name}';
    const labelParams = { name: plan.name };
    if (isFree) {
      return { label, labelParams, sub: 'Mejorá tu plan', subParams: {}, state: 'free' as const, expiresAt: null };
    }
    if (expired) {
      return { label, labelParams, sub: 'Vencido', subParams: {}, state: 'expired' as const, expiresAt };
    }
    const sub =
      days === null
        ? 'Activo'
        : days <= 0
          ? 'Vence hoy'
          : days === 1
            ? 'Vence mañana'
            : 'Vence en {days} días';
    return { label, labelParams, sub, subParams: { days }, state: 'active' as const, expiresAt };
  });

  /** Inicial para el avatar cuando el usuario no tiene foto. */
  protected readonly initial = computed(() => {
    const name = this.profileStore.profile().name?.trim();
    return (name?.[0] ?? '?').toUpperCase();
  });

  public close(): void {
    this.menu()?.hide();
  }

  /** Abre el diálogo de compra (el navbar lo conecta con el CreditsWidget). */
  public onBuyCredits(): void {
    this.close();
    this.buyCredits.emit();
  }

  /** Cierra sesión (mismo flujo que el sidebar: confirma → limpia → redirige). */
  public logout(): void {
    this.close();
    this.confirm
      .warning({
        headerLabel: '¿Cerrar sesión?',
        contentLabel: '¿Estás seguro que deseas cerrar sesión?',
        acceptLabel: 'Cerrar sesión',
        rejectLabel: 'Cancelar',
      })
      .subscribe((result) => {
        if (result.isRight()) {
          this.posthog.reset();
          this.auth.logout().then(async () => {
            if (isNativeApp()) {
              // En nativo no hay auth.catalogohoy.com (saldría del shell):
              // limpiamos el slug cacheado y hard-reload al login in-app
              // (re-scopea todos los stores, igual que el post-login nativo).
              // Esperar al SDK antes del reload: si no, el logOut nativo puede
              // terminar después del siguiente login y dejarlo anónimo.
              await this.revenueCat.logOut();
              clearNativeSlug();
              window.location.href = '/login';
            } else {
              window.location.href = 'https://auth.catalogohoy.com';
            }
          });
        }
      });
  }
}
