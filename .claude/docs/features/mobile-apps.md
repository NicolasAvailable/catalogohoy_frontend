# Apps móviles (iOS / Android) — Ionic + Capacitor

App nativa del **comerciante** (admin), reusando la app Angular `catalogohoy` dentro
de un shell Capacitor. El storefront público **no** va a la app: vive en la web
(link por tenant). Prioridad de producto: **push de órdenes/CRM**.

> Decisión: **Ionic + Angular + Capacitor** (no React Native ni nativo por plataforma).
> Motivo: el admin ya está en Angular y maduro → RN daría cero reuso y dos frontends
> que mantener; nativo sería 2-3x el trabajo sin ganancia para un CRUD + chat + fotos.
> Push por **FCM directo** (tokens en Supabase, envío en edge functions, mismo patrón
> que WhatsApp/email — sin terceros nuevos).

## Estado

- **Fase 0 (shell nativo) — ✅ COMPLETA (2026-09-04).**
- **Fase 1a (entry-point nativo: login in-app → slug → /admin) — ✅ CÓDIGO LISTO (2026-09-04),
  compila web+nativo; falta verificar on-device.**
- **Fase 1b (push FCM) — 🟡 CÓDIGO LISTO (front + migración + edge fn), BLOQUEADO en el
  setup de Firebase del dueño + prueba on-device. Migración/edge fn NO aplicadas a prod aún.**
- **Fase 2 (pulido + stores) — pendiente.**

## Fase 1a — Entry-point nativo (implementado)

Problema: en nativo `hostname = localhost` → `getTenantSlugFromUrl()` caía a `DEV_TENANT_SLUG`
y el login redirigía a `auth.catalogohoy.com` (fuera del shell). El build de producción NO
saltea auth (el `authenticationGuard` usa `isDevMode()` de `@angular/core`, false en prod).

Cambios (todos **aditivos + gateados a nativo**, web intacto — build de `authentication` ✅):
- `@catalogohoy/core` (`tenant.constant.ts`): `isNativeApp()` (= `Capacitor.isNativePlatform()`),
  cache de slug nativo `setNativeSlug`/`getNativeSlug`/`clearNativeSlug` (persistido en `localStorage.slug`).
- `getTenantSlugFromUrl()` (tenant): rama nativa → devuelve `getNativeSlug()`.
- `authenticationGuard` (auth): nativo + sin sesión → `router.parseUrl('/login')` in-app
  (nada de redirect externo). `inject(Router)` antes del primer `await`.
- `authentication.service.ts` + facade: nuevo `getMyTenantSlug()` (RPC `get_my_tenant` → slug).
- Componente `Login` (`@catalogohoy/auth`): en nativo `send()` → `getMyTenantSlug()` → `setNativeSlug`
  → `router.navigateByUrl('/admin')` (no `window.location.href`). Oculta Google/forgot/signup en nativo.
- App `catalogohoy`: ruta `/login` (lazy `Login`) + `nativeEntryGuard` en `''` (nativo con sesión →
  resuelve slug via `get_my_tenant` → `/admin`; sin sesión → `/inicio`; web = no-op).
- **Bienvenida `/inicio`** (`apps/catalogohoy/src/app/mobile/native-landing/`, solo nativo por `canMatch`): lo
  primero que ve quien descarga la app. Carrusel de 7 pantallas, blanco con azul y sin fotos de fondo
  (pedido de Nicolás): primero tres catálogos reales, luego un chat con el Asistente de WhatsApp (`wa-store-bot`, con Todd de foto como el contacto real) creando un producto, y después Órdenes, Crear producto (venta al mayor), Punto de venta, Métricas y Clientes
  dibujadas en HTML como se ven en la app (datos de ejemplo, se traducen solas; si cambia la pantalla real,
  actualizar el dibujo; tienda ficticia "Gorras del Sur" con el emblema de `comercializadora-ds`, si esa tienda se va
  hay que cambiarlo). Dos botones fijos. Avanza solo hasta que lo tocan. Las tiendas son las que ya publica la rama `landing` (al abrir confirma en `tenants` que
  sigan vigentes). Sin precios ni enlaces de compra (regla 3.1.1 de Apple). `/login?crear=1` abre el registro.
  Cerrar sesión lleva a `/login`, que tiene flecha para volver. Prueba: `scripts/cuba/native-landing.e2e.js`.
- **Barra del teléfono** (`mobile/status-bar.ts`): cada pantalla puede pedir su color con `setStatusBar(fondo, textoClaro)`.
  En Android 14 o menos la barra es negra por defecto y con texto oscuro no se lee la hora; desde Android 15 el sistema ignora el color.
