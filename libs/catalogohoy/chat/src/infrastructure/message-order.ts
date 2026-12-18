import { ChatMessage } from '../domain';

function ts(value: string | null | undefined): number {
  const t = value ? Date.parse(value) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

/** ¿`a` es estrictamente anterior a `b`? (sin fecha = no es anterior). */
export function isOlderThan(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && ts(a) < ts(b);
}

/** Inserta respetando el orden cronológico: casi siempre va al final, pero un
 *  mensaje con fecha pasada (historial traído después) cae en su lugar. */
export function insertByCreatedAt(list: ChatMessage[], msg: ChatMessage): ChatMessage[] {
  const t = ts(msg.createdAt);
  let i = list.length;
  while (i > 0 && ts(list[i - 1].createdAt) > t) i--;
  return [...list.slice(0, i), msg, ...list.slice(i)];
}
