# Gotchas (trampas conocidas)

> Lo que te hace perder tiempo si no lo sabés. Agregá acá cada nueva trampa.

## "Failed to fetch dynamically imported module" (chunk viejo tras deploy)

- SPA con lazy-loading (`loadChildren`/`import()`): si el usuario tiene la app abierta durante
  un **deploy**, su `index.html` viejo referencia `chunk-XXXX.js` que el deploy nuevo ya
  reemplazó → el import dinámico falla con `TypeError: Failed to fetch dynamically imported
  module`. **No es un bug de la app**, es inherente a deployar un SPA.
- Variantes por navegador (todas las cubre `isChunkLoadError`): Chrome/Firefox "Failed to
  fetch dynamically imported module"; **Safari/iOS "'text/html' is not a valid JavaScript MIME
  type" / "Importing a module script failed"** (el host devuelve el index.html en vez del .js).
- Mitigación en código: `ChunkAwareErrorHandler` (en `core/providers/sentry/sentry.ts`)
  detecta el error de chunk y **recarga la página una vez** (guard anti-loop por
  `sessionStorage`) para traer la versión nueva; el resto de errores van a Sentry normal.
- Prevención a nivel plataforma: **Vercel Skew Protection** (mantiene los assets de deploys
  viejos disponibles para clientes con la versión anterior) — evita que el error ocurra.

## Catálogos "colgados" y apertura con datos frescos (2026-12-29)
- **Un `fetch` no caduca solo.** Si la respuesta se perdía en el camino, la tienda quedaba en el logo
  o en los recuadros grises para siempre; si fallaba la portada, salían los productos desde la
  página 2 y en otra moneda. `resilientFetch` (`libs/catalogohoy/core/.../resilient-fetch.ts`) es el
  `fetch` del cliente de Supabase: en la tienda pública repite SOLO lecturas (a los 8 s y a los 20 s,
  se rinde a los 45 s). Escrituras, edge functions y `/admin` pasan tal cual. Una RPC de lectura
  nueva del storefront se agrega a `READ_ONLY_RPCS`; nunca una que escriba.
- **`index.html` pide los datos mientras baja la app** (`window.__chEarly`) y `resilientFetch` los usa
  si método + URL + cuerpo coinciden EXACTO. Si cambias el `select`, los filtros, el orden o el tamaño
  de página de `EcommerceService.getProducts` / `getPublicCatalog`, cambia también ese script: si no
  coincide nada se rompe, pero se pide dos veces. Lo detecta `scripts/cuba/early-data.e2e.js`.
- No es caché: cada apertura va al servidor. Nicolas descartó la portada pre-armada porque precios y
  variantes tienen que verse al momento.
- Medido 23–29 dic: en horas pico el servidor contesta la portada igual de rápido que en horas
  tranquilas (p95 ~0,66 s visto por el visitante). Las ráfagas de más de 3 s eran ediciones masivas de
  productos del panel (148 `PATCH /products` en un minuto), no compradores.

## Peso de la carga inicial del catálogo (caso Evania, 2026-12-26)

- Catálogo público y admin son la **misma app**. Si una ruta inicial importa un barrel
  (`@catalogohoy/*`, `@ui`, `@shared/*`), esbuild arrastra a la carga inicial lo que ese barrel
  reexporta y se usa en cualquier otra parte. Así el comprador bajaba xlsx, jsPDF y el wizard de
  onboarding.
- **`xlsx` y `jspdf` van siempre con `await import(...)` dentro del método que los usa**; para tipos,
  `import type`. Por eso los servicios de Excel/PDF devuelven promesas.
- **`qrcode` se queda estático**: es CommonJS y con `import()` en el build de producción solo
  expone `default` (`toDataURL is not a function`). En dev no se nota: probar contra el build.
- El script inline de `index.html` que recarga ante un `.js` caído solo mira archivos de **nuestro
  origen**. Antes recargaba también si fallaba uno de terceros (PostHog, Facebook con bloqueador o
  mala red) y el visitante esperaba la carga completa dos veces.
- Verificación: `scripts/cuba/lazy-exports.e2e.js` contra el build de producción.

## Ruido de terceros en Sentry (`ignoreErrors`)

