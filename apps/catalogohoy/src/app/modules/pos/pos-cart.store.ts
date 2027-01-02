import { computed } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withMethods,
  withState,
} from '@ngrx/signals';
import { OrderItem, OrderItemAddon } from '@catalogohoy/order';

/** Una línea del carrito del POS. Extiende {@link OrderItem} (la misma forma que
 *  persiste la orden) con una `key` de identidad para hacer merge/borrado en el
 *  carrito y el stock disponible que se mostró al agregarla. */
export interface PosCartLine extends OrderItem {
  /** Identidad de línea: producto + variante + talla. Dos "clicks" al mismo
   *  producto/variante/talla suman cantidad en vez de duplicar la fila. */
  key: string;
  /** Stock disponible al momento de agregar (para el chip). null = ilimitado. */
  available?: number | null;
}

/** Borrador para agregar una línea: todo lo de la línea menos lo que el store
 *  calcula (`key`, `total`) y con la cantidad opcional (default 1). */
export type PosCartDraft = Omit<PosCartLine, 'key' | 'total' | 'quantity'> & {
  quantity?: number;
};

interface PosCartState {
  lines: PosCartLine[];
  /** Cliente asociado a la venta (opcional). */
  customerName: string;
  customerPhone: string;
  /** Cédula/RIF del cliente — sale en la factura (pedido leonardoadventure). */
  customerNit: string;
  /** Dirección del cliente — sale en la factura. */
  customerAddress: string;
  /** Nota libre que viaja como `comments` de la orden. */
  note: string;
  /** Descuento global en % (0–100). Se usa cuando `discountMode === 'percent'`. */
  discountPercent: number;
  /** Descuento global como monto fijo en la moneda de la venta. Se usa cuando
   *  `discountMode === 'amount'`. */
  discountFixed: number;
  /** Tipo de descuento global activo. */
  discountMode: 'percent' | 'amount';
  /** Cupón de la tienda aplicado (Productos → Descuentos → Cupones). Fija el
   *  descuento global con su valor; null = descuento manual o ninguno. */
  coupon: PosCoupon | null;
  /** Medio de pago elegido en el modal de cobro. */
  paymentMethod: string;
}

const initialState: PosCartState = {
  lines: [],
  customerName: '',
  customerPhone: '',
  customerNit: '',
  customerAddress: '',
  note: '',
  discountPercent: 0,
  discountFixed: 0,
  discountMode: 'percent',
  coupon: null,
  paymentMethod: '',
};

/** Cupón aplicado en el POS (snapshot para la orden). */
export interface PosCoupon {
  code: string;
  label: string;
  /** Compra mínima del cupón (subtotal). 0 = sin mínimo. */
  minOrder: number;
}

/** Firma de los adicionales elegidos (id×cantidad, ordenada) para que combos
 *  distintos del mismo producto no se fusionen en la misma línea. */
const addonSig = (addons?: OrderItemAddon[] | null): string =>
  (addons ?? [])
    .map((a) => `${a.id ?? a.name}x${a.quantity ?? 1}`)
    .sort()
    .join(',');

/** Clave de identidad de una línea (producto + variante + talla + adicionales). */
const lineKey = (l: {
  productId: string | number;
  variantId?: string | null;
  size?: string | null;
  addons?: OrderItemAddon[] | null;
}): string =>
  `${l.productId}|${l.variantId ?? ''}|${l.size ?? ''}|${addonSig(l.addons)}`;

const clampPct = (p: number) => Math.max(0, Math.min(100, p || 0));

/** Unidad de stock que comparten las líneas: producto + variante + talla. Dos
 *  líneas del mismo producto con distintos adicionales descuentan del mismo
 *  stock, así que el tope se calcula sobre la suma de ambas (CAT-164). */
const stockKey = (l: {
  productId: string | number;
  variantId?: string | null;
  size?: string | null;
}): string => `${l.productId}|${l.variantId ?? ''}|${l.size ?? ''}`;

/** Unidades que todavía se pueden asignar a la línea `key` sin superar el stock
 *  limitado. `Infinity` si la línea no tiene stock limitado (null/undefined). */
const roomFor = (
  lines: PosCartLine[],
  key: string,
  ref: { productId: string | number; variantId?: string | null; size?: string | null; available?: number | null }
): number => {
  if (ref.available == null) return Infinity;
  const sk = stockKey(ref);
  const usedByOthers = lines
    .filter((l) => l.key !== key && stockKey(l) === sk)
    .reduce((n, l) => n + l.quantity, 0);
  return Math.max(0, Math.floor(ref.available) - usedByOthers);
};

/** Líneas cuya cantidad (sumada por unidad de stock) supera el stock limitado. */
export const linesOverStock = (lines: PosCartLine[]): PosCartLine[] =>
  lines.filter((l) => l.quantity > roomFor(lines, l.key, l));

/** Monto del descuento global para un subtotal dado, según el modo activo. En
 *  monto fijo nunca supera el subtotal (no deja el total en negativo). */
const discountOf = (
  st: number,
  mode: 'percent' | 'amount',
  pct: number,
  fixed: number
): number =>
  mode === 'amount'
    ? Math.min(Math.max(0, fixed || 0), st)
    : (st * clampPct(pct)) / 100;

/**
 * Estado del carrito del Punto de Venta. `providedIn: 'root'` para que la venta
 * en curso sobreviva al navegar entre secciones del POS (Venta ↔ Caja ↔ …).
 */
