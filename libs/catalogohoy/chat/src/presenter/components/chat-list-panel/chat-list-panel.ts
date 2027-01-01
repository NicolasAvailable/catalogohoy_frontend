import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { getTenantSlugFromUrl, TenantStore } from '@catalogohoy/tenant';
import { WhatsAppService, WhatsAppStore } from '@catalogohoy/whatsapp';
import { IconComponent, InputSearchComponent, ToddComponent } from '@ui';
import { PopoverModule } from 'primeng/popover';
import { ChatStore } from '../../../infrastructure/chat.store';
import { InboxAccountsStore, InboxAccountView } from '../../../infrastructure/inbox-accounts.store';
import { CHANNEL_LABELS, ChatChannel, isMultiAccountBetaSlug } from '../../../domain';
import { AccountChipComponent } from '../account-chip/account-chip';
import { ChannelsCustomizeDrawerComponent } from '../channels-customize-drawer/channels-customize-drawer';
import { isAgentBetaTenant } from '../../../domain/inbox-agent';
import { InboxTabsComponent } from '../inbox-tabs/inbox-tabs';

@Component({
  selector: 'lib-chat-list-panel',
  standalone: true,
  imports: [ToddComponent, IconComponent, InputSearchComponent, RouterLink, TranslocoPipe, PopoverModule, AccountChipComponent, ChannelsCustomizeDrawerComponent, InboxTabsComponent],
  templateUrl: './chat-list-panel.html',
})
export class ChatListPanelComponent {
  protected readonly chatStore = inject(ChatStore);
  private readonly whatsAppStore = inject(WhatsAppStore);
  private readonly whatsAppService = inject(WhatsAppService);
  private readonly tenantStore = inject(TenantStore);
  protected readonly accountsStore = inject(InboxAccountsStore);
  private tenantId: number | null = null;

  /** Panel lateral "Personalizar canales" (nombre y color por cuenta). */
  protected readonly customizeOpen = signal(false);
  /** Beta de varias cuentas por red (solo tiendas de prueba). */
  protected readonly multiAccountBeta = computed(() =>
    isMultiAccountBetaSlug(getTenantSlugFromUrl() || this.tenantStore.tenantSlug())
  );

  /** Cuentas activas agrupadas por canal para el filtro, con sin leer. */
  protected readonly accountGroups = computed(() => {
    const unread = new Map<string, number>();
    for (const c of this.chatStore.chats()) {
      if (c.unreadCount <= 0) continue;
      const a = this.accountsStore.accountFor(c);
      if (a) unread.set(a.id, (unread.get(a.id) ?? 0) + c.unreadCount);
    }
    const groups = new Map<ChatChannel, { account: InboxAccountView; unread: number }[]>();
    for (const account of this.accountsStore.activeAccounts()) {
      const list = groups.get(account.channel) ?? [];
      list.push({ account, unread: unread.get(account.id) ?? 0 });
      groups.set(account.channel, list);
    }
    return [...groups.entries()].map(([channel, items]) => ({
      channel,
      label: CHANNEL_LABELS[channel],
      items,
    }));
  });

  protected readonly totalUnread = computed(() =>
    this.chatStore.chats().reduce((n, c) => n + (c.unreadCount > 0 ? c.unreadCount : 0), 0)
  );

  /** Cuenta elegida en el filtro (null = todas). */
  protected readonly selectedAccount = computed(() => {
    const id = this.chatStore.accountFilter();
    return id ? (this.accountsStore.byId().get(id) ?? null) : null;
  });

  protected selectAccount(id: string | null): void {
    this.chatStore.setAccountFilter(id);
    if (this.tenantId) this.accountsStore.rememberFilter(this.tenantId, id);
  }

  /** Conexión de IG/TikTok/Messenger (null = aún no consultado → no banner). */
  private readonly igConnected = signal<boolean | null>(null);
  private readonly ttConnected = signal<boolean | null>(null);
  private readonly fbConnected = signal<boolean | null>(null);

  /** Ningún canal conectado (pero hay historial, si no la vista sería el
   *  empty state): banner de aviso con CTA a Conectar. */
  protected readonly noChannelsConnected = computed(
    () =>
      !this.whatsAppStore.isLoading() &&
      !this.whatsAppStore.hasActiveAccount() &&
      this.igConnected() === false &&
      this.ttConnected() === false &&
      this.fbConnected() === false
  );

  /** Beta: "Configurar agente IA" solo en las tiendas habilitadas. */
  protected readonly agentBeta = signal(false);

  constructor() {
    this.tenantStore.getTenantIdAsync().then(async (tenantId) => {
      if (!tenantId) return;
      this.tenantId = tenantId;
      this.agentBeta.set(isAgentBetaTenant(tenantId));
      await this.accountsStore.load();
      // Filtro recordado (si la cuenta sigue activa y hay varias).
      const remembered = this.accountsStore.rememberedFilter(tenantId);
      const stillThere = remembered && this.accountsStore.activeAccounts().some((a) => a.id === remembered);
      this.chatStore.setAccountFilter(this.accountsStore.isMultiAccount() && stillThere ? remembered : null);
      const [ig, tt, fb] = await Promise.all([
        this.whatsAppService.getInstagramAccount(tenantId),
        this.whatsAppService.getTikTokAccount(tenantId),
        this.whatsAppService.getMessengerAccount(tenantId),
      ]);
      if (ig.isRight()) this.igConnected.set(ig.value !== null);
      if (tt.isRight()) this.ttConnected.set(tt.value !== null);
      if (fb.isRight()) this.fbConnected.set(fb.value !== null);
    });
  }

  onSearch(query: string) {
    this.chatStore.setSearchQuery(query);
    this.chatStore.loadChats();
  }

  formatDate(dateStr: string | null): string {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays === 0) {
      return date.toLocaleTimeString('es', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } else if (diffDays === 1) {
      return 'Ayer';
    } else if (diffDays < 7) {
      return date.toLocaleDateString('es', { weekday: 'short' });
    }
    return date.toLocaleDateString('es', { day: '2-digit', month: '2-digit' });
  }

  /** Primer nombre del contacto para el prefijo del preview ("Gaby: …"). */
  firstName(name: string): string {
    return (name ?? '').trim().split(/\s+/)[0] ?? '';
  }

  initials(name: string): string {
    return name
      .split(' ')
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
}
