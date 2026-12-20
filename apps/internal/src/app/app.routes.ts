import { Route } from '@angular/router';
import { authGuard, guestGuard } from './modules/auth/auth.guard';

export const appRoutes: Route[] = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./modules/auth/login'),
  },
  {
    // "Resumen" en ventana estilo macOS, sin menú: lista para sacar la captura.
    path: 'captura',
    canActivate: [authGuard],
    data: { captureMode: true },
    loadComponent: () =>
      import('./modules/showcase/showcase').then((m) => m.Showcase),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layouts/layout').then((m) => m.default),
    loadChildren: () =>
      import('./modules/internal.routes').then((m) => m.internalRoutes),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
