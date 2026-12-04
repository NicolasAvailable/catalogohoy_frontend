import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import {
  computeStatus,
  PayingClient,
  SubscriptionHistoryEntry,
} from './paying-clients.model';
import { PayingClientsService, WhatsappContact } from './paying-clients.service';
import { FreeTrial, FreeTrialsService } from '../free-trials/free-trials.service';

/** Un free trial con la forma de fila del listado (para reusar la tabla). */
const trialToClient = (t: FreeTrial): PayingClient => ({
  tenantId: t.tenantId,
  tenantName: t.tenantName,
  tenantSlug: t.tenantSlug,
  tenantLogo: t.tenantLogo,
  ownerName: t.ownerName,
  ownerEmail: t.ownerEmail,
  ownerAvatarUrl: null,
  tier: t.tier,
  cycle: null,
  startedAt: t.startedAt ?? '',
  expiresAt: t.expiresAt,
  daysUntilExpiry: t.daysUntilExpiry,
  countryCode: t.countryCode,
  stripeSubscriptionStatus: null,
  trialSource: t.source,
});

type PayingClientsState = {
  clients: PayingClient[];
  /** Histórico completo: todos los que tuvieron plan y hoy no tienen uno
   *  vigente (incluye degradados a gratis). Alimenta el tab "Vencidos". */
  expiredClients: PayingClient[];
  /** Catálogos en free trial (manual o Stripe). No suman en el total ni en
   *  los demás tabs: tienen su propia tarjeta y tab. */
  trials: PayingClient[];
  history: SubscriptionHistoryEntry[];
  whatsappNumbers: WhatsappContact[];
  selectedTenantId: number | null;
  isLoading: boolean;
  isLoadingHistory: boolean;
  error: string | null;
};

const initialState: PayingClientsState = {
  clients: [],
  expiredClients: [],
  trials: [],
  history: [],
  whatsappNumbers: [],
  selectedTenantId: null,
  isLoading: false,
  isLoadingHistory: false,
  error: null,
};

export const PayingClientsStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    counts: computed(() => {
      const list = store.clients();
      let active = 0;
      let expiring = 0;
      let grace = 0;
      for (const c of list) {
        const status = computeStatus(
          c.daysUntilExpiry,
          c.stripeSubscriptionStatus
        );
        if (status === 'active') active++;
        else if (status === 'expiring') expiring++;
        else if (status === 'grace') grace++;
      }
      // El conteo de vencidos sale del listado histórico (RPC dedicado), no
      // del listado de pagos vigentes.
      const expired = store.expiredClients().length;
      const trial = store.trials().length;
      return { active, expiring, expired, grace, trial, total: list.length };
    }),
    selectedClient: computed(() => {
      const id = store.selectedTenantId();
      return (
        store.clients().find((c) => c.tenantId === id) ??
        store.expiredClients().find((c) => c.tenantId === id) ??
        store.trials().find((c) => c.tenantId === id) ??
        null
      );
    }),
  })),
  withMethods(
    (
      store,
      service = inject(PayingClientsService),
      trialsService = inject(FreeTrialsService)
    ) => ({
    async load() {
      patchState(store, { isLoading: true, error: null });
      const [payingResult, expiredResult, trialsResult] = await Promise.all([
        service.list(),
        service.listExpired(),
        trialsService.list(),
      ]);
      trialsResult.mapRight((trials) =>
        patchState(store, { trials: trials.map(trialToClient) })
      );
      payingResult.fold(
        (err) => patchState(store, { isLoading: false, error: err.message }),
        (clients) => patchState(store, { clients, isLoading: false })
      );
      expiredResult.fold(
        (err) => patchState(store, { error: err.message }),
        (expiredClients) => patchState(store, { expiredClients })
      );
    },

    async openDetail(tenantId: number) {
      patchState(store, {
        selectedTenantId: tenantId,
        isLoadingHistory: true,
        history: [],
        whatsappNumbers: [],
      });
      // Fetch in parallel — history drives the spinner, whatsapp is best-effort.
      const [historyResult, whatsappResult] = await Promise.all([
        service.getHistory(tenantId),
        service.getWhatsappNumbers(tenantId),
      ]);
      historyResult.fold(
        () => patchState(store, { isLoadingHistory: false }),
        (history) => patchState(store, { history, isLoadingHistory: false })
      );
      whatsappResult.mapRight((whatsappNumbers) =>
        patchState(store, { whatsappNumbers })
      );
    },

    closeDetail() {
      patchState(store, {
        selectedTenantId: null,
        history: [],
        whatsappNumbers: [],
        isLoadingHistory: false,
      });
    },
  })
  )
);
