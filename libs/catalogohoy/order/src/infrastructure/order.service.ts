import { inject, Injectable } from '@angular/core';
import { SupabaseClientProvider } from '@catalogohoy/core';
import { TenantCurrencyStore } from '@catalogohoy/ecommerce-config';
import { RateStore } from '@catalogohoy/rate';
import { ActivityLogService } from '@catalogohoy/teams';
import { E } from '@shared/domain';
import { signedUpload } from '@ui';
import {
  CreditInstallment,
  InternalNote,
  invoiceFilenameUsesPhone,
  Order,
  OrderAdjustment,
  OrderItem,
  OrderMapper,
  OrderDayStatusMetric,
  OrderMetrics,
  OrderStatus,
  PaymentEvidence,
} from '../domain';

/** Pide a la base que mueva el stock de la orden en el mismo write (trigger
 *  `trg_orders_zz_sync_stock`, CAT-216). Sin este header la base asume que el
 *  cliente movió el stock por su cuenta (bundles viejos) y solo lo anota. */
const STOCK_SYNC_HEADER = 'x-stock-sync';

/** Decisión del comerciante en el modal "¿Devolver al inventario estos
 *  productos?" (`yes`/`no`). Manda sobre `tenants.order_edit_returns_stock`;
 *  sin header la base usa ese switch. */
const STOCK_RETURN_HEADER = 'x-stock-return';

export interface WeekDayData {
  label: string;
  salesBs: number;
  salesUsd: number;
  orders: number;
}

export interface HomeStats {
  todayOrders: number;
  todaySalesUsd: number;
  todaySalesBs: number;
  monthlySalesUsd: number;
  monthlySalesBs: number;
  weeklyData: WeekDayData[];
}

export interface CreateOrderInput {
  name: string;
  phone?: string;
  comments?: string;
  /** CAT-85: uuid de idempotencia de las ventas offline del POS. El índice
   *  único (tenant_id, pos_client_id) hace que reintentar un sync cortado no
   *  duplique la orden. undefined = orden normal. */
  posClientId?: string | null;
  /** Cédula/RIF/NIT del cliente para la factura (pedido leonardoadventure).
   *  Misma columna `orders.nit` que usa el checkout público. */
  nit?: string | null;
  /** Dirección del cliente para la factura. Misma columna `shipping_address`
   *  que llena el checkout cuando el envío la pide. */
  shippingAddress?: string | null;
  /** Admin-only proof of payment (note + image URLs). Only the admin order
   *  form sends this; the public catalog checkout never does. */
  paymentEvidence?: PaymentEvidence | null;
  status: OrderStatus;
  /** Estado propio de la tienda (debe tener `status` como base). null/omitido
   *  = sin estado propio. */
  stageId?: string | null;
  products: OrderItem[];
  totalUsd: number;
  totalBs: number;
  tenantId: number;
  /** ISO date "YYYY-MM-DD". If omitted, the DB defaults to CURRENT_DATE. */
  deliveryDate?: string;
  /** Free-form payment method label (e.g. "Efectivo", "Pago móvil"). Mirrors
   *  the public catalog checkout flow where the customer picks a method
   *  before sending the order via WhatsApp. */
  paymentMethod?: string;
  /** Flat shipping/extra cost the admin adds on a manual order (flete,
   *  comisión, u otro gasto). Se suma al `totalUsd` y se guarda en
   *  `shipping_fee`. 0 / undefined = sin envío. */
  shippingFee?: number;
  /** Comisión (opcional) que paga el vendedor: se RESTA del total (net) y es
   *  interna (no se muestra al cliente). Distinta del envío, que suma. */
  commission?: number;
  /** Vendedor con comisión al que se atribuye la venta (CAT-87). null = sin
   *  vendedor. La DB valida que sea de la tienda y copia su %. */
  sellerId?: string | null;
  /** Persona del equipo responsable de la orden (users.id). null = sin asignar.
   *  La DB valida que sea del catálogo (trigger `orders_check_assignee`). */
  assignedUserId?: number | null;
  /** Ajuste (descuento/recargo) del método de pago, snapshot para la factura.
   *  A diferencia de la comisión, SÍ se le muestra al cliente. null = sin ajuste. */
  paymentAdjustment?: OrderAdjustment | null;
  /** POS pago dividido/mixto: desglose de cuánto se cobró con cada medio
   *  ([{method, amount}]). El `paymentMethod` lleva el resumen legible; esta
   *  columna guarda el detalle para el arqueo de caja (saber la porción en
   *  efectivo) y el recibo. null/omitido = pago con un solo medio. */
  payments?: { method: string; amount: number }[] | null;
  /** Snapshot del envío para que la lista/detalle lo muestren (misma forma
   *  que el checkout público). En órdenes manuales el nombre es "Envío"; al
   *  editar una orden del catálogo se preserva su método original. null =
   *  sin línea de envío. */
  shippingMethod?: {
    name: string;
    type: 'pickup' | 'delivery' | 'shipping';
    fee: number;
  } | null;
  /** Origen de la orden. Default `'manual'` (alta desde el admin, no notifica).
   *  El Punto de Venta envía `'pos'` para distinguir las ventas de mostrador
   *  (métricas/caja/devoluciones) — los triggers de notificación también la
   *  saltan, igual que `'manual'`. El catálogo público usa `'public'`. */
  source?: string;
  /** Caja (sesión) abierta a la que se imputa esta venta del POS. Null/omitido
   *  cuando no hay caja abierta. */
  posCashSessionId?: number | null;
  /** Plan de cuotas de la orden a crédito ([{dueDate, amount?, paid?}]).
   *  Solo lo manda el editor cuando status='credit'; null = sin cuotas. */
  creditInstallments?: CreditInstallment[] | null;
}

