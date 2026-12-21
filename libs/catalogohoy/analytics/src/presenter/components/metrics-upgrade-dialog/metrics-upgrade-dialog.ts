import { Component, inject, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { ButtonComponent, DialogComponent, IconComponent } from '@ui';

/** Modal "mejora tu plan" al tocar un candado de Métricas en plan gratis. */
@Component({
  selector: 'lib-metrics-upgrade-dialog',
  standalone: true,
  imports: [DialogComponent, ButtonComponent, IconComponent, TranslocoPipe],
  template: `
    <ui-dialog styleClass="max-w-lg w-full" [showHeader]="false">
      <div class="flex flex-col gap-5 p-2" data-testid="metrics-upgrade-dialog">
        <div class="flex items-start justify-between gap-3">
          <h3 class="text-xl font-bold text-grey-800 leading-snug">
            {{ 'Para ver las métricas de tu catálogo, necesitas mejorar tu plan' | transloco }}
          </h3>
          <button type="button" class="p-1 rounded-md hover:bg-grey-50 cursor-pointer" (click)="close()" [attr.aria-label]="'Cerrar' | transloco">
            <ui-icon name="x" styleClass="size-5 text-grey-400" />
          </button>
        </div>

        <div class="flex items-center gap-3 rounded-xl border border-primary-100 bg-primary-50 px-4 py-3">
          <ui-icon name="bar-chart-3" styleClass="size-6 text-primary-500 shrink-0" />
          <div>
            <p class="text-sm font-semibold text-primary-700">{{ 'Métricas incluidas en todos los planes pagos' | transloco }}</p>
            <p class="text-xs text-primary-600">{{ 'Desde el plan Básico. Sin permanencia mínima.' | transloco }}</p>
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          <p class="text-sm font-medium text-grey-600">{{ 'Con tu plan vas a ver:' | transloco }}</p>
          @for (b of benefits; track b) {
          <div class="flex items-center gap-2.5 text-sm text-grey-700">
            <ui-icon name="circle-check" styleClass="size-4 text-emerald-500 shrink-0" />
            {{ b | transloco }}
          </div>
          }
        </div>

        <div class="flex gap-2 justify-end">
          <ui-button [label]="'Ahora no' | transloco" variant="outlined" severity="contrast" [fluid]="false" (click)="close()" />
          <ui-button [label]="'Ver planes' | transloco" icon="crown" [fluid]="false" (click)="goToPlans()" />
        </div>
      </div>
    </ui-dialog>
  `,
})
export class MetricsUpgradeDialogComponent {
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required(DialogComponent);

  protected readonly benefits = [
    'Cuántas personas visitan tu catálogo y a qué hora entran más',
    'Ventas, ganancia y ticket promedio comparados con el periodo anterior',
    'Productos más vendidos y más vistos',
    'Tus mejores clientes y de dónde llegan tus visitas',
  ];

  show(): void {
    this.dialog().show();
  }

  close(): void {
    this.dialog().hide();
  }

  goToPlans(): void {
    this.dialog().hide();
    this.router.navigate(['/admin/plans']);
  }
}
