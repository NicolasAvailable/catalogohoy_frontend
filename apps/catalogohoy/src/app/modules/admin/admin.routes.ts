import { Route } from '@angular/router';
import { teamPermissionGuard, TEAMS_ROUTES } from '@catalogohoy/teams';
import { chatEnabledGuard } from './chat-enabled.guard';

export const adminRoutes: Route[] = [
  {
    path: '',
    title: 'Inicio',
    loadComponent: () => import('@catalogohoy/home').then((m) => m.Home),
  },
  {
    path: 'products',
    title: 'Productos',
    canActivate: [teamPermissionGuard('productos', 'view')],
    loadChildren: () =>
      import('@catalogohoy/product').then((m) => m.productRoutes),
  },
  {
    path: 'profile',
    title: 'Mi perfil',
    loadComponent: () => import('@catalogohoy/profile').then((m) => m.Profile),
  },
  {
    path: 'referrals',
    title: 'Referidos',
    loadComponent: () =>
      import('@catalogohoy/profile').then((m) => m.ReferralPanel),
  },
  {
    path: 'categories',
    title: 'Categorías',
    canActivate: [teamPermissionGuard('productos', 'view')],
    loadChildren: () =>
      import('@catalogohoy/category').then((m) => m.categoryRoutes),
  },
  {
    path: 'orders',
    title: 'Órdenes',
    canActivate: [teamPermissionGuard('ordenes', 'view')],
    loadChildren: () =>
      import('@catalogohoy/order').then((m) => m.ORDER_ROUTES),
  },
  {
    // Vista inicial del Punto de Venta (landing con gate de plan). Visible a
    // todos los planes; el CTA abre el POS (/pos, ventana nueva) o el modal de
    // upgrade. La experiencia full-screen del POS vive en la ruta top-level /pos.
    path: 'pos',
    title: 'Punto de venta',
    canActivate: [teamPermissionGuard('pos', 'use')],
    loadComponent: () => import('../pos-intro/pos-intro'),
  },
  {
    path: 'clients',
    title: 'Clientes',
    canActivate: [teamPermissionGuard('clientes', 'view')],
    loadChildren: () =>
      import('@catalogohoy/client').then((m) => m.CLIENT_ROUTES),
  },
  {
    path: 'exchange-rates',
    title: 'Tasas del día',
    canActivate: [teamPermissionGuard('tasas', 'edit')],
    loadChildren: () => import('@catalogohoy/rate').then((m) => m.RATE_ROUTES),
  },
  {
    path: 'catalog',
    title: 'Editar catálogo',
    canActivate: [teamPermissionGuard('catalogo', 'edit')],
    loadChildren: () =>
      import('@catalogohoy/ecommerce-config').then(
        (m) => m.ecommerceConfigRoutes
      ),
  },
  {
    path: 'new-catalog',
    title: 'Nuevo catálogo',
    loadComponent: () =>
      import('@catalogohoy/ecommerce-config').then((m) => m.CreateCatalog),
  },
  {
    // Canal "Instagram y Facebook" (Conectar Meta: catálogo + píxel, CAT-64/65).
    // La vista se auto-gatea por META_CHANNEL_ALLOWED_SLUGS hasta el App Review.
    path: 'meta',
    title: 'Instagram y Facebook',
    canActivate: [teamPermissionGuard('meta', 'view')],
    loadComponent: () =>
      import('@catalogohoy/ecommerce-config').then((m) => m.MetaChannelView),
  },
  {
    path: 'plans',
    title: 'Planes',
    loadChildren: () =>
      import('@catalogohoy/plan').then((m) => m.planRoutes),
  },
  {
    // Métricas (Visión general, Ventas y clientes, Productos, Visitas).
    // Plan gratis entra y ve el mockup bloqueado (la vista no pide datos).
    path: 'metrics',
    title: 'Métricas',
    canActivate: [teamPermissionGuard('analiticas', 'view')],
    loadChildren: () =>
      import('@catalogohoy/analytics').then((m) => m.METRICS_ROUTES),
  },
  {
    // Link viejo de "Analíticas" (emails, marcadores, app): ahora es Métricas → Visitas.
    path: 'analytics',
    pathMatch: 'full',
    redirectTo: 'metrics/visits',
  },
  {
    path: 'reports',
    title: 'Reportes',
    canActivate: [teamPermissionGuard('reportes', 'view')],
    loadChildren: () =>
      import('@catalogohoy/reports').then((m) => m.REPORTS_ADMIN_ROUTES),
  },
  {
    // Gastos y facturas de proveedores (pedido de Distribuidor Motomax).
    path: 'expenses',
    title: 'Gastos y facturas',
    canActivate: [teamPermissionGuard('gastos', 'view')],
    loadChildren: () =>
      import('@catalogohoy/expenses').then((m) => m.EXPENSES_ROUTES),
  },
  {
    // Vendedores con comisión (CAT-87): link /v/<vendedor> del catálogo y
    // reporte de comisiones. Gate por plan dentro de la vista (Pro/Avanzado/Enterprise).
    path: 'sellers',
    title: 'Vendedores',
    canActivate: [teamPermissionGuard('vendedores', 'view')],
    loadChildren: () =>
      import('@catalogohoy/sellers').then((m) => m.SELLERS_ROUTES),
  },
  {
    path: 'teams',
    title: 'Equipo',
    // Same: free plan can see the list + history, but invite button is
    // disabled and empty state nudges them to upgrade.
    canActivate: [teamPermissionGuard('equipo', 'view')],
    children: TEAMS_ROUTES,
  },
  {
    path: 'chat',
    title: 'Chat',
    canActivate: [chatEnabledGuard],
    loadChildren: () => import('@catalogohoy/chat').then((m) => m.CHAT_ROUTES),
  },
  {
    // Asistente de WhatsApp (CAT-78, beta). La edge `wa-store-bot` exige
    // owner/admin o permiso de equipo `asistente`.
    path: 'whatsapp-bot',
    title: 'Asistente WhatsApp',
    canActivate: [teamPermissionGuard('asistente', 'view')],
    loadComponent: () => import('@catalogohoy/home').then((m) => m.WhatsappBot),
  },
];
