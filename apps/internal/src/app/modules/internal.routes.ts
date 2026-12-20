import { Route } from '@angular/router';

export const internalRoutes: Route[] = [
  {
    path: '',
    loadComponent: () =>
      import('./dashboard/dashboard').then((m) => m.Dashboard),
  },
  {
    // Vista limpia de toda la plataforma para capturas (LinkedIn). Ver /captura.
    path: 'resumen',
    loadChildren: () =>
      import('./showcase/showcase.routes').then((m) => m.showcaseRoutes),
  },
  {
    path: 'business-metrics',
    loadChildren: () =>
      import('./business-metrics/business-metrics.routes').then(
        (m) => m.businessMetricsRoutes
      ),
  },
  {
    path: 'registros-por-origen',
    data: { acquisitionOnly: true },
    loadComponent: () => import('./business-metrics/business-metrics').then(m => m.BusinessMetrics),
  },
  {
    // CAT-214: tiendas recién creadas + botón "Escribir" (wa.me con mensaje editable).
    path: 'nuevos-registros',
    loadChildren: () =>
      import('./new-signups/new-signups.routes').then((m) => m.newSignupsRoutes),
  },
  {
    path: 'editor-usage',
    loadChildren: () =>
      import('./editor-usage/editor-usage.routes').then(
        (m) => m.editorUsageRoutes
      ),
  },
  {
    path: 'tenants',
    loadChildren: () =>
      import('./tenants/tenants.routes').then((m) => m.tenantsRoutes),
  },
  {
    path: 'users',
    loadChildren: () =>
      import('./users/users.routes').then((m) => m.usersRoutes),
  },
  {
    path: 'paying-clients',
    loadChildren: () =>
      import('./paying-clients/paying-clients.routes').then(
        (m) => m.payingClientsRoutes
      ),
  },
  {
    path: 'paying-accounts',
    loadChildren: () =>
      import('./paying-accounts/paying-accounts.routes').then(
        (m) => m.payingAccountsRoutes
      ),
  },
  {
    path: 'free-trials',
    loadComponent: () =>
      import('./free-trials/free-trials').then((m) => m.FreeTrials),
  },
  {
    path: 'enterprise-leads',
    loadChildren: () =>
      import('./enterprise-leads/enterprise-leads.routes').then(
        (m) => m.enterpriseLeadsRoutes
      ),
  },
  {
    path: 'whatsapp-logs',
    loadChildren: () =>
      import('./whatsapp-logs/whatsapp-logs.routes').then(
        (m) => m.whatsappLogsRoutes
      ),
  },
  {
    path: 'channel-connections',
    loadChildren: () =>
      import('./channel-connections/channel-connections.routes').then(
        (m) => m.channelConnectionsRoutes
      ),
  },
  {
    path: 'wa-bot',
    loadChildren: () => import('./wa-bot/wa-bot.routes').then((m) => m.waBotRoutes),
  },
  {
    path: 'ai-usage',
    loadChildren: () =>
      import('./ai-usage/ai-usage.routes').then((m) => m.aiUsageRoutes),
  },
  {
    path: 'referidos',
    loadChildren: () =>
      import('./referral-payouts/referral-payouts.routes').then(
        (m) => m.referralPayoutsRoutes
      ),
  },
  {
    path: 'coupons',
    loadChildren: () =>
      import('./coupons/coupons.routes').then((m) => m.couponsRoutes),
  },
  {
    path: 'expenses',
    loadChildren: () =>
      import('./business-expenses/business-expenses.routes').then(
        (m) => m.businessExpensesRoutes
      ),
  },
  {
    path: 'orders',
    loadChildren: () =>
      import('./platform-orders/platform-orders.routes').then(
        (m) => m.platformOrdersRoutes
      ),
  },
  {
    path: 'emails',
    loadChildren: () =>
      import('./email-ses/email-ses.routes').then((m) => m.emailSesRoutes),
  },
  {
    path: 'newsletter',
    loadChildren: () =>
      import('./newsletter/newsletter.routes').then((m) => m.newsletterRoutes),
  },
];
