import { NgClass } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthenticationService } from '@catalogohoy/auth';
import { ChatBadgeRealtimeService, ChatStore } from '@catalogohoy/chat';
import {
  clearNativeSlug,
  isNativeApp,
  isWaBotEnabled,
  META_CHANNEL_ALLOWED_SLUGS,
  PosthogService,
  RevenueCatService,
} from '@catalogohoy/core';
import { TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { OrderBadgeRealtimeService, OrderStore } from '@catalogohoy/order';
import { PlanStore } from '@catalogohoy/plan';
import { ProfileStore } from '@catalogohoy/profile';
import { Tenant, TenantStore, getTenantSlugFromUrl } from '@catalogohoy/tenant';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import {
  AvatarComponent,
  ConfirmDialogService,
  IconComponent,
  PanelMenuComponent,
  PanelMenuItem,
} from '@ui';
import { TooltipModule } from 'primeng/tooltip';
import {
  CATALOG_MENU,
  METRICS_MENU,
  PRODUCTS_MENU,
  TEAMS_MENU,
} from './sidebar.constants';
import { CHAT_ENABLED_SLUGS, CHAT_PLAN_GATING_LIVE } from '../../../modules/admin/chat-enabled.guard';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    NgClass,
    PanelMenuComponent,
    IconComponent,
    AvatarComponent,
    TooltipModule,
    TranslocoPipe,
  ],
  templateUrl: './sidebar.html',
})
export class Sidebar {
  public visible = input<boolean>(false);
  public closeSidebar = output<void>();

  private router = inject(Router);
  private authService = inject(AuthenticationService);
  private confirmService = inject(ConfirmDialogService);
  private posthog = inject(PosthogService);
  private revenueCat = inject(RevenueCatService);
  public readonly planStore = inject(PlanStore);
  public readonly profileStore = inject(ProfileStore);
  public readonly tenantStore = inject(TenantStore);
  public readonly tenantCurrency = inject(TenantCurrencyStore);
  public readonly orderStore = inject(OrderStore);
  private readonly orderBadge = inject(OrderBadgeRealtimeService);
  public readonly chatStore = inject(ChatStore);
  private readonly chatBadge = inject(ChatBadgeRealtimeService);

  private readonly permissionsStore = inject(TeamPermissionsStore);

  /** Pending (newly arrived) orders shown as a real-time badge next to
   *  "Ordenes". Kept live app-wide by {@link OrderBadgeRealtimeService}. */
  public readonly pendingOrdersCount = computed(() => this.orderStore.pendingCount());

  /** Guard so the always-on badge subscription is started exactly once. */
  private badgeStarted = false;

  /** Same guard for the unread-chats badge. */
  private chatBadgeStarted = false;

  /** Total de mensajes de WhatsApp sin leer — badge junto a "Mensajes". */
  public readonly unreadChatsCount = computed(() => this.chatStore.unreadTotal());

  /** "Tasas del día" only makes sense for Venezuelan catalogs (BCV rate is
   *  Venezuela-specific). The sidebar lazy-loads the currency store so the
   *  flag becomes available even when the user lands on a route that
   *  doesn't otherwise touch the currency. */
  public readonly isVenezuela = computed(() => this.tenantCurrency.isVenezuela());
  /** Asistente de WhatsApp (CAT-78): beta solo para tiendas habilitadas. */
  public readonly waBotEnabled = computed(
    () =>
      isWaBotEnabled(Number(this.tenantStore.tenantId())) &&
      (this.permissionsStore.isOwner() || this.permissionsStore.can()('asistente', 'view'))
  );

  // Free-plan users can now enter these routes — the views themselves show
  // an upgrade prompt (Métricas: mockup bloqueado). The sidebar doesn't lock them.
  public readonly teamsLocked = computed(() => false);

