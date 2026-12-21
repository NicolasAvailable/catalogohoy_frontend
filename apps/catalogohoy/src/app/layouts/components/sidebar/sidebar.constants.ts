import { PanelMenuItem } from '@ui';

export const PRODUCTS_MENU: PanelMenuItem[] = [
  {
    label: 'Productos',
    icon: 'tag',
    iconNext: 'chevron-right',
    expanded: true,
    state: { isOpen: true },
    // Al abrir el submenú se entra a su primera página (ver Sidebar.toggle).
    data: { defaultRoute: '/admin/products' },
    items: [
      {
        label: 'Listado de productos',
        routerLink: '/admin/products',
        routerLinkActiveOptions: { exact: true },
      },
      {
        label: 'Categorías',
        routerLink: '/admin/categories',
        routerLinkActiveOptions: { exact: true },
      },
      {
        label: 'Descuentos',
        routerLink: '/admin/products/discounts',
        routerLinkActiveOptions: { exact: true },
      },
    ],
  },
];

/** Métricas (estilo "Estadísticas" de Tiendanube): una entrada con sub-páginas. */
export const METRICS_MENU: PanelMenuItem[] = [
  {
    label: 'Métricas',
    icon: 'bar-chart-3',
    iconNext: 'chevron-right',
    expanded: false,
    state: { isOpen: false },
    data: { defaultRoute: '/admin/metrics/overview' },
    items: [
      { label: 'Visión general', routerLink: '/admin/metrics/overview', routerLinkActiveOptions: { exact: true } },
      { label: 'Ventas y clientes', routerLink: '/admin/metrics/sales', routerLinkActiveOptions: { exact: true } },
      { label: 'Productos', routerLink: '/admin/metrics/products', routerLinkActiveOptions: { exact: true } },
      { label: 'Visitas', routerLink: '/admin/metrics/visits', routerLinkActiveOptions: { exact: true } },
    ],
  },
];

// Chat es ahora una sola vista (sin submenú): el ítem del sidebar apunta
// directo a /admin/chat, que decide entre la landing de configuración, la
// pantalla de conectar canales o la bandeja según el estado del catálogo.
// Las plantillas y los comentarios siguen accesibles por link directo.

export const TEAMS_MENU: PanelMenuItem[] = [
  {
    label: 'Equipo',
    icon: 'users',
    routerLink: '/admin/teams',
    routerLinkActiveOptions: { exact: false },
  },
];

export const CATALOG_MENU: PanelMenuItem[] = [
  {
    label: 'Mi catálogo',
    icon: 'store',
    iconNext: 'chevron-right',
    expanded: true,
    state: { isOpen: true },
    items: [
      {
        label: 'Ver mi catálogo',
        iconNext: 'square-arrow-out-up-right',
        data: { externalUrl: true },
      },
      {
        label: 'Editar',
        routerLink: '/admin/catalog/edit',
        routerLinkActiveOptions: { exact: true },
      },
    ],
  },
];