- **Aviso de actualización** (`mobile/app-update-gate/`): ventana al centro con Todd y su teléfono. Mientras está
  en pantalla la oferta de plan espera (`AppUpdateService.prompting`). Como va dentro de la app, un cambio de
  diseño se ve recién en la actualización SIGUIENTE. Prueba: `scripts/cuba/app-update.e2e.js`.
- **Oferta de plan al volver a la app** (`mobile/plan-offer/`, montada en `app-base`, solo nativo y solo dueño):
  pantalla completa que se puede cerrar, solo sobre Inicio y máximo cada 3 días (`plan_offer_shown_{tenant}` en
  localStorage; `/bienvenida` también la marca). Nunca probó → activa los 7 días de Avanzado sin tarjeta
  (`get_my_trial_offer` / `start_self_service_trial`); en prueba, ya la usó o plan vencido → Planes. No sale con
  plan pago ni con suscripción web viva. La tabla debe coincidir con `PLAN_FEATURES_DETAILED`.
  PostHog: `plan_offer_shown` / `plan_offer_accepted`. Prueba: `scripts/cuba/plan-offer.e2e.js`.
- ⚠️ Google OAuth nativo NO implementado (necesita deep-links) → login nativo = email/contraseña.

### Logout nativo (fix 2026-10-02)

Caso simétrico del entry-point: los handlers de "Cerrar sesión" hacían
`window.location.href = 'https://auth.catalogohoy.com'` incondicionalmente, lo que en
nativo **saca al usuario del shell** (navega el WebView al sitio web externo, otro origen)
y parece "no cerró la sesión" (el shell nativo nunca re-evalúa su sesión ya limpia).
`auth.logout()` / `signOut()` **sí** limpia la sesión del localStorage del origen nativo;
el problema era solo el redirect. Fix: gatear por `isNativeApp()` → `clearNativeSlug()` +
`window.location.href = '/login'` (hard-reload in-app, re-scopea stores; mismo patrón que
`switchCatalog`). En web, intacto. Archivos: `sidebar.ts`, `profile-menu.ts`,
`mobile-more-drawer.ts` (los 3 handlers de logout) + `profile.service.ts` `deleteAccount()`.
Requiere nuevo build nativo (`npm run mobile:build`) + resubir a las stores para que llegue.

### Otras vistas con el mismo patrón (fix 2026-10-02)

Barrido de TODOS los `window.location.href = 'https://…catalogohoy.com'` que sacan del shell
en nativo. Gateados por `isNativeApp()` → `setNativeSlug(nuevoSlug)` + nav in-app:
- `ecommerce-config/create-catalog.ts` — crear catálogo (alcanzable desde el drawer "Más") →
  `setNativeSlug` + `/admin` en vez de `https://slug.catalogohoy.com/admin`.
- `ecommerce-config/ecommerce-config.ts` `redirectToNewSlug()` — cambiar slug → `setNativeSlug` +
  `/admin/catalog/edit` (en web usa hand-off de token por query al subdominio nuevo).
- `tenant/catalog-unavailable-view.ts` `goHome()` — nativo → `/login` (no hay landing en el shell).
- `teams/no-access-view.ts` `goToOwnStore()`/`createStore()` — nativo → `setNativeSlug` + `/admin` / `/login`.

Ya nativo-safe de antes (NO tocar): `authentication.guard.ts` (sin sesión → `/login` in-app) y
`authentication.service.ts` `forgottenPassword()` (base URL gateada). Share/referral/help/WhatsApp-bridge
usan URLs externas **a propósito** (no son navegación del shell).

### Deeplinks (estado 2026-10-02): NO existen

No hay Universal Links (iOS Associated Domains / AASA), ni App Links (Android assetlinks + intent-filter),
ni listener `App.addListener('appUrlOpen')`. El único `CFBundleURLScheme` es el reversed-client-id de
Google (callback del Sign-In nativo). El signup nativo es **in-app** (email/contraseña Y social via
`needsStoreSetup`), así que NO hay round-trip a la web para registrarse → los deeplinks web→app no son
necesarios hoy. Se justificarían a futuro solo para "abrir en la app" desde links de marketing/emails,
lo cual además requiere transferir la sesión cross-origin (patrón del `?sb-…-auth-token=` del login web).

## Fase 1b — Push FCM (implementado, pendiente Firebase)

Plugin: **`@capacitor-firebase/messaging`** (NO `@capacitor/push-notifications`, que en iOS da
token APNs, no FCM). Import **dinámico** en `PushService` → Firebase queda en un chunk nativo,
fuera del bundle web. Se quitó `@capacitor/push-notifications` para no duplicar el delegate APNs.

