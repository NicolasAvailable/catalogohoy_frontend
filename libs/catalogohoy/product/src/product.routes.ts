import { Route } from '@angular/router';
import { Product } from './presenter';

export const productRoutes: Route[] = [
  {
    path: '',
    component: Product,
    children: [
      {
        path: '',
        loadComponent: () => import('./presenter/views/list/list'),
      },
      {
        path: 'create',
        loadComponent: () => import('./presenter/views/save/save'),
      },
      {
        // Edición masiva tipo Excel (CAT-76). Avisa antes de salir con cambios
        // sin guardar.
        path: 'bulk-edit',
        loadComponent: () => import('./presenter/views/bulk-edit/bulk-edit'),
        canDeactivate: [(c: { canLeave?: () => boolean }) => c.canLeave?.() ?? true],
      },
      {
        // Descuentos (pedido de Gaby, 2026-12-14): descuento masivo a todo el
        // catálogo o por categorías + lista de productos en oferta.
        path: 'discounts',
        title: 'Descuentos',
        loadComponent: () => import('./presenter/views/discounts/discounts'),
      },
      {
        // Formulario de un descuento (estilo TakeApp): `new?type=code` crea,
        // `:id` edita.
        path: 'discounts/new',
        title: 'Crear descuento',
        loadComponent: () => import('./presenter/views/discounts/discount-form'),
      },
      {
        path: 'discounts/:id',
        title: 'Editar descuento',
        loadComponent: () => import('./presenter/views/discounts/discount-form'),
      },
      {
        path: 'edit/:id',
        loadComponent: () => import('./presenter/views/save/save'),
      },
    ],
  },
];
