import { insertByCreatedAt, isOlderThan } from './message-order';
import { ChatMessage } from '../domain';

const msg = (id: number, createdAt: string) => ({ id, createdAt } as unknown as ChatMessage);

describe('orden de mensajes que llegan por realtime', () => {
  it('un mensaje nuevo va al final', () => {
    const list = [msg(1, '2026-12-10T13:00:00Z'), msg(2, '2026-12-10T13:01:00Z')];
    expect(insertByCreatedAt(list, msg(3, '2026-12-10T13:02:00Z')).map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('un aviso traído con fecha pasada queda antes de la respuesta del cliente', () => {
    const list = [msg(10, '2026-12-10T13:00:46+00:00')];
    const aviso = msg(11, '2026-12-10T13:00:22.902302+00:00');
    expect(insertByCreatedAt(list, aviso).map((m) => m.id)).toEqual([11, 10]);
  });

  it('isOlderThan compara fechas con distinto formato', () => {
    expect(isOlderThan('2026-12-10T13:00:22.9+00:00', '2026-12-10T13:00:46Z')).toBe(true);
    expect(isOlderThan('2026-12-10T13:01:00Z', '2026-12-10T13:00:46Z')).toBe(false);
    expect(isOlderThan('2026-12-10T13:01:00Z', null)).toBe(false);
  });
});
