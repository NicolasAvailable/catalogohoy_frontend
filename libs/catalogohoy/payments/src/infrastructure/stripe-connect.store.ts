import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import { StripeConnectAccount } from '../domain/stripe-connect';
import { StripeConnectService } from './stripe-connect.service';

type StripeConnectState = {
  account: StripeConnectAccount | null;
  isLoading: boolean;
  /** Acción en curso (abrir onboarding, sincronizar, prender/apagar). */
  isBusy: boolean;
  error: string | null;
};

const initialState: StripeConnectState = {
  account: null,
  isLoading: false,
  isBusy: false,
  error: null,
};

export const StripeConnectStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed(({ account }) => ({
    isConnected: computed(() => !!account()?.externalAccountId),
    canCharge: computed(() => !!account()?.chargesEnabled),
    pendingRequirements: computed(() => {
      const req = account()?.requirements;
      return [...(req?.past_due ?? []), ...(req?.currently_due ?? [])];
    }),
  })),
  withMethods((store, service = inject(StripeConnectService)) => ({
    async load(tenantId: number): Promise<void> {
      patchState(store, { isLoading: true, error: null });
      (await service.getAccount(tenantId))
        .mapRight((account) => patchState(store, { account }))
        .mapLeft((e) => patchState(store, { error: e.message }));
      patchState(store, { isLoading: false });
    },

    /** Devuelve la URL del onboarding de Stripe (o null si falló). */
    async startOnboarding(tenantId: number, returnUrl: string): Promise<string | null> {
      patchState(store, { isBusy: true, error: null });
      let url: string | null = null;
      (await service.startOnboarding(tenantId, returnUrl))
        .mapRight((u) => (url = u))
        .mapLeft((e) => patchState(store, { error: e.message }));
      patchState(store, { isBusy: false });
      return url;
    },

    async sync(tenantId: number): Promise<void> {
      patchState(store, { isBusy: true, error: null });
      (await service.sync(tenantId)).mapLeft((e) =>
        patchState(store, { error: e.message })
      );
      (await service.getAccount(tenantId)).mapRight((account) =>
        patchState(store, { account })
      );
      patchState(store, { isBusy: false });
    },

    async setEnabled(tenantId: number, enabled: boolean): Promise<void> {
      const prev = store.account();
      if (!prev) return;
      patchState(store, {
        isBusy: true,
        error: null,
        account: { ...prev, isEnabled: enabled },
      });
      (await service.setEnabled(tenantId, enabled)).mapLeft((e) =>
        patchState(store, { error: e.message, account: prev })
      );
      patchState(store, { isBusy: false });
    },
  }))
);
