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
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { CategoryStore } from '@catalogohoy/category';
import { TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { TenantStore } from '@catalogohoy/tenant';
import { Exception, firstImageUrl } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import {
  ButtonComponent,
  ConfirmDialogComponent,
  DialogComponent,
  IconComponent,
  InputTextComponent,
  MultiSelectComponent,
  ProductMediaComponent,
  SelectComponent,
  TabHeader,
  TabPanelDirective,
  TabsComponent,
  ToggleComponent,
} from '@ui';
import {
  DISCOUNT_TYPES,
  DiscountStatus,
  discountStatus,
  DiscountType,
  discountTypeInfo,
  offerPriceFrom,
  ProductOfferMode,
  ProductOfferRow,
  StoreDiscount,
} from '../../../domain';
import { ProductService, StoreDiscountService } from '../../../infrastructure';

type Tab = 'list' | 'offers' | 'bulk';

const STATUS_LABEL: Record<DiscountStatus, string> = {
  active: 'Activo',
  paused: 'Pausado',
  expired: 'Vencido',
  scheduled: 'Programado',
  used_up: 'Agotado',
};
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
    ConfirmDialogComponent,
    DialogComponent,
    IconComponent,
    InputTextComponent,
    MultiSelectComponent,
    ProductMediaComponent,
    SelectComponent,
    TabPanelDirective,
    TabsComponent,
    ToggleComponent,
  ],
  templateUrl: './discounts.html',
  styleUrl: './discounts.css',
  host: {
    class: 'flex-1 flex flex-col min-h-0 pb-8 px-4',
  },
})
export default class ProductDiscounts implements OnInit {
  private readonly productService = inject(ProductService);
  private readonly discountService = inject(StoreDiscountService);
  private readonly toast = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly permissions = inject(TeamPermissionsStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly tenantStore = inject(TenantStore);
  private readonly router = inject(Router);
  public readonly categoryStore = inject(CategoryStore);

  @ViewChild('applyConfirm') applyConfirm!: ConfirmDialogComponent;
  @ViewChild('clearConfirm') clearConfirm!: ConfirmDialogComponent;
  @ViewChild('deleteConfirm') deleteConfirm!: ConfirmDialogComponent;
  @ViewChild('typePicker') typePicker!: DialogComponent;

  public readonly canEdit = computed(
    () => this.permissions.isOwner() || this.permissions.can()('productos', 'edit')
  );

  /** Igual que el listado: en Venezuela los precios del admin van en USD. */
  public readonly cs = computed(() =>
    this.tenantCurrency.isVenezuela() ? '$' : this.tenantCurrency.localSymbol() || '$'
  );

  public readonly tab = signal<Tab>('list');
  public readonly tabHeaders: TabHeader[] = [
    { ref: 'list', label: 'Descuentos' },
    { ref: 'offers', label: 'Productos en oferta' },
    { ref: 'bulk', label: 'Descuento masivo' },
  ];

  public onTabChange(value: string | number | undefined): void {
    if (value === 'list' || value === 'offers' || value === 'bulk') this.tab.set(value);
  }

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

  // ── Descuentos (lista estilo TakeApp) ────────────────────────────────────
  public readonly discounts = signal<StoreDiscount[]>([]);
  public readonly isLoadingDiscounts = signal(true);
  public readonly deleteMessage = signal('');
  private toDelete: StoreDiscount | null = null;
  public readonly types = DISCOUNT_TYPES;
  public readonly typeInfo = (d: StoreDiscount) => discountTypeInfo(d.type);
  public readonly statusOf = (d: StoreDiscount) => discountStatus(d);
  public readonly statusLabel = (d: StoreDiscount) => STATUS_LABEL[discountStatus(d)];

  async ngOnInit(): Promise<void> {
    this.categoryStore.categoryList$(1, 100);
    // `?tab=offers` / `?tab=bulk` abre directo esa pestaña (`?tab=coupons`
    // era la pestaña vieja de cupones: ahora es la lista).
    const m = /[?&]tab=(offers|bulk)/.exec(this.router.url);
    if (m) this.tab.set(m[1] as Tab);
    await Promise.all([this.loadOffers(), this.loadDiscounts()]);
  }

  public async loadDiscounts(): Promise<void> {
    this.isLoadingDiscounts.set(true);
    const result = await this.discountService.list();
    this.isLoadingDiscounts.set(false);
    result
      .mapRight((rows) => this.discounts.set(rows))
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
  }

  public openTypePicker(): void {
    this.typePicker.show();
  }

  public createOfType(type: DiscountType): void {
    if (!discountTypeInfo(type).available) return;
    this.typePicker.hide();
    this.router.navigate(['/admin/products/discounts/new'], { queryParams: { type } });
  }

  public editDiscount(d: StoreDiscount): void {
    this.router.navigate(['/admin/products/discounts', d.id]);
  }

  /** "20% de descuento · compra mínima $10 · vence el 31 dic". */
  public discountSummary(d: StoreDiscount): string {
    const t = (k: string, p: Record<string, unknown> = {}) => this.transloco.translate(k, p);
    const parts: string[] = [];
    if (d.type === 'free_shipping') parts.push(t('Envío gratis'));
    else
      parts.push(
        t('{amount} de descuento', {
          amount: d.valueType === 'percent' ? `${d.value}%` : `${this.cs()}${money(d.value)}`,
        })
      );
    const n = d.targetIds.length;
    if (d.appliesTo === 'products') parts.push(t(n === 1 ? '{n} producto' : '{n} productos', { n }));
    if (d.appliesTo === 'categories') parts.push(t(n === 1 ? '{n} categoría' : '{n} categorías', { n }));
    if (d.minOrder > 0) parts.push(t('compra mínima {amount}', { amount: `${this.cs()}${money(d.minOrder)}` }));
    if (d.minItems > 0) parts.push(t('mínimo {n} artículos', { n: d.minItems }));
    if (d.endsAt) {
      const date = new Date(d.endsAt).toLocaleDateString(this.transloco.getActiveLang(), { day: 'numeric', month: 'short' });
      parts.push(t('vence el {date}', { date }));
    }
    return parts.join(' · ');
  }

  public async toggleDiscount(d: StoreDiscount, isActive: boolean): Promise<void> {
    const result = await this.discountService.update(d.id, { isActive });
    result
      .mapRight(async (updated) => {
        this.discounts.update((list) => list.map((x) => (x.id === d.id ? updated : x)));
        if (d.type === 'automatic') await this.loadOffers();
      })
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
  }

  public askDelete(d: StoreDiscount): void {
    this.toDelete = d;
    const name = escapeHtml(d.code || d.name);
    this.deleteMessage.set(
      d.type === 'automatic'
        ? `Vas a eliminar el descuento <strong>${name}</strong>. Sus productos vuelven a su precio normal.`
        : `Vas a eliminar el descuento <strong>${name}</strong>. Las órdenes que ya lo usaron no cambian.`
    );
    this.deleteConfirm.warning();
  }

  public async onConfirmDelete(): Promise<void> {
    const d = this.toDelete;
    this.toDelete = null;
    if (!d) return;
    const result = await this.discountService.remove(d.id);
    result
      .mapRight(async () => {
        this.toast.success('Descuento eliminado.');
        this.discounts.update((list) => list.filter((x) => x.id !== d.id));
        if (d.type === 'automatic') await this.loadOffers();
      })
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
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
