import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import {
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import {
  ButtonComponent,
  ConfirmDialogComponent,
  IconComponent,
  InputTextComponent,
  SkeletonListComponent,
  TooltipDirective, ModuleEmptyComponent } from '@ui';
import { ToastService } from '@shared/infrastructure';
import { TenantStore } from '@catalogohoy/tenant';
import { PaginatorModule } from 'primeng/paginator';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { CategoryFacade } from '../../../application';
import { Category, CategoryList } from '../../../domain';
import { CategoryStore } from '../../../infrastructure';
import { CategoryService } from '../../../infrastructure/category.service';

@Component({
  selector: 'lib-category-list',
  imports: [ModuleEmptyComponent,
    ReactiveFormsModule,
    RouterLink,
    TranslocoPipe,
    ButtonComponent,
    InputTextComponent,
    IconComponent,
    PaginatorModule,
    DragDropModule,
    ConfirmDialogComponent,
    SkeletonListComponent,
    TooltipDirective,
  ],
  templateUrl: './list.html',
  styleUrl: './list.css',
  host: {
    class: 'flex-1 flex flex-col min-h-0',
  },
})
export default class CategoryListComponent implements OnInit {
  public readonly categoryStore = inject(CategoryStore);
  public readonly categoryFacade = inject(CategoryFacade);
  public readonly categoryService = inject(CategoryService);
  private readonly toastService = inject(ToastService);
  private readonly tenantStore = inject(TenantStore);
  private readonly destroyRef = inject(DestroyRef);
  /** Id of the category whose share link was just copied — drives the
   *  "¡Link copiado!" tooltip feedback for ~2s. */
  public readonly copiedCategoryId = signal<string | null>(null);
  public readonly isCreating = signal(false);
  public readonly isSaving = signal(false);
  public readonly createControl = new FormControl('', [Validators.required]);
  public readonly selectedCategory = signal<Category | null>(null);
  /** Id of the category currently being toggled, or null. Used to disable
   *  the eye button while the update request is in flight. */
  public readonly isTogglingVisibility = signal<string | number | null>(null);

  /** Buscador por nombre (mismo patrón que el listado de productos). */
  public readonly searchControl = new FormControl('', { nonNullable: true });
  public readonly searchTerm = signal('');
  /** Con búsqueda activa el listado es un subconjunto: arrastrar renumeraría
   *  ese subconjunto y chocaría con las posiciones del resto de categorías. */
  public readonly canReorder = computed(() => !this.searchTerm());

  @ViewChild(ConfirmDialogComponent)
  public confirmDialog!: ConfirmDialogComponent;

  // Pagination state
  public first = 0;
  public rows = 10;

  ngOnInit() {
    this.loadData();

    this.searchControl.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((value) => {
        const term = value.trim();
        if (term === this.searchTerm()) return;
        this.searchTerm.set(term);
        this.first = 0;
        this.loadData();
      });
  }

  loadData() {
    const page = this.first / this.rows + 1;
    this.categoryStore.categoryList$(page, this.rows, this.searchTerm());
  }

  public clearSearch() {
    this.searchControl.setValue('');
  }

  onPageChange(event: { first?: number; rows?: number }) {
    this.first = event.first ?? 0;
    this.rows = event.rows ?? 10;
    this.loadData();
  }

  public toggleCreate() {
    this.isCreating.set(true);
  }

  public cancelCreate() {
    this.isCreating.set(false);
    this.createControl.reset();
  }

  public async saveCreate() {
    if (this.createControl.invalid || !this.createControl.value || this.isSaving()) return;

    this.isSaving.set(true);
    const name = this.createControl.value;
    const result = await this.categoryFacade.create({
      name,
      isVisible: true,
    });

    result.mapRight(() => {
      this.cancelCreate();
      this.loadData();
    });
    this.isSaving.set(false);
  }

  public onDelete(category: Category) {
    // The seeded "Ver todos" category acts as the public catalog's clear-filter
    // pill. Removing it silently changes how customers navigate, so we block
    // deletion — the user can still hide it via the visibility toggle if they
    // don't want it on the public catalog.
    if (category.isViewAll) {
      this.toastService.error(
        'Esta categoría no se puede eliminar. Si no quieres mostrarla en tu catálogo público, desactiva la visibilidad.' as any
      );
      return;
    }
    this.selectedCategory.set(category);
    this.confirmDialog.warning();
  }

  public async onToggleVisibility(category: Category) {
    if (this.isTogglingVisibility() !== null) return;

    this.isTogglingVisibility.set(category.id);
    const result = await this.categoryFacade.update({
      id: String(category.id),
      name: category.name,
      description: category.description ?? undefined,
      isVisible: !category.isVisible,
    });

    result
      .mapRight(() => this.loadData())
      .mapLeft(() =>
        this.toastService.error(
          'No se pudo actualizar la visibilidad de la categoría' as any
        )
      );
    this.isTogglingVisibility.set(null);
  }

  /** Copies the public catalog link pre-filtered to this category. Opening
   *  the shared link selects the category and shows only its products. */
  public async onShare(category: Category): Promise<void> {
    const slug = this.tenantStore.tenantSlug();
    if (!slug) return;
    const url = `https://${slug}.catalogohoy.com/?category=${category.id}`;
    try {
      await navigator.clipboard.writeText(url);
      this.copiedCategoryId.set(String(category.id));
      this.toastService.success('Link de la categoría copiado');
      setTimeout(() => {
        if (this.copiedCategoryId() === String(category.id)) {
          this.copiedCategoryId.set(null);
        }
      }, 2000);
    } catch {
      /* clipboard may be unavailable */
    }
  }

  public async onConfirmDelete() {
    const category = this.selectedCategory();
    if (!category || this.isSaving()) return;

    this.isSaving.set(true);
    const result = await this.categoryFacade.delete(String(category.id));
    result.mapRight(() => {
      this.loadData();
    });
    this.isSaving.set(false);
  }

  public async drop(event: CdkDragDrop<Category[]>) {
    if (!this.canReorder()) return;
    if (event.previousIndex === event.currentIndex) return;

    const categories = [...this.categoryStore.categoryList().categories];
    const movedItem = categories.splice(event.previousIndex, 1)[0];
    categories.splice(event.currentIndex, 0, movedItem);

    this.categoryStore.set(CategoryList.from(categories));
    // Pass `first` (the global index of this page's first item) so the
    // service writes positions like 10, 11, 12, … on page 2 instead of
    // 0, 1, 2, … which would clobber page 1.
    await this.categoryService.updatePositions(categories, this.first);
  }
}
