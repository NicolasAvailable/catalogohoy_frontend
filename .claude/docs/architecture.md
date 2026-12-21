# Arquitectura

> Ver `BRAIN.md` para el índice. Acá: cómo está armado el monorepo y los patrones.

## Monorepo Nx

```
apps/        catalogohoy (admin+storefront) · authentication · landing · help · internal
libs/
  catalogohoy/<feature>/   ← cada feature en 3 capas
  shared/{domain,application,infrastructure,presenter}
  ui/                      ← @ui: componentes compartidos (PrimeNG v20 + Tailwind)
```

Aliases (siempre usarlos, nunca rutas relativas cruzando libs):
`@catalogohoy/*` · `@shared/*` · `@ui` · `@catalogohoy/env`.

## Patrón de 3 capas (cada feature lib)

```
feature/
├── domain/          Interfaces, models (clases inmutables tipo Entity), contratos abstractos Base*Service
├── infrastructure/  Servicios Supabase concretos + NgRx Signal Stores + mappers
└── presenter/       Componentes standalone, views, rutas lazy (Route[] exportado)
```

- **Domain** define `abstract class Base*Service`. **Infrastructure** lo implementa.
  Inyectás el concreto; dependés del abstracto para tipos.
- **Stores**: `signalStore({ providedIn: 'root' }, withState, withComputed, withMethods)`.
  Mutar **solo** con `patchState`. Singletons.
- **Servicios** `@Injectable({ providedIn: 'root' })`.

## Manejo de errores (clave)

Los servicios devuelven `Promise<E.Either<Error, T>>` (`@sweet-monads/either`).
Nunca tiran excepción: mapean el `error` de Supabase a `E.left(new Error(error.message))`.
Se consumen con `.mapRight()` / `.mapLeft()`. En componentes, los errores se muestran
con `ToastService` (que envuelve a `Exception`).

## Componentes

Todos **standalone**. `inject()`, `input()`/`output()` basados en signals, `@if`/`@for`,
i18n con el pipe `transloco` / `TranslateService.instant()`. `BaseComponent` (en
`@shared/presenter`) da helpers (`useCaseProgress`, `destroyRef`, etc.).

## Multi-tenancy (transversal)

- Un **owner** (`users.id`, bigint) mapeado desde `auth.users` (`auth_user_id`, uuid).
- Un owner puede tener varios **tenants** (catálogos). Relación en `users_tenants`
  (`user_id`, `tenant_id`, `role` ∈ owner/admin/member, `is_default`).
- El **slug** del tenant se saca de la URL (subdominio `slug.catalogohoy.com` o
  `custom_domain`), NO de localStorage, y se persiste en localStorage para UX.
- **TODAS** las queries filtran por `tenant_id`. `TenantStore` resuelve el tenant con
  prioridad: slug del subdominio actual > `is_default` > primero. Tiene un singleton
  `loadingPromise` para evitar llamadas duplicadas; resetear en logout.

## Routing y guards

- Rutas lazy `loadChildren()` → arrays `Route[]` exportados por cada feature.
- Guards: `authenticationGuard`, `isValidSlugGuard` (valida el slug, reintenta 3x para
  no dar falso "not-found" por error transitorio), `hasAccessGuard` / `teamPermissionGuard`
  (permisos de equipo). Resolver: `profileResolver`.
- `app.routes.ts` (catalogohoy): `''` = storefront público (e-commerce, con
  `isValidSlugGuard`), `admin` = panel (auth + slug + permisos), más `catalog-unavailable`,
  `public/report`, `no-access`, `**→''`. **Ojo:** `path: ''` matchea como prefijo y puede
  tragarse rutas no registradas (ver gotchas).

## Shared (`libs/shared/*`)

- **domain**: `Either`/`EitherBuilder`, `Entity`/`EntityList`, `Specification`, `Exception`,
  `Multimedia`, helpers `is.*` / `has` / `when`.
- **application**: `BaseUseCase`, `UseCaseProgress`/`ProgressBuilder`.
- **infrastructure**: `ToastService` (envuelve `SonnerToasterService`), `LocationService`
  (geo), `HtmlSanitizerService` (DOMPurify), `UploaderService` (subida con chunks/progress).
- **presenter**: `BaseComponent`, validators (`whiteSpacesValidator`, `confirmPasswordValidator`,
  `dateRangeValidator`, `richTextMaxLengthValidator`), pipes (`TranslatePipe`, `StripHtmlPipe`,
  `SafeDescriptionHtmlPipe`, etc.), directivas.

## UI (`@ui`)

~36 componentes base (PrimeNG v20 re-estilizados + Tailwind v4): button, dialog (+confirm),
select (con `[filter]` opcional), multi-select, input(s), table, menu, card, tabs, accordion,
stepper, image, product-media, icon, avatar, badge, chip, toggle, checkbox, datepicker,
color-picker, counter, qr, etc. + dominio `uploader` (drop-uploader).
**Iconos:** `ui-icon name="kebab-case"` (lucide). Registrados en
`libs/catalogohoy/core/.../lucide.provide.ts` (hay que registrar el icono ahí para usarlo).
**Editor de imágenes:** `ui-image-editor` (CAT-208, estilo WhatsApp Business Web): recortar
libre/Original/1:1/4:5/16:9, rotar, voltear, dibujar, texto, deshacer/rehacer; canvas puro, sin
dependencias. Es **no destructivo**: recibe el `file` original + `initialState` y emite
`done({ file, state })`; guardá ambos para reabrirlo sin perder calidad. Si no hubo cambios
devuelve el mismo `File` (sin recomprimir). Exporta PNG si el original era PNG (≤5 MB), si no JPEG.
Hoy se usa en la vista previa de adjuntos del chat; sirve también para la foto de producto.
**Todd (mascota) y vistas vacías:** `ui-todd pose="…"` muestra a Todd (poses: thumbs-up, wave, team, referral, sellers, reports, analytics,
running, celebrate, pointing, excel-pdf, phone, thinking, apps-idea; archivos en
`apps/catalogohoy/public/images/todd/todd-<pose>.webp`). Para el estado vacío de un módulo usa
`ui-module-empty` (todo centrado: Todd + título + frase + descripción + botones; Nicolas no quiere
panel de ejemplo a la derecha ni ícono junto al título). Con `[compact]="true"` sirve para
"búsqueda sin resultados" (pose `thinking`). Toda vista vacía nueva debe usarlo, dentro de una
tarjeta blanca (`bg-white border border-grey-100 rounded-xl shadow-sm`) como en Gastos y facturas.
Ya lo usan: Productos, Categorías, Clientes, Órdenes, Gastos, Vendedores, Equipo (+ Historial),
Referidos, Reportes, Métricas › Visitas y Plantillas de chat. Extras de un módulo (chips de features,
tips) van como contenido proyectado debajo del botón. `ui-premium-upgrade-prompt` (módulos
bloqueados por plan) también muestra a Todd: se le pasa `pose`, ya no `icon`.

## Core (`@catalogohoy/core`)

`SupabaseClientProvider` (singleton; un segundo cliente causa contención de lock de auth) ·
`MetaPixelService` (solo prod) · provee iconos lucide + custom · PrimeNG (tema Lara, paleta
light/dark) · Transloco. `app.config.ts` arma todo en bootstrap; `AppComponent` crea el
cliente Supabase y captura query params a localStorage.