- Errores que NO son de la app y se descartan en `Sentry.init.ignoreErrors`
  (`core/providers/sentry/sentry.ts`): navegadores in-app (Instagram/FB/TikTok WebView) →
  `"Java object is gone"` / `"Error invoking postMessage"` (stack con `iabjs://…`); y el ruido
  benigno de `ResizeObserver loop…`. Agregá ahí nuevos patrones de ruido de terceros.

## Sentry `tracePropagationTargets` rompe las Edge Functions (CORS)

- El **browser tracing** de Sentry adjunta headers `sentry-trace` y `baggage` a
  cada request cuyo URL matchee `tracePropagationTargets`. Las **Edge Functions
  de Supabase** tienen un `Access-Control-Allow-Headers` **fijo** en el código
  (`authorization, x-client-info, apikey, content-type`) que **no** incluye esos
  headers → el browser **bloquea el POST en el preflight** (se ve `OPTIONS 200`
  en los logs pero **nunca un POST**) y el cliente recibe *"Failed to send a
  request to the Edge Function"* (`FunctionsFetchError`, un `fetch` rechazado).
- Sucede para **todas** las funciones llamadas desde el browser (checkout/pagos,
  IA, créditos…), en todos los países. Síntoma en DevTools: la request a la
  función en rojo, "No data found for resource", y no llega nada al backend.
- **Regla**: NO poner el dominio de Supabase (ni terceros con CORS estricto) en
  `tracePropagationTargets`. Está en `[]` (no propagar a nada). El backend no
  continúa la traza igual, así que no se pierde nada útil.
- Si en el futuro hiciera falta propagar, primero agregá `sentry-trace, baggage`
  al `Access-Control-Allow-Headers` de **todas** las edge functions invocadas
  desde el browser.

## `environment.production` es SIEMPRE false — usar `isDevMode()`

- El barrel `@catalogohoy/env` (`libs/catalogohoy/environments/src/index.ts`) hace
  `export * from './environment.development'` (production:false). El `fileReplacements` de la
  config `development` reemplaza `environment.ts` → `environment.development.ts`, pero el barrel
  **no importa `environment.ts`**, así que el reemplazo no aplica y **`environment.production`
  queda en false en TODOS los builds** (`environment.ts` con production:true es código muerto).
- Para detectar producción usá **`isDevMode()`** (false en builds prod), como ya hacen PostHog,
  MetaPixel, Supabase y los guards. No te fíes de `environment.production`.
- Esto tuvo a Sentry sin inicializar en prod (el DSN estaba en el bundle pero `init()` salía
  por el guard `!environment.production`). Fix: guard con `isDevMode()`.

## Deploy / ramas

- **Cada app deploya de una rama distinta** (`main` / `authentication` / `landing`). Un
  cambio cross-app va a varias ramas. Ver `deployment.md`.
- **Landing = Tailwind v3; resto del monorepo = Tailwind v4.** Mergear `main` a `landing`
  rompe el build (PostCSS: "tailwindcss as a PostCSS plugin... moved to @tailwindcss/postcss").
  → No mergear main entero a landing; aplicar solo el cambio puntual.
- La **landing SÍ buildea localmente desde 2026-07-09** (la dep git privada `falso` fue
  eliminada de sus package.json). Receta: dentro de `apps/landing`,
  `npm install --workspaces=false` (sin el flag, npm la trata como workspace del monorepo
  y el hoisting a la raíz rompe la resolución de plugins de Tailwind v3) y buildear con
  `./node_modules/.bin/vite build` (no `npm run build`). Un build fallido en Vercel
  igual no tumba el prod actual.

## SEO / sitemaps / robots (2026-07-13)

- **robots.txt y sitemap.xml del storefront son funciones Vercel** (`api/robots.ts`,
  `api/sitemap.ts`) vía rewrites del `vercel.json` raíz. **NO crear** `robots.txt` /
  `sitemap.xml` estáticos en `apps/catalogohoy/public/` — en Vercel el filesystem le gana
  al rewrite y apagaría la versión dinámica sin error visible.
- **El sitemap del help se autogenera en build** (`apps/help/scripts/gen-sitemap.mjs`
  escanea el `dist/` del SSG). No editar `public/sitemap.xml` a mano (el residuo viejo que
  apuntaba a `catalogohoy.com` se borró el 2026-07-13; el build lo pisaba igual).
