import { inject } from '@angular/core';
import { TenantStore } from '@catalogohoy/tenant';
import { patchState, signalStore, withMethods, withState } from '@ngrx/signals';
import { E } from '@shared/domain';
import {
  InternalNote,
  Order,
  OrderItem,
  OrderList,
  OrderDayStatusMetric,
  OrderMetrics,
  OrderStatus,
} from '../domain/order';
import { OrderService } from './order.service';

type OrderState = {
  orderList: OrderList;
  /** Total rows that match the current filter (server-side count). */
  totalCount: number;
  /** Total rows for the tenant with NO filters — used for the footer label. */
  grandTotalCount: number;
  /** Pending (newly arrived) orders — drives the real-time sidebar badge.
   *  Kept independent of `orderList` because the badge must stay accurate
   *  app-wide, even on pages where the order list isn't loaded. */
  pendingCount: number;
  isLoading: boolean;
  error: string | null;
  /** Aggregated metrics for the "Métricas" tab (server-side, covers all
   *  matching orders — not just the loaded page). Null until first load. */
  metrics: OrderMetrics | null;
  /** Órdenes por día y estado (gráfica apilada). Null si el RPC no existe o
   *  falla: la gráfica simplemente no se muestra. */
  metricsByDayStatus: OrderDayStatusMetric[] | null;
  isLoadingMetrics: boolean;
};

const initialState: OrderState = {
  orderList: OrderList.empty(),
  totalCount: 0,
  grandTotalCount: 0,
  pendingCount: 0,
  isLoading: false,
  error: null,
  metrics: null,
  metricsByDayStatus: null,
  isLoadingMetrics: false,
};

