import { Route } from '@angular/router';

/** /admin/metrics/* — sección Métricas (Visión general, Ventas y clientes,
 *  Productos, Visitas). Reemplaza a /admin/analytics y a la pestaña Métricas
 *  de Órdenes. */
export const METRICS_ROUTES: Route[] = [
  {
    path: '',
    loadComponent: () => import('./views/metrics-shell/metrics-shell').then((c) => c.MetricsShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'overview' },
      {
        path: 'overview',
        title: 'Métricas · Visión general',
        loadComponent: () => import('./views/metrics-overview/metrics-overview').then((c) => c.MetricsOverviewComponent),
      },
      {
        path: 'sales',
        title: 'Métricas · Ventas y clientes',
        loadComponent: () => import('./views/metrics-sales/metrics-sales').then((c) => c.MetricsSalesComponent),
      },
      {
        path: 'products',
        title: 'Métricas · Productos',
        loadComponent: () => import('./views/metrics-products/metrics-products').then((c) => c.MetricsProductsComponent),
      },
      {
        path: 'visits',
        title: 'Métricas · Visitas',
        loadComponent: () => import('./views/analytics-view/analytics-view').then((c) => c.AnalyticsViewComponent),
      },
      { path: '**', redirectTo: 'overview' },
    ],
  },
];