- **El sitemap/robots de la landing viven en la rama `landing`** — la copia de
  `apps/landing/` en `main` está desactualizada (rutas viejas). Editar siempre sobre la rama.
- **Googlebot no ve la SPA del storefront**: `middleware.ts` intercepta crawlers (regex
  incluye Googlebot/bingbot) y sirve HTML estático por tenant. Desde 2026-07-13 va
  enriquecido (lista de productos + JSON-LD Store/ItemList/Product) — si se agrega un campo
  del catálogo que deba indexarse, hay que sumarlo ahí, no solo a la SPA. Los crawlers
  sociales solo leen los meta OG, así que el cuerpo extra no cambia los previews de WhatsApp.

## Nx + worktrees

- Servir/buildear desde un worktree **sin su `node_modules`** + `NX_WORKSPACE_ROOT_PATH`
  apuntando mal → Nx compila el **repo principal**, no el worktree. Fix: `npm install` en el
  worktree (o symlink node_modules) **y** prefijar el comando con `NX_WORKSPACE_ROOT_PATH="$(pwd)"`.
- Cambios en `app.routes.ts` a veces **no los toma el HMR** (la tabla de rutas queda en
  caché). Si una ruta nueva no matchea, reiniciar el `nx serve`.

## Ruteo multi-tenant (capturas headless / Playwright)

- Las rutas de **admin necesitan sesión**. Un navegador headless sin sesión termina
  **redirigido al catálogo de un tenant** (`/catalogo`), no a tu ruta.
- `path: ''` (storefront) matchea como prefijo y puede tragarse rutas no registradas →
  una ruta de "preview" temporal hay que ponerla **antes** de `path: ''`… pero aun así el
  ruteo multi-tenant puede redirigir. **Capturar vistas admin headless es frágil.**
- Para capturar el admin con Playwright **necesitás inyectar la sesión Supabase**: obtener
  `access_token`/`refresh_token` (del localStorage del navegador del usuario, o minteando un
  magic link con la service key — que el sandbox bloquea por seguridad) y setearlos en
  localStorage antes de navegar. Modales aislados (sin auth, vía ruta temporal sin guard) sí
  se capturan bien (así se hizo el screenshot del modal "Generar imagen con IA").
- **Alternativa sin sesión real (2026-11-02):** `scripts/cuba/` mockea todo Supabase en
  Playwright (sesión falsa de dueño + endpoints del layout) y prueba el admin de punta a punta
  sin tocar prod. Ver `scripts/cuba/README.md`.

## Iconos (lucide / ui-icon)

- `ui-icon name="..."` usa **kebab-case** (`loader-circle`, `wand-sparkles`, `sparkles`,
  `plus`, `eraser`, `bot`, `x`, `minus`). El icono debe estar **registrado** en
  `libs/catalogohoy/core/.../providers/icons/providers/lucide.provide.ts` (import + pick).
  Si no está registrado, se ve en blanco. **Aplica también a `ui-button [icon]`** (renderiza
  vía `ui-icon` → lucide, no PrimeIcons). Íconos custom de marca (sufijo `$`: `facebook$`,
  `whatsapp$`…) viven en `custom.provide.ts` del mismo dir como SVG inline.

## Estilos

- **Siempre `rem`, nunca pixeles hardcodeados** (los tokens de Tailwind son rem; en
  `ui-icon` usar `styleClass="w-4 h-4"`). Para valores finos, arbitrary values en rem:
  `text-[0.6875rem]`, `min-h-[11rem]`.
- **Escala global por ancho: el `:root { font-size }` de `libs/ui/src/styles/main.css`**
  es escalonado (75%/12px < 1280px · **81.25%/13px ≥ 1280** · 87.5%/14px ≥ 1600 · 100%/16px
  ≥ 2560). Como TODO está en `rem`, esto agranda/achica la UI en bloque. ⚠️ Los breakpoints
  `sm/md/lg/xl` de Tailwind NO se overridean → disparan por viewport real (px), ajenos a esta
  escala. Si algo "se ve chico/apretado solo en laptops 13\"" es esta escala, no un breakpoint
  de layout (verificado: a 1280/1440 no hay overflow, solo tamaño). Tocar los escalones acá,
  nunca hardcodear tamaños para una pantalla puntual.
