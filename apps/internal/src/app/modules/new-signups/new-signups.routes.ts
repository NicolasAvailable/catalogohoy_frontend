import { Route } from '@angular/router';

export const newSignupsRoutes: Route[] = [
  {
    path: '',
    loadComponent: () => import('./new-signups').then((m) => m.NewSignups),
  },
];