- `apps/catalogohoy/src/app/mobile/push.service.ts`: pide permiso, `getToken()` (FCM), guarda en
  `device_push_tokens` (upsert onConflict `token`), re-guarda en `tokenReceived`, deep-link en
  `notificationActionPerformed` (`data.route`). Se llama desde `layouts/layout.ts` (ngOnInit, admin).
- DB: `supabase/migrations/20260904_device_push_tokens.sql` (tabla + RLS por `auth_user_id`).
- Edge fn: `supabase/functions/send-push-notification/index.ts` — FCM HTTP v1 (JWT service account
  → OAuth token → send por token), auth `x-webhook-secret`, resuelve destinatarios por `authUserIds`
  o `tenantId` (users_tenants→users→auth_user_id), limpia tokens muertos (UNREGISTERED).
  Secrets: `PUSH_WEBHOOK_SECRET`, `FCM_SERVICE_ACCOUNT` (JSON), + SUPABASE_URL/SERVICE_ROLE_KEY.
- **Falta (dueño)**: crear proyecto Firebase, `GoogleService-Info.plist` (iOS) en `ios/App/App/`,
  subir APNs `.p8` a Firebase, setear secrets, aplicar migración + deploy edge fn, y **enganchar** el
  envío en `send-order-notification` (prod, no está en repo — ver [[edge-functions-not-in-repo]]) y
  en los webhooks de CRM. Capability "Push Notifications" + Background Modes en Xcode.

## Qué se montó en Fase 0

- Deps: `@capacitor/core|cli|ios|android`, `@ionic/angular` (v9.0.2, soporta Angular 20),
  plugins `@capacitor/app|status-bar|splash-screen|keyboard|push-notifications` (todos v8).
- `capacitor.config.ts` (raíz): `appId: com.catalogohoy.app`, `appName: CatalogoHoy`,
  `webDir: dist/apps/catalogohoy/browser` (output del builder `@angular/build:application`).
  Live-reload por env `CAP_SERVER_URL` (IP LAN de la Mac).
- `NativePlatformService` (`apps/catalogohoy/src/app/mobile/`): status bar, esconde el
  splash cuando Angular montó, botón atrás de Android → back/minimize. **No-op en web.**
  Se invoca desde `App` (app.ts). **No hace routing** (ver gotcha del slug).
- `provideIonicAngular({ mode: 'ios' })` en `app.config.ts`. **Ionic 9**: `provideIonicAngular`
  se importa de `@ionic/angular/provide` (NO existe `@ionic/angular/standalone`); los
  componentes de `@ionic/angular/ion-*`. No se importó CSS global de Ionic (evita pisar
  PrimeNG/Tailwind); se adopta por componente cuando se construya la primera pantalla nativa.
- `index.html`: `viewport-fit=cover`. `styles.css`: variables `--safe-area-*` + utilidades
  `.pt-safe`/`.pb-safe`.
- Scripts npm: `mobile:build` (nx build + cap sync), `mobile:sync`, `mobile:copy`,
  `mobile:ios`, `mobile:android`.
- Plataforma **iOS agregada** (`ios/`, Capacitor 8 usa Swift Package Manager, sin Podfile).

## Toolchain de la Mac (verificado 2026-09-04)

- Xcode 26.6 ✅ · CocoaPods 1.16.2 ✅ · Capacitor CLI 8.5.1 ✅
- **Android: falta** Java (JDK) + Android SDK/`ANDROID_HOME`. Instalar Android Studio +
  JDK 17 y recién ahí `npx cap add android`.

## Cómo correr (dev)

```bash
# 1) Build web + sync a nativo
npm run mobile:build
# 2) Abrir en Xcode y correr en simulador/dispositivo
npm run mobile:ios

# Live-reload sobre el dispositivo (sin rebuild):
export CAP_SERVER_URL=http://<IP-LAN-de-tu-Mac>:4200
npm run serve:catalogohoy   # en otra terminal
npm run mobile:sync && npm run mobile:ios
```

## GOTCHA crítico — entry-point nativo (bloquea Fase 1)

El admin (`/admin`) está gateado por **`isValidSlugGuard`**: necesita un slug de tenant
en `localStorage` (en web viene del query param / subdominio). **En nativo no hay slug**,
así que un redirect ciego a `/admin` rompe (cae en `catalog-unavailable`).

→ Primera tarea de Fase 1: tras el login, **resolver el slug del tenant desde el perfil**
del usuario, guardarlo en `localStorage` y recién ahí navegar a `/admin`. Detectar nativo
con `Capacitor.isNativePlatform()` (expuesto por `NativePlatformService.isNative`).

