/** Cada cuánto vuelve a salir la oferta de plan al abrir la app. */
const EVERY_MS = 3 * 24 * 60 * 60 * 1000;
const key = (tenantId: number) => `plan_offer_shown_${tenantId}`;

export function planOfferDue(tenantId: number): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(key(tenantId)) ?? 0) >= EVERY_MS;
  } catch {
    return false; // sin memoria saldría siempre: mejor no molestar
  }
}

export function markPlanOfferShown(tenantId: number): void {
  try {
    localStorage.setItem(key(tenantId), String(Date.now()));
  } catch {
    /* modo privado */
  }
}
