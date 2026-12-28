import { computed, inject } from '@angular/core';
import { getTenantSlugFromUrl, TenantStore } from '@catalogohoy/tenant';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import {
  Chat,
  ChatChannel,
  INBOX_ACCOUNT_COLORS,
  InboxAccount,
  inboxAccountId,
  inboxAccountName,
  isMultiAccountBetaSlug,
} from '../domain';
import { InboxAccountsService } from './inbox-accounts.service';

/** Cuenta lista para pintar: nombre y color ya resueltos. */
export type InboxAccountView = InboxAccount & {
  id: string;
  displayName: string;
  displayColor: string;
};

type InboxAccountsState = {
  accounts: InboxAccount[];
  limit: number;
  loaded: boolean;
};

const FILTER_KEY = 'chat.accountFilter';

export const InboxAccountsStore = signalStore(
  { providedIn: 'root' },
  withState<InboxAccountsState>({ accounts: [], limit: 1, loaded: false }),
  withComputed((store) => {
    const tenantStore = inject(TenantStore);
    const views = computed<InboxAccountView[]>(() =>
      store.accounts().map((a, i) => ({
        ...a,
        id: inboxAccountId(a.channel, a.accountKey),
        displayName: inboxAccountName(a),
        displayColor: a.color ?? INBOX_ACCOUNT_COLORS[i % INBOX_ACCOUNT_COLORS.length],
      }))
    );
    const active = computed(() => views().filter((a) => a.status === 'active'));
    return {
      views,
      /** Cuentas activas (para el filtro y la pantalla de cuentas). */
      activeAccounts: active,
      /** La tienda tiene más de una cuenta activa: se muestran chips y filtro.
       *  Con una sola, la bandeja se ve igual que antes.
       *  Beta cerrada: solo en las tiendas de prueba (MULTI_ACCOUNT_BETA_SLUGS). */
      isMultiAccount: computed(
        () =>
          active().length > 1 &&
          isMultiAccountBetaSlug(getTenantSlugFromUrl() || tenantStore.tenantSlug())
      ),
      byId: computed(() => new Map(views().map((a) => [a.id, a]))),
    };
  }),
  withMethods(
    (
      store,
      service = inject(InboxAccountsService),
      tenantStore = inject(TenantStore)
    ) => {
      const accountFor = (chat: Pick<Chat, 'channel' | 'channelAccountId'>): InboxAccountView | null =>
        store.byId().get(inboxAccountId(chat.channel, chat.channelAccountId)) ?? null;

      /** Cuenta principal de un canal: la activa que puede enviar más antigua
       *  (igual que el backend cuando el chat no tiene cuenta propia). */
      const primaryFor = (channel: ChatChannel): InboxAccountView | null =>
        store.activeAccounts().find((a) => a.channel === channel && a.canSend) ?? null;

      return {
        async load() {
          const tenantId = await tenantStore.getTenantIdAsync();
          if (!tenantId) return;
          const [accounts, limit] = await Promise.all([
            service.list(tenantId),
            service.limit(tenantId),
          ]);
          patchState(store, {
            accounts: accounts.isRight() ? accounts.value : store.accounts(),
            limit: limit.isRight() ? limit.value : store.limit(),
            loaded: true,
          });
        },

        accountFor,

        /** Por dónde sale la respuesta de un chat: su cuenta si puede enviar,
         *  si no (Avisos, cuenta desconectada) la principal del canal. */
        sendingAccountFor(chat: Pick<Chat, 'channel' | 'channelAccountId'>): InboxAccountView | null {
          const own = accountFor(chat);
          if (own && own.canSend && own.status === 'active') return own;
          return primaryFor(chat.channel);
        },

        primaryFor,

        /** Cuentas activas de un canal que pueden enviar. */
        sendableFor(channel: ChatChannel): InboxAccountView[] {
          return store.activeAccounts().filter((a) => a.channel === channel && a.canSend);
        },

        /** ¿Se puede conectar otra cuenta en este canal según el plan? */
        canAddMore(channel: ChatChannel): boolean {
          const used = store
            .activeAccounts()
            .filter((a) => a.channel === channel && a.canSend).length;
          return used < store.limit();
        },

        async saveSettings(account: InboxAccountView, label: string | null, color: string | null) {
          const tenantId = await tenantStore.getTenantIdAsync();
          if (!tenantId) return false;
          const res = await service.saveSettings(tenantId, account.channel, account.accountKey, label, color);
          if (res.isLeft()) return false;
          patchState(store, {
            accounts: store.accounts().map((a) =>
              a.channel === account.channel && a.accountKey === account.accountKey
                ? { ...a, label: label?.trim() || null, color }
                : a
            ),
          });
          return true;
        },

        /** Filtro recordado por navegador y tienda. */
        rememberedFilter(tenantId: number): string | null {
          try {
            return localStorage.getItem(`${FILTER_KEY}.${tenantId}`) || null;
          } catch {
            return null;
          }
        },
        rememberFilter(tenantId: number, value: string | null) {
          try {
            if (value) localStorage.setItem(`${FILTER_KEY}.${tenantId}`, value);
            else localStorage.removeItem(`${FILTER_KEY}.${tenantId}`);
          } catch {
            /* sin storage */
          }
        },
      };
    }
  )
);
