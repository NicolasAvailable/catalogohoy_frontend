import { Component } from '@angular/core';
import { OrderMetricsComponent } from '@catalogohoy/order';

/** Métricas → Ventas y clientes (antes, la pestaña Métricas de Órdenes). */
@Component({
  selector: 'lib-metrics-sales',
  standalone: true,
  imports: [OrderMetricsComponent],
  template: `<lib-order-metrics section="sales" />`,
})
export class MetricsSalesComponent {}
