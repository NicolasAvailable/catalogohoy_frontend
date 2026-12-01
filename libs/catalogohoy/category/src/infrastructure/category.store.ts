import { inject } from '@angular/core';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { Category, CategoryList } from '../domain';
import { CategoryService } from './category.service';

type CategoryState = {
  categoryList: CategoryList;
  /** Total count from the server, independent of the current page size. */
  total: number;
  /** Current page (1-based) so that mutations can re-fetch the same page. */
  currentPage: number;
  pageSize: number;
  /** Texto de búsqueda por nombre aplicado al último fetch. */
  search: string;
  isLoading: boolean;
};

const initialState: CategoryState = {
  categoryList: CategoryList.empty(),
  total: 0,
  currentPage: 1,
  pageSize: 10,
  search: '',
  isLoading: true,
};

/** Id del último fetch: si el usuario escribe rápido en el buscador, solo
 *  la respuesta más reciente actualiza el listado (evita resultados viejos). */
let latestRequestId = 0;

export const CategoryStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withMethods((store, categoryService = inject(CategoryService)) => ({
    /**
     * Carga una página de categorías. Sin argumentos (re-fetch tras una
     * mutación) reutiliza página, tamaño y búsqueda actuales. Con página
     * explícita la búsqueda es '' salvo que se pase: así los selectores de
     * otras pantallas (`categoryList$(1, 100)`) nunca heredan el filtro del
     * buscador del listado de categorías.
     */
    async categoryList$(page?: number, pageSize?: number, search?: string) {
      const nextPage = page ?? store.currentPage();
      const nextSize = pageSize ?? store.pageSize();
      const nextSearch =
        search ?? (page === undefined ? store.search() : '');
      const requestId = ++latestRequestId;

      patchState(store, () => ({
        isLoading: true,
        currentPage: nextPage,
        pageSize: nextSize,
        search: nextSearch,
      }));

      try {
        const result = await categoryService.getAll(
          nextPage,
          nextSize,
          nextSearch
        );
        if (requestId !== latestRequestId) return;
        result.mapRight(({ list, total }) =>
          patchState(store, () => ({
            categoryList: list,
            total,
            isLoading: false,
          }))
        );
        result.mapLeft(() => patchState(store, () => ({ isLoading: false })));
      } catch {
        if (requestId !== latestRequestId) return;
        patchState(store, () => ({ isLoading: false }));
      }
    },
    async save(input: {
      id?: string;
      name: string;
      description?: string;
      isVisible: boolean;
    }) {
      patchState(store, () => ({ isLoading: true }));

      if (input.id) {
        const result = await categoryService.update(input as any);
        return result.mapRight(() => {
          // Re-fetch using the current pagination state above so mutations
          // don't accidentally load every category and break the paginator.
          this.categoryList$();
          return undefined as Category | undefined;
        });
      }

      const result = await categoryService.create(input as any);
      return result.mapRight((created) => {
        // Insert the created row into the local list so consumers (e.g. the
        // product form's category multi-select) can pre-select it before the
        // paginated refresh completes.
        const next = CategoryList.from([
          ...store.categoryList().categories,
          created,
        ]);
        patchState(store, () => ({
          categoryList: next,
          total: store.total() + 1,
        }));
        // Re-fetch using the current pagination state above so mutations
        // don't accidentally load every category and break the paginator.
        this.categoryList$();
        return created as Category | undefined;
      });
    },
    set(categoryList: CategoryList) {
      patchState(store, () => ({ categoryList, isLoading: false }));
    },
    reset() {
      patchState(store, () => ({ ...initialState, isLoading: false }));
    },
  }))
);
