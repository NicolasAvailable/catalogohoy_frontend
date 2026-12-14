import { inject, Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { TenantStore } from '@catalogohoy/tenant';
import { E } from '@shared/domain';
import {
  normalizeCouponCode,
  StoreCoupon,
  StoreCouponInput,
} from '../domain';

interface CouponRow {
  id: number;
  code: string | null;
  name: string;
  value_type: string | null;
  value: number | string;
  min_order: number | string;
  usage_limit: number | null;
  usage_count: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

const COLS =
  'id, code, name, value_type, value, min_order, usage_limit, usage_count, starts_at, ends_at, is_active';

/** CRUD de cupones (`tenant_discounts` con type='code'). RLS: dueño/admin del
 *  catálogo o miembro con permiso productos:edit. */
@Injectable({ providedIn: 'root' })
export class StoreCouponService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly tenantStore = inject(TenantStore);

  private toDomain(r: CouponRow): StoreCoupon {
    return {
      id: Number(r.id),
      code: r.code ?? '',
      name: r.name ?? '',
      valueType: r.value_type === 'fixed' ? 'fixed' : 'percent',
      value: Number(r.value) || 0,
      minOrder: Number(r.min_order) || 0,
      usageLimit: r.usage_limit ?? null,
      usageCount: Number(r.usage_count) || 0,
      startsAt: r.starts_at,
      endsAt: r.ends_at,
      isActive: !!r.is_active,
    };
  }

  private toRow(input: Partial<StoreCouponInput>) {
    const row: Record<string, unknown> = {};
    if (input.code !== undefined) row['code'] = normalizeCouponCode(input.code);
    if (input.name !== undefined) row['name'] = input.name.trim();
    if (input.valueType !== undefined) row['value_type'] = input.valueType;
    if (input.value !== undefined) row['value'] = input.value;
    if (input.minOrder !== undefined) row['min_order'] = input.minOrder || 0;
    if (input.usageLimit !== undefined) row['usage_limit'] = input.usageLimit;
    if (input.startsAt !== undefined) row['starts_at'] = input.startsAt;
    if (input.endsAt !== undefined) row['ends_at'] = input.endsAt;
    if (input.isActive !== undefined) row['is_active'] = input.isActive;
    return row;
  }

  private mapError(message: string): Error {
    if (/duplicate|unique|23505/i.test(message)) {
      return new Error('Ya tienes un cupón con ese código.');
    }
    return new Error(message);
  }

  public async list(): Promise<E.Either<Error, StoreCoupon[]>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.right([]);
    const { data, error } = await this.client
      .from('tenant_discounts')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('type', 'code')
      .order('created_at', { ascending: false });
    if (error) return E.left(this.mapError(error.message));
    return E.right(((data ?? []) as CouponRow[]).map((r) => this.toDomain(r)));
  }

  /** Busca un cupón por código (POS). null si no existe. */
  public async findByCode(code: string): Promise<E.Either<Error, StoreCoupon | null>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.right(null);
    const { data, error } = await this.client
      .from('tenant_discounts')
      .select(COLS)
      .eq('tenant_id', tenantId)
      .eq('type', 'code')
      .eq('code', normalizeCouponCode(code))
      .maybeSingle();
    if (error) return E.left(this.mapError(error.message));
    return E.right(data ? this.toDomain(data as CouponRow) : null);
  }

  public async create(input: StoreCouponInput): Promise<E.Either<Error, StoreCoupon>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    if (!tenantId) return E.left(new Error('No se encontró el catálogo.'));
    const { data, error } = await this.client
      .from('tenant_discounts')
      .insert({ ...this.toRow(input), tenant_id: tenantId, type: 'code' })
      .select(COLS)
      .single();
    if (error) return E.left(this.mapError(error.message));
    return E.right(this.toDomain(data as CouponRow));
  }

  public async update(
    id: number,
    input: Partial<StoreCouponInput>
  ): Promise<E.Either<Error, StoreCoupon>> {
    const tenantId = await this.tenantStore.getTenantIdAsync();
    const { data, error } = await this.client
      .from('tenant_discounts')
      .update({ ...this.toRow(input), updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select(COLS)
      .single();
    if (error) return E.left(this.mapError(error.message));
    return E.right(this.toDomain(data as CouponRow));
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
}
