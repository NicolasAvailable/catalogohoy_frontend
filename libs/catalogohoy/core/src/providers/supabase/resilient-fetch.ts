/**
 * `fetch` del cliente de Supabase para la TIENDA PÚBLICA.
 *
 * El navegador no pone límite a un `fetch`: si la respuesta se pierde en el
 * camino (señal móvil inestable), el catálogo se quedaba en el logo o en los
 * recuadros grises para siempre. Aquí, si a los 8 s no hay respuesta, sale un
 * segundo intento SIN cancelar el primero (una conexión lenta no pierde lo que
 * ya avanzó) y se usa el que llegue antes.
 *
 * Solo toca lecturas (GET/HEAD de `/rest/v1/` y las RPC de lectura de abajo).
 * Órdenes, pagos y cualquier escritura pasan tal cual: repetirlas duplicaría.
 * El panel (`/admin`) también queda fuera.
 */
const READ_ONLY_RPCS = ['tenant_exists_by_slug', 'get_public_catalog'];

/** Momento en que sale cada intento, contado desde el primero. */
const ATTEMPTS_AT_MS = [0, 8_000, 20_000];
const GIVE_UP_AT_MS = 45_000;
/** Una respuesta adelantada más vieja que esto se descarta: los precios y las
 *  variantes tienen que ser los del momento en que se abre. */
const EARLY_MAX_AGE_MS = 60_000;
const RETRY_STATUS = [502, 503, 504];

interface EarlyRequest {
  at: number;
  response: Promise<Response>;
}

type EarlyWindow = Window & { __chEarly?: Record<string, EarlyRequest> };

const urlOf = (input: RequestInfo | URL): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

export const isRetryableRead = (
  url: string,
  method: string,
  pathname: string
): boolean => {
  if (/^\/admin(\/|$)/.test(pathname)) return false;
  const path = url.split('?')[0];
  if (method === 'GET' || method === 'HEAD') return path.includes('/rest/v1/');
  return (
    method === 'POST' &&
    READ_ONLY_RPCS.some((rpc) => path.endsWith(`/rest/v1/rpc/${rpc}`))
  );
};

/** Petición que `index.html` ya lanzó mientras bajaba la app. Se usa una sola
 *  vez: la siguiente lectura siempre va al servidor. */
const takeEarly = (
  url: string,
  method: string,
  body: unknown
): Promise<Response> | null => {
  const early = (window as EarlyWindow).__chEarly;
  const key = `${method} ${url} ${typeof body === 'string' ? body : ''}`;
  const entry = early?.[key];
  if (!early || !entry) return null;
  delete early[key];
  return Date.now() - entry.at < EARLY_MAX_AGE_MS ? entry.response : null;
};

export const resilientFetch: typeof fetch = (input, init) => {
  const url = urlOf(input);
  const method = (init?.method ?? 'GET').toUpperCase();
  if (
    typeof input === 'object' && !(input instanceof URL) ||
    !isRetryableRead(url, method, window.location.pathname)
  ) {
    return fetch(input, init);
  }

  const early = takeEarly(url, method, init?.body);

  return new Promise<Response>((resolve, reject) => {
    const controllers: AbortController[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    let launched = 0;
    let inFlight = 0;
    let settled = false;

    const finish = (winner: AbortController | null, end: () => void) => {
      if (settled) return;
      settled = true;
      timers.forEach(clearTimeout);
      controllers.forEach((c) => c !== winner && c.abort());
      end();
    };

    const callerSignal = init?.signal;
    const onCallerAbort = () =>
      finish(null, () => reject(callerSignal?.reason));
    if (callerSignal?.aborted) return onCallerAbort();

    const launch = () => {
      if (settled || launched >= ATTEMPTS_AT_MS.length) return;
      const attempt = launched++;
      inFlight++;
      const controller = new AbortController();
      controllers.push(controller);

      // Falló (no es que tarde): el siguiente intento no espera a su turno.
      const failed = (end: () => void) => {
        inFlight--;
        if (settled) return;
        if (launched < ATTEMPTS_AT_MS.length) {
          timers.push(setTimeout(launch, 400 * (attempt + 1) + Math.random() * 400));
        } else if (inFlight === 0) {
          finish(null, end);
        }
      };

      const request =
        attempt === 0 && early
          ? early
          : fetch(input, { ...init, signal: controller.signal });

      request.then(
        (response) =>
          RETRY_STATUS.includes(response.status)
            ? failed(() => resolve(response))
            : finish(controller, () => {
                // Si quien pidió cancela después, también se corta la descarga.
                callerSignal?.removeEventListener('abort', onCallerAbort);
                callerSignal?.addEventListener('abort', () => controller.abort());
                resolve(response);
              }),
        (error) => failed(() => reject(error))
      );
    };

    callerSignal?.addEventListener('abort', onCallerAbort);
    ATTEMPTS_AT_MS.slice(1).forEach((ms, i) =>
      // `i + 1` = intento que toca a esa hora; si un fallo ya lo adelantó, nada.
      timers.push(setTimeout(() => launched === i + 1 && launch(), ms))
    );
    timers.push(
      setTimeout(
        () =>
          finish(null, () =>
            reject(new TypeError('Sin respuesta del servidor (45 s)'))
          ),
        GIVE_UP_AT_MS
      )
    );
    launch();
  });
};
