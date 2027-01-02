import { inject, Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { TenantStore } from '@catalogohoy/tenant';
import { E } from '@shared/domain';
import {
  DiscountAppliesTo,
  DiscountType,
  normalizeCouponCode,
  StoreDiscount,
  StoreDiscountInput,
} from '../domain';

interface DiscountRow {
  id: number;
  type: string;
  name: string;
  code: string | null;
  value_type: string | null;
  value: number | string;
  applies_to: string | null;
  target_ids: (number | string)[] | null;
  min_order: number | string | null;
  min_items: number | null;
  free_shipping: boolean | null;
  usage_limit: number | null;
  usage_limit_per_customer: number | null;
  max_discount_total: number | string | null;
  usage_count: number | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  applied_product_ids: (number | string)[] | null;
}

const COLS =
  'id, type, name, code, value_type, value, applies_to, target_ids, min_order, min_items, free_shipping, ' +
  'usage_limit, usage_limit_per_customer, max_discount_total, usage_count, starts_at, ends_at, is_active, applied_product_ids';

/** Tipos que muestra la lista (first_purchase no se crea desde el panel). */
const LIST_TYPES: DiscountType[] = ['code', 'order_value', 'automatic', 'package', 'bogo', 'free_shipping'];

/** Resultado de quote_discount_code(_admin). */
export interface DiscountQuote {
  valid: boolean;
  error?: string;
  id?: number;
  name?: string;
  code?: string;
  valueType?: 'percent' | 'fixed';
  value?: number;
  minOrder?: number;
  minItems?: number;
  appliesTo?: DiscountAppliesTo;
  eligibleSubtotal?: number;
  discount?: number;
}

export interface QuoteItem {
  productId: number | string | null;
  quantity: number;
  total: number;
}

export function toDiscountQuote(r: Record<string, unknown> | null): DiscountQuote {
  if (!r || !r['valid']) {
    // El SQL manda el mínimo que falta (min_order / min_items) junto al error,
    // para que el mensaje diga "al menos 2 artículos" y no "al menos 0".
    return {
      valid: false,
      error: String(r?.['error'] ?? 'not_found'),
      minOrder: r?.['min_order'] != null ? Number(r['min_order']) : undefined,
      minItems: r?.['min_items'] != null ? Number(r['min_items']) : undefined,
    };
  }
  return {
    valid: true,
    id: Number(r['id']),
    name: String(r['name'] ?? ''),
    code: String(r['code'] ?? ''),
    valueType: r['value_type'] === 'fixed' ? 'fixed' : 'percent',
    value: Number(r['value']) || 0,
    minOrder: Number(r['min_order']) || 0,
    minItems: Number(r['min_items']) || 0,
    appliesTo: (r['applies_to'] as DiscountAppliesTo) ?? 'order',
    eligibleSubtotal: Number(r['eligible_subtotal']) || 0,
    discount: Number(r['discount']) || 0,
  };
}

/**
 * Descuentos de la tienda (`tenant_discounts`, todos los tipos). RLS: dueño /
 * admin o miembro con productos:edit. El descuento automático, al guardarse,
 * llama a `sync_automatic_discount` para poner o quitar las ofertas.
 */
@Injectable({ providedIn: 'root' })
export class StoreDiscountService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly tenantStore = inject(TenantStore);

  private toDomain(r: DiscountRow): StoreDiscount {
    const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
    return {
      id: Number(r.id),
      type: r.type as DiscountType,
      name: r.name ?? '',
      code: r.code ?? null,
      valueType: r.value_type === 'fixed' ? 'fixed' : 'percent',
      value: Number(r.value) || 0,
      appliesTo: (r.applies_to as DiscountAppliesTo) || 'order',
      targetIds: (r.target_ids ?? []).map(Number),
      minOrder: Number(r.min_order) || 0,
      minItems: Number(r.min_items) || 0,
      freeShipping: !!r.free_shipping,
      usageLimit: r.usage_limit ?? null,
      usageLimitPerCustomer: r.usage_limit_per_customer ?? null,
      maxDiscountTotal: num(r.max_discount_total),
      usageCount: Number(r.usage_count) || 0,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      isActive: !!r.is_active,
      appliedCount: r.applied_product_ids ? r.applied_product_ids.length : null,
    };
  }

  private toRow(input: Partial<StoreDiscountInput>) {
    const row: Record<string, unknown> = {};
    if (input.type !== undefined) row['type'] = input.type;
    if (input.name !== undefined) row['name'] = input.name.trim();
    if (input.code !== undefined) row['code'] = input.code ? normalizeCouponCode(input.code) : null;
    if (input.valueType !== undefined) row['value_type'] = input.valueType;
    if (input.value !== undefined) row['value'] = input.value;
    if (input.appliesTo !== undefined) row['applies_to'] = input.appliesTo;
    if (input.targetIds !== undefined) row['target_ids'] = input.targetIds;
    if (input.minOrder !== undefined) row['min_order'] = input.minOrder || 0;
    if (input.minItems !== undefined) row['min_items'] = input.minItems || 0;
    if (input.freeShipping !== undefined) row['free_shipping'] = input.freeShipping;
    if (input.usageLimit !== undefined) row['usage_limit'] = input.usageLimit;
    if (input.usageLimitPerCustomer !== undefined) row['usage_limit_per_customer'] = input.usageLimitPerCustomer;
    if (input.maxDiscountTotal !== undefined) row['max_discount_total'] = input.maxDiscountTotal;
    if (input.startsAt !== undefined) row['starts_at'] = input.startsAt;
    if (input.endsAt !== undefined) row['ends_at'] = input.endsAt;
    if (input.isActive !== undefined) row['is_active'] = input.isActive;
    return row;
  }

  private mapError(message: string): Error {
    if (/duplicate|unique|23505/i.test(message)) {
      return new Error('Ya tienes un cupón con ese código.');
    }
    if (/forbidden/i.test(message)) return new Error('No tienes permiso para editar productos.');
    return new Error(message);
  }

  public async list(): Promise<E.Either<Error, StoreDiscount[]>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.right([]);
    const { data, error } = await this.client
      .from('tenant_discounts')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .in('type', LIST_TYPES)
      .order('created_at', { ascending: false });
    if (error) return E.left(this.mapError(error.message));
    return E.right(((data ?? []) as unknown as DiscountRow[]).map((r) => this.toDomain(r)));
  }

  public async get(id: number): Promise<E.Either<Error, StoreDiscount | null>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    const { data, error } = await this.client
      .from('tenant_discounts')
      .select(COLS)
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) return E.left(this.mapError(error.message));
    return E.right(data ? this.toDomain(data as unknown as DiscountRow) : null);
  }

  public async create(input: StoreDiscountInput): Promise<E.Either<Error, StoreDiscount>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No se encontró el catálogo.'));
    const { data, error } = await this.client
      .from('tenant_discounts')
      .insert({ ...this.toRow(input), tenant_id: tenantId })
      .select(COLS)
      .single();
    if (error) return E.left(this.mapError(error.message));
    return this.afterSave(this.toDomain(data as unknown as DiscountRow));
  }

  public async update(
    id: number,
    input: Partial<StoreDiscountInput>
  ): Promise<E.Either<Error, StoreDiscount>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    const { data, error } = await this.client
      .from('tenant_discounts')
      .update({ ...this.toRow(input), updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select(COLS)
      .single();
    if (error) return E.left(this.mapError(error.message));
    return this.afterSave(this.toDomain(data as unknown as DiscountRow));
  }

  /** El automático pone / quita sus ofertas al guardarse. */
  private async afterSave(d: StoreDiscount): Promise<E.Either<Error, StoreDiscount>> {
    if (d.type !== 'automatic') return E.right(d);
    const { error } = await this.client.rpc('sync_automatic_discount', { p_id: d.id });
    if (error) return E.left(this.mapError(error.message));
    const fresh = await this.get(d.id);
    return fresh.mapRight((x) => x ?? d);
  }

  public async remove(id: number): Promise<E.Either<Error, void>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    const { error } = await this.client
      .from('tenant_discounts')
      .delete()
      .eq('id', id)
      .eq('tenant_id', tenantId);
    if (error) return E.left(this.mapError(error.message));
    return E.right(undefined);
  }

  /** Productos del catálogo para "Productos específicos". */
  public async productOptions(): Promise<E.Either<Error, { id: number; name: string }[]>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.right([]);
    const { data, error } = await this.client
      .from('products')
      .select('id, name')
      .eq('tenant_id', tenantId)
      .order('name', { ascending: true })
      .limit(2000);
    if (error) return E.left(new Error(error.message));
    return E.right(((data ?? []) as { id: number; name: string }[]).map((p) => ({ id: Number(p.id), name: p.name })));
  }

  /** Cotiza un cupón para un carrito del POS (mismas reglas que la orden). */
  public async quoteAdmin(
    code: string,
    items: QuoteItem[],
    phone: string | null
  ): Promise<E.Either<Error, DiscountQuote>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    const { data, error } = await this.client.rpc('quote_discount_code_admin', {
      p_tenant_id: tenantId,
      p_code: normalizeCouponCode(code),
      p_items: items,
      p_phone: phone,
    });
    if (error) return E.left(this.mapError(error.message));
    return E.right(toDiscountQuote(data as Record<string, unknown>));
  }
}
