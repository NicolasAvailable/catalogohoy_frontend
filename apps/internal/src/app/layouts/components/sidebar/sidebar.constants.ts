export interface InternalNavItem {
  label: string;
  icon: string;
  routerLink: string;
  exact?: boolean;
}

export const INTERNAL_NAV: InternalNavItem[] = [
  {
    label: 'Inicio',
    icon: 'layout-grid',
    routerLink: '/',
    exact: true,
  },
  {
    label: 'Resumen',
    icon: 'bar-chart-3',
    routerLink: '/resumen',
  },
  {
    label: 'Métricas de negocio',
    icon: 'line-chart',
    routerLink: '/business-metrics',
  },
  {
    label: 'Registros por origen',
    icon: 'users',
    routerLink: '/registros-por-origen',
  },
  {
    label: 'Nuevos registros',
    icon: 'message-circle',
    routerLink: '/nuevos-registros',
  },
  {
    label: 'Uso del editor',
    icon: 'palette',
    routerLink: '/editor-usage',
  },
  {
    label: 'Catálogos',
    icon: 'store',
    routerLink: '/tenants',
  },
  {
    label: 'Usuarios',
    icon: 'users',
    routerLink: '/users',
  },
  {
    label: 'Catálogos activos',
    icon: 'credit-card',
    routerLink: '/paying-clients',
  },
  {
    label: 'Clientes pagos',
    icon: 'contact',
    routerLink: '/paying-accounts',
  },
  {
    label: 'Free trials',
    icon: 'gift',
    routerLink: '/free-trials',
  },
  {
    label: 'Leads Enterprise',
    icon: 'building-2',
    routerLink: '/enterprise-leads',
  },
  {
    label: 'Notificaciones WhatsApp',
    icon: 'message-circle',
    routerLink: '/whatsapp-logs',
  },
  {
    label: 'Canales conectados',
    icon: 'link-2',
    routerLink: '/channel-connections',
  },
  {
    label: 'Órdenes',
    icon: 'shopping-bag',
    routerLink: '/orders',
  },
  {
    label: 'Referidos y retiros',
    icon: 'banknote',
    routerLink: '/referidos',
  },
  {
    label: 'Cupones',
    icon: 'ticket-percent',
    routerLink: '/coupons',
  },
  {
    label: 'Gastos',
    icon: 'wallet',
    routerLink: '/expenses',
  },
  {
    label: 'Bot de WhatsApp',
    icon: 'bot',
    routerLink: '/wa-bot',
  },
  {
    label: 'Uso de IA',
    icon: 'sparkles',
    routerLink: '/ai-usage',
  },
  {
    label: 'Emails',
    icon: 'mail',
    routerLink: '/emails',
  },
  {
    label: 'Newsletter',
    icon: 'newspaper',
    routerLink: '/newsletter',
  },
];
