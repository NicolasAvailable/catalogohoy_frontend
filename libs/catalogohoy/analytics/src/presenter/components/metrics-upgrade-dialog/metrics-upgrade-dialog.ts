import { Component, computed, inject, input, viewChild } from '@angular/core';
import { MetricsRequiredPlan } from '../../../domain';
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
      <!-- Sin header, PrimeNG deja el contenido sin padding arriba: pt-7 iguala el de abajo. -->
      <div class="flex flex-col gap-5 px-2 pb-2 pt-7" data-testid="metrics-upgrade-dialog">
        <div class="flex items-start justify-between gap-3">
          <h3 class="text-xl font-bold text-grey-800 leading-snug">
            {{ (requires() === 'pro' ? 'Esta parte de Métricas es del plan Pro' : 'Para ver las métricas de tu catálogo, necesitas mejorar tu plan') | transloco }}
          </h3>
          <button type="button" class="p-1 rounded-md hover:bg-grey-50 cursor-pointer" (click)="close()" [attr.aria-label]="'Cerrar' | transloco">
            <ui-icon name="x" styleClass="size-5 text-grey-400" />
          </button>
        </div>

        <div class="flex items-center gap-3 rounded-xl border border-primary-100 bg-primary-50 px-4 py-3">
          <ui-icon name="bar-chart-3" styleClass="size-6 text-primary-500 shrink-0" />
          <div>
            @if (requires() === 'pro') {
            <p class="text-sm font-semibold text-primary-700">{{ 'Visión general y Productos, desde el plan Pro' | transloco }}</p>
            <p class="text-xs text-primary-600">{{ 'Tu plan Básico ya incluye Ventas y Visitas. Sin permanencia mínima.' | transloco }}</p>
            } @else {
            <p class="text-sm font-semibold text-primary-700">{{ 'Ventas y Visitas desde el plan Básico' | transloco }}</p>
            <p class="text-xs text-primary-600">{{ 'Todas las métricas desde el plan Pro. Sin permanencia mínima.' | transloco }}</p>
            }
          </div>
        </div>

        <div class="flex flex-col gap-2.5">
          <p class="text-sm font-medium text-grey-600">{{ 'Con tu plan vas a ver:' | transloco }}</p>
          @for (b of benefits(); track b) {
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

  readonly requires = input<MetricsRequiredPlan>('paid');

  protected readonly benefits = computed(() =>
    this.requires() === 'pro'
      ? [
          'Visitas, órdenes, facturación y conversión comparadas con el periodo anterior',
          'A qué hora entran más tus clientes',
          'Productos más vendidos, más vistos y ganancia por producto',
          'Stock parado: lo que tienes en inventario sin vender',
        ]
      : [
          'Cuántas personas visitan tu catálogo y a qué hora entran más',
          'Ventas, ganancia y ticket promedio comparados con el periodo anterior',
          'Productos más vendidos, más vistos y stock parado',
          'Tus mejores clientes y de dónde llegan tus visitas',
        ]
  );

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
