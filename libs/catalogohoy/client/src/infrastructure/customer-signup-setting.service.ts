import { Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import * as E from '@sweet-monads/either';

/**
 * Interruptor "Registro de clientes" (CAT-239) visto desde Clientes. Es el
 * mismo ajuste que Editar catálogo → Registro de clientes:
 * `tenant_ecommerce_config.customer_fields.customerAccounts`.
 *
 * `customer_fields` guarda muchas otras opciones del checkout (campos, crédito,
 * stock…), así que se lee la fila actual y se cambia SOLO esta llave.
 */
@Injectable({ providedIn: 'root' })
export class CustomerSignupSettingService {
  private readonly client = SupabaseClientProvider.getInstance();

  async isEnabled(tenantId: number): Promise<E.Either<Error, boolean>> {
    const { data, error } = await this.client
      .from('tenant_ecommerce_config')
      .select('customer_fields')
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) return E.left(new Error(error.message));
    const fields = (data?.customer_fields ?? {}) as { customerAccounts?: boolean };
    return E.right(fields.customerAccounts === true);
  }

  async setEnabled(tenantId: number, enabled: boolean): Promise<E.Either<Error, boolean>> {
    const { data, error } = await this.client
      .from('tenant_ecommerce_config')
      .select('customer_fields')
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (error) return E.left(new Error(error.message));
    if (!data) return E.left(new Error('No encontramos la configuración del catálogo'));
    // Los campos base van por si la fila no los tuviera (el editor los lee).
    const fields = {
      name: { visible: true, required: true },
      phone: { visible: true, required: true },
      email: { visible: false, required: false },
      ...((data.customer_fields ?? {}) as Record<string, unknown>),
      customerAccounts: enabled,
    };
    const { error: upErr } = await this.client
      .from('tenant_ecommerce_config')
      .update({ customer_fields: fields })
      .eq('tenant_id', tenantId);
    if (upErr) return E.left(new Error(upErr.message));
    return E.right(enabled);
  }
}