- Skinear PrimeNG: clases internas v20 son `.p-select`, `.p-select-label`, `.p-placeholder`,
  `.p-select-dropdown`, `.p-dialog`, etc. Skinear con `::ng-deep` + un `styleClass` propio.
- `ui-dialog` toma `headerTitle` como **texto plano** (no admite icono en el header) → si
  querés un icono en el título, usá emoji (p. ej. 🪄).

## ui-select

- No expone `routerLink` (es CVA). Para navegar al elegir, usar `(ngModelChange)` + un método
  con `Router.navigate`. El `[filter]="true"` activa el buscador (filtra por `optionLabel`).
- Para usarlo fuera de un form: `[ngModel]` + `[ngModelOptions]="{ standalone: true }"`.
- No tiene input `disabled` que funcione vía binding simple → deshabilitar con un wrapper
  `pointer-events-none` (no usar `opacity-50` si querés conservar el color del texto).

## Toasts (`SonnerToasterService`)

- `wait()` usa `toast.loading()` con **`duration: Infinity`** (si no, sonner lo auto-cierra a
  ~4s aunque la acción siga). `success/error/warning/info` llaman `dismissWait()` primero.
  Patrón: `wait('…')` → en éxito `success('…')`, en error `error(...)` (ambos cierran el wait).

## Uploader compartido (`libs/ui` → `UploaderService`)

- Lo usan **todos** los flujos de subida del admin: fotos/variantes de producto, logo en
  Configuración, evidencia de pago en Órdenes e import/export. Un cambio ahí afecta a todos.
- El pipeline re-encodea imágenes vía `<img>` + canvas → solo soporta lo que el navegador
  decodifique. **HEIC/HEIF (iPhone, Samsung "alta eficiencia") no decodifica en Chrome**:
  se detecta por MIME/extensión/magic bytes (`ftyp` + brand) y se convierte con `heic2any`
  (import dinámico → chunk lazy, solo se baja si aparece un HEIC). Ojo: WhatsApp/descargas
  a veces renombran HEIC a `.jpg`, por eso el sniff de magic bytes.
- Pickers de Android a veces entregan `file.type` **vacío** → los videos se detectan también
  por extensión (mp4/webm/ogg), si no caerían al pipeline de imagen y morirían.
- Los errores del uploader llegan **crudos al toast** (sin transloco): los mensajes se
  escriben en español directamente en el servicio (incidente almoli-essence 2026-09-24:
  "Failed to load image" en inglés por una foto HEIC).
- El **chat CRM NO usa este uploader**: adjunta vía `ChatService.uploadMedia` (subida cruda
  a `chat-media/`). La conversión HEIC ahí se hace con el util compartido
  `isHeicFile`/`convertHeicToJpeg` (`libs/ui/.../uploader/infrastructure/heic.ts`) — si se
  toca la detección/conversión HEIC, es en ese util, no en cada servicio.

## PrimeNG dialog vs overlay custom

- Para que se vea "nativo" como el resto, usar `ui-dialog` (envuelve `p-dialog`), no un
  overlay `fixed inset-0` propio. Se abre con `show()` (viewChild) en `ngAfterViewInit`
  cuando el padre lo monta con `@if`. `closable`/`dismissableMask`/`closeOnEscape` =
  `!processing()` para no cerrar mientras procesa.

## Moneda del catálogo público

- Hay **dos** símbolos de moneda en la respuesta de `get_public_catalog`:
  `config.currency_symbol` (de `tenant_ecommerce_config`, **suele estar stale en `'$'`**)
  y `currency_config.currency_symbol` (de `tenant_currency_config`, el que el tenant
  realmente elige en "Tasas del día" → **autoritativo**: Q, S/, R$, €, RD$…).
- `CatalogInfo.currencySymbol` (en `ecommerce.service.ts`) tiene **dos ramas**:
  - **Venezuela (`country_code === 'VE'`)** → caso especial: el precio base mostrado es la
    moneda de **referencia** (`$`/`€`), NO la local (Bs.). El Bs. se muestra aparte con el
    toggle `showLocalCurrencyPrice`. En VE `currency_config.currency_symbol` suele ser `'Bs.'`,
    así que **NO** se usa; se mantiene la lógica histórica `config.currency_symbol` → país →
    `'$'`. (Bug real: usar `cc` en VE hizo que un catálogo con config `'$'` y cc `'Bs.'`
    —`dicenorepostero`— mostrara `'Bs.'` siempre aunque el Bs. estuviera apagado.)
  - **Resto de países** → `currency_config.currency_symbol` es la fuente autoritativa
    (`Q`/`R$`/`RD$`/`S/`/`€`…) → país → `config.currency_symbol` → `'$'`. Usar `config` primero
    hacía que GT/BR/DO… mostraran `'$'` aunque la moneda fuera GTQ/BRL/DOP.
