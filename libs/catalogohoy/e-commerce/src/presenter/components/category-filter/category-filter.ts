import { UpperCasePipe } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { IconComponent } from '@ui';
import { TabsModule } from 'primeng/tabs';

interface CategoryPill {
  id: string;
  name: string;
  isViewAll?: boolean;
}

/** Value used for "no filter" on the tab so PrimeNG tabs (which require a
 *  stable identifier per tab) can always represent the current selection. */
const ALL_TAB = '__all__';

@Component({
  selector: 'lib-category-filter',
  imports: [TabsModule, IconComponent, TranslocoPipe, UpperCasePipe],
  templateUrl: './category-filter.html',
  styleUrl: './category-filter.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CategoryFilter {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private resizeObserver: ResizeObserver | null = null;
  private observedList: HTMLElement | null = null;

  constructor() {
    // CAT-205: recalcula el espacio final cuando cambian las categorías…
    afterRenderEffect(() => {
      this.categories();
      this.suppressAllTab();
      this.updateEndSpacer();
    });
    // …y cuando cambia el tamaño del carrusel o de las pestañas (rotar el
    // teléfono, carga de la fuente). El observer se engancha en
    // updateEndSpacer porque el tablist lo renderiza PrimeNG después.
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.updateEndSpacer());
      this.resizeObserver.observe(this.host.nativeElement);
    }
    inject(DestroyRef).onDestroy(() => this.resizeObserver?.disconnect());
  }

  /**
   * CAT-205. Las pestañas tienen `scroll-snap-align: start` (ver CSS), pero al
   * final del carrusel el scroll máximo casi nunca coincide con el inicio de
   * una pestaña y la primera visible quedaba cortada detrás de la flecha
   * "anterior". Agregamos un espacio al final del tablist para que la última
   * posición también arranque en una pestaña completa: buscamos el primer
   * grupo final de pestañas que cabe junto a la flecha y rellenamos lo que
   * sobra (siempre menos que una pestaña).
   */
  private updateEndSpacer(): void {
    const root = this.host.nativeElement;
    const viewport = root.querySelector<HTMLElement>('.p-tablist-viewport');
    if (!viewport) return;
    const list = viewport.querySelector<HTMLElement>('.p-tablist-tab-list');
    if (list && list !== this.observedList && this.resizeObserver) {
      this.resizeObserver.observe(viewport);
      this.resizeObserver.observe(list);
      this.observedList = list;
    }
    const tabs = Array.from(viewport.querySelectorAll<HTMLElement>('p-tab'));
    if (tabs.length === 0) return;
    const last = tabs[tabs.length - 1];
    tabs.forEach((t) => t.style.removeProperty('margin-inline-end'));
    if (viewport.scrollWidth <= viewport.clientWidth) return;

    // Mismo margen que usa el scroll-snap (scroll-padding = ancho de la flecha).
    const arrow =
      parseFloat(getComputedStyle(viewport).scrollPaddingInlineStart) || 40;
    const available = viewport.clientWidth - arrow;
    let first = tabs.length;
    let tail = 0;
    for (let i = tabs.length - 1; i >= 0; i--) {
      const width = tabs[i].getBoundingClientRect().width;
      if (tail + width > available) break;
      tail += width;
      first = i;
    }
    if (first >= tabs.length) return;

    // Posición (en coordenadas de scroll) donde empieza esa pestaña; el
    // scroll máximo debe dejarla justo después de la flecha.
    const vpLeft = viewport.getBoundingClientRect().left;
    const start =
      tabs[first].getBoundingClientRect().left - vpLeft + viewport.scrollLeft;
    const extra = Math.ceil(start - arrow + viewport.clientWidth - viewport.scrollWidth);
    if (extra > 0) {
      last.style.setProperty('margin-inline-end', `${extra}px`, 'important');
    }
  }


  public readonly categories = input<CategoryPill[]>([]);
  /** True cuando el tenant ocultó su "Ver todos": suprime también el tab
   *  sintético (que existe solo para tenants sin la fila seedeada). */
  public readonly suppressAllTab = input<boolean>(false);
  public readonly selectedCategoryId = input<string | null>(null);
  public readonly categorySelect = output<string | null>();
  public readonly searchClick = output<void>();
  public readonly filterClick = output<void>();

  public readonly allTabValue = ALL_TAB;

  /** True when the tenant seeded a "Ver todos" category — if so, we rely on
   *  it instead of rendering a synthetic "All" tab at position 0. */
  public readonly hasViewAllCategory = computed(() =>
    this.categories().some((c) => c.isViewAll)
  );

  /** Tab bound to the active selection. "Ver todos" category OR no filter
   *  both collapse to ALL_TAB. */
  public readonly activeTab = computed(() => {
    const selected = this.selectedCategoryId();
    if (selected === null) return ALL_TAB;
    return selected;
  });

  /** Selección vigente ANTES del click en curso. Se captura en pointerdown
   *  (antes de que PrimeNG procese el click y dispare valueChange) para poder
   *  distinguir "re-tocó el tab ya activo" de un cambio normal de tab. */
  private selectedBeforeClick: string | null = null;

  onTabPointerdown(): void {
    this.selectedBeforeClick = this.selectedCategoryId();
  }

  /** Sin tab "Ver todos" (suppressAllTab), re-tocar la categoría activa quita
   *  el filtro — es la única vuelta a "todos los productos". Con all-tab
   *  visible se mantiene el comportamiento clásico (no hace nada). */
  onTabClick(category: CategoryPill): void {
    if (!this.suppressAllTab() || category.isViewAll) return;
    if (this.selectedBeforeClick === category.id) this.categorySelect.emit(null);
  }

  onTabChange(value: string | number | undefined): void {
    if (!value || value === ALL_TAB) {
      this.categorySelect.emit(null);
      return;
    }
    const id = String(value);
    const category = this.categories().find((c) => c.id === id);
    // Clicking the seeded "Ver todos" tab also means "clear filter".
    if (category?.isViewAll) {
      this.categorySelect.emit(null);
      return;
    }
    this.categorySelect.emit(id);
  }
}
