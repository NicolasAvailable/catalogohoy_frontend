import { Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonComponent } from '../button';
import { ToddComponent, ToddPose } from '../todd/todd';

/**
 * Full-height empty-state for premium-gated modules (Equipo, Analíticas, Vendedores).
 * Free-plan users can enter the route but see this instead of the feature,
 * with a single CTA that takes them to the plans page.
 */
@Component({
  selector: 'ui-premium-upgrade-prompt',
  standalone: true,
  imports: [ToddComponent, ButtonComponent, TranslocoPipe],
  template: `
    <div
      class="flex flex-col items-center justify-center gap-6 py-20 px-6 text-center"
    >
      <ui-todd [pose]="pose()" [size]="200" />
      <div class="flex flex-col gap-2 max-w-md">
        <h2 class="text-2xl font-bold text-grey-800">{{ title() | transloco }}</h2>
        <p class="text-base text-grey-400">{{ description() | transloco }}</p>
      </div>
      <ui-button
        [label]="'Mejorar plan' | transloco"
        icon="sparkles"
        severity="primary"
        [fluid]="false"
        (click)="goToPlans()"
      />
    </div>
  `,
})
export class PremiumUpgradePromptComponent {
  private readonly router = inject(Router);

  public readonly title = input('Este módulo es premium');
  public readonly description = input(
    'Mejora tu plan para desbloquear esta funcionalidad y sacarle el máximo provecho a tu catálogo.'
  );
  /** Pose de Todd que acompaña al mensaje. */
  public readonly pose = input<ToddPose>('apps-idea');

  protected goToPlans(): void {
    this.router.navigate(['/admin/plans']);
  }
}
