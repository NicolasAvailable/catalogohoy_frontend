import { Component, computed, inject, OnInit, signal, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { CategoryStore } from '@catalogohoy/category';
import { TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { TeamPermissionsStore } from '@catalogohoy/teams';
import { Exception } from '@shared/domain';
import { ToastService } from '@shared/infrastructure';
import { InputText } from 'primeng/inputtext';
import {
  ButtonComponent,
  CheckboxComponent,
  ConfirmDialogComponent,
  InputTextComponent,
  MultiSelectComponent,
  RadioButtonComponent,
  ToggleComponent,
} from '@ui';
import {
  CouponValueType,
  DiscountAppliesTo,
  DiscountType,
  discountTypeInfo,
  generateDiscountCode,
  normalizeCouponCode,
  StoreDiscount,
  StoreDiscountInput,
} from '../../../domain';
import { StoreDiscountService } from '../../../infrastructure';

type Requirement = 'none' | 'amount' | 'items';

/** Texto crudo de los inputs del formulario. */
interface Draft {
  isActive: boolean;
  name: string;
  code: string;
  valueType: CouponValueType;
  value: string;
  appliesTo: DiscountAppliesTo;
  productIds: number[];
  categoryIds: number[];
  requirement: Requirement;
  minOrder: string;
  minItems: string;
  limitTotal: boolean;
  usageLimit: string;
  limitPerCustomer: boolean;
  usageLimitPerCustomer: string;
  limitAmount: boolean;
  maxDiscountTotal: string;
  startsAt: string;
  hasEnd: boolean;
  endsAt: string;
}

/** "2026-12-14T09:30" en hora local (para <input type="datetime-local">). */
function toLocalInput(iso: string | Date | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function emptyDraft(type: DiscountType): Draft {
  return {
    isActive: true,
    name: '',
    code: type === 'code' ? generateDiscountCode() : '',
    valueType: 'percent',
    value: '',
    appliesTo: type === 'automatic' ? 'all' : 'order',
    productIds: [],
    categoryIds: [],
    requirement: type === 'order_value' || type === 'free_shipping' ? 'amount' : 'none',
    minOrder: '',
    minItems: '',
    limitTotal: false,
    usageLimit: '',
    limitPerCustomer: false,
    usageLimitPerCustomer: '1',
    limitAmount: false,
    maxDiscountTotal: '',
    startsAt: toLocalInput(new Date()),
    hasEnd: false,
    endsAt: '',
  };
}

function fromDiscount(d: StoreDiscount): Draft {
  return {
    isActive: d.isActive,
    name: d.name,
    code: d.code ?? '',
    valueType: d.valueType,
    value: d.type === 'free_shipping' ? '' : String(d.value),
    appliesTo: d.appliesTo,
    productIds: d.appliesTo === 'products' ? d.targetIds : [],
    categoryIds: d.appliesTo === 'categories' ? d.targetIds : [],
    requirement: d.minOrder > 0 ? 'amount' : d.minItems > 0 ? 'items' : 'none',
    minOrder: d.minOrder > 0 ? String(d.minOrder) : '',
    minItems: d.minItems > 0 ? String(d.minItems) : '',
    limitTotal: d.usageLimit !== null,
    usageLimit: d.usageLimit !== null ? String(d.usageLimit) : '',
    limitPerCustomer: d.usageLimitPerCustomer !== null,
    usageLimitPerCustomer: d.usageLimitPerCustomer !== null ? String(d.usageLimitPerCustomer) : '1',
    limitAmount: d.maxDiscountTotal !== null,
    maxDiscountTotal: d.maxDiscountTotal !== null ? String(d.maxDiscountTotal) : '',
    startsAt: toLocalInput(d.startsAt),
    hasEnd: !!d.endsAt,
    endsAt: toLocalInput(d.endsAt),
  };
}

const num = (s: string) => Number(String(s ?? '').trim().replace(',', '.'));

/**
 * Crear / editar un descuento (Productos → Descuentos → Crear descuento),
 * con las secciones de TakeApp: Activo, Tipo, Título, Código, Valor, Se aplica
 * a, Compra mínima, Usos máximos y Fechas activas. Cada tipo muestra solo las
 * secciones que usa.
 */
@Component({
  selector: 'lib-discount-form',
  imports: [
    FormsModule,
    TranslocoPipe,
    ButtonComponent,
    CheckboxComponent,
    ConfirmDialogComponent,
    InputText,
    InputTextComponent,
    MultiSelectComponent,
    RadioButtonComponent,
    ToggleComponent,
  ],
  templateUrl: './discount-form.html',
  styleUrls: ['./discounts.css', './discount-form.css'],
  host: {
    class: 'flex-1 flex flex-col min-h-0 pb-8 px-4',
  },
})
export default class DiscountForm implements OnInit {
  private readonly service = inject(StoreDiscountService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(TeamPermissionsStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);
  private readonly categoryStore = inject(CategoryStore);

  @ViewChild('deleteConfirm') deleteConfirm!: ConfirmDialogComponent;

  public readonly id = signal<number | null>(null);
  public readonly type = signal<DiscountType>('code');
  public readonly draft = signal<Draft>(emptyDraft('code'));
  public readonly isLoading = signal(true);
  public readonly isSaving = signal(false);
  public readonly products = signal<{ id: number; name: string }[]>([]);

  public readonly info = computed(() => discountTypeInfo(this.type()));
  public readonly canEdit = computed(
    () => this.permissions.isOwner() || this.permissions.can()('productos', 'edit')
  );
  public readonly cs = computed(() =>
    this.tenantCurrency.isVenezuela() ? '$' : this.tenantCurrency.localSymbol() || '$'
  );

  /** Qué secciones muestra cada tipo. */
  public readonly showCode = computed(() => this.type() === 'code');
  public readonly showValue = computed(() => this.type() !== 'free_shipping');
  public readonly showAppliesTo = computed(() => this.type() === 'code' || this.type() === 'automatic');
  public readonly showRequirements = computed(() => this.type() !== 'automatic');
  public readonly showLimits = computed(() => this.type() === 'code');

  public readonly appliesOptions = computed<{ value: DiscountAppliesTo; label: string }[]>(() => [
    this.type() === 'automatic'
      ? { value: 'all', label: 'Todos los productos' }
      : { value: 'order', label: 'Todo el pedido' },
    { value: 'products', label: 'Productos específicos' },
    { value: 'categories', label: 'Categorías específicas' },
  ]);

  public readonly requirementOptions: { value: Requirement; label: string }[] = [
    { value: 'none', label: 'Ningún requisito' },
    { value: 'amount', label: 'Monto mínimo de compra' },
    { value: 'items', label: 'Mínimo de artículos en el pedido' },
  ];

  public readonly categories = computed(() =>
    this.categoryStore
      .categoryList()
      .categories.filter((c) => !c.isViewAll)
      .map((c) => ({ id: Number(c.id), name: c.name }))
  );

  async ngOnInit(): Promise<void> {
    this.categoryStore.categoryList$(1, 100);
    const idParam = this.route.snapshot.paramMap.get('id');
    const loadProducts = this.service
      .productOptions()
      .then((r) => r.mapRight((rows) => this.products.set(rows)));

    if (idParam) {
      const result = await this.service.get(Number(idParam));
      result
        .mapRight((d) => {
          if (!d) {
            this.toast.error(new Exception('No encontramos ese descuento.'));
            this.back();
            return;
          }
          this.id.set(d.id);
          this.type.set(d.type);
          this.draft.set(fromDiscount(d));
        })
        .mapLeft((e) => this.toast.error(new Exception(e.message)));
    } else {
      const t = (this.route.snapshot.queryParamMap.get('type') ?? 'code') as DiscountType;
      const type = discountTypeInfo(t).type === t && discountTypeInfo(t).available ? t : 'code';
      this.type.set(type);
      this.draft.set(emptyDraft(type));
    }
    await loadProducts;
    this.isLoading.set(false);
  }

  public patch(p: Partial<Draft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  public generateCode(): void {
    this.patch({ code: generateDiscountCode() });
  }

  public back(): void {
    this.router.navigate(['/admin/products/discounts']);
  }

  /** Valida el borrador y lo convierte en lo que se guarda. null = error (ya avisó). */
  private toInput(): StoreDiscountInput | null {
    const d = this.draft();
    const type = this.type();
    const fail = (msg: string) => {
      this.toast.error(new Exception(msg));
      return null;
    };

    const name = d.name.trim();
    if (!name) return fail('Escribe un título para el descuento.');

    const code = type === 'code' ? normalizeCouponCode(d.code) : null;
    if (type === 'code' && !/^[A-Z0-9_-]{3,30}$/.test(code ?? '')) {
      return fail('El código debe tener de 3 a 30 letras o números, sin espacios.');
    }

    let value = 0;
    if (type !== 'free_shipping') {
      value = num(d.value);
      const maxPct = type === 'automatic' ? 99 : 100;
      if (!isFinite(value) || value <= 0 || (d.valueType === 'percent' && value > maxPct)) {
        return fail(
          d.valueType === 'percent'
            ? type === 'automatic'
              ? 'El porcentaje debe estar entre 1 y 99.'
              : 'El porcentaje debe estar entre 1 y 100.'
            : 'Escribe un monto mayor a 0.'
        );
      }
    }

    const appliesTo: DiscountAppliesTo = this.showAppliesTo()
      ? d.appliesTo
      : type === 'automatic'
        ? 'all'
        : 'order';
    const targetIds =
      appliesTo === 'products' ? d.productIds : appliesTo === 'categories' ? d.categoryIds : [];
    if ((appliesTo === 'products' || appliesTo === 'categories') && targetIds.length === 0) {
      return fail(appliesTo === 'products' ? 'Elige al menos un producto.' : 'Elige al menos una categoría.');
    }

    let minOrder = 0;
    let minItems = 0;
    if (this.showRequirements()) {
      if (d.requirement === 'amount') {
        minOrder = num(d.minOrder);
        if (!isFinite(minOrder) || minOrder <= 0) return fail('Escribe el monto mínimo de compra.');
      } else if (d.requirement === 'items') {
        minItems = Math.floor(num(d.minItems));
        if (!isFinite(minItems) || minItems < 1) return fail('Escribe el mínimo de artículos.');
      } else if (type === 'order_value') {
        return fail('El descuento por valor del pedido necesita una compra mínima.');
      }
    }

    const posInt = (on: boolean, s: string) => (on ? Math.floor(num(s)) : null);
    const usageLimit = this.showLimits() ? posInt(d.limitTotal, d.usageLimit) : null;
    const perCustomer = this.showLimits() ? posInt(d.limitPerCustomer, d.usageLimitPerCustomer) : null;
    const maxTotal = this.showLimits() && d.limitAmount ? num(d.maxDiscountTotal) : null;
    if (
      (usageLimit !== null && (!isFinite(usageLimit) || usageLimit < 1)) ||
      (perCustomer !== null && (!isFinite(perCustomer) || perCustomer < 1)) ||
      (maxTotal !== null && (!isFinite(maxTotal) || maxTotal <= 0))
    ) {
      return fail('Revisa los usos máximos.');
    }

    const startsAt = d.startsAt ? new Date(d.startsAt) : new Date();
    const endsAt = d.hasEnd && d.endsAt ? new Date(d.endsAt) : null;
    if (isNaN(startsAt.getTime()) || (endsAt && isNaN(endsAt.getTime()))) {
      return fail('Revisa las fechas.');
    }
    if (d.hasEnd && !endsAt) return fail('Elige la fecha de finalización.');
    if (endsAt && endsAt <= startsAt) return fail('La fecha de finalización debe ser después del inicio.');

    return {
      type,
      name,
      code,
      valueType: type === 'free_shipping' ? 'percent' : d.valueType,
      value,
      appliesTo,
      targetIds,
      minOrder,
      minItems,
      freeShipping: type === 'free_shipping',
      usageLimit,
      usageLimitPerCustomer: perCustomer,
      maxDiscountTotal: maxTotal,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt ? endsAt.toISOString() : null,
      isActive: d.isActive,
    };
  }

  public async save(): Promise<void> {
    if (this.isSaving()) return;
    const input = this.toInput();
    if (!input) return;
    this.isSaving.set(true);
    const id = this.id();
    const result = id ? await this.service.update(id, input) : await this.service.create(input);
    this.isSaving.set(false);
    result
      .mapRight((saved) => {
        if (saved.type === 'automatic' && saved.appliedCount) {
          this.toast.success(`Listo: ${saved.appliedCount} productos en oferta.`);
        } else {
          this.toast.success(id ? 'Descuento actualizado.' : 'Listo: descuento creado.');
        }
        this.back();
      })
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
  }

  public askDelete(): void {
    this.deleteConfirm.warning();
  }

  public async onConfirmDelete(): Promise<void> {
    const id = this.id();
    if (!id) return;
    const result = await this.service.remove(id);
    result
      .mapRight(() => {
        this.toast.success('Descuento eliminado.');
        this.back();
      })
      .mapLeft((e) => this.toast.error(new Exception(e.message)));
  }
}
