import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { getTenantSlugFromUrl } from '@catalogohoy/tenant';
import { AnalyticsData, AnalyticsRange } from '../domain';
import { cacheSlot, rangeKeyOf, readCache, writeCache } from './analytics-cache';
import { AnalyticsService } from './analytics.service';

type AnalyticsState = {
  data: AnalyticsData | null;
  /** Tienda + periodo de `data` (para no volver a pedir lo mismo). */
  requestKey: string | null;
  /** Cuándo se pidió `data` al servidor (ms). */
  loadedAt: number;
  /** Cargando sin nada que mostrar todavía. */
  isLoading: boolean;
  /** Mostrando los últimos datos guardados mientras llegan los nuevos. */
  isRefreshing: boolean;
  error: string | null;
};

const initialState: AnalyticsState = {
  data: null,
  requestKey: null,
  loadedAt: 0,
  isLoading: false,
  isRefreshing: false,
  error: null,
};

/** Con datos de hace menos de esto no se vuelve a pedir al cambiar de pestaña. */
const FRESH_MS = 5 * 60000;

export const AnalyticsStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withMethods((store, analyticsService = inject(AnalyticsService)) => ({
    /** Carga solo si hace falta. Si hay datos guardados de ese periodo los
     *  muestra de una vez y los actualiza por detrás. Sin `range` = los últimos
     *  30 días. */
    async ensureLoaded(range?: AnalyticsRange | null) {
      const slug = getTenantSlugFromUrl() ?? '';
      const key = `${slug}|${rangeKeyOf(range)}`;
      if (store.requestKey() === key) {
        if (store.isLoading() || store.isRefreshing()) return;
        if (store.data() && !store.error() && Date.now() - store.loadedAt() < FRESH_MS) return;
      }
      const cached = readCache(cacheSlot(slug, range));
      if (cached) {
        const fresh = cached.rangeKey === rangeKeyOf(range) && Date.now() - cached.savedAt < FRESH_MS;
        patchState(store, {
          data: cached.data,
          loadedAt: cached.savedAt,
          requestKey: key,
          isLoading: false,
          isRefreshing: !fresh,
          error: null,
        });
        if (fresh) return;
      } else {
        patchState(store, { data: null, requestKey: key, isLoading: true, isRefreshing: false, error: null });
      }
      await this.fetch(key, slug, range);
    },
    async fetch(key: string, slug: string, range?: AnalyticsRange | null) {
      const result = await analyticsService.getAnalytics(range);
      const savedAt = Date.now();
      result.mapRight((data) => writeCache(cacheSlot(slug, range), { data, savedAt, rangeKey: rangeKeyOf(range) }));
      // Si mientras tanto se pidió otro periodo, esta respuesta ya no se muestra.
      if (store.requestKey() !== key) return;
      result
        .mapRight((data) => patchState(store, { data, loadedAt: savedAt, isLoading: false, isRefreshing: false }))
        .mapLeft((error) => patchState(store, { isLoading: false, isRefreshing: false, error: error.message }));
    },
  }))
);