- **Separadores de miles/decimales**: los precios del storefront se formatean con el pipe
  `tenantPrice` (`e-commerce/.../presenter/pipes/tenant-price.pipe.ts`), que lee
  `EcommerceStore.numberFormat()` (de `currency_config.decimal_separator` /
  `thousand_separator`). Así un precio sale `1.234,50` (VE/AR) o `1,234.50` (GT/MX/US). Agrupa
  miles siempre; muestra 2 decimales solo si hay fracción (no llena de `,00`). **NO** antepone
  el símbolo (ese va aparte con `currencySymbol`). Las líneas de **Bs.** (VE) siguen con
  `| number:'1.2-2'` (es-locale ya coincide con la convención venezolana).

## Supabase Realtime (websocket del chat)

- **El heartbeat del realtime debe ir en Web Worker** (`realtime: { worker: true }` en
  `createClient`, ver `supabase.ts` de core): los navegadores estrangulan los timers del
  hilo principal en ventanas sin foco/tapadas → el heartbeat no salía → el servidor
  cerraba el socket a los segundos de desatender la pestaña (bug 2026-07-22: banner
  "reconectando" en loop en el chat).
- **`removeChannel()` dispara `CLOSED` en el callback de `subscribe()` del canal
  removido**: si ese callback trata `CLOSED` como caída real (banner + reconnect), reabrir
  el canal entra en bucle infinito de flashes. `ChatRealtimeService` lo evita con una
  generación de canal (`channelGen`) que ignora estados de canales reemplazados.
- El banner de "se perdió la conexión" del chat tiene debounce de 4s (`markDown()`):
  las reconexiones rápidas no deben parpadear la alerta.

## Supabase / datos

- `users.id` (bigint) = owner; `users.auth_user_id` (uuid) = `auth.uid()`.
- **No existe** tabla `stripe_events`; la idempotencia de packs de crédito es por
  `ai_credit_purchases.stripe_session_id`.
- Edge functions: para deployar payloads grandes vía MCP sin errores de escape, generar el
  JSON con `python3 -c "import json; print(json.dumps(open(...).read()))"` y leerlo.
- **WhatsApp cachea los previews de links por dispositivo/chat durante días**: tras cambiar
  los OG tags (middleware.ts), el preview viejo persiste donde ya se compartió el link.
  Para revalidar: compartir con un sufijo (`?v=2`) o en un chat nuevo. Si "funciona en
  iPhone pero no en Android", casi siempre es este caché, no el servidor.
- **PostgREST no da error en UPDATE que matchea 0 filas** → "éxito" silencioso. Mordió el
  2026-07-09: cuentas nuevas sin fila en `tenant_ecommerce_config` "guardaban" la config
  sin persistir nada. Fix: trigger `trg_seed_ecommerce_config` siembra la fila al crear el
  tenant (+ backfill). Patrón a evitar: `.update().eq()` asumiendo que la fila existe.
- **Dirty-checks: comparar lo NORMALIZADO, no el draft crudo**: si un campo se transforma
  al guardar (ej. descripción pasa por `sanitizeRichText`, que colapsa los nbsp de Quill),
  el dirty-check debe comparar `transform(draft) !== guardado` — comparar el draft crudo
  deja el banner "cambios sin guardar" encendido para siempre tras guardar (bug 2026-07-09,
  reproducido y verificado con Playwright E2E contra prod con sesión inyectada).

## Verificar el storefront local contra cualquier tenant de prod

- El storefront público **no necesita sesión** y el dev server usa el Supabase de prod, así
  que se puede verificar un fix con los datos reales de cualquier cliente.
- En dev el slug **no** sale del path de forma confiable (la app redirige a `/` y usa
  `DEV_TENANT_SLUG`): cambiar temporalmente `DEV_TENANT_SLUG` en
  `libs/catalogohoy/core/src/constants/tenant.constant.ts` al slug del tenant (el propio
  archivo lo documenta) y **revertirlo antes de commitear**.
