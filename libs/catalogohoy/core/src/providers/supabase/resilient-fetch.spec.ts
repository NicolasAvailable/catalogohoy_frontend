import { isRetryableRead, resilientFetch } from './resilient-fetch';

const REST = 'https://x.supabase.co/rest/v1/';
const ok = (id: string) => ({ status: 200, id }) as unknown as Response;
const status = (code: number) => ({ status: code }) as unknown as Response;
const never = () => new Promise<Response>(() => undefined);

describe('resilientFetch', () => {
  let net: jest.Mock;
  const original = globalThis.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
    net = jest.fn();
    globalThis.fetch = net as unknown as typeof fetch;
    delete (window as any).__chEarly;
  });
  afterEach(() => {
    jest.useRealTimers();
    globalThis.fetch = original;
  });

  it('nunca repite escrituras, otras RPC, funciones ni el panel', () => {
    expect(isRetryableRead(`${REST}products?a=1`, 'GET', '/')).toBe(true);
    expect(isRetryableRead(`${REST}rpc/get_public_catalog`, 'POST', '/')).toBe(true);
    expect(isRetryableRead(`${REST}orders`, 'POST', '/')).toBe(false);
    expect(isRetryableRead(`${REST}products?id=eq.1`, 'PATCH', '/')).toBe(false);
    expect(isRetryableRead(`${REST}rpc/create_order`, 'POST', '/')).toBe(false);
    expect(isRetryableRead('https://x.supabase.co/functions/v1/pay', 'POST', '/')).toBe(false);
    expect(isRetryableRead(`${REST}products`, 'GET', '/admin/products')).toBe(false);
  });

  it('una escritura que se cuelga no se reintenta', async () => {
    net.mockImplementation(never);
    void resilientFetch(`${REST}orders`, { method: 'POST', body: '{}' });
    await jest.advanceTimersByTimeAsync(60_000);
    expect(net).toHaveBeenCalledTimes(1);
  });

  it('respuesta normal: una sola petición', async () => {
    net.mockResolvedValue(ok('a'));
    expect(await resilientFetch(`${REST}products`)).toEqual(ok('a'));
    await jest.advanceTimersByTimeAsync(60_000);
    expect(net).toHaveBeenCalledTimes(1);
  });

  it('respuesta perdida: a los 8 s sale otra y se usa la que llegue', async () => {
    net.mockImplementationOnce(never).mockResolvedValueOnce(ok('b'));
    const res = resilientFetch(`${REST}products`);
    await jest.advanceTimersByTimeAsync(7_900);
    expect(net).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(200);
    expect(await res).toEqual(ok('b'));
  });

  it('conexión lenta: el primer intento sigue vivo y puede ganar', async () => {
    net
      .mockImplementationOnce(() => new Promise((r) => setTimeout(() => r(ok('lenta')), 10_000)))
      .mockImplementationOnce(never);
    const res = resilientFetch(`${REST}products`);
    await jest.advanceTimersByTimeAsync(10_100);
    expect(await res).toEqual(ok('lenta'));
    expect(net.mock.calls[0][1].signal.aborted).toBe(false);
    expect(net.mock.calls[1][1].signal.aborted).toBe(true);
  });

  it('corte de red: reintenta enseguida; tres fallos y avisa', async () => {
    net.mockRejectedValue(new TypeError('red'));
    const res = resilientFetch(`${REST}products`);
    const check = expect(res).rejects.toThrow('red');
    await jest.advanceTimersByTimeAsync(5_000);
    await check;
    expect(net).toHaveBeenCalledTimes(3);
  });

  it('503 pasajero se reintenta; un 400 se devuelve tal cual', async () => {
    net.mockResolvedValueOnce(status(503)).mockResolvedValueOnce(ok('c'));
    const res = resilientFetch(`${REST}products`);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await res).toEqual(ok('c'));
    net.mockClear().mockResolvedValue(status(400));
    expect((await resilientFetch(`${REST}products`)).status).toBe(400);
    expect(net).toHaveBeenCalledTimes(1);
  });

  it('todo colgado: se rinde a los 45 s en vez de esperar para siempre', async () => {
    net.mockImplementation(never);
    const check = expect(resilientFetch(`${REST}products`)).rejects.toThrow('45 s');
    await jest.advanceTimersByTimeAsync(45_100);
    await check;
    expect(net).toHaveBeenCalledTimes(3);
  });

  it('usa la petición adelantada una sola vez y nunca una vieja', async () => {
    const url = `${REST}products?limit=20`;
    const put = (at: number) =>
      ((window as any).__chEarly = { [`GET ${url} `]: { at, response: Promise.resolve(ok('adelantada')) } });
    net.mockResolvedValue(ok('servidor'));
    put(Date.now());
    expect(await resilientFetch(url)).toEqual(ok('adelantada'));
    expect(await resilientFetch(url)).toEqual(ok('servidor'));
    put(Date.now() - 61_000);
    expect(await resilientFetch(url)).toEqual(ok('servidor'));
  });
});
