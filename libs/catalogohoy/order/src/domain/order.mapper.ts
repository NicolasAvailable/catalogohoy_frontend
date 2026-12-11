import {
  CreditInstallment,
  Order,
  OrderAdjustment,
  OrderItem,
  OrderStatus,
  CustomerPaymentProof,
  PaymentEvidence,
} from './order';

export class OrderMapper {
  static toDomain(entity: unknown): Order {
    const e = entity as any;
    return {
      id: e.id,
      orderNumber: e.order_number,
      name: e.name,
      products: Array.isArray(e.products)
        ? e.products.map(OrderMapper.toOrderItemDomain)
        : [],
      stockApplied: Array.isArray(e.stock_applied)
        ? e.stock_applied.map((l: any) => ({
            productId: String(l?.productId ?? l?.product_id ?? ''),
            variantId: l?.variantId ?? l?.variant_id ?? null,
            size: l?.size || null,
            quantity: Number(l?.quantity) || 0,
          }))
        : null,
      status: e.status as OrderStatus,
      stageId: e.stage_id ?? null,
      tenantId: e.tenant_id,
      totalUsd: e.total_usd,
      totalBs: e.total_bs,
      createdAt: e.created_at,
      updatedAt: e.updated_at,
      phone: e.phone,
      email: e.email ?? undefined,
      nit: e.nit ?? undefined,
      comments: e.comments,
      paymentEvidence: OrderMapper.toPaymentEvidence(e.payment_evidence),
      customerPaymentProof: OrderMapper.toCustomerProof(e.customer_payment_proof),
      internalNotes: Array.isArray(e.internal_notes) ? e.internal_notes : [],
      paymentMethod: e.payment_method,
      shippingMethod: e.shipping_method ?? null,
      shippingAddress: e.shipping_address ?? null,
      shippingFee: e.shipping_fee != null ? Number(e.shipping_fee) : undefined,
      commission: e.commission != null ? Number(e.commission) : undefined,
      sellerId: e.seller_id ?? null,
      sellerCommissionPct: e.seller_commission_pct != null ? Number(e.seller_commission_pct) : null,
      assignedUserId: e.assigned_user_id != null ? Number(e.assigned_user_id) : null,
      paymentAdjustment: OrderMapper.toAdjustment(e.payment_adjustment),
      deliveryDate: e.delivery_date,
      creditInstallments: OrderMapper.toInstallments(e.credit_installments),
      paymentCondition:
        e.payment_condition === 'credit' || e.payment_condition === 'cash'
          ? e.payment_condition
          : null,
    };
  }

  /** Normaliza la columna `credit_installments` (jsonb) al plan de cuotas.
   *  Tolera valores ausentes/legacy → null. Solo cuotas con dueDate válida. */
  private static toInstallments(raw: unknown): CreditInstallment[] | null {
    if (!Array.isArray(raw)) return null;
    const list = raw
      .filter(
        (c): c is Record<string, unknown> =>
          !!c && typeof c === 'object' && typeof (c as any).dueDate === 'string'
      )
      .map((c: any) => ({
        dueDate: c.dueDate as string,
        amount:
          c.amount != null && Number.isFinite(Number(c.amount))
            ? Number(c.amount)
            : null,
        paid: c.paid === true,
      }));
    return list.length ? list : null;
  }

  /** Normalizes the `payment_evidence` jsonb column into a domain shape.
   *  Tolerates legacy/absent values → null. Images is always an array. */
  private static toPaymentEvidence(raw: unknown): PaymentEvidence | null {
    if (!raw || typeof raw !== 'object') return null;
    const e = raw as any;
    const images = Array.isArray(e.images)
      ? e.images.filter((u: unknown): u is string => typeof u === 'string')
      : [];
    const note = typeof e.note === 'string' ? e.note : undefined;
    if (!note && images.length === 0) return null;
    return { note, images };
  }

  /** CAT-192: `customer_payment_proof` (jsonb) → dominio. Null si no hay. */
  private static toCustomerProof(raw: unknown): CustomerPaymentProof | null {
    if (!raw || typeof raw !== 'object') return null;
    const p = raw as Record<string, unknown>;
    if (typeof p['url'] !== 'string' || !p['url']) return null;
    return {
      url: p['url'],
      contentType: typeof p['contentType'] === 'string' ? p['contentType'] : '',
      fileName: typeof p['fileName'] === 'string' ? p['fileName'] : 'comprobante',
      uploadedAt: typeof p['uploadedAt'] === 'string' ? p['uploadedAt'] : '',
    };
  }

  /** Normaliza la columna `payment_adjustment` (jsonb) a la forma de dominio.
   *  Tolera valores ausentes/legacy → null. */
  private static toAdjustment(raw: unknown): OrderAdjustment | null {
    if (!raw || typeof raw !== 'object') return null;
    const a = raw as any;
    const amount = Number(a.amount);
    if (!a.label || !Number.isFinite(amount) || amount === 0) return null;
    const magnitude = Number(a.magnitude) || Math.abs(amount);
    const kind = a.kind === 'surcharge' ? 'surcharge' : 'discount';
    const visible = a.visible !== false;
    return { label: String(a.label), amount, magnitude, kind, visible };
  }

  private static toOrderItemDomain(item: unknown): OrderItem {
    const i = item as any;
    return {
      productId: i.productId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      total: i.total,
      photo: i.photo,
      sku: i.sku ?? null,
      size: i.size ?? null,
      variantId: i.variantId ?? null,
      variantName: i.variantName ?? null,
      tierTitle: i.tierTitle ?? null,
      addons:
        Array.isArray(i.addons) && i.addons.length
          ? i.addons.map((a: any) => ({
              id: a.id ?? undefined,
              name: a.name,
              price: Number(a.price) || 0,
              quantity: Number(a.quantity) || 1,
            }))
          : null,
      // Línea manual ("Producto adicional"): se marca y lleva su propio costo
      // de producción por unidad (la ganancia lo descuenta).
      ...(i.isCustom || i.productId === '__custom__' ? { isCustom: true } : {}),
      ...(i.description ? { description: i.description } : {}),
      ...(i.productionCost != null && Number.isFinite(Number(i.productionCost))
        ? { productionCost: Number(i.productionCost) }
        : {}),
    };
  }

  static toDomainList(entities: unknown[]): Order[] {
    return entities.map(OrderMapper.toDomain);
  }
}
