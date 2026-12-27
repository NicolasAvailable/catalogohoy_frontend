import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import {
  BuyerOrder,
  BuyerProfile,
  BuyerProfileInput,
  isBuyerProfileComplete,
} from '../domain/buyer-account';
import { BuyerAccountService } from './buyer-account.service';

/** localStorage key of the buyer session token, one per store. */
export const buyerTokenKey = (tenantId: number) => `chy_buyer_${tenantId}`;

interface BuyerAccountState {
  tenantId: number | null;
  token: string | null;
  profile: BuyerProfile | null;
  orders: BuyerOrder[];
  /** True once `init` finished (logged in or not). */
  ready: boolean;
  loading: boolean;
}

const initialState: BuyerAccountState = {
  tenantId: null,
  token: null,
  profile: null,
  orders: [],
  ready: false,
  loading: false,
};

const readToken = (tenantId: number): string | null => {
  try {
    return localStorage.getItem(buyerTokenKey(tenantId));
  } catch {
    return null;
  }
};
const writeToken = (tenantId: number, token: string | null) => {
  try {
    if (token) localStorage.setItem(buyerTokenKey(tenantId), token);
    else localStorage.removeItem(buyerTokenKey(tenantId));
  } catch {
    /* incógnito / cuota: la sesión dura lo que dure la pestaña */
  }
};

/** Sesión del comprador en el catálogo público (CAT-239). */
export const BuyerAccountStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    isLoggedIn: computed(() => !!store.token() && !!store.profile()),
    profileComplete: computed(() => isBuyerProfileComplete(store.profile())),
    firstName: computed(() => (store.profile()?.name ?? '').trim().split(/\s+/)[0] || ''),
  })),
  withMethods((store, service = inject(BuyerAccountService)) => {
    const load = async (): Promise<boolean> => {
      const token = store.token();
      if (!token) return false;
      patchState(store, { loading: true });
      const res = await service.getAccount(token);
      patchState(store, { loading: false });
      return res.fold(
        () => false, // red caída: dejamos el token, reintenta en la próxima carga
        (data) => {
          if (!data) {
            // Sesión vencida o cerrada en otro lado.
            const tid = store.tenantId();
            if (tid) writeToken(tid, null);
            patchState(store, { token: null, profile: null, orders: [] });
            return false;
          }
          patchState(store, { profile: data.account, orders: data.orders });
          return true;
        }
      );
    };

    return {
      /** Lee la sesión guardada de esta tienda y carga el perfil. Idempotente. */
      async init(tenantId: number) {
        if (store.tenantId() === tenantId && store.ready()) return;
        patchState(store, { ...initialState, tenantId, token: readToken(tenantId) });
        await load();
        patchState(store, { ready: true });
      },
      reload: load,
      sendCode: (email: string) => service.sendCode(store.tenantId() ?? 0, email),
      async verifyCode(email: string, code: string) {
        const tenantId = store.tenantId() ?? 0;
        const res = await service.verifyCode(tenantId, email, code);
        if (res.isRight()) {
          writeToken(tenantId, res.value.token);
          patchState(store, { token: res.value.token });
          await load();
        }
        return res;
      },
      async register(email: string, name: string, phone: string) {
        const tenantId = store.tenantId() ?? 0;
        const res = await service.register(tenantId, email, name, phone);
        if (res.isRight()) {
          writeToken(tenantId, res.value.token);
          patchState(store, { token: res.value.token });
          await load();
        }
        return res;
      },
      async updateProfile(input: BuyerProfileInput) {
        const token = store.token();
        if (!token) return false;
        const res = await service.updateProfile(token, input);
        if (res.isRight() && res.value) {
          await load();
          return true;
        }
        return false;
      },
      /** Liga el pedido recién creado a la cuenta (sin bloquear el checkout). */
      async claimOrder(orderId: number) {
        const token = store.token();
        if (!token) return;
        await service.claimOrder(token, orderId);
      },
      async logout() {
        const token = store.token();
        const tid = store.tenantId();
        if (tid) writeToken(tid, null);
        patchState(store, { token: null, profile: null, orders: [] });
        if (token) await service.logout(token);
      },
    };
  })
);