## Fase 1 — Push de órdenes/CRM (plan)

1. **Front** `PushService`: `PushNotifications.requestPermissions()` + `register()`;
   en `'registration'` guardar el token; en `'pushNotificationActionPerformed'` deep-link
   a la orden/chat. Solo en nativo.
2. **DB** tabla `device_push_tokens (user_id, token, platform, app_version, updated_at,
   unique(token))` con RLS (cada user ve/gestiona solo los suyos).
3. **Edge fn** `send-push-notification` (FCM HTTP v1, JWT de service account),
   clonando el patrón de `send-whatsapp-notification`. Secret `FCM_SERVICE_ACCOUNT`.
4. **Hooks**: `send-order-notification` (⚠️ vive en prod, **no está en el repo** — hay que
   versionarla) → push al owner ante orden nueva; webhooks de CRM (WA/IG/Messenger) → push
   ante mensaje entrante.

## Prerequisitos del dueño (manuales, fuera de código)

- **Apple Developer Program** ($99/año): signing + APNs key `.p8` + TestFlight.
- **Google Play Console** ($25 única vez).
- **Proyecto Firebase** (gratis): FCM; subir la APNs `.p8` para iOS.
- Para Android: Android Studio + JDK 17.

## Compliance Apple 3.1.1 (In-App Purchase) — barrido 2026-10-06

Apple rechazó la 1.0 (5) (submission 6d1ea7db, revisado en iPad Air M3) por Guideline
3.1.1: la app mostraba/enlazaba la compra de planes (Stripe) sin ofrecer IAP. Decisión:
**en el build nativo no existe NINGUNA superficie de compra/upsell** (modelo Shopify);
la suscripción se gestiona solo en la web y la app ni la menciona (dirigir a comprar
fuera de la app también viola 3.1.1 fuera del storefront de EE.UU.).

Patrón: `isNativeApp()` de `@catalogohoy/core` (`tenant.constant.ts`). Superficies
gateadas (además de las previas: navbar nativo sin chip plan/créditos, checkout
bloqueado, expiration-banner y plan-expired-dialog sin CTAs):

- `plan.routes.ts` → `webOnlyGuard`: `/admin/plans`, `checkout/:planId` y `success`
  redirigen a `/admin` en nativo (los precios de `plans.html` quedan inalcanzables);
  `terms` sigue accesible (lo usa el registro).
- Home: banner "Planes anuales con 50% de descuento" (`lib-annual-promo-banner`, volvió 2026-12-28).
  Desde que hay IAP **sí se muestra en nativo** y abre `/admin/plans?period=annual` (paywall en Anual;
  en web, Planes en Anual). Solo dueño, y solo con algo que comprar: no sale en Avanzado/Enterprise,
  ni con más de 100 días pagos por delante, ni en la app con suscripción Stripe activa.
- **Precio anual, web ≠ app (a propósito, 2026-12-28)**: la web muestra grande el precio por mes y en
  gris el total del año. `iap-paywall` muestra solo el total del año (decisión de Nicolás; no agregar el
  equivalente al mes). Tampoco ponerlo primero: Apple (developer.apple.com/app-store/subscriptions) exige que el monto cobrado sea el más destacado
  y Google Play lista lo contrario como infracción (support.google.com, answer/9900533).
- Checklist getting-started: pasos `locked` (upsell "Ver planes") filtrados en nativo.
- `plan-limit-dialog`: sin párrafo "Mejora tu plan" ni botón "Ver planes".
- Gate POS (`pos-intro.html`) y gate Chats (`connect-channels.html`): texto neutro
  "Esta función no está disponible en tu plan actual." sin CTA.
- `ui-premium-upgrade-prompt`: nuevo input `showCta` (los consumidores Equipo y
  Analíticas pasan `!isNative` + descripción neutra).
- Equipo header: botón "Mejorar plan" (team lleno) → "Invitar miembro" deshabilitado.
- Crear catálogo: sin compra de slots (card neutra de límite) ni CTA "Ver planes".
- `plan-expired-dialog`: en nativo ya no menciona "versión web" (texto neutro).

i18n: 4 claves nuevas en es/en/fr/pt. Si se agrega CUALQUIER upsell/precio nuevo,
gatearlo con `isNativeApp()` o Apple lo rechaza en la próxima review.

