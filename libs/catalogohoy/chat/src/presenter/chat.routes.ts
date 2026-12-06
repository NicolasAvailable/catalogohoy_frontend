import { inject } from '@angular/core';
import { CanMatchFn, Route, Router } from '@angular/router';
import { TenantStore } from '@catalogohoy/tenant';
import { isAgentBetaTenant } from '../domain/inbox-agent';

/** Beta: el onboarding del agente solo abre en las tiendas habilitadas. */
const agentBetaGuard: CanMatchFn = async () => {
  const router = inject(Router);
  const tenantId = await inject(TenantStore).getTenantIdAsync();
  return isAgentBetaTenant(tenantId) ? true : router.parseUrl('/admin/chat/conversations');
};

export const CHAT_ROUTES: Route[] = [
  {
    path: '',
    redirectTo: 'conversations',
    pathMatch: 'full',
  },
  {
    path: 'conversations',
    loadComponent: () =>
      import('./views/conversations/conversations').then(
        (c) => c.ConversationsComponent
      ),
  },
  {
    // Agente IA de la bandeja: onboarding de 5 pasos (Avanzado / Enterprise).
    path: 'agent',
    canMatch: [agentBetaGuard],
    loadComponent: () =>
      import('./views/agent-setup/agent-setup').then((c) => c.AgentSetupComponent),
  },
  {
    path: 'templates',
    loadComponent: () =>
      import('./views/templates/templates').then((c) => c.TemplatesComponent),
  },
  {
    // Bandeja de comentarios de posts (Instagram + Facebook).
    path: 'comments',
    loadComponent: () =>
      import('./views/comments/comments').then((c) => c.CommentsComponent),
  },
  {
    // Hub "Conectar": galería de canales (WhatsApp / Instagram / TikTok).
    path: 'connect',
    loadComponent: () =>
      import('./views/connect-channels/connect-channels').then(
        (c) => c.ConnectChannelsComponent
      ),
  },
  {
    // Alias legacy del hub (primera iteración lo publicó como /channels).
    path: 'channels',
    redirectTo: 'connect',
    pathMatch: 'full',
  },
  {
    // Página "Conectar a WhatsApp Business" (coexistencia / solo API).
    path: 'connect/whatsapp',
    loadComponent: () =>
      import('@catalogohoy/whatsapp').then((m) => m.WhatsAppConnectComponent),
  },
  {
    // Pantalla dedicada "Conectar a Instagram" (Instagram Login).
    path: 'connect/instagram',
    loadComponent: () =>
      import('@catalogohoy/whatsapp').then((m) => m.InstagramConnectComponent),
  },
  {
    // Pantalla dedicada "Conectar a Messenger" (Facebook Login).
    path: 'connect/messenger',
    loadComponent: () =>
      import('@catalogohoy/whatsapp').then((m) => m.MessengerConnectComponent),
  },
  {
    // Pantalla dedicada "Conectar a TikTok" (Business Messaging, beta).
    path: 'connect/tiktok',
    loadComponent: () =>
      import('@catalogohoy/whatsapp').then((m) => m.TikTokConnectComponent),
  },
];
