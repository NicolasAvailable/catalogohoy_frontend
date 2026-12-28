/** Campo de "Datos del cliente" (Editar catálogo). Un campo obligatorio
 *  siempre está visible, así que basta con mirar `visible`. */
interface CustomerField {
  visible: boolean;
  required: boolean;
}

/** Subconjunto de `customer_fields` que decide qué sale en el PDF. */
export interface OrderCustomerFields {
  email?: CustomerField;
  address?: CustomerField;
}

/** Datos opcionales del cliente que van en el PDF de la orden: solo los que el
 *  catálogo tiene activos y la orden trae. Nombre, teléfono y cédula/NIT no
 *  pasan por acá porque el PDF los muestra siempre que existan. */
export function orderCustomerExtras(
  order: { email?: string | null; shippingAddress?: string | null },
  fields?: OrderCustomerFields | null
): { address: string | null; email: string | null } {
  return {
    address:
      (fields?.address?.visible && order.shippingAddress?.trim()) || null,
    email: (fields?.email?.visible && order.email?.trim()) || null,
  };
}