- El catálogo **carga productos de forma perezosa**: con Playwright hay que scrollear
  (`page.mouse.wheel`) hasta que la card objetivo entre al DOM antes de asertar sobre ella.

## Los estilos :host de un componente le ganan a las utilities del layout

- Si un componente define `:host { display: ... }` en su CSS (ej. `customer-panel.css`),
  las utilities Tailwind que el padre ponga en el tag (`hidden`, `lg:flex`) **no lo
  ocultan**: los estilos del componente se inyectan después y pisan a las utilities con
  la misma especificidad. Mordió el 2026-07-23: la ficha del CRM salía "aplastada" junto
  al chat en móvil pese al `hidden lg:flex` del chat-layout.
- Regla: si el componente controla su `display` en `:host`, la responsividad va en el
  **CSS del propio componente** (media queries + clases modificadoras tipo
  `:host(.ficha--mobile-open)`), no en utilities del padre. Igual para el slide-over del
  conversation-panel (`chat-layout.css` usa el selector del tag, no utilities).

## Emails a direcciones que no se pueden entregar (Apple relay, typos)

- `@privaterelay.appleid.com` ("Ocultar mi correo" de Apple, usuarios que entran con
  Sign in with Apple) rebota el 100% con `550 unauthorized sender`: Apple solo reenvía
  desde remitentes registrados en el Apple Developer. También rebotan typos tipo
  `gmail.comm`, `gamil.com`, `hitmail.com` y dominios de prueba (`.test`, `example.com`).
- Cada función que manda email por SES tiene una copia de `isUndeliverableEmail()` y
  `sendViaSes` se salta esos destinatarios sin llamar a SES (cuidar la reputación).
  Si agregás un dominio, cambialo en todas las copias. Rebotes reales: tabla
  `ses_email_events` (columna `bounced_at`, `diagnostic`).
- Los avisos de "buzón lleno" llegan ~14 h después del envío (SES reintenta 840
  min antes de rendirse) y todos juntos. No son un fallo nuestro ni cuentan para
  la tasa de rebote de SES, que solo mira los permanentes.

## Posiciones de producto repetidas (2026-10-28)
`products.position` no es único. Reordenar con búsqueda o filtro de categoría activo renumeraba solo ese subconjunto desde 0 y chocaba con el resto; el catálogo paginado por rangos repetía/saltaba productos (Tu Cotillón "veía 95" teniendo 100). Ahora el arrastre se desactiva con filtro/búsqueda y las consultas desempatan por `id`. ~100 tiendas aún tienen posiciones repetidas en datos (solo se renumeró tenant 3090).

## Vercel certs for Venezuela (geo-DNS)

Route 53 geo-DNS sends Venezuela to Vercel (76.76.21.21) and everyone else to CloudFront (ACM cert).
Because the DNS is not Vercel's, Vercel can only renew its Let's Encrypt certs (apex + `*.catalogohoy.com`)
if `_acme-challenge.catalogohoy.com` is delegated to Vercel with an NS record in Route 53
(`ns1.vercel-dns.com`, `ns2.vercel-dns.com`). Without it the certs expire silently (happened 2026-11-19).
Manual fallback: `vercel certs issue "*.catalogohoy.com" catalogohoy.com --challenge-only`, add the TXT
records in Route 53, re-run, delete them. Uploading our own cert needs Vercel Enterprise.
`.github/workflows/vercel-cert-check.yml` checks expiry daily against 76.76.21.21 and alerts Slack (via the `notify-error` edge function) + fails
if any host has < 20 days left.

## `activity_log` no es un historial completo (2026-12-04)
Equipo → Historial (`activity_log`) lo escribe el cliente con el RPC `log_activity`, que **no anota nada
del dueño** y solo lo que cada pantalla decide anotar (no el catálogo público, bot, MCP, cron ni SQL).
Para debuguear "lo borré y volvió" / "el stock no cuadra" usar `tenant_audit_log` (ver `database.md`).
Ojo también: `products.delete()` con RLS puede borrar 0 filas sin error; ahora el servicio usa
`.select('id')` y avisa si no se borró nada.

