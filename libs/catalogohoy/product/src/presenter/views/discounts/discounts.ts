import {
  Component,
  computed,
  inject,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { CategoryStore } from '@catalogohoy/category';
import { TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { TenantStore } from '@catalogohoy/tenant';
import { Exception, firstImageUrl } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import {
  ButtonComponent,
  CardComponent,
  ConfirmDialogComponent,
  IconComponent,
  InputTextComponent,
  MultiSelectComponent,
  ProductMediaComponent,
  SelectComponent,
} from '@ui';
import {
  offerPriceFrom,
  ProductOfferMode,
  ProductOfferRow,
} from '../../../domain';
import { ProductService } from '../../../infrastructure';

type Tab = 'bulk' | 'offers';
type Scope = 'all' | 'categories';

/**
 * Productos → Descuentos (pedido de Gaby, 2026-12-14: "poner descuento a todos
 * los productos del catálogo"). Descuento masivo en % o monto a todo el
 * catálogo o a unas categorías, y la lista de productos en oferta para
 * quitarlos. Reusa las ofertas que ya existen (precio normal tachado), así el
 * checkout, el POS, la factura y el Asistente ya las entienden.
 */
@Component({
  selector: 'lib-product-discounts',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonComponent,
    CardComponent,
    ConfirmDialogComponent,
    IconComponent,
    InputTextComponent,
    MultiSelectComponent,
    ProductMediaComponent,
    SelectComponent,
  ],
  templateUrl: './discounts.html',
  host: {
    class: 'flex-1 flex flex-col min-h-0 container max-w-4xl mx-auto pb-8 px-4',
  },
})
export default class ProductDiscounts implements OnInit {
  private readonly productService = inject(ProductService);
  private readonly toast = inject(ToastService);
  private readonly permissions = inject(TeamPermissionsStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly router = inject(Router);
  public readonly categoryStore = inject(CategoryStore);

  @ViewChild('applyConfirm') applyConfirm!: ConfirmDialogComponent;
  @ViewChild('clearConfirm') clearConfirm!: ConfirmDialogComponent;

  public readonly canEdit = computed(
    () => this.permissions.isOwner() || this.permissions.can()('productos', 'edit')
  );

  /** Igual que el listado: en Venezuela los precios del admin van en USD. */
  public readonly cs = computed(() =>
    this.tenantCurrency.isVenezuela() ? '$' : this.tenantCurrency.localSymbol() || '$'
  );

  public readonly tab = signal<Tab>('bulk');

  // ── Descuento masivo ─────────────────────────────────────────────────────
  public readonly scope = signal<Scope>('all');
  public readonly categoryIds = signal<string[]>([]);
  public readonly mode = signal<Exclude<ProductOfferMode, 'clear'>>('percent');
  public readonly value = signal<string>('');
  public readonly quickPercents = [10, 15, 20, 30, 50];

  public readonly scopeOptions = [
    { label: 'Todo el catálogo', value: 'all' },
    { label: 'Solo algunas categorías', value: 'categories' },
  ];
  public readonly modeOptions = [
    { label: 'Porcentaje (%)', value: 'percent' },
    { label: 'Monto fijo', value: 'amount' },
  ];

  /** Categorías reales (sin "Ver todos", que no agrupa productos). */
  public readonly categories = computed(() =>
    this.categoryStore
      .categoryList()
      .categories.filter((c) => !c.isViewAll)
      .map((c) => ({ id: String(c.id), name: c.name }))
  );

  /** Valor numérico del input (acepta coma decimal). NaN = inválido. */
  public readonly numericValue = computed(() =>
    Number(String(this.value() ?? '').trim().replace(',', '.'))
  );

  /** Ejemplo en vivo debajo del formulario: "$10,00 → $8,00". */
  public readonly example = computed(() => {
    const v = this.numericValue();
    if (!isFinite(v) || v <= 0) return null;
    const base = this.mode() === 'percent' ? 10 : Math.max(10, Math.ceil(v * 2));
    const offer = offerPriceFrom(base, this.mode(), v);
    return offer === null ? null : { base, offer };
  });

  public readonly isApplying = signal(false);
  public readonly confirmMessage = signal('');
  private pending: {
    categoryIds: string[] | null;
    productIds?: number[];
    mode: ProductOfferMode;
    value: number;
  } | null = null;

  // ── Productos en oferta ──────────────────────────────────────────────────
  public readonly offers = signal<ProductOfferRow[]>([]);
  public readonly isLoadingOffers = signal(true);
  public readonly clearMessage = signal('');

  async ngOnInit(): Promise<void> {
    this.categoryStore.categoryList$(1, 100);
    await this.loadOffers();
    // `?tab=offers` abre directo la lista de productos en oferta.
    if (this.router.url.includes('tab=offers')) this.tab.set('offers');
  }

  public async loadOffers(): Promise<void> {
    this.isLoadingOffers.set(true);
    const result = await this.productService.listOffers();
    this.isLoadingOffers.set(false);
    result
      .mapRight((rows) => this.offers.set(rows))
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
  }

  public setQuickPercent(p: number): void {
    this.mode.set('percent');
    this.value.set(String(p));
  }

  /** "4.50" / "8": dos decimales solo cuando hay centavos. */
  public readonly money = money;

  public thumb(row: ProductOfferRow): string {
    return row.photo ? firstImageUrl([row.photo]) ?? row.photo : '';
  }

  public openCatalog(): void {
    const slug = this.tenantStore.tenantSlug();
    if (slug) window.open(`https://${slug}.catalogohoy.com/?category=__offers__`, '_blank');
  }

  /** Paso 1: valida, simula y abre la confirmación con el conteo y ejemplos. */
  public async onApply(): Promise<void> {
    if (this.isApplying()) return;
    const v = this.numericValue();
    if (!isFinite(v) || v <= 0) {
      this.toast.error(new Exception('Escribe un valor válido (un número mayor a 0).'));
      return;
    }
    if (this.mode() === 'percent' && v >= 100) {
      this.toast.error(new Exception('El porcentaje debe ser menor a 100%.'));
      return;
    }
    const categoryIds = this.scope() === 'categories' ? this.categoryIds() : null;
    if (categoryIds && categoryIds.length === 0) {
      this.toast.error(new Exception('Elige al menos una categoría.'));
      return;
    }

    this.isApplying.set(true);
    const result = await this.productService.applyOffer({
      categoryIds,
      mode: this.mode(),
      value: v,
      dryRun: true,
    });
    this.isApplying.set(false);

    result
      .mapRight((r) => {
        if (r.changed === 0) {
          this.toast.info(
            r.total === 0
              ? 'No hay productos para aplicar el descuento.'
              : 'Ningún producto cambia: ya tienen ese descuento o quedarían en 0.'
          );
          return;
        }
        const what =
          this.mode() === 'percent' ? `${v}% de descuento` : `${this.cs()}${v} de descuento`;
        const where = categoryIds ? 'de las categorías elegidas' : 'de tu catálogo';
        const examples = r.sample
          .map(
            (s) =>
              `<li>${escapeHtml(s.name)}: <s>${this.cs()}${money(s.price)}</s> → <strong>${this.cs()}${money(s.offer)}</strong></li>`
          )
          .join('');
        const skipped = r.skipped
          ? `<p class="mt-2 text-sm">${r.skipped} producto${r.skipped === 1 ? '' : 's'} no cambia${r.skipped === 1 ? '' : 'n'} (ya lo tienen o quedarían en 0).</p>`
          : '';
        this.confirmMessage.set(
          `Vas a poner <strong>${what}</strong> en <strong>${r.changed}</strong> producto${r.changed === 1 ? '' : 's'} ${where}. El precio normal se verá tachado en tu catálogo.` +
            (examples ? `<ul class="mt-2 list-disc pl-5">${examples}</ul>` : '') +
            skipped
        );
        this.pending = { categoryIds, mode: this.mode(), value: v };
        this.applyConfirm.warning();
      })
      .mapLeft((e) => this.toast.error(new Exception(friendlyError(e.message))));
  }

  /** Paso 2: confirmado → aplica y refresca la lista de ofertas. */
  public async onConfirmApply(): Promise<void> {
    const p = this.pending;
    this.pending = null;
    if (!p || this.isApplying()) return;
    this.isApplying.set(true);
    const result = await this.productService.applyOffer({ ...p, dryRun: false });
    this.isApplying.set(false);
    result
      .mapRight(async (r) => {
        this.toast.success(
          p.mode === 'clear'
            ? `Listo: quitamos el descuento de ${r.changed} producto${r.changed === 1 ? '' : 's'}.`
            : `Listo: ${r.changed} producto${r.changed === 1 ? '' : 's'} en oferta.`
        );
        this.value.set('');
        await this.loadOffers();
        if (p.mode !== 'clear') this.tab.set('offers');
      })
      .mapLeft((e) => this.toast.error(new Exception(friendlyError(e.message))));
  }

  /** Quitar el descuento de un producto (sin confirmación: es reversible). */
  public async onClearOne(row: ProductOfferRow): Promise<void> {
    if (this.isApplying()) return;
    this.pending = { categoryIds: null, productIds: [row.id], mode: 'clear', value: 0 };
    await this.onConfirmApply();
  }

  public onClearAll(): void {
    const n = this.offers().length;
    if (!n) return;
    this.clearMessage.set(
      `Vas a quitar el descuento de <strong>${n}</strong> producto${n === 1 ? '' : 's'}. Vuelven a su precio normal.`
    );
    this.pending = { categoryIds: null, mode: 'clear', value: 0 };
    this.clearConfirm.warning();
  }

  public editProduct(row: ProductOfferRow): void {
    this.router.navigate(['/admin/products/edit', row.id]);
  }
}

function money(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
}

function friendlyError(msg: string): string {
  if (msg.includes('forbidden')) return 'No tienes permiso para editar productos.';
  if (msg.includes('invalid_percent')) return 'El porcentaje debe estar entre 0 y 100.';
  return msg;
}