/** Persona del equipo que puede ser responsable de una orden. */
export interface OrderAssignee {
  /** users.id */
  id: number;
  name: string;
  email: string | null;
  isOwner: boolean;
}

export interface UpdateOrderInput extends CreateOrderInput {
  id: number;
  /** true/false = lo que eligió el comerciante en el modal de devolver al
   *  inventario; undefined = manda el switch del catálogo. */
  returnStock?: boolean;
}

/** Resumen liviano del filtro "A crédito": lo que el listado necesita para la
 *  barra de "por cobrar" sin tocar la paginación (una sola query, cap 1000). */
export interface CreditSummaryRow {
  id: number;
  totalUsd: number;
  createdAt: string;
  creditInstallments: CreditInstallment[] | null;
}

@Injectable({
  providedIn: 'root',
})
export class OrderService {
  private readonly client = SupabaseClientProvider.getInstance();
  private readonly activityLog = inject(ActivityLogService);
  private readonly rateStore = inject(RateStore);
  private readonly tenantCurrency = inject(TenantCurrencyStore);

  async getOrdersByTenant(
    tenantId: number,
    options?: {
      date?: Date;
      /** Rango ISO [fromIso, toIso) sobre created_at (desglose de Métricas).
       *  Tiene prioridad sobre `date` (que filtra un solo día). */
      fromIso?: string;
      toIso?: string;
      search?: string;
      /** Filter by status ('all' = no filter). */
      status?: OrderStatus | 'all';
      /** Estado propio (`order_stages.id`). string = solo ese estado; null =
       *  solo órdenes SIN estado propio (columna base); undefined = sin filtro. */
      stageId?: string | null;
      /** Responsable: número = solo las de esa persona; 'none' = sin asignar;
       *  undefined = sin filtro. */
      assignee?: number | 'none';
      /** 1-based page index. */
      page?: number;
      /** How many rows per page. When omitted, no range is applied (all). */
      pageSize?: number;
      /** 'date_desc' | 'date_asc' | 'total_desc' | 'total_asc'. */
      orderBy?: 'date_desc' | 'date_asc' | 'total_desc' | 'total_asc';
    }
  ): Promise<E.Either<Error, { orders: Order[]; totalCount: number }>> {
    let query = this.client
      .from('orders')
      .select('*', { count: 'exact' })
      .eq('tenant_id', tenantId);

    // Filter by status
    if (options?.status && options.status !== 'all') {
      query = query.eq('status', options.status);
    }
    if (options?.stageId) {
      query = query.eq('stage_id', options.stageId);
    } else if (options?.stageId === null) {
      query = query.is('stage_id', null);
    }

    if (options?.assignee === 'none') {
      query = query.is('assigned_user_id', null);
    } else if (typeof options?.assignee === 'number') {
      query = query.eq('assigned_user_id', options.assignee);
    }

    // Filter by ISO range [fromIso, toIso) (Métricas) o por día único (`date`).
    if (options?.fromIso || options?.toIso) {
      if (options.fromIso) query = query.gte('created_at', options.fromIso);
      if (options.toIso) query = query.lt('created_at', options.toIso);
    } else if (options?.date) {
      const startOfDay = new Date(options.date);
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date(options.date);
      endOfDay.setHours(23, 59, 59, 999);

      query = query
        .gte('created_at', startOfDay.toISOString())
        .lt('created_at', endOfDay.toISOString());
    }

    // Búsqueda por nombre del cliente, SKU de un producto (exacto) o #/ID.
    const search = options?.search?.trim().replace(/[,()"\\]/g, ' ').trim();
    if (search) {
      const terms = [`name.ilike."%${search}%"`];
      for (const sku of new Set([search, search.toUpperCase()])) {
        // Valor entre comillas (con \" escapadas) para que or() no parta el JSON.
        const json = JSON.stringify([{ sku }]).replace(/"/g, '\\"');
        terms.push(`products.cs."${json}"`);
      }
      const num = search.replace(/^#/, '');
      if (/^\d{1,12}$/.test(num)) {
        terms.push(`order_number.eq.${num}`, `id.eq.${num}`);
      }
      query = query.or(terms.join(','));
    }

    // Ordering
    switch (options?.orderBy) {
      case 'date_asc':
        query = query.order('created_at', { ascending: true });
        break;
      case 'total_desc':
        query = query.order('total_usd', { ascending: false });
        break;
      case 'total_asc':
        query = query.order('total_usd', { ascending: true });
        break;
      case 'date_desc':
      default:
        query = query.order('created_at', { ascending: false });
    }

    // Server-side pagination — avoid dragging every row over the wire.
    if (options?.pageSize) {
      const page = options.page && options.page > 0 ? options.page : 1;
      const from = (page - 1) * options.pageSize;
      const to = from + options.pageSize - 1;
      query = query.range(from, to);
    }

    const { data, error, count } = await query;

    if (error) {
      return E.left(new Error(error.message));
    }

    return E.right({
      orders: OrderMapper.toDomainList(data || []),
      totalCount: count ?? 0,
    });
  }

  /** Resumen del "por cobrar": TODAS las órdenes a crédito del tenant en una
   *  sola query liviana (cap 1000 de PostgREST; muy por encima del caso real).
   *  Alimenta la barra de resumen del filtro "A crédito" sin tocar la
   *  paginación del listado. */
  async getCreditSummary(
    tenantId: number
  ): Promise<E.Either<Error, CreditSummaryRow[]>> {
    const { data, error } = await this.client
      .from('orders')
      .select('id, total_usd, created_at, credit_installments')
      .eq('tenant_id', tenantId)
      .eq('status', 'credit');

    if (error) return E.left(new Error(error.message));
    return E.right(
      (data ?? []).map((r) => ({
        id: r.id,
        totalUsd: Number(r.total_usd) || 0,
        createdAt: r.created_at,
        creditInstallments: Array.isArray(r.credit_installments)
          ? (r.credit_installments as CreditInstallment[])
          : null,
      }))
    );
  }

  /** Sube el PDF de la factura a S3/CDN (mismo patrón que el media del chat)
   *  y devuelve su URL — para adjuntarla en la plantilla de
   *  WhatsApp (CAT-80). */
  async uploadInvoicePdf(
    tenantId: number,
    orderId: number,
    blob: Blob,
    filename: string
  ): Promise<E.Either<Error, { url: string; filename: string }>> {
    try {
      const url = await signedUpload(
        blob,
        `orden-${orderId}.pdf`,
        'application/pdf',
        'invoice',
        tenantId
      );
      return E.right({ url, filename });
    } catch (e) {
      return E.left(e instanceof Error ? e : new Error(String(e)));
    }
  }

  /** Guarda el teléfono (y el nombre) en una orden ya creada. La edge
   *  `send-order-action` le escribe al teléfono de la orden, no a uno suelto. */
  async setOrderContact(
    orderId: number,
    tenantId: number,
    contact: { phone: string; name?: string }
  ): Promise<E.Either<Error, void>> {
    const { data, error } = await this.client
      .from('orders')
      .update(contact)
      .eq('id', orderId)
      .eq('tenant_id', tenantId)
      .select('id');
    if (error) return E.left(new Error(error.message));
    // Sin permiso la RLS no da error: simplemente no actualiza ninguna fila.
    if (!data?.length) return E.left(new Error('not_updated'));
    return E.right(undefined);
  }

  /** CAT-80: acción hacia el cliente final por WhatsApp (plantilla desde el
   *  número de la plataforma) vía edge `send-order-action`. El gate de plan
   *  pago y la membresía se validan server-side; acá solo mapeamos errores. */
  async sendOrderAction(
    orderId: number,
    action: 'notify' | 'invoice',
    pdf?: { url: string; filename: string }
  ): Promise<E.Either<Error, void>> {
    const { data, error } = await this.client.functions.invoke(
      'send-order-action',
      {
        body: {
          action,
          orderId,
          pdfUrl: pdf?.url,
          pdfFilename: pdf?.filename,
        },
      }
    );
    if (error) {
      // Non-2xx: el motivo real viaja en el body (mismo patrón que
      // delete-account). plan_required se distingue para el candado del menú.
      let code = error.message;
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx) code = (await ctx.clone().json())?.error ?? code;
      } catch {
        /* body no-JSON: se queda el mensaje genérico */
      }
      return E.left(new Error(code));
    }
    if (data?.success) return E.right(undefined);
    return E.left(new Error(String(data?.error ?? 'send_failed')));
  }

  /** Count-only query. Ignores all filters — used for the "total in general"
   *  label shown in the orders list footer. */
  async countOrdersByTenant(
    tenantId: number
  ): Promise<E.Either<Error, number>> {
    const { count, error } = await this.client
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId);

    if (error) return E.left(new Error(error.message));
    return E.right(count ?? 0);
  }

  /** Count of pending (newly arrived, not yet fulfilled) orders. Powers the
   *  real-time badge next to "Ordenes" in the sidebar. `head: true` fetches
   *  no rows — only the server-side count. */
  async countPendingByTenant(
    tenantId: number
  ): Promise<E.Either<Error, number>> {
    const { count, error } = await this.client
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('status', 'pending');

    if (error) return E.left(new Error(error.message));
    return E.right(count ?? 0);
  }

  /** Ordinal (1-based) de esta orden entre las del mismo cliente en la tienda,
   *  para numerar el archivo del PDF cuando un cliente tiene varias órdenes
   *  ("Juan Pérez.pdf", "Juan Pérez (2).pdf"…). Cuenta por nombre; en las
   *  tiendas cuyo archivo lleva el teléfono (Moto Fox) también por teléfono,
   *  para no numerar de más a dos homónimos con distinto número. Ante cualquier
   *  error o falta de nombre devuelve 1 (nombre limpio) para no romper la
   *  descarga. */
  async clientOrderOrdinal(
    order: Pick<Order, 'id' | 'tenantId' | 'name' | 'phone'>
  ): Promise<number> {
    if (!(order.name ?? '').trim()) return 1;
    let query = this.client
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', order.tenantId)
      .eq('name', order.name)
      .lte('id', order.id);
    if (invoiceFilenameUsesPhone(order.tenantId) && order.phone) {
      query = query.eq('phone', order.phone);
    }
    const { count, error } = await query;
    if (error) return 1;
    return Math.max(count ?? 1, 1);
  }

  /** Aggregated metrics for the "Métricas" tab, via the `order_metrics` RPC.
   *  Boundaries are computed client-side (admin's local timezone): [start, end)
   *  is the selected range and `todayStart` is local midnight. Amounts in USD. */
  async getOrderMetrics(
    tenantId: number,
    start: string,
    end: string,
    todayStart: string,
    useBs: boolean
  ): Promise<E.Either<Error, OrderMetrics>> {
    const { data, error } = await this.client.rpc('order_metrics', {
      p_tenant_id: tenantId,
      p_start: start,
      p_end: end,
      p_today_start: todayStart,
      p_use_bs: useBs,
    });

    if (error) return E.left(new Error(error.message));

    const d = (data ?? {}) as Record<string, unknown>;
    return E.right({
      todayAmount: Number(d['todayAmount']) || 0,
      todayOrders: Number(d['todayOrders']) || 0,
      rangeTotalOrders: Number(d['rangeTotalOrders']) || 0,
      rangeTotalAmount: Number(d['rangeTotalAmount']) || 0,
      rangeAvgTicket: Number(d['rangeAvgTicket']) || 0,
      byStatus: Array.isArray(d['byStatus'])
        ? (d['byStatus'] as Record<string, unknown>[]).map((s) => ({
            status: String(s['status']),
            count: Number(s['count']) || 0,
            amount: Number(s['amount']) || 0,
          }))
        : [],
      byDay: Array.isArray(d['byDay'])
        ? (d['byDay'] as Record<string, unknown>[]).map((day) => ({
            date: String(day['date']),
            amount: Number(day['amount']) || 0,
            count: Number(day['count']) || 0,
          }))
        : [],
      byPaymentMethod: Array.isArray(d['byPaymentMethod'])
        ? (d['byPaymentMethod'] as Record<string, unknown>[]).map((m) => ({
            method: String(m['method']),
            count: Number(m['count']) || 0,
            amount: Number(m['amount']) || 0,
          }))
        : [],
    });
  }

  /** Órdenes por día y estado (incluye estados propios y canceladas), via el
   *  RPC `order_metrics_by_day_status`. Mismos límites que getOrderMetrics. */
  async getOrderMetricsByDayStatus(
    tenantId: number,
    start: string,
    end: string,
    useBs: boolean
  ): Promise<E.Either<Error, OrderDayStatusMetric[]>> {
    const { data, error } = await this.client.rpc('order_metrics_by_day_status', {
      p_tenant_id: tenantId,
      p_start: start,
      p_end: end,
      p_use_bs: useBs,
    });
    if (error) return E.left(new Error(error.message));
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    return E.right(
      rows.map((r) => ({
        date: String(r['date']),
        status: String(r['status']),
        stageId: r['stageId'] ? String(r['stageId']) : null,
        count: Number(r['count']) || 0,
        amount: Number(r['amount']) || 0,
      }))
    );
  }

  async getOrderById(
    id: number,
    tenantId: number
  ): Promise<E.Either<Error, Order>> {
    const { data, error } = await this.client
      .from('orders')
      .select('*')
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .single();

    if (error) {
      return E.left(new Error(error.message));
    }

    return E.right(OrderMapper.toDomain(data));
  }

  async createOrder(input: CreateOrderInput): Promise<E.Either<Error, Order>> {
    const payload: Record<string, unknown> = {
      name: input.name,
      phone: input.phone,
      comments: input.comments,
      status: input.status,
      ...(input.stageId ? { stage_id: input.stageId } : {}),
      products: input.products,
      total_usd: input.totalUsd,
      total_bs: input.totalBs,
      tenant_id: input.tenantId,
      // Alta manual desde el admin: los triggers de notificación (WhatsApp/email)
      // saltan cuando source='manual' o 'pos'. Solo el catálogo público notifica.
      source: input.source ?? 'manual',
    };
    // Venta del POS imputada a una caja abierta (opcional).
    if (input.posCashSessionId != null)
      payload['pos_cash_session_id'] = input.posCashSessionId;
    // Venta offline del POS: uuid de idempotencia para el sync (CAT-85).
    if (input.posClientId) payload['pos_client_id'] = input.posClientId;
    // Datos de factura del cliente (POS): cédula/RIF y dirección.
    if (input.nit !== undefined) payload['nit'] = input.nit || null;
    if (input.shippingAddress !== undefined)
      payload['shipping_address'] = input.shippingAddress || null;
    if (input.deliveryDate) payload['delivery_date'] = input.deliveryDate;
    if (input.paymentEvidence !== undefined)
      payload['payment_evidence'] = input.paymentEvidence;
    if (input.paymentMethod !== undefined) payload['payment_method'] = input.paymentMethod || null;
    // Pago dividido/mixto del POS: desglose por medio (null = pago simple).
    if (input.payments !== undefined)
      payload['payments'] = input.payments && input.payments.length ? input.payments : null;
    // shipping_fee es NOT NULL (default 0): sin envío = 0, nunca null.
    if (input.shippingFee !== undefined)
      payload['shipping_fee'] = input.shippingFee ?? 0;
    // commission: costo del vendedor que resta del total (0 = sin comisión).
    if (input.commission !== undefined)
      payload['commission'] = input.commission ?? 0;
    if (input.sellerId !== undefined) payload['seller_id'] = input.sellerId || null;
    if (input.assignedUserId !== undefined) payload['assigned_user_id'] = input.assignedUserId ?? null;
    if (input.paymentAdjustment !== undefined)
      payload['payment_adjustment'] = input.paymentAdjustment ?? null;
    if (input.shippingMethod !== undefined) payload['shipping_method'] = input.shippingMethod;
    if (input.creditInstallments !== undefined)
      payload['credit_installments'] = input.creditInstallments ?? null;

    const { data, error } = await this.client
      .from('orders')
      .insert(payload)
      .select()
      .single()
      .setHeader(STOCK_SYNC_HEADER, 'db');

    if (error) {
      // Trigger enforce_order_limit (DB): el plan gratis tiene tope mensual
      // de órdenes; los planes pagos son ilimitados.
      if (error.message.includes('order_limit_reached')) {
        return E.left(
          new Error(
            'Alcanzaste el límite de órdenes de tu plan este mes. Mejora tu plan para seguir registrando órdenes.'
          )
        );
      }
      return E.left(new Error(error.message));
    }

    // El stock lo mueve la base (trigger `trg_orders_zz_sync_stock`, CAT-216):
    // una orden que nace completada o a crédito descuenta una sola vez.

    this.activityLog.log({
      action: 'order.create',
      entityType: 'order',
      entityId: data.id,
      entityName: `Orden #${data.id} — ${input.name}`,
    });

    return E.right(OrderMapper.toDomain(data));
  }

  /** Vendedores con comisión de la tienda (CAT-87), para asignar la venta en
   *  la orden manual. RLS: si no hay permiso, devuelve []. */
  async listSellers(tenantId: number): Promise<{ id: string; name: string; isActive: boolean; commissionPct: number }[]> {
    const { data, error } = await this.client
      .from('sellers')
      .select('id, name, is_active, commission_pct')
      .eq('tenant_id', tenantId)
      .order('name', { ascending: true });
    if (error || !data) return [];
    return data.map((s) => ({
      id: String(s.id),
      name: String(s.name ?? ''),
      isActive: s.is_active !== false,
      commissionPct: Number(s.commission_pct) || 0,
    }));
  }

  /** Personas del equipo a las que se les puede asignar una orden (dueños y
   *  miembros aceptados). Si el usuario no es del catálogo, devuelve []. */
  async listAssignees(tenantId: number): Promise<OrderAssignee[]> {
    const { data, error } = await this.client.rpc('get_order_assignees', { p_tenant_id: tenantId });
    if (error || !Array.isArray(data)) return [];
    return data.map((r: Record<string, unknown>) => ({
      id: Number(r['user_id']),
      name: String(r['name'] ?? '').trim() || String(r['email'] ?? '').split('@')[0] || 'Sin nombre',
      email: r['email'] ? String(r['email']) : null,
      isOwner: r['is_owner'] === true,
    }));
  }

  async updateOrder(input: UpdateOrderInput): Promise<E.Either<Error, Order>> {
    // Snapshot before for diff (historial de cambios)
    const { data: before } = await this.client
      .from('orders')
      .select('name, status, delivery_date')
      .eq('id', input.id)
      .single();

    const patch: Record<string, unknown> = {
      name: input.name,
      phone: input.phone,
      comments: input.comments,
      status: input.status,
      products: input.products,
      total_usd: input.totalUsd,
      total_bs: input.totalBs,
    };
    if (input.stageId !== undefined) patch['stage_id'] = input.stageId;
    if (input.deliveryDate) patch['delivery_date'] = input.deliveryDate;
    if (input.paymentEvidence !== undefined)
      patch['payment_evidence'] = input.paymentEvidence;
    if (input.paymentMethod !== undefined) patch['payment_method'] = input.paymentMethod || null;
    // shipping_fee es NOT NULL (default 0): sin envío = 0, nunca null.
    if (input.shippingFee !== undefined)
      patch['shipping_fee'] = input.shippingFee ?? 0;
    // commission: costo del vendedor que resta del total (0 = sin comisión).
    if (input.commission !== undefined)
      patch['commission'] = input.commission ?? 0;
    if (input.sellerId !== undefined) patch['seller_id'] = input.sellerId || null;
    if (input.assignedUserId !== undefined) patch['assigned_user_id'] = input.assignedUserId ?? null;
    if (input.paymentAdjustment !== undefined)
      patch['payment_adjustment'] = input.paymentAdjustment ?? null;
    if (input.shippingMethod !== undefined) patch['shipping_method'] = input.shippingMethod;
    if (input.creditInstallments !== undefined)
      patch['credit_installments'] = input.creditInstallments ?? null;
    // Datos del cliente (cédula/RIF y dirección) — el trigger
    // sync_customer_from_order los copia a la ficha del cliente.
    if (input.nit !== undefined) patch['nit'] = input.nit || null;
    if (input.shippingAddress !== undefined)
      patch['shipping_address'] = input.shippingAddress || null;

    // El stock lo cuadra la base en el mismo UPDATE (CAT-216): entrar a un
    // estado que descuenta descuenta, salir repone, y si una orden que ya
    // descontó cambia sus ítems se mueve solo la diferencia. Repetir el
    // guardado no mueve nada.
    let query = this.client
      .from('orders')
      .update(patch)
      .eq('id', input.id)
      .eq('tenant_id', input.tenantId)
      .select()
      .single()
      .setHeader(STOCK_SYNC_HEADER, 'db');
    if (input.returnStock !== undefined) {
      query = query.setHeader(STOCK_RETURN_HEADER, input.returnStock ? 'yes' : 'no');
    }
    const { data, error } = await query;

    if (error) {
      return E.left(new Error(error.message));
    }

    if (before) {
      const changes = this.activityLog.diff(
        { name: before.name, status: before.status, deliveryDate: before.delivery_date },
        { name: input.name, status: input.status, deliveryDate: input.deliveryDate }
      );
      if (changes.length > 0) {
        this.activityLog.log({
          action: 'order.update',
          entityType: 'order',
          entityId: input.id,
          entityName: `Orden #${input.id} — ${input.name}`,
          changes,
        });
      }
    }

    return E.right(OrderMapper.toDomain(data));
  }

  async updateOrderStatus(
    id: number,
    tenantId: number,
    oldStatus: OrderStatus,
    newStatus: OrderStatus,
    /** Estado propio destino (base = `newStatus`); null = columna base. */
    stageId: string | null = null,
    /** Ver UpdateOrderInput.returnStock. */
    returnStock?: boolean
  ): Promise<E.Either<Error, Order>> {
    const { data: order, error: fetchError } = await this.client
      .from('orders')
      .select('*')
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .single();

    if (fetchError) {
      return E.left(new Error(fetchError.message));
    }

    // El status real es el de la BD, no el que trae la pantalla: si la lista
    // estaba desactualizada (otra pestaña, el bot, el POS) el stock se movería
    // con un estado viejo.
    const fromStatus = (order.status as OrderStatus | null) ?? oldStatus;

    // Congelar el Bs a la tasa ACTUAL al SALIR de "pendiente": el pedido se
    // cobra a la tasa del día en que se cierra (pagada/entregada). Mientras
    // está pendiente el Bs se muestra en vivo; aquí queda el snapshot final.
    // SOLO catálogos con doble moneda (Venezuela) — el resto no usa bolívares,
    // así que no se les toca `total_bs` (mismo criterio que la visualización).
    const patch: Record<string, unknown> = { status: newStatus };
    // Solo se toca stage_id si entra o sale de un estado propio.
    if (stageId !== null || order.stage_id != null) patch['stage_id'] = stageId;
    const rate = this.rateStore.rateValue();
    if (
      this.tenantCurrency.showDualCurrency() &&
      fromStatus === 'pending' &&
      newStatus !== 'pending' &&
      rate > 0 &&
      Number(order.total_usd) > 0
    ) {
      patch['total_bs'] = Number(order.total_usd) * rate;
    }

    // El stock lo mueve la base en el mismo UPDATE (CAT-216), contra lo que la
    // orden ya tiene descontado (`orders.stock_applied`):
    //   - a un estado que descuenta (completed/credit): descontar
    //   - de un estado que descontaba a uno que no: reponer
    //   - entre dos que descuentan (Revisión → Empacado, credit → completed)
    //     o el mismo cambio dos veces (doble clic, dos pestañas): nada
    let query = this.client
      .from('orders')
      .update(patch)
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select()
      .single()
      .setHeader(STOCK_SYNC_HEADER, 'db');
    if (returnStock !== undefined) {
      query = query.setHeader(STOCK_RETURN_HEADER, returnStock ? 'yes' : 'no');
    }
    const { data, error } = await query;

    if (error) {
      return E.left(new Error(error.message));
    }

    this.activityLog.log({
      action: 'order.status',
      entityType: 'order',
      entityId: id,
      entityName: `Orden #${id} — ${order.name}`,
      changes: [{ field: 'status', from: fromStatus, to: newStatus }],
    });

    return E.right(OrderMapper.toDomain(data));
  }

  async cancelOrder(
    id: number,
    tenantId: number
  ): Promise<E.Either<Error, Order>> {
    return this.updateOrderStatus(id, tenantId, 'pending', 'cancelled');
  }

  /** Appends an internal team note to an order's thread (admin-only). */
  async addInternalNote(
    id: number,
    tenantId: number,
    note: InternalNote
  ): Promise<E.Either<Error, Order>> {
    // Re-read the current thread so concurrent edits don't clobber each other.
    const { data: cur, error: fetchError } = await this.client
      .from('orders')
      .select('internal_notes')
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .single();
    if (fetchError) return E.left(new Error(fetchError.message));

    const notes = Array.isArray(cur?.internal_notes) ? cur.internal_notes : [];
    notes.push(note);

    const { data, error } = await this.client
      .from('orders')
      .update({ internal_notes: notes })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select()
      .single();

    if (error) return E.left(new Error(error.message));
    return E.right(OrderMapper.toDomain(data));
  }

  /** Primera foto ACTUAL de cada producto (id → URL). Para el Excel de
   *  órdenes: las líneas viejas sin foto en el snapshot toman la del catálogo.
   *  En lotes para no pasar el largo máximo de la URL de PostgREST. */
  async getProductPhotos(
    productIds: string[]
  ): Promise<E.Either<Error, Map<string, string>>> {
    const ids = [...new Set(productIds.filter((id) => /^\d+$/.test(id)))];
    const photos = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await this.client
        .from('products')
        .select('id, photos')
        .in('id', ids.slice(i, i + 200));
      if (error) return E.left(new Error(error.message));
      for (const row of (data ?? []) as { id: number; photos: string[] | null }[]) {
        const first = row.photos?.find((u) => !!u);
        if (first) photos.set(String(row.id), first);
      }
    }
    return E.right(photos);
  }

