import type { Order } from './order';

/**
 * Descuento/recargo de precio de una orden que NO está repartido en sus líneas
 * de producto (CAT-228, reporte de Vania).
 *
 * Las líneas (`products[].total`) guardan el precio ANTES de:
 *  - el descuento global del Punto de venta (solo queda en `totalUsd`), y
 *  - el ajuste del método de pago (`paymentAdjustment`, admin y checkout).
 * Así que el ajuste real se deduce del total guardado:
 *
 *   ajuste = (totalUsd + comisión − envío) − Σ líneas
 *
 * (`totalUsd` ya viene neto de la comisión del vendedor y con el envío sumado.)
 * Negativo = descuento, positivo = recargo. Diferencias de centavos por
 * redondeo se ignoran (0).
 *
 * La ganancia debe restar este descuento: el costo de producción es fijo
 * (inversión); un descuento sale de la ganancia, nunca del costo.
 */
export function orderPriceAdjustment(
  order: Pick<Order, 'products' | 'totalUsd' | 'commission' | 'shippingFee' | 'shippingMethod'>
): number {
  const lines = (order.products ?? []).reduce((sum, it) => sum + (Number(it.total) || 0), 0);
  const total = Number(order.totalUsd) || 0;
  const commission = Number(order.commission) || 0;
  const shipping =
    order.shippingFee != null ? Number(order.shippingFee) || 0 : Number(order.shippingMethod?.fee) || 0;
  const adj = total + commission - shipping - lines;
  return Math.abs(adj) < 0.01 ? 0 : Math.round(adj * 100) / 100;
}

/** Factor para llevar el total de una línea a lo que realmente se cobró por
 *  ella, prorrateando el ajuste de la orden según el peso de la línea.
 *  1 = sin ajuste; 0.9 = 10% de descuento. */
export function orderLineNetFactor(
  order: Pick<Order, 'products' | 'totalUsd' | 'commission' | 'shippingFee' | 'shippingMethod'>
): number {
  const lines = (order.products ?? []).reduce((sum, it) => sum + (Number(it.total) || 0), 0);
  if (lines <= 0) return 1;
  return Math.max(0, 1 + orderPriceAdjustment(order) / lines);
}
