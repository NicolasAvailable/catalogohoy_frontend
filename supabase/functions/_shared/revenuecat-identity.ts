// Identidad de un evento de RevenueCat. Lógica pura (sin Deno ni Supabase) para
// poder probarla con `node --test`.
//
// Por qué existe (caso real 2026-12-08, tienda may-store): la app compró con el
// SDK todavía en modo anónimo (`$RCAnonymousID:…`) y el webhook descartó la
// compra porque solo miraba `app_user_id`. Luego llegó un TRANSFER (RevenueCat
// mueve la compra del id anónimo al usuario real) y también se ignoró, porque
// ese evento no trae `app_user_id` sino `transferred_from` / `transferred_to`.

export type RcEvent = Record<string, unknown>;

export const isAnonymousId = (id: unknown): boolean =>
  typeof id === 'string' && id.startsWith('$RCAnonymousID');

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : [];

/**
 * Ids candidatos a usuario real (auth UUID de Supabase), en orden de
 * preferencia y sin anónimos ni repetidos. En un TRANSFER el usuario real es
 * el destino (`transferred_to`); en el resto, `app_user_id`, luego
 * `original_app_user_id` y los `aliases` que RevenueCat ya vinculó.
 */
export function candidateUserIds(event: RcEvent): string[] {
  const ordered =
    event['type'] === 'TRANSFER'
      ? strings(event['transferred_to'])
      : [
          ...strings([event['app_user_id']]),
          ...strings([event['original_app_user_id']]),
          ...strings(event['aliases']),
        ];
  return [...new Set(ordered.filter((id) => !isAnonymousId(id)))];
}

/** Ids anónimos de origen de un TRANSFER (de donde viene la compra). */
export function transferSourceIds(event: RcEvent): string[] {
  return [...new Set(strings(event['transferred_from']))];
}

/** Id que se guarda en `iap_webhook_events.app_user_id` para poder encontrar
 *  luego una compra pendiente por su id anónimo. */
export function recordedAppUserId(event: RcEvent): string | null {
  if (event['type'] === 'TRANSFER') {
    return strings(event['transferred_to'])[0] ?? null;
  }
  const id = event['app_user_id'];
  return typeof id === 'string' && id ? id : null;
}

/** Eventos de compra cuyo plan o créditos se deben aplicar si luego aparece el
 *  dueño real (TRANSFER). Los de baja (EXPIRATION, CANCELLATION) no se
 *  reaplican: si la compra ya venció, no hay nada que activar. */
export const REPLAYABLE_TYPES = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'PRODUCT_CHANGE',
  'UNCANCELLATION',
  'SUBSCRIPTION_EXTENDED',
  'NON_RENEWING_PURCHASE',
]);

/** Elige, de las compras pendientes de un id anónimo, cuáles reaplicar:
 *  los créditos todos (cada uno es una compra distinta) y de las suscripciones
 *  solo la más reciente que siga vigente. `now` en ms. */
export function pickReplayable(
  pending: RcEvent[],
  now: number,
  isCredits: (e: RcEvent) => boolean
): RcEvent[] {
  const replayable = pending.filter((e) => REPLAYABLE_TYPES.has(String(e['type'])));
  const credits = replayable.filter(isCredits);
  const subs = replayable
    .filter((e) => !isCredits(e))
    .filter((e) => {
      const exp = Number(e['expiration_at_ms'] ?? 0);
      return !exp || exp > now;
    })
    .sort(
      (a, b) =>
        Number(b['event_timestamp_ms'] ?? b['purchased_at_ms'] ?? 0) -
        Number(a['event_timestamp_ms'] ?? a['purchased_at_ms'] ?? 0)
    );
  return [...credits, ...subs.slice(0, 1)];
}