  async getHomeStats(tenantId: number): Promise<E.Either<Error, HomeStats>> {
    const now = new Date();

    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(now);
    endOfDay.setHours(23, 59, 59, 999);

    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    startOfMonth.setHours(0, 0, 0, 0);

    // Weekly data: los últimos 7 días relativos a HOY. La etiqueta de cada
    // barra es el día real de esa fecha (la última = "Hoy"). Antes estaban
    // hardcodeadas ['Lun'..'Hoy'], que solo cuadraban si hoy era domingo → en
    // cualquier otro día las barras salían desfasadas respecto al día real
    // (una venta del jueves aparecía bajo otro día).
    const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab'];
    const weekStart = new Date(now);
    weekStart.setDate(weekStart.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);

    const [todayResult, monthResult, weekResult] = await Promise.all([
      this.client
        .from('orders')
        .select('*')
        .eq('tenant_id', tenantId)
        .gte('created_at', startOfDay.toISOString())
        .lt('created_at', endOfDay.toISOString())
        .neq('status', 'cancelled')
        .order('created_at', { ascending: false }),
      this.client
        .from('orders')
        .select('total_usd, total_bs')
        .eq('tenant_id', tenantId)
        .gte('created_at', startOfMonth.toISOString())
        .neq('status', 'cancelled'),
      this.client
        .from('orders')
        .select('total_bs, total_usd, created_at')
        .eq('tenant_id', tenantId)
        .gte('created_at', weekStart.toISOString())
        .neq('status', 'cancelled'),
    ]);

    if (todayResult.error) return E.left(new Error(todayResult.error.message));
    if (monthResult.error) return E.left(new Error(monthResult.error.message));
    if (weekResult.error) return E.left(new Error(weekResult.error.message));

    const todayOrders = OrderMapper.toDomainList(todayResult.data || []);
    const todaySalesUsd = todayOrders.reduce((sum, o) => sum + (o.totalUsd || 0), 0);
    const todaySalesBs = todayOrders.reduce((sum, o) => sum + (o.totalBs || 0), 0);

    const monthData = monthResult.data || [];
    const monthlySalesUsd = monthData.reduce((sum, o) => sum + (o.total_usd || 0), 0);
    const monthlySalesBs = monthData.reduce((sum, o) => sum + (o.total_bs || 0), 0);

    // Group weekly orders by day
    const weeklyData: WeekDayData[] = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(weekStart);
      day.setDate(day.getDate() + i);
      const dayStart = new Date(day);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(day);
      dayEnd.setHours(23, 59, 59, 999);

      const dayOrders = (weekResult.data || []).filter((o) => {
        const d = new Date(o.created_at);
        return d >= dayStart && d <= dayEnd;
      });

      weeklyData.push({
        // i === 6 es siempre el día de hoy (weekStart + 6). El resto lleva su
        // día de la semana real, derivado de la fecha (no de una posición fija).
        label: i === 6 ? 'Hoy' : WEEKDAY_SHORT[day.getDay()],
        salesBs: dayOrders.reduce((sum, o) => sum + (o.total_bs || 0), 0),
        salesUsd: dayOrders.reduce((sum, o) => sum + (o.total_usd || 0), 0),
        orders: dayOrders.length,
      });
    }

    return E.right({
      todayOrders: todayOrders.length,
      todaySalesUsd,
      todaySalesBs,
      monthlySalesUsd,
      monthlySalesBs,
      weeklyData,
    });
  }

  async deleteOrder(
    id: number,
    tenantId: number
  ): Promise<E.Either<Error, void>> {
    // Borrar una orden que había descontado inventario lo repone en la base
    // (trigger de DELETE, CAT-216). Pendientes/canceladas no reponen nada.
    const { error } = await this.client
      .from('orders')
      .delete()
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .setHeader(STOCK_SYNC_HEADER, 'db');

    if (error) {
      return E.left(new Error(error.message));
    }

    return E.right(undefined);
  }
}
