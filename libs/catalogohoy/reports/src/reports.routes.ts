import { Route } from '@angular/router';
import { teamPermissionGuard } from '@catalogohoy/teams';

export const REPORTS_ADMIN_ROUTES: Route[] = [
  {
    path: '',
    loadComponent: () => import('./presenter/list/list'),
  },
  {
    path: 'new',
    // Extra guard: only members with reportes:create can reach the form.
    canActivate: [teamPermissionGuard('reportes', 'create')],
    loadComponent: () => import('./presenter/create/create'),
  },
  {
    // Ventas por producto en vivo (quién compró cada producto). Va antes de
    // ':id' para que "products" no se tome como id de reporte.
    path: 'products',
    loadComponent: () => import('./presenter/product-sales/product-sales'),
  },
  {
    path: ':id',
    loadComponent: () => import('./presenter/detail/detail'),
  },
];

export const REPORTS_PUBLIC_ROUTES: Route[] = [
  {
    path: ':token',
    loadComponent: () => import('./presenter/public-detail/public-detail'),
  },
];