export const OrderStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withMethods(
    (
      store,
      orderService = inject(OrderService),
      tenantStore = inject(TenantStore)
    ) => ({
      async loadOrders(options?: {
        date?: Date;
        search?: string;
        status?: OrderStatus | 'all';
        stageId?: string | null;
        assignee?: number | 'none';
        page?: number;
        pageSize?: number;
        orderBy?: 'date_desc' | 'date_asc' | 'total_desc' | 'total_asc';
      }) {
        patchState(store, { isLoading: true, error: null });

        try {
          const tenantId = await tenantStore.getTenantIdAsync();

          if (!tenantId) {
            patchState(store, { isLoading: false });
            return;
          }

          const result = await orderService.getOrdersByTenant(
            tenantId,
            options
          );

          result.fold(
            (error) => {
              patchState(store, { isLoading: false, error: error.message });
            },
            ({ orders, totalCount }) =>
              patchState(store, {
                orderList: new OrderList(orders),
                totalCount,
                isLoading: false,
              })
          );
        } catch {
          patchState(store, { isLoading: false, error: 'Error inesperado' });
        }
      },

      /** Trae TODAS las órdenes que matchean el filtro (sin paginar), para el
       *  export a Excel. NO toca el estado — no pisa la página cargada. */
      async fetchAllForExport(options?: {
        date?: Date;
        search?: string;
        status?: OrderStatus | 'all';
        stageId?: string | null;
        assignee?: number | 'none';
        orderBy?: 'date_desc' | 'date_asc' | 'total_desc' | 'total_asc';
      }): Promise<Order[]> {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return [];
        // PostgREST corta las selects planas en 1000 filas → paginar hasta traer
        // TODO (tope de seguridad 50 páginas = 50k pedidos).
        const pageSize = 1000;
        const all: Order[] = [];
        for (let page = 1; page <= 50; page++) {
          const res = await orderService.getOrdersByTenant(tenantId, {
            ...options,
            page,
            pageSize,
          });
          const batch = res.fold(
            () => null,
            (r) => r
          );
          if (!batch) break;
          all.push(...batch.orders);
          if (batch.orders.length < pageSize || all.length >= batch.totalCount) {
            break;
          }
        }
        return all;
      },

      /** Trae TODAS las órdenes en el rango ISO [fromIso, toIso) para el
       *  desglose del tab Métricas (las que se están contabilizando). No toca
       *  el estado ni pisa la página cargada de la tabla. */
      async fetchOrdersInRange(fromIso: string, toIso: string): Promise<Order[]> {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return [];
        const pageSize = 1000;
        const all: Order[] = [];
        for (let page = 1; page <= 50; page++) {
          const res = await orderService.getOrdersByTenant(tenantId, {
            fromIso,
            toIso,
            page,
            pageSize,
            orderBy: 'date_desc',
          });
          const batch = res.fold(
            () => null,
            (r) => r
          );
          if (!batch) break;
          all.push(...batch.orders);
          if (batch.orders.length < pageSize || all.length >= batch.totalCount) {
            break;
          }
        }
        return all;
      },

      /** Grand total (unfiltered). Call once on init; refresh after
       *  create/delete since those are the only ops that change it. */
      async loadGrandTotalCount() {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return;
        const result = await orderService.countOrdersByTenant(tenantId);
        result.mapRight((grandTotalCount) =>
          patchState(store, { grandTotalCount })
        );
      },

      /** Load aggregated metrics for the "Métricas" tab. Boundaries are ISO
       *  strings computed client-side (admin's local timezone). */
      async loadOrderMetrics(range: {
        start: string;
        end: string;
        todayStart: string;
        useBs: boolean;
      }) {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return;
        patchState(store, { isLoadingMetrics: true });
        const [result, byDayStatus] = await Promise.all([
          orderService.getOrderMetrics(
            tenantId,
            range.start,
            range.end,
            range.todayStart,
            range.useBs
          ),
          orderService.getOrderMetricsByDayStatus(
            tenantId,
            range.start,
            range.end,
            range.useBs
          ),
        ]);
        patchState(store, {
          metricsByDayStatus: byDayStatus.isRight() ? byDayStatus.value : null,
        });
        result.fold(
          () => patchState(store, { isLoadingMetrics: false }),
          (metrics) => patchState(store, { metrics, isLoadingMetrics: false })
        );
      },

      /** Refresh the pending-order count for the sidebar badge. Cheap
       *  count-only query; called on init and on every realtime order change. */
      async loadPendingCount() {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return;
        const result = await orderService.countPendingByTenant(tenantId);
        result.mapRight((pendingCount) =>
          patchState(store, { pendingCount })
        );
      },

      async getOrderById(id: number): Promise<Order | null> {
        const tenantId = await tenantStore.getTenantIdAsync();
        if (!tenantId) return null;

        const result = await orderService.getOrderById(id, tenantId);
        return result.fold(
          () => null,
          (order) => order
        );
      },

      async createOrder(input: {
        name: string;
        phone?: string;
        comments?: string;
        status: OrderStatus;
        products: OrderItem[];
        totalUsd: number;
        totalBs: number;
        deliveryDate?: string;
        paymentMethod?: string;
        shippingFee?: number;
        commission?: number;
        sellerId?: string | null;
        assignedUserId?: number | null;
        shippingMethod?: {
          name: string;
          type: 'pickup' | 'delivery' | 'shipping';
          fee: number;
        } | null;
        /** Origen de la orden (default 'manual'); el POS envía 'pos'. */
        source?: string;
        /** Caja abierta a la que se imputa la venta del POS (opcional). */
        posCashSessionId?: number | null;
        /** uuid de idempotencia de ventas offline del POS (CAT-85). */
        posClientId?: string | null;
        /** Cédula/RIF del cliente para la factura (columna orders.nit). */
        nit?: string | null;
        /** Dirección del cliente para la factura (shipping_address). */
        shippingAddress?: string | null;
        /** Cupón de la tienda aplicado (POS). */
        discountCode?: string | null;
        discountAmount?: number | null;
        discountLabel?: string | null;
      }): Promise<E.Either<string, Order>> {
        patchState(store, { isLoading: true, error: null });

        try {
          const tenantId = await tenantStore.getTenantIdAsync();

          if (!tenantId) {
            patchState(store, { isLoading: false });
            return E.left('No se pudo obtener el tenant');
          }

          const result = await orderService.createOrder({
            ...input,
            tenantId,
          });

          patchState(store, { isLoading: false });

          return result.fold(
            (error) => E.left(error.message),
            (order) => {
              // Actualizar la lista de órdenes
              patchState(store, {
                orderList: new OrderList([order, ...store.orderList().items]),
              });
              return E.right(order);
            }
          );
        } catch (e) {
          // Preservar el mensaje real: el POS offline detecta la caída de red
          // por el texto del error ("Failed to fetch") para encolar la venta
          // en vez de perderla (CAT-85).
          const msg = e instanceof Error && e.message ? e.message : 'Error inesperado';
          patchState(store, { isLoading: false, error: msg });
          return E.left(msg);
        }
      },

      async updateOrder(input: {
        id: number;
        name: string;
        phone?: string;
        comments?: string;
        status: OrderStatus;
        products: OrderItem[];
        totalUsd: number;
        totalBs: number;
        deliveryDate?: string;
        paymentMethod?: string;
        shippingFee?: number;
        commission?: number;
        sellerId?: string | null;
        assignedUserId?: number | null;
        shippingMethod?: {
          name: string;
          type: 'pickup' | 'delivery' | 'shipping';
          fee: number;
        } | null;
        /** Cédula/RIF del cliente (orders.nit). */
        nit?: string | null;
        /** Dirección del cliente (shipping_address). */
        shippingAddress?: string | null;
        /** Respuesta al modal "¿Devolver al inventario?" (undefined = switch del catálogo). */
        returnStock?: boolean;
      }): Promise<E.Either<string, Order>> {
        patchState(store, { isLoading: true, error: null });

        try {
          const tenantId = await tenantStore.getTenantIdAsync();

          if (!tenantId) {
            patchState(store, { isLoading: false });
            return E.left('No se pudo obtener el tenant');
          }

          const result = await orderService.updateOrder({
            ...input,
            tenantId,
          });

          patchState(store, { isLoading: false });

          return result.fold(
            (error) => E.left(error.message),
            (order) => {
              // Actualizar la orden en la lista
              const updatedItems = store
                .orderList()
                .items.map((o) => (o.id === order.id ? order : o));
              patchState(store, {
                orderList: new OrderList(updatedItems),
              });
              return E.right(order);
            }
          );
        } catch {
          patchState(store, { isLoading: false, error: 'Error inesperado' });
          return E.left('Error inesperado');
        }
      },

      async updateOrderStatus(
        id: number,
        oldStatus: OrderStatus,
        newStatus: OrderStatus,
        stageId: string | null = null,
        returnStock?: boolean
      ): Promise<E.Either<string, Order>> {
        try {
          const tenantId = await tenantStore.getTenantIdAsync();
          if (!tenantId) return E.left('Tenant no encontrado');

          const result = await orderService.updateOrderStatus(
            id,
            tenantId,
            oldStatus,
            newStatus,
            stageId,
            returnStock
          );

          return result.fold(
            (error) => E.left(error.message),
            (order) => {
              const updatedItems = store
                .orderList()
                .items.map((o) => (o.id === order.id ? order : o));
              patchState(store, {
                orderList: new OrderList(updatedItems),
              });
              return E.right(order);
            }
          );
        } catch {
          return E.left('Error inesperado');
        }
      },

      async addInternalNote(
        id: number,
        note: InternalNote
      ): Promise<E.Either<string, Order>> {
        try {
          const tenantId = await tenantStore.getTenantIdAsync();
          if (!tenantId) return E.left('Tenant no encontrado');

          const result = await orderService.addInternalNote(id, tenantId, note);

          return result.fold(
            (error) => E.left(error.message),
            (order) => {
              const updatedItems = store
                .orderList()
                .items.map((o) => (o.id === order.id ? order : o));
              patchState(store, { orderList: new OrderList(updatedItems) });
              return E.right(order);
            }
          );
        } catch {
          return E.left('Error inesperado');
        }
      },

      async deleteOrder(id: number): Promise<E.Either<string, void>> {
        try {
          const tenantId = await tenantStore.getTenantIdAsync();
          if (!tenantId) {
            return E.left('Tenant no encontrado');
          }

          patchState(store, { isLoading: true, error: null });

          const result = await orderService.deleteOrder(id, tenantId);

          patchState(store, { isLoading: false });

          return result.fold(
            (error) => E.left(error.message),
            () => {
              // Remover la orden de la lista
              const updatedItems = store
                .orderList()
                .items.filter((o) => o.id !== id);
              patchState(store, {
                orderList: new OrderList(updatedItems),
              });
              return E.right(undefined);
            }
          );
        } catch {
          patchState(store, { isLoading: false, error: 'Error inesperado' });
          return E.left('Error inesperado');
        }
      },

      addOrder(order: Order) {
        const exists = store.orderList().items.some((o) => o.id === order.id);
        if (exists) return;
        patchState(store, {
          orderList: new OrderList([order, ...store.orderList().items]),
        });
      },

      replaceOrder(order: Order) {
        const items = store.orderList().items.map((o) => (o.id === order.id ? order : o));
        patchState(store, { orderList: new OrderList(items) });
      },

      removeOrder(id: number) {
        const items = store.orderList().items.filter((o) => o.id !== id);
        patchState(store, { orderList: new OrderList(items) });
      },
    })
  )
);