## Traductor de Chrome congela los montos (2026-12-04)

- Google Translate reemplaza cada nodo de texto por `<font><font>…</font></font>`. Angular sigue
  actualizando el nodo original (ya fuera del DOM), así que **subtotales y totales se quedan en
  "$ 0.00"** aunque el modelo esté bien (caso Arriaga Cars: "Producto adicional" no sumaba en
  Crear orden). Arreglo: `<html translate="no">` + `<meta name="google" content="notranslate">`
  en `apps/catalogohoy/src/index.html`. No quitarlo; la app ya tiene su selector ES/EN.
- Prueba: `scripts/cuba/order-custom-product-total.e2e.js` simula el traductor (`MODE=antes` quita
  `translate="no"` para ver el bug).
- `ui-input-number` tiene `[selectOnFocus]="true"` para que escribir "25" sobre "0,00" no termine
  en "2,50" (los dígitos caían en los decimales).

## Ganancia y descuentos de la orden (CAT-228)
`orders.products[].total` guarda el precio ANTES del descuento global del POS y del ajuste
del método de pago / cupón (`payment_adjustment`); ese descuento solo vive en `total_usd`.
Toda ganancia debe usar `orderPriceAdjustment()` (`libs/catalogohoy/order/src/domain/order-profit.ts`):
`ajuste = (total_usd + comisión − envío) − Σ líneas`. El descuento sale de la ganancia; el
costo de producción no cambia. El reporte (`build_report_snapshot`) hace lo mismo en SQL.

## WhatsApp: ediciones / mensajes eliminados llegaban como "wamid.HBg…" (2026-12-11)
Cuando alguien edita o elimina un mensaje, Meta manda un evento cuyo único dato es el id del
mensaje original; `describeMessage`/`firstText` de wa-webhook lo guardaba como texto. Parche en BD
(no en wa-webhook): triggers `chat_messages_hide_raw_wamid` (BEFORE INSERT, lo vuelve nota interna
legible) y `chats_hide_raw_wamid_preview` (vista previa del chat). Arreglo de fondo pendiente:
manejar los tipos `edit`/`revoke` en wa-webhook y actualizar el mensaje original.

## Estilo de Otto (soporte y Customer Success)
Lo manda `inbox_agents.personality` / `use_emojis` del tenant 6 (Otto lo lee con caché de 60 s y
tiene prioridad sobre su prompt base). Desde 2026-12-11, por pedido de Nicolas: sin ¡ ni ¿ de
apertura (solo el signo de cierre), sin emojis, tono un poco más informal.

## `orders.discount_amount` es NOT NULL (incidente 2026-12-14)
`orders.discount_amount` es `NOT NULL DEFAULT 0`. Un trigger BEFORE INSERT que lo ponga en
`null` (la primera versión de `orders_check_coupon` lo hacía para los pedidos públicos sin
cupón) rompe TODOS los checkouts públicos de todas las tiendas: entre 18:24 y 18:53 UTC fallaron
54 pedidos. Se arregló en prod con la migración `orders_check_coupon_discount_zero` (`:= 0` y
`v_max` con `coalesce`). Las validaciones con ROLLBACK no lo detectaron porque probaban pedidos
CON cupón: al tocar un trigger de `orders`, prueba también un INSERT público sin cupón.

## Otto (`wa-support-agent`): preguntas que llegan mientras piensa (2026-12-28)

- El cliente manda "Que precio" y 9 s después "Cómo es el pago". La primera respuesta ya se
  estaba generando, salía igual, y la invocación del segundo mensaje veía un mensaje nuestro
  al final del chat ("ya respondido") y no contestaba. Ahora, antes de enviar, se compara el
  último mensaje del cliente: si cambió, se descarta la respuesta y se piensa de nuevo con todo
  (`MAX_RETHINKS`), salvo que ya haya corrido una herramienta con efecto real (`EFFECT_TOOLS`).
- Los ajustes del equipo (`inbox_agents.personality`) tienen prioridad en el prompt y dicen "una
  sola cosa por mensaje". Lo que no pueda romper ese estilo va en un bloque DESPUÉS de
  `configSection` (`THREAD_RULES`, `ANSWER_ALL_RULES`).
- Prueba sin WhatsApp: `scripts/otto-staging/` (función `wa-support-agent-staging`).
