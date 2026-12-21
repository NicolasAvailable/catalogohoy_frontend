import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { AnalyticsData, AnalyticsRange } from '../domain';
import { AnalyticsService } from './analytics.service';

type AnalyticsState = {
  data: AnalyticsData | null;
  /** Clave del periodo de `data` (para no volver a pedir el mismo). */
  rangeKey: string | null;
  isLoading: boolean;
  error: string | null;
};

const initialState: AnalyticsState = {
  data: null,
  rangeKey: null,
  isLoading: false,
  error: null,
};

export const AnalyticsStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withMethods((store, analyticsService = inject(AnalyticsService)) => ({
    /** Carga solo si no hay datos de ese periodo (Métricas cambia de
     *  sub-página sin volver a pedirle a PostHog lo mismo). Sin `range` = los
     *  últimos 30 días. */
    async ensureLoaded(range?: AnalyticsRange | null) {
      const key = range ? `${range.start}|${range.end}` : 'default';
      if (store.rangeKey() === key && (store.data() || store.isLoading())) return;
      await this.load(range);
    },
    async load(range?: AnalyticsRange | null) {
      const key = range ? `${range.start}|${range.end}` : 'default';
      patchState(store, { isLoading: true, error: null, rangeKey: key });
      const result = await analyticsService.getAnalytics(range);
      // Si mientras tanto se pidió otro periodo, esta respuesta ya no vale.
      if (store.rangeKey() !== key) return;
      result
        .mapRight((data) => patchState(store, { data, isLoading: false }))
        .mapLeft((error) =>
          patchState(store, { isLoading: false, error: error.message })
        );
    },
  }))
);
