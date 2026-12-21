import { Component, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { DatepickerComponent, IconComponent } from '@ui';
import { MetricsPreset, OrderMetricsPeriodStore } from '../../../infrastructure/order-metrics-period.store';

/** Selector de periodo de Métricas (Hoy / 7 / 30 / 90 días / rango). Escribe en
 *  `OrderMetricsPeriodStore`, que comparten todas las pestañas. */
@Component({
  selector: 'lib-metrics-period-picker',
  standalone: true,
  imports: [FormsModule, TranslocoPipe, DatepickerComponent, IconComponent],
  template: `
    <div class="flex items-center gap-2 flex-wrap" data-testid="metrics-period">
      <span class="text-sm font-semibold text-grey-500 mr-1">{{ 'Periodo:' | transloco }}</span>
      @for (p of presets; track p.key) {
      <button
        type="button"
        (click)="period.setPreset(p.key)"
        [attr.aria-pressed]="period.preset() === p.key"
        [class]="
          'px-3 py-1.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap border ' +
          (period.preset() === p.key
            ? 'bg-primary-500 text-white border-primary-500'
            : 'bg-white text-grey-700 border-grey-200 hover:bg-grey-50')
        "
      >
        {{ p.label | transloco }}
      </button>
      }
      @if (period.preset() === 'custom') {
      <div class="flex items-center gap-2">
        <ui-datepicker
          [ngModel]="period.customFrom()"
          (ngModelChange)="period.customFrom.set($event)"
          dateFormat="dd/mm/yy"
          mode="single"
          size="small"
          [placeholder]="'Desde' | transloco"
          styleClass="w-36 order-filter-datepicker"
        />
        <span class="text-grey-400">—</span>
        <ui-datepicker
          [ngModel]="period.customTo()"
          (ngModelChange)="period.customTo.set($event)"
          dateFormat="dd/mm/yy"
          mode="single"
          size="small"
          [placeholder]="'Hasta' | transloco"
          styleClass="w-36 order-filter-datepicker"
        />
      </div>
      }
      @if (loading()) {
      <ui-icon name="loader-circle" styleClass="size-4 text-grey-300 animate-spin" />
      }
    </div>
  `,
})
export class MetricsPeriodPickerComponent {
  protected readonly period = inject(OrderMetricsPeriodStore);
  readonly loading = input(false);

  protected readonly presets: { key: MetricsPreset; label: string }[] = [
    { key: 'today', label: 'Hoy' },
    { key: 'last_7', label: '7 días' },
    { key: 'last_30', label: '30 días' },
    { key: 'last_90', label: '90 días' },
    { key: 'custom', label: 'Personalizado' },
  ];
}
