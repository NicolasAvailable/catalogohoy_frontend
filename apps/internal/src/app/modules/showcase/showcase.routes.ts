import { Route } from '@angular/router';

export const showcaseRoutes: Route[] = [
  {
    path: '',
    loadComponent: () => import('./showcase').then((m) => m.Showcase),
  },
];