### ⭐ Hallazgo clave del rechazo (captura del revisor)
La captura adjunta al rechazo (`Screenshot-1006-14809PM.png`) era **Perfil → pestaña
Suscripción → "Tu plan incluye"** (profile.html) — NO la página de Planes. Fix: la
pestaña "Suscripción" del Perfil se filtra completa en nativo (`profile.ts` tabs +
guard del query param `?tab=subscription`). Esa pestaña contenía además "Cambiar
tarjeta" (portal Stripe = mecanismo de pago externo), "Cancelar suscripción",
historial de pagos y el upsell "Explorá los planes disponibles". Lección: al auditar
3.1.1 revisar también vistas de CUENTA (perfil/billing), no solo las de compra.

## Punto de venta e Instagram y Facebook en la app (28-dic-2026)

- **Menú "Más"** (`mobile-more-drawer`): se quitaron "Gastos y facturas" y "Referidos" (siguen en la
  web). En "Canales de venta" se sumaron **Punto de venta** (permiso `pos:use`; con el POS en el plan
  va directo a `/pos`, si no a la intro `/admin/pos`) e **Instagram y Facebook** (`/admin/meta`,
  misma regla que el sidebar: `META_CHANNEL_ALLOWED_SLUGS` + `meta:view`).
- **POS en teléfono** (`max-width: 40rem`, vale también para la web móvil): barra superior con volver +
  título de la sección, barra inferior con 4 secciones + "Más", venta en una sola columna con "Cobrar"
  fijo, modales como hoja inferior. Respeta `--safe-area-top/bottom`.
- **Nativo no abre ventanas**: la intro y "volver" navegan con Router. El recibo no se imprime
  (`window.open` + `print` no existe en el WebView): "Ver recibo" usa `OrderPdfService.download`
  (PDF en el navegador de la app). Sin conexión no hay orden guardada, así que ese botón no sale.
  La impresora USB (WebUSB) se oculta en la app.
- **Conectar Meta en nativo** (`meta-channel.ts` → `connectInApp`): `meta-oauth` exige `returnUrl`
  https y la app no la tiene, así que se abre con `@capacitor/browser` y se consulta la conexión cada
  3 s; al quedar conectada la app cierra el navegador sola.
- **Escáner del POS: QUITADO de las apps** (Nicolás, 2026-12-28: no servía en iPhone ni Android). Los botones solo salen
  en la web (`!isNative` en `venta.html`); el código queda por si se retoma. Cómo era: en iPhone usa el lector nativo `@capacitor/barcode-scanner` 3.2.0
  (`pos/components/scanner/native-scanner.ts`): pide el permiso, no necesita https (sirve en la
  versión en vivo) ni descargar el detector WASM. Se registra a mano para no traer su versión web al
  bundle. En **Android no se incluye** (`android.includePlugins` en `capacitor.config.ts`) porque
  exige minSdk 26 y dejaría fuera a Android 7: ahí sigue `getUserMedia`, que no abre por
  `http://<ip>:4200`. Los permisos ya están declarados (`NSCameraUsageDescription`, `CAMERA`). Una
  app instalada sin el lector cae a la cámara de la página.
- **POS, producto agregado**: desde el buscador se muestra qué se agregó, cuántos lleva
  y "Seguir agregando" o "Ir a cobrar"; el lector USB conserva el aviso corto.
- Prueba: `OUT=<carpeta> node scripts/cuba/mobile-pos-meta.e2e.js` (Supabase y puente nativo
  simulados, con el servidor local en :4200).
- **Buscador del POS (29-dic-2026):** los productos en el carrito quedan con borde azul (`.ps-card.selected`)
  y un contador − n + sobre la foto; "−" quita de la última línea agregada de ese producto.
- **"Venta cobrada" → Enviar por WhatsApp (29-dic-2026, web y app):** manda la factura en PDF con la
  plantilla `order_invoice`, igual que "Enviar factura" en Órdenes (`OrderPdfService.sendByWhatsApp`,
  compartido). Ya no abre `wa.me`. Si la venta no tiene teléfono con código de país (`+…`), lo pide con
  `ui-input-phone` y lo guarda en la orden (`OrderService.setOrderContact`), porque la edge
  `send-order-action` le escribe a `orders.phone`. Sin nombre, la orden pasa de "Venta en tienda" a
  "Cliente" (si no, el mensaje diría "Hola Venta"). Ese teléfono NO crea la ficha en Clientes
  (`sync_customer_from_order` corre solo al insertar). Una venta sin conexión no muestra el botón:
  se envía desde Órdenes cuando sincroniza. La pantalla se cierra con la X o con
  "Cerrar" (antes "Nueva venta", que confundía); las dos dejan el carrito vacío para otra venta.
  El mismo botón (`pos/components/send-invoice`) está en el detalle de cada venta de **Ventas**; las
  devoluciones no lo muestran.
