/** Planes con importar clientes y registro de clientes en el catálogo (decisión
 *  de Nicolas, 2026-12-28; enterprise por estar por encima). La edge function
 *  `buyer-auth` repite esta lista: cambiar las dos. */
export const CUSTOMER_TOOLS_PLANS = ['pro', 'avanzado', 'enterprise'];

/** `planId` vacío = plan aún sin cargar: no se bloquea, para no mostrar un
 *  candado que no corresponde. */
export function isCustomerToolsLocked(planId: string | null | undefined): boolean {
  return !!planId && !CUSTOMER_TOOLS_PLANS.includes(planId);
}