  public readonly canViewProducts = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('productos', 'view')
  );
  public readonly canViewOrders = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('ordenes', 'view')
  );
  public readonly canViewClients = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('clientes', 'view')
  );
  public readonly canViewAnalytics = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('analiticas', 'view')
  );
  public readonly canViewRates = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('tasas', 'edit')
  );
  public readonly canViewCatalog = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('catalogo', 'edit')
  );
  public readonly canViewTeam = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('equipo', 'view')
  );
  public readonly canUsePos = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('pos', 'use')
  );
  public readonly canViewReports = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('reportes', 'view')
  );
  public readonly canViewExpenses = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('gastos', 'view')
  );
  public readonly canViewSellers = computed(
    () => this.permissionsStore.isOwner() || this.permissionsStore.can()('vendedores', 'view')
  );

  public readonly noPermissionTooltip = 'Habla con el dueño del catálogo para obtener acceso a este módulo';
  public readonly transitionOptions = '200ms cubic-bezier(0.86, 0, 0.07, 1)';
  public readonly productsMenu: PanelMenuItem[] = PRODUCTS_MENU;
  public readonly metricsMenu: PanelMenuItem[] = METRICS_MENU;
  public readonly catalogMenu: PanelMenuItem[] = CATALOG_MENU;
  public readonly teamsMenu: PanelMenuItem[] = TEAMS_MENU;

  // ------------------------------------------- sidebar colapsable (desktop) ---
  /** Raíces de los menús con submenú, para los flyouts del modo rail. */
  public readonly productsRoot = PRODUCTS_MENU[0];
  public readonly metricsRoot = METRICS_MENU[0];
  public readonly catalogRoot = CATALOG_MENU[0];

  private static readonly COLLAPSED_KEY = 'sidebar-collapsed';

  /** Sidebar colapsado a un rail de íconos (solo desktop, persistido). */
  public readonly collapsed = signal(
    localStorage.getItem(Sidebar.COLLAPSED_KEY) === '1'
  );

  /** Rail solo aplica en el aside estático de desktop: el drawer móvil
   *  (visible()) siempre muestra el menú completo. */
  public readonly railMode = computed(() => this.collapsed() && !this.visible());

  /** Flyout de submenú abierto en modo rail (label del menú raíz). */
  public readonly openFlyout = signal<string | null>(null);

  public setCollapsed(value: boolean): void {
    this.collapsed.set(value);
    this.openFlyout.set(null);
    localStorage.setItem(Sidebar.COLLAPSED_KEY, value ? '1' : '0');
  }

  /** Click en un hijo del flyout: cierra el flyout y resuelve el caso especial
   *  "Ver mi catálogo" (link externo al storefront). */
  public onFlyoutChild(item: PanelMenuItem): void {
    this.openFlyout.set(null);
    if (item['data']?.['externalUrl']) this.toggle(item);
  }

  constructor() {
    // Métricas arranca abierta si se entra directo a una de sus sub-páginas.
    const onMetrics = this.router.url.startsWith('/admin/metrics') || location.pathname.includes('/admin/metrics');
    this.metricsRoot.expanded = onMetrics;
    this.metricsRoot.state = { isOpen: onMetrics };

    this.router.events.subscribe((event) => {
      if (event instanceof NavigationEnd && this.visible()) {
        this.closeSidebar.emit();
      }
    });

    // Lazy-load currency info as soon as we have a tenantId — needed to
    // decide whether to render the Venezuela-specific "Tasas del día" item.
    // The store guards against duplicate calls so this is safe even when
    // other views also call `load()`.
    effect(() => {
      const tid = this.tenantStore.tenantId();
      if (tid) this.tenantCurrency.load(tid);
    });

    // Start the real-time pending-orders badge once we have a tenant and the
    // user is actually allowed to see orders. The service keeps the count in
    // sync app-wide, so the badge reacts the moment an order arrives — even
    // when the admin is on a different page.
    effect(() => {
      const tid = this.tenantStore.tenantId();
      if (tid && this.canViewOrders() && !this.badgeStarted) {
        this.badgeStarted = true;
        this.orderBadge.start();
      }
    });

    // Badge de chats sin leer: misma mecánica que el de órdenes, solo para
    // quienes ven el módulo de Chats (allowlist o plan incluido).
    effect(() => {
      const tid = this.tenantStore.tenantId();
      if (tid && this.canViewChat() && !this.chatBadgeStarted) {
        this.chatBadgeStarted = true;
        this.chatBadge.start();
      }
    });
  }

  public readonly showCatalogSwitcher = signal(false);
  public readonly allTenants = computed(() => this.profileStore.profile().tenantList.tenants);
  public readonly isOwner = computed(() => this.permissionsStore.isOwner());

  public readonly currentTenantSlug = computed(() =>
    getTenantSlugFromUrl() || this.tenantStore.tenantSlug() || ''
  );

  /** Canal "Instagram y Facebook" (Conectar Meta, CAT-64/65): allowlist por
   *  slug hasta pasar el App Review de Meta + permiso de equipo `meta:view`. */
  public readonly canViewMetaChannel = computed(() => {
    if (
      META_CHANNEL_ALLOWED_SLUGS !== null &&
      !META_CHANNEL_ALLOWED_SLUGS.includes(this.currentTenantSlug())
    ) {
      return false;
    }
    return this.permissionsStore.isOwner() || this.permissionsStore.can()('meta', 'view');
  });

  /** ¿Se muestra el módulo Chats en el sidebar? Cuando el CRM está lanzado
   *  ({@link CHAT_PLAN_GATING_LIVE}) es visible para TODOS los catálogos: la
   *  validación por plan se aplica al CONECTAR un canal (connect-channels), no
   *  a la visibilidad. {@link CHAT_ENABLED_SLUGS} lo fuerza aunque no esté
   *  lanzado. */
  private readonly tenantHasChat = computed(() => {
    if (CHAT_ENABLED_SLUGS.includes(this.currentTenantSlug())) return true;
    return CHAT_PLAN_GATING_LIVE;
  });

  /** Chats / CRM de WhatsApp en el sidebar: el catálogo debe tener el módulo Y
   *  el usuario debe poder verlo (owner siempre; miembro con permiso
   *  `chats:view`). */
  public readonly canViewChat = computed(
    () =>
      // El CRM de chats es solo para la web: en la app nativa (Capacitor) no se
      // muestra el módulo (ni el badge realtime). Pedido explícito de producto.
      !isNativeApp() &&
      this.tenantHasChat() &&
      (this.permissionsStore.isOwner() ||
        this.permissionsStore.can()('chats', 'view'))
  );

  public readonly currentTenant = computed(() => {
    const slug = this.currentTenantSlug();
    const tenants = this.profileStore.profile().tenantList.tenants;
    return tenants.find((t) => t.slug === slug) ?? this.profileStore.profile().tenantList.first;
  });

  public toggleCatalogSwitcher() {
    this.showCatalogSwitcher.update((v) => !v);
  }

  public openTenantCatalog(tenant: Tenant) {
    if (tenant.slug === this.currentTenantSlug()) return;
    window.open(this.authService.buildTenantAdminUrl(tenant.slug, tenant.customDomain), '_blank');
    this.showCatalogSwitcher.set(false);
  }

  public navigateToCreateCatalog(): void {
    this.showCatalogSwitcher.set(false);
    this.router.navigate(['/admin/new-catalog']);
  }

  public toggle(item: PanelMenuItem) {
    if (item['data']?.['externalUrl']) {
      const url = this.currentTenant()?.url ?? this.profileStore.profile().tenantList.first.url;
      window.open(url, '_blank');
      return;
    }
    if (item.state) {
      item.state['isOpen'] = !item.state['isOpen'];
    }
    // Abrir un submenú (Productos, Métricas) lleva a su primera página, salvo
    // que ya se esté en una de sus páginas. Cerrarlo no navega.
    const defaultRoute = item['data']?.['defaultRoute'] as string | undefined;
    if (defaultRoute && item.state?.['isOpen'] && !this.isActive(item)) {
      this.router.navigateByUrl(defaultRoute);
    }
  }

  public isActive(item: PanelMenuItem): boolean {
    if (item.routerLink) {
      const url = this.router.serializeUrl(
        this.router.createUrlTree(
          Array.isArray(item.routerLink) ? item.routerLink : [item.routerLink]
        )
      );
      return this.router.isActive(url, {
        paths: item.routerLinkActiveOptions?.exact ? 'exact' : 'subset',
        queryParams: 'ignored',
        fragment: 'ignored',
        matrixParams: 'ignored',
      });
    }
    if (item.items) {
      return item.items.some((child: PanelMenuItem) => this.isActive(child));
    }
    return false;
  }

  public logout() {
    this.confirmService
      .warning({
        headerLabel: '¿Cerrar sesión?',
        contentLabel: '¿Estás seguro que deseas cerrar sesión?',
        acceptLabel: 'Cerrar sesión',
        rejectLabel: 'Cancelar',
      })
      .subscribe((result) => {
        if (result.isRight()) {
          this.posthog.reset();
          this.authService.logout().then(() => {
            if (isNativeApp()) {
              // En nativo no hay auth.catalogohoy.com (saldría del shell):
              // limpiamos el slug cacheado y hard-reload al login in-app
              // (re-scopea todos los stores, igual que el post-login nativo).
              void this.revenueCat.logOut();
              clearNativeSlug();
              window.location.href = '/login';
            } else {
              window.location.href = 'https://auth.catalogohoy.com';
            }
          });
        }
      });
  }
}
