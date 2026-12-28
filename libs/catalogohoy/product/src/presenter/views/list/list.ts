import {
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { isNativeApp } from '@catalogohoy/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { TranslocoPipe } from '@jsverse/transloco';
import { PaginatorModule, PaginatorState } from 'primeng/paginator';
import { CategoryStore } from '@catalogohoy/category';
import { TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { PlanLimitDialogComponent, PlanStore } from '@catalogohoy/plan';
import { TenantStore } from '@catalogohoy/tenant';
import {
  ButtonComponent,
  CheckboxComponent,
  ConfirmDialogComponent,
  DialogComponent,
  IconComponent,
  InputTextComponent,
  MenuComponent,
  MenuItem,
  MultiSelectComponent,
  ProductMediaComponent,
  SelectComponent,
  SkeletonListComponent,
  TooltipDirective, ModuleEmptyComponent } from '@ui';
import { Exception, firstImageUrl } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { debounceTime, distinctUntilChanged, Subscription } from 'rxjs';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { ProductFacade } from '../../../application';
import { Product, ProductList, totalStockOf } from '../../../domain';
import {
  ImportHubLauncher,
  ProductService,
  ProductStore,
} from '../../../infrastructure';
import { ImportJobBannerComponent } from '../../components/import-job-banner/import-job-banner';

@Component({
  selector: 'lib-list',
  imports: [ModuleEmptyComponent,
    FormsModule,
    ReactiveFormsModule,
    RouterLink,
    DragDropModule,
    ScrollingModule,
    PaginatorModule,
    SkeletonListComponent,
    ButtonComponent,
    SelectComponent,
    InputTextComponent,
    IconComponent,
    ConfirmDialogComponent,
    ImportJobBannerComponent,
    CheckboxComponent,
    PlanLimitDialogComponent,
    TooltipDirective,
    DialogComponent,
    MenuComponent,
    MultiSelectComponent,
    ProductMediaComponent,
    TranslocoPipe,
  ],
  templateUrl: './list.html',
  styleUrl: './list.css',
  host: {
    class: 'flex-1 flex flex-col min-h-0',
  },
})
export default class List implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly permissions = inject(TeamPermissionsStore);
  private readonly productService = inject(ProductService);
  private readonly toastService = inject(ToastService);
  protected readonly canCreateProduct = computed(() => this.permissions.isOwner() || this.permissions.can()('productos', 'create'));
  protected readonly canEditProduct = computed(() => this.permissions.isOwner() || this.permissions.can()('productos', 'edit'));
  /** La bitácora vive en Equipo → Bitácora (permiso equipo:view). */
  protected readonly canViewHistory = computed(() => this.permissions.isOwner() || this.permissions.can()('equipo', 'view'));
  protected readonly canDeleteProduct = computed(() => this.permissions.isOwner() || this.permissions.can()('productos', 'delete'));
  public readonly productStore = inject(ProductStore);
  public readonly productFacade = inject(ProductFacade);
  public readonly planStore = inject(PlanStore);
  public readonly categoryStore = inject(CategoryStore);
  public readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  // Venezuela exception: prices in the admin product list are maintained in
  // USD even though the public catalog renders them in Bs. via the BCV rate.
  // Force '$' here so the admin sees the actual stored value, not the
  // computed local symbol.
  public readonly cs = computed(() =>
    this.tenantCurrency.isVenezuela() ? '$' : this.tenantCurrency.localSymbol() || '$'
  );

  /** Choose the URL to show in the product-row thumbnail. Prefer an
   *  image so the list stays cheap to render; fall back to the first
   *  media (likely a video) when the product has no images at all.
   *  Empty string means "no media" → caller renders a placeholder. */
  public thumbnailUrl(item: Product): string {
    return firstImageUrl(item.photos) ?? item.photos[0] ?? '';
  }
  public readonly selectedProduct = signal<Product | null>(null);
  public readonly selectedIds = signal<Set<string>>(new Set());
  public readonly deleteMode = signal<'single' | 'bulk'>('single');
  /** App nativa: 3 números de página (con 5 no caben junto al selector). */
  public readonly pageLinkSize = isNativeApp() ? 3 : 5;
  public readonly pageFirst = signal(0);
  public readonly pageRows = signal(10);

  /** Modo "Todos" (sin paginación). PrimeNG, al elegir la opción `showAll`,
   *  setea `rows = totalRecords`; como la opción explícita más grande es 50,
   *  cualquier `pageRows > 50` significa que el usuario eligió "Todos". En ese
   *  modo el listado se renderiza con virtual scroll (CDK) para no montar
   *  cientos de filas en el DOM. El drag-and-drop para reordenar queda
   *  deshabilitado en este modo: es incompatible con el virtual scroll y
   *  reordenar cientos de ítems arrastrando es impráctico. */
  public readonly showAll = computed(() => this.pageRows() > 50);

  /** Alto de fila EXACTO (px) para el virtual scroll. Debe coincidir con lo
   *  renderizado (`h-24` = 6rem = 96px en móvil, `h-32` = 8rem = 128px en
   *  desktop) o el scroll se desalinea. Se actualiza al cruzar el breakpoint. */
  public readonly rowSize = signal(128);
  private readonly desktopMq =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 640px)')
      : null;
  private readonly onBreakpointChange = (e: MediaQueryListEvent): void => {
    this.rowSize.set(e.matches ? 128 : 96);
  };

  /** trackBy del virtual scroll: por id estable del producto. */
  public trackById = (_: number, product: Product) => product.id;

  public readonly isProcessing = signal(false);
  public readonly bulkCategoryIds = signal<string[]>([]);
  public readonly filterCategoryId = signal<string | null>(null);

  /** Orden propio de la categoría filtrada (CAT-209): `productId → posición`
   *  dentro de esa categoría. `null` mientras carga (o sin filtro): sin este
   *  mapa no se puede reordenar la categoría. Los productos ausentes del mapa
   *  nunca se ordenaron ahí y van al final, por el orden global — igual que el
   *  catálogo público. */
  public readonly categoryPositions = signal<Map<string, number> | null>(null);
  private categoryPositionsRequest = 0;

  /** Nombre de la categoría filtrada, para el aviso "ordenando dentro de…". */
  public readonly filterCategoryName = computed(() => {
    const id = this.filterCategoryId();
    if (!id) return '';
    return (
      this.categoryStore.categoryList().categories.find((c) => c.id === id)
        ?.name ?? ''
    );
  });

  /** Orden del listado. `null`/`default` = orden manual (por `position`, con
   *  drag-drop); `az`/`za` = alfabético por nombre. Arranca en `null` para que
   *  el select muestre su placeholder gris (consistente con el de Categoría) en
   *  vez de un valor "Predeterminado" resaltado. En modo alfabético el
   *  reordenamiento por arrastre se deshabilita (los índices mostrados no mapean
   *  a las posiciones reales del store). Pedido de Distribuidora Moto Fox. */
  public readonly sortOrder = signal<'default' | 'az' | 'za' | null>(null);
  /** ID del producto cuya URL pública se acaba de copiar — usado para mostrar
   *  el feedback "¡Link copiado!" en el tooltip del botón de compartir por
   *  unos segundos. */
  public readonly copiedId = signal<string | null>(null);

  public readonly hasSelection = computed(() => this.selectedIds().size > 0);

  /** Hay búsqueda o filtro de categoría activo (vacío = "sin resultados"). */
  public readonly hasActiveFilter = computed(() => !!this.searchTerm() || !!this.filterCategoryId());

  public readonly filteredProducts = computed(() => {
    const products = this.productStore.productList().products;
    const categoryId = this.filterCategoryId();
    const base = categoryId
      ? products.filter((p) => p.categoryList.ids.includes(categoryId))
      : products;

    const order = this.sortOrder();
    if (order !== 'az' && order !== 'za') {
      // Orden manual. Filtrando por categoría: el orden propio de esa
      // categoría; los que no tienen posición van al final conservando el
      // orden global (sort estable).
      const positions = categoryId ? this.categoryPositions() : null;
      if (!positions || positions.size === 0) return base;
      const rank = (p: Product) =>
        positions.get(String(p.id)) ?? Number.POSITIVE_INFINITY;
      return [...base].sort((a, b) => rank(a) - rank(b));
    }
    // Copia antes de ordenar (no mutar el array del store). Locale es + numeric
    // para que "Camiseta 2" venga antes que "Camiseta 10".
    const sorted = [...base].sort((a, b) =>
      (a.name ?? '').localeCompare(b.name ?? '', 'es', {
        sensitivity: 'base',
        numeric: true,
      })
    );
    return order === 'za' ? sorted.reverse() : sorted;
  });

  /** El reordenamiento por arrastre solo tiene sentido en orden manual y
   *  paginado (no en alfabético ni en "Todos"/virtual scroll). Sin filtro
   *  reordena el catálogo completo (`products.position`); filtrando por una
   *  categoría reordena SOLO esa categoría (`category_position`, CAT-209). */
  public readonly canReorder = computed(() => {
    const order = this.sortOrder();
    // Con búsqueda el store/listado es solo un subconjunto: `drop` renumeraría
    // ese subconjunto desde 0 y chocaría con las posiciones del resto.
    return (
      !this.showAll() &&
      order !== 'az' &&
      order !== 'za' &&
      !this.searchTerm() &&
      (!this.filterCategoryId() || this.categoryPositions() !== null)
    );
  });

  /** Se está ordenando dentro de una categoría (para el aviso en pantalla). */
  public readonly isCategoryReorder = computed(
    () => !!this.filterCategoryId() && this.canReorder()
  );

  public readonly currentPageItems = computed(() => {
    const products = this.filteredProducts();
    return products.slice(this.pageFirst(), this.pageFirst() + this.pageRows());
  });

  /** Ítems realmente renderizados en pantalla. En modo "Todos" el virtual scroll
   *  pinta `filteredProducts()` completo, no el slice paginado; el header
   *  "seleccionar todo" y las acciones masivas deben operar sobre ESTE set o
   *  quedan desincronizados (p. ej. si `pageRows` quedó fijado en un total viejo
   *  y luego el filtro se ensancha, el slice mostraría menos de lo visible). */
  public readonly renderedItems = computed(() =>
    this.showAll() ? this.filteredProducts() : this.currentPageItems(),
  );

  /** `rows` que recibe el paginador. En modo "Todos" se ata al total del set
   *  filtrado (⇒ una sola página, sin controles de página falsos) y mantiene la
   *  opción "Todos" resaltada aunque el conteo cambie por un alta/baja o porque
   *  el filtro se ensanchó tras elegir "Todos". En modo paginado es `pageRows`. */
  public readonly paginatorRows = computed(() =>
    this.showAll() ? Math.max(this.filteredProducts().length, 1) : this.pageRows(),
  );

  /** Products locked by the free-plan limit. When a tenant is downgraded to the
   *  free plan and has more products than it allows, only the first `maxProducts`
   *  visible (non-hidden) products — by their `position` order, same as the
   *  public catalog — stay active. The rest are kept in the DB but locked here:
   *  not visible in the storefront and not editable until they upgrade. */
  public readonly lockedIds = computed(() => {
    const locked = new Set<string>();
    if (!this.planStore.isFreePlan()) return locked;
    const cap = this.planStore.maxProducts();
    if (cap <= 0) return locked; // 0 = unlimited sentinel
    let rank = 0;
    for (const p of this.productStore.productList().products) {
      if (p.isHidden) continue; // hidden products don't consume a visible slot
      if (rank >= cap) locked.add(String(p.id));
      rank++;
    }
    return locked;
  });

  public isLocked(item: Product): boolean {
    return this.lockedIds().has(String(item.id));
  }

  /** Stock shown in the list's Stock column (sums sizes, see totalStockOf). */
  public stockOf(item: Product): number | null {
    return totalStockOf(item);
  }

  /** Intercepts an edit attempt on a plan-locked product: surfaces the upgrade
   *  dialog instead of navigating. No-op for unlocked products. */
  public onLockedAttempt(item: Product): void {
    if (this.isLocked(item)) {
      this.planLimitDialog.show();
    }
  }

  public readonly isAllPageSelected = computed(() => {
    const pageItems = this.renderedItems();
    if (pageItems.length === 0) return false;
    const ids = this.selectedIds();
    return pageItems.every((p) => ids.has(String(p.id)));
  });

  @ViewChild(ConfirmDialogComponent)
  public confirmDialog!: ConfirmDialogComponent;

  private readonly importHub = inject(ImportHubLauncher);

  @ViewChild(PlanLimitDialogComponent)
  public planLimitDialog!: PlanLimitDialogComponent;

  @ViewChild('categoryDialog')
  public categoryDialog!: DialogComponent;

  /** Término de búsqueda activo (el store solo trae los que coinciden). */
  private readonly searchTerm = signal('');

  public searchForm = new FormGroup({
    search: new FormControl('', []),
  });

  private searchSubscription?: Subscription;

  private readonly clampPageFirstOnOverflow = effect(() => {
    const total = this.filteredProducts().length;
    const first = this.pageFirst();
    const rows = this.pageRows();
    if (total === 0) {
      if (first !== 0) this.pageFirst.set(0);
      return;
    }
    if (first >= total) {
      const lastPageFirst = Math.floor((total - 1) / rows) * rows;
      this.pageFirst.set(lastPageFirst);
    }
  });

  ngOnInit() {
    // Alto de fila del virtual scroll según el breakpoint actual + reaccionar
    // a cambios de tamaño (rotar el móvil, redimensionar la ventana).
    if (this.desktopMq) {
      this.rowSize.set(this.desktopMq.matches ? 128 : 96);
      this.desktopMq.addEventListener('change', this.onBreakpointChange);
    }

    // Prime tenant currency cache (localStorage → DB fallback)
    this.tenantStore.getTenantIdAsync().then((tid) => {
      if (tid) this.tenantCurrency.load(tid);
    });

    this.productStore.productList$();
    this.planStore.loadTenantPlanUsage();
    this.categoryStore.categoryList$(1, 100);

    this.searchSubscription = this.searchForm.controls.search.valueChanges
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe((searchTerm) => {
        this.clearSelection();
        this.searchTerm.set((searchTerm || '').trim());
        this.productStore.productList$(searchTerm || '');
      });
  }

  ngOnDestroy() {
    this.searchSubscription?.unsubscribe();
    this.desktopMq?.removeEventListener('change', this.onBreakpointChange);
  }

  public onCategoryFilterChange(categoryId: string | null): void {
    // The seeded "Ver todos" category clears the filter — same behavior as
    // the public catalog. Selecting it from the dropdown should show every
    // product, not filter to that pseudo-category.
    const category = this.categoryStore
      .categoryList()
      .categories.find((c) => c.id === categoryId);
    const resolvedId = category?.isViewAll ? null : categoryId;

    this.filterCategoryId.set(resolvedId);
    this.pageFirst.set(0);
    this.clearSelection();
    void this.loadCategoryPositions(resolvedId);
  }

  /** Trae el orden propio de la categoría filtrada. Descarta respuestas de una
   *  categoría que ya no está seleccionada (cambios rápidos de filtro). */
  private async loadCategoryPositions(categoryId: string | null): Promise<void> {
    const request = ++this.categoryPositionsRequest;
    this.categoryPositions.set(null);
    if (!categoryId) return;
    const result = await this.productService.getCategoryPositions(categoryId);
    if (request !== this.categoryPositionsRequest) return;
    result
      .mapRight((positions) => this.categoryPositions.set(positions))
      .mapLeft(() =>
        this.toastService.error(
          new Exception('No se pudo cargar el orden de la categoría')
        )
      );
  }

  public onSortChange(order: 'default' | 'az' | 'za' | null): void {
    // "Predeterminado" y limpiar (×) dejan el orden manual como `null`, para que
    // el select muestre su placeholder gris (mismo look que Categoría) en vez de
    // un valor resaltado. Solo az/za quedan como selección visible.
    this.sortOrder.set(order === 'default' ? null : order);
    this.pageFirst.set(0);
    this.clearSelection();
  }

  public onPageChange(event: PaginatorState) {
    this.pageFirst.set(event.first ?? 0);
    this.pageRows.set(event.rows ?? 10);
  }

  public async drop(event: CdkDragDrop<Product[]>) {
    if (event.previousIndex === event.currentIndex) return;

    const categoryId = this.filterCategoryId();
    if (categoryId) {
      await this.dropInCategory(categoryId, event);
      return;
    }

    const offset = this.pageFirst();
    const products = [...this.productStore.productList().products];
    const movedItem = products.splice(offset + event.previousIndex, 1)[0];
    products.splice(offset + event.currentIndex, 0, movedItem);

    this.productStore.set(ProductList.from(products));
    await this.productService.updatePositions(products);
  }

  /** Reordena dentro de la categoría filtrada: renumera TODOS sus productos
   *  (0..n-1) en el orden que se ve y lo guarda en una sola llamada. El orden
   *  global del catálogo no cambia. */
  private async dropInCategory(
    categoryId: string,
    event: CdkDragDrop<Product[]>
  ): Promise<void> {
    const previous = this.categoryPositions();
    const offset = this.pageFirst();
    const ordered = [...this.filteredProducts()];
    const [moved] = ordered.splice(offset + event.previousIndex, 1);
    ordered.splice(offset + event.currentIndex, 0, moved);

    const ids = ordered.map((p) => String(p.id));
    this.categoryPositions.set(new Map(ids.map((id, index) => [id, index])));

    const result = await this.productService.updateCategoryPositions(
      categoryId,
      ids
    );
    result.mapLeft(() => {
      // Si el filtro sigue en la misma categoría, volver al orden anterior.
      if (this.filterCategoryId() === categoryId) {
        this.categoryPositions.set(previous);
      }
      this.toastService.error(
        new Exception('No se pudo guardar el orden de la categoría')
      );
    });
  }

  public toggleProduct(product: Product) {
    const ids = new Set(this.selectedIds());
    const id = String(product.id);
    if (ids.has(id)) {
      ids.delete(id);
    } else {
      ids.add(id);
    }
    this.selectedIds.set(ids);
  }

  public isSelected(product: Product): boolean {
    return this.selectedIds().has(String(product.id));
  }

  public toggleAllPage() {
    const pageItems = this.renderedItems();
    const ids = new Set(this.selectedIds());
    const allSelected = this.isAllPageSelected();

    for (const p of pageItems) {
      if (allSelected) {
        ids.delete(String(p.id));
      } else {
        ids.add(String(p.id));
      }
    }
    this.selectedIds.set(ids);
  }

  public clearSelection() {
    this.selectedIds.set(new Set());
  }

  public onDelete(product: Product) {
    this.deleteMode.set('single');
    this.selectedProduct.set(product);
    this.confirmDialog.warning();
  }

  public onDeleteSelected() {
    this.deleteMode.set('bulk');
    this.confirmDialog.warning();
  }

  public onAssignCategories() {
    this.bulkCategoryIds.set([]);
    this.categoryDialog.show();
  }

  /** Edición masiva tipo Excel (CAT-76, pedido de Moto Fox). */
  public openBulkEdit(): void {
    this.router.navigate(['/admin/products/bulk-edit']);
  }

  public onCreateProduct(): void {
    if (!this.planStore.canCreateProduct()) {
      this.planLimitDialog.show();
      return;
    }
    this.router.navigate(['/admin/products/create']);
  }

  /** Ítems del menú "más acciones" (⋯) de la fila abierta. Se reconstruye
   *  al abrir según los permisos del usuario (duplicar/eliminar) y, en
   *  teléfono, también ocultar/mostrar y compartir. */
  public readonly rowMenuItems = signal<MenuItem[]>([]);

  /** Abre el menú ⋯ de una fila con las acciones secundarias. */
  public openRowMenu(event: Event, item: Product, menu: MenuComponent, mobile = false): void {
    this.rowMenuItems.set([
      // En teléfono la fila solo muestra lápiz y ⋯ (para no tapar nombre y
      // precio), así que ocultar/mostrar y compartir viven dentro del menú.
      ...(mobile
        ? [
            {
              label: item.isHidden ? 'Mostrar' : 'Ocultar',
              icon: item.isHidden ? 'eye' : 'eye-off',
              command: () => this.onToggleHidden(item),
            },
            { label: 'Compartir', icon: 'share2', command: () => this.onShare(item) },
          ]
        : []),
      ...(this.canCreateProduct()
        ? [{ label: 'Duplicar', icon: 'copy', command: () => this.onDuplicate(item) }]
        : []),
      ...(this.canViewHistory()
        ? [{ label: 'Ver historial', icon: 'history', command: () => this.onViewHistory(item) }]
        : []),
      ...(this.canDeleteProduct()
        ? [{ label: 'Eliminar', icon: 'trash', styleClass: 'danger', command: () => this.onDelete(item) }]
        : []),
    ]);
    menu.toggle(event);
  }

  /** Abre la bitácora (Equipo → Bitácora) filtrada por este producto: quién
   *  lo cambió y qué órdenes le movieron el stock. */
  public onViewHistory(item: Product): void {
    this.router.navigate(['/admin/teams'], {
      queryParams: { tab: 'bitacora', tipo: 'products', id: item.id, nombre: item.name },
    });
  }

  /** Ejecuta la acción elegida del menú ⋯ y lo cierra (autoClose off). */
  public onRowMenuSelect(item: MenuItem, menu: MenuComponent): void {
    menu.hide();
    item.command?.({} as never);
  }

  /** Oculta/muestra el producto en el catálogo público desde el listado —
   *  antes solo se podía entrando al editor. */
  public async onToggleHidden(item: Product): Promise<void> {
    if (this.isLocked(item)) {
      this.onLockedAttempt(item);
      return;
    }
    if (this.isProcessing()) return;
    this.isProcessing.set(true);
    const hidden = !item.isHidden;
    const result = await this.productFacade.setHidden(String(item.id), hidden);
    result.mapRight(() => {
      this.toastService.success(
        hidden ? 'Producto oculto del catálogo' : 'Producto visible en el catálogo'
      );
      this.refreshList();
    });
    this.isProcessing.set(false);
  }

  /** Duplica un producto: crea una copia exacta con el sufijo "(copia)" y
   *  queda oculta por defecto (`is_hidden: true`) para que el dueño la
   *  ajuste antes de publicarla. */
  public async onDuplicate(product: Product): Promise<void> {
    if (this.isProcessing()) return;
    if (!this.planStore.canCreateProduct()) {
      this.planLimitDialog.show();
      return;
    }
    this.isProcessing.set(true);
    const result = await this.productFacade.duplicate(String(product.id));
    result.mapRight(() => {
      this.toastService.success('Producto duplicado correctamente');
      this.refreshList();
      // El conteo del plan subió: re-consultar para que el límite/modal
      // refleje el nuevo uso (el PlanStore está cacheado).
      this.planStore.refreshUsage();
    });
    this.isProcessing.set(false);
  }

  /** Copia al portapapeles la URL pública del producto. Pattern:
   *  `https://{slug}.catalogohoy.com/?product={id}`. El catálogo público
   *  lee ese query param al cargar y abre el modal de detalle. */
  public async onShare(product: Product): Promise<void> {
    const slug = this.tenantStore.tenantSlug();
    if (!slug) return;
    const url = `https://${slug}.catalogohoy.com/?product=${product.id}`;
    try {
      await navigator.clipboard.writeText(url);
      this.copiedId.set(String(product.id));
      this.toastService.success('Link copiado al portapapeles');
      setTimeout(() => {
        if (this.copiedId() === String(product.id)) this.copiedId.set(null);
      }, 2000);
    } catch {
      /* clipboard puede no estar disponible en navegadores muy viejos */
    }
  }

  public openImportExport(): void {
    this.importHub.open();
  }

  public async onConfirmDelete() {
    if (this.isProcessing()) return;

    this.isProcessing.set(true);
    if (this.deleteMode() === 'single') {
      const product = this.selectedProduct();
      if (product) {
        const result = await this.productFacade.delete(String(product.id));
        result.mapRight(() => {
          this.refreshList();
          // Al borrar se libera cupo del plan: re-consultar el uso para que
          // `canCreateProduct` se actualice y no siga apareciendo el modal de
          // límite (el PlanStore queda cacheado si no se refresca).
          this.planStore.refreshUsage();
        });
      }
    } else {
      const ids = Array.from(this.selectedIds());
      if (ids.length > 0) {
        const result = await this.productFacade.deleteMany(ids);
        result.mapRight(() => this.clearSelection());
        // También si falló a medias: la lista muestra lo que de verdad quedó.
        this.refreshList();
        this.planStore.refreshUsage();
      }
    }
    this.isProcessing.set(false);
  }

  // El multiselect puede reemitir un id ya elegido (re-click) → sin deduplicar,
  // el par (producto, categoría) repetido rompe la constraint única al asignar
  // y además se ve el chip duplicado. Deduplicamos en la fuente.
  public onBulkCategoriesChange(ids: string[]): void {
    this.bulkCategoryIds.set(Array.from(new Set(ids)));
  }

  public async onConfirmCategoryAssign() {
    if (this.isProcessing()) return;

    this.isProcessing.set(true);
    const productIds = Array.from(this.selectedIds());
    const categoryIds = Array.from(new Set(this.bulkCategoryIds()));

    const result = await this.productFacade.replaceCategories({ productIds, categoryIds });
    result.mapRight(() => {
      this.categoryDialog.hide();
      this.clearSelection();
      this.refreshList();
    });
    this.isProcessing.set(false);
  }

  // Inline category creation from inside the category dropdown.
  public readonly newCategoryName = signal('');
  public readonly creatingCategory = signal(false);

  public async onCreateCategoryFromDropdown() {
    const name = this.newCategoryName().trim();
    if (!name || this.creatingCategory()) return;
    this.creatingCategory.set(true);
    const result = await this.categoryStore.save({ name, isVisible: true });
    this.creatingCategory.set(false);
    result.fold(
      () => this.toastService.warning('No se pudo crear la categoría'),
      (created) => {
        if (created) {
          this.bulkCategoryIds.set([
            ...this.bulkCategoryIds(),
            String(created.id),
          ]);
          this.newCategoryName.set('');
          this.toastService.success('Categoría creada');
        }
      }
    );
  }

  public getDeleteDialogContent(): string {
    if (this.deleteMode() === 'single') {
      return '¿Estás seguro de que deseas eliminar este producto? Esta acción es irreversible.';
    }
    return `¿Estás seguro de que deseas eliminar ${this.selectedIds().size} productos? Esta acción es irreversible.`;
  }

  private refreshList() {
    const currentSearch = this.searchForm.controls.search.value || '';
    this.productStore.productList$(currentSearch);
  }
}
