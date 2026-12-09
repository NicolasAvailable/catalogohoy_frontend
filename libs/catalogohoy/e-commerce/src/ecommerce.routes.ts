import { Route } from '@angular/router';
import { ECommerce } from './presenter';

export const ecommerceRoutes: Route[] = [
  {
    path: '',
    component: ECommerce,
    children: [
      {
        path: '',
        loadComponent: () => import('./presenter/views/catalog/catalog'),
      },
      {
        // Link de vendedor (CAT-87): mismo catálogo; el shell atribuye la
        // visita al vendedor y deja la URL en la portada.
        path: 'v/:seller',
        loadComponent: () => import('./presenter/views/catalog/catalog'),
      },
      {
        path: 'product/:id',
        loadComponent: () =>
          import('./presenter/views/product-detail/product-detail'),
      },
      {
        path: 'checkout',
        loadComponent: () => import('./presenter/views/checkout/checkout'),
      },
      {
        // "Mi cuenta" del comprador (CAT-239): entrar con código al correo,
        // datos guardados y pedidos.
        path: 'cuenta',
        loadComponent: () => import('./presenter/views/account/account'),
      },
      {
        path: 'order/:id/invoice',
        loadComponent: () => import('./presenter/views/invoice/invoice'),
      },
    ],
  },
];