export const PosCartStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((s) => ({
    /** Unidades totales en el carrito. */
    count: computed(() => s.lines().reduce((n, l) => n + l.quantity, 0)),
    /** Suma de las líneas (sin descuento). */
    subtotal: computed(() => s.lines().reduce((t, l) => t + l.total, 0)),
    /** Monto del descuento global aplicado sobre el subtotal (% o monto fijo). */
    discountAmount: computed(() => {
      const st = s.lines().reduce((t, l) => t + l.total, 0);
      return discountOf(st, s.discountMode(), s.discountPercent(), s.discountFixed());
    }),
    /** Total a cobrar = subtotal − descuento (nunca baja de 0). */
    total: computed(() => {
      const st = s.lines().reduce((t, l) => t + l.total, 0);
      return Math.max(
        0,
        st - discountOf(st, s.discountMode(), s.discountPercent(), s.discountFixed())
      );
    }),
    isEmpty: computed(() => s.lines().length === 0),
  })),
  withMethods((store) => ({
    /** Agrega un producto/variante/talla al carrito (o suma cantidad si ya está).
     *  Con stock limitado, nunca supera las unidades disponibles. Devuelve
     *  `false` si no pudo agregar todas las unidades pedidas. */
    addLine(draft: PosCartDraft): boolean {
      const key = lineKey(draft);
      const qty = draft.quantity ?? 1;
      const lines = store.lines();
      const existing = lines.find((l) => l.key === key);
      const current = existing?.quantity ?? 0;
      const room = roomFor(lines, key, existing ?? draft);
      const next = Math.min(current + qty, room);
      if (next <= current) return false;
      if (existing) {
        patchState(store, (st) => ({
          lines: st.lines.map((l) =>
            l.key === key ? { ...l, quantity: next, total: l.price * next } : l
          ),
        }));
      } else {
        const line: PosCartLine = {
          ...draft,
          key,
          quantity: next,
          total: draft.price * next,
        };
        patchState(store, (st) => ({ lines: [...st.lines, line] }));
      }
      return next === current + qty;
    },
    /** Fija la cantidad de una línea (mín. 1, máx. el stock disponible).
     *  Devuelve `false` si tuvo que recortarla al stock. */
    setQuantity(key: string, quantity: number): boolean {
      const wanted = Math.max(1, Math.floor(quantity || 1));
      const lines = store.lines();
      const line = lines.find((l) => l.key === key);
      if (!line) return false;
      const q = Math.max(1, Math.min(wanted, roomFor(lines, key, line)));
      patchState(store, (st) => ({
        lines: st.lines.map((l) =>
          l.key === key ? { ...l, quantity: q, total: l.price * q } : l
        ),
      }));
      return q === wanted;
    },
    /** +1 unidad, salvo que ya esté en el stock disponible (devuelve `false`). */
    increment(key: string): boolean {
      const lines = store.lines();
      const line = lines.find((l) => l.key === key);
      if (!line || line.quantity + 1 > roomFor(lines, key, line)) return false;
      patchState(store, (st) => ({
        lines: st.lines.map((l) =>
          l.key === key
            ? { ...l, quantity: l.quantity + 1, total: l.price * (l.quantity + 1) }
            : l
        ),
      }));
      return true;
    },
    /** −1 unidad; al llegar a 0 quita la línea. */
    decrement(key: string): void {
      patchState(store, (st) => ({
        lines: st.lines
          .map((l) =>
            l.key === key
              ? { ...l, quantity: l.quantity - 1, total: l.price * (l.quantity - 1) }
              : l
          )
          .filter((l) => l.quantity > 0),
      }));
    },
    remove(key: string): void {
      patchState(store, (st) => ({
        lines: st.lines.filter((l) => l.key !== key),
      }));
    },
    setCustomer(name: string, phone = '', nit = '', address = ''): void {
      patchState(store, {
        customerName: name,
        customerPhone: phone,
        customerNit: nit,
        customerAddress: address,
      });
    },
    setNote(note: string): void {
      patchState(store, { note });
    },
    setDiscountPercent(discountPercent: number): void {
      patchState(store, {
        discountMode: 'percent',
        discountPercent: clampPct(discountPercent),
        discountFixed: 0,
        coupon: null,
      });
    },
    /** Descuento global como monto fijo (en la moneda de la venta). */
    setDiscountFixed(amount: number): void {
      patchState(store, {
        discountMode: 'amount',
        discountFixed: Math.max(0, amount || 0),
        discountPercent: 0,
        coupon: null,
      });
    },
    /** Aplica un cupón: % o monto fijo según el cupón, y guarda el código
     *  para la orden. Cambiar el descuento a mano lo quita. */
    setCoupon(
      coupon: PosCoupon,
      valueType: 'percent' | 'fixed',
      value: number
    ): void {
      patchState(store, {
        discountMode: valueType === 'percent' ? 'percent' : 'amount',
        discountPercent: valueType === 'percent' ? clampPct(value) : 0,
        discountFixed: valueType === 'percent' ? 0 : Math.max(0, value || 0),
        coupon,
      });
    },
    /** Quita cualquier descuento global. */
    clearDiscount(): void {
      patchState(store, {
        discountMode: 'percent',
        discountPercent: 0,
        discountFixed: 0,
        coupon: null,
      });
    },
    setPaymentMethod(paymentMethod: string): void {
      patchState(store, { paymentMethod });
    },
    /** Vacía el carrito tras cobrar (o al descartar la venta). */
    clear(): void {
      patchState(store, initialState);
    },
  }))
);
