# Features — Cuenta y Billing (plan, payments, profile, tenant, teams, ecommerce-config)

> Números de planes/límites en `business-rules.md`. Acá: cómo está armado cada lib.

## plan (`@catalogohoy/plan`)

- **Rol**: planes (gratis/basico/avanzado/enterprise), límites, expiración/gracia, checkout Stripe.
- **Card Enterprise OCULTA** (2026-07-08): `ENTERPRISE_CARD_VISIBLE = false` en `plans.ts` (app)
  y `Pricing.tsx` (landing) — el grid volvió a 3 columnas. Un tenant que YA es enterprise sí ve
  su card (`plans-grid--four`). El funnel (dialog, edge function, /ventas, panel interno) sigue
  vivo; para re-mostrarla, flip del flag en ambos lados.
- **`PlanStore`** (computed clave): `canCreateProduct/Catalog`, `remainingProducts/catalogs`,
  `currentPlan`, `maxVariants/maxTeamMembers`, `isPlanExpired`, `inGracePeriod`,
  `daysUntilExpiration`, `showExpirationBanner` (≤6 días **y sin auto-renovación**: si
  `tenants.stripe_subscription_status = 'active'` el banner se oculta — Stripe renueva solo;
  solo los planes manuales (pago móvil VE / WhatsApp) ven el banner con "Renovar plan"),
  `currentPlanPalette` (colores por plan). `loadTenantPlanUsage()` se cachea (singleton).
- **`CheckoutService`** invoca edge functions: `create-checkout-session`, `change-plan`,
  `cancel-subscription`, `create-catalog-checkout`, `update-catalog-slots`,
  `validate-promotion-code`.
- **Upgrades con prorrateo (2026-08)**: `plan-checkout.pay()` con `isUpgrade()` y sin addons de
  catálogo llama a `change-plan` (cobra SOLO la diferencia prorrateada sobre la sub existente,
  tarjeta guardada, sin redirect). Si responde un código de `CHECKOUT_FALLBACK_CODES`
  (`no_active_subscription`, `not_an_upgrade`, `subscription_not_active`, `plan_item_not_found`)
  cae al checkout normal (`startCheckoutSession`). Antes el upgrade creaba una sub nueva a precio
  completo (sobrecobro Aglaia t2092).
- **Upgrade con cambio de período (2026-11-09, bug Carneando t2927)**: `change-plan` usa el
  `billingPeriod` que manda el front (antes se quedaba con el de la sub actual: Básico trimestral →
  Avanzado anual terminaba en Avanzado trimestral). Si cambia el intervalo, Stripe reinicia el ciclo
  hoy: cobra el período nuevo completo menos lo no usado. También es upgrade el MISMO plan a un
  período más largo (mensual → anual). Los addons de catálogo se pasan al precio del período nuevo.
  El checkout llama antes a `change-plan` con `preview: true` (Stripe `invoices.createPreview`, no
  cambia nada) y muestra el monto exacto en la moneda de la sub; `isUpgrade()` = hay preview OK.
  La web ofrece mensual, trimestral (−10%, de vuelta desde 2026-12-11) y anual; `?period=quarterly` se respeta.
- **Créditos de IA en el checkout (2026-11-10)**: stepper debajo de catálogos adicionales (0 o
  100–5000, pasos de 100). Precio = misma tabla que la compra suelta ($0.019 + descuento por volumen),
  convertido a la moneda del checkout con `supabase/functions/_shared/credit-pack.ts` (espejo de
  `CHECKOUT_FX_RATES`). Pago único en la MISMA factura: `create-checkout-session` agrega una línea
  `price_data` y `stripe-webhook` acredita en `checkout.session.completed` (`ai_credit_purchases` +
  `add_purchased_credits`); en upgrade, `change-plan` crea un invoice item antes del update y acredita si
  quedó en `latest_invoice`. Con créditos no se ofrece trial. Cupón/referido no aplican a los créditos.
- **`credits_session` / `credits` en la URL**: están en `QUERY_PARAMS_KEEP_IN_URL` (app.ts); antes el
  App los borraba y el `CreditsWidget` nunca confirmaba la compra suelta al volver de Stripe.
- **Catálogo adicional (`update-catalog-slots`, versionada desde v46)**: el período del addon sale del
  `recurring` del precio del plan (antes lista vieja de price IDs → sub anual recibía addon mensual →
  Stripe 500 → front "non-2xx"). `error_if_incomplete`, solo owner/admin, errores claros en `error`
  que el front muestra (lee `error.context.json()`).
- **Presenter**: `plans` (cards con features; `negative:true` = lo que NO incluye, con X),
  `plan-checkout`, `plan-success`, `expiration-banner`, `plan-expired-dialog`, `plan-limit-dialog`,
  `enterprise-contact-dialog` (funnel multi-step de "Contactar ventas").
- **Enterprise (2026-07-07)**: la fila `enterprise` de la DB se **filtra** del grid de cards y se
  renderiza como banda `.plan-band` debajo (estática). CTA abre `enterprise-contact-dialog`
  (wizard de 5 pasos + resultado, prefill de TenantStore/ProfileStore/TenantCurrencyStore) →
  `EnterpriseLeadService` (infra) → edge function `enterprise-lead`. Scoring/filtro suave y
  Calendly en `domain/enterprise.model.ts` (`scoreEnterpriseLead`, `CALENDLY_ENTERPRISE_URL`).
  `plan-checkout` redirige a `/admin/plans` si el plan no está en `PLAN_BASE_PRICES` (enterprise
  y gratis no tienen checkout). Reglas de negocio y scoring: `business-rules.md → Planes`.
- **Reglas clave**: `max_products = 0` = ilimitado. Catálogos extra son a nivel de **owner**
  (agregados desde cualquier tenant). Expiración = flag **Y** fecha pasada (gracia ~3 días).
  La **mención de créditos** está en `plans.ts` (features de cada plan: 5/150/500).

### Datos de los métodos de pago manuales por país

- Los campos que el comerciante carga en cada método (Editar catálogo → Pagos → "Datos") salen de
  `paymentMethodFields(nombre, countryCode)` en `ecommerce-config.model.ts`. El tipo se infiere del
  nombre (`detectPaymentMethodType`). **Transferencia cambia por país**: `TRANSFER_FIELDS_BY_COUNTRY`
  (VE, EC, CO, MX, US); el resto de países usa `transferencia_intl`. Las claves se reusan entre países
  (`banco`, `numeroCuenta`, `titular`, `documento`, `email`…) para no perder datos si cambia el país.
- `required: true` marca obligatorios: **solo `numeroCuenta` y `titular` de transferencia** (decisión de
  Nicolas, 2026-12-04). Si el comerciante carga algún dato, el panel no deja guardar con esos vacíos
  (`missingRequiredPaymentFields`). Un método sin ningún dato no exige nada.
- **Campos propios:** el comerciante puede agregar campos (nombre + dato) a cualquier método. Se guardan en
  `details.__custom` (JSON) — helpers `customPaymentFields` / `withCustomPaymentFields`; el checkout los
  muestra después de los del país (`paymentInfoRows`). Las claves `__*` nunca se renderizan como campo.
- **Renombrar:** el form "Datos" tiene "Nombre del método"; `savePaymentMethodDetails(id, details, name)`
  actualiza el nombre sin borrar el método. Los campos sugeridos se recalculan con el nombre nuevo.
- El checkout muestra los mismos campos (solo los que tienen valor) según `EcommerceStore.countryCode()`, vía `paymentInfoRows`.
- Pendiente (idea): que el **comprador** reporte su pago (n° de referencia/comprobante) en el checkout.

## payments (`@catalogohoy/payments`)

- **Rol**: solo dominio (sin servicios/stores). Registro de proveedores de pago para órdenes:
  Stripe (global), Mercado Pago (AR/MX/CO/CL/PE/BR/UY), Wompi (CO), Culqi (PE), Flow (CL).
- `PAYMENT_PROVIDERS` + `providersForCountry(code, showAll)`. Credenciales (secretKey) nunca
  vuelven al front tras guardar (edge functions las leen con service_role). Solo api_keys (no OAuth aún).
- Estado del plan de pasarelas: ver `payments-integration-plan.md` (plan Linear CAT-24..30,
  modelo marketplace, MP primero).

## profile (`@catalogohoy/profile`)

- **Rol**: perfil del usuario (nombre, email, foto), lista de tenants, preferencias de notificación.
- `ProfileService.profile()` = RPC `get_my_profile_with_tenants` + hidrata logos desde
  `tenant_ecommerce_config` (denormalizado por perf). `ProfileStore` setea `TenantStore` e
  **identifica al user en PostHog**. `profileResolver` dispara la carga al navegar.
- `deleteAccount()` → edge function `delete-account` → signOut → redirige a `auth.catalogohoy.com`.

## tenant (`@catalogohoy/tenant`)

- **Rol**: núcleo de multi-tenancy. `Tenant` con `url` computada (`custom_domain` o
  `slug.catalogohoy.com`). `TenantStore` resuelve el tenant con prioridad **slug de la URL >
  is_default > primero**; singleton `loadingPromise` (reset en logout).
- `isValidSlug` / `checkSlug` (reintenta 3x). `createCatalog()` → RPC `create_catalog_for_user`.
- `getTenantSlugFromUrl()` saca el slug del subdominio/custom domain (no de localStorage).

## teams (`@catalogohoy/teams`)

- **Rol**: equipo por tenant (1:1), invitaciones, permisos `module:action`, activity log.
- `TeamStore` (members, owners, `canInviteMore` = aceptados < maxTeamMembers) +
  `TeamPermissionsStore` (`can(module, action)` = owner || key en permisos; `hasAccess`).
- Invitar: edge function `invite-team-member` (token + email + permisos). RPCs SECURITY DEFINER
  `get_team_directory` / `get_my_team_permissions` (bypassan RLS de `users` para ver al owner).
- Guard `teamPermissionGuard(module, action)` protege rutas. `no-access-view` si no tiene acceso.

## ecommerce-config (`@catalogohoy/ecommerce-config`)

- **Rol**: configuración del storefront (branding, checkout, envío, horario, moneda, notificaciones).
- `EcommerceConfigService` ↔ tabla `tenant_ecommerce_config` (~26 cols) + `tenant_currency_config`
  + `payment_methods`. Stores: `EcommerceConfigStore`, `TenantCurrencyStore`.
- **Reglas**: `isVisible` (acceso público) / `isAcceptingOrders` (gate del checkout).
  Notificaciones: `notifyNewOrders` (email por orden), `notifyWeeklyReport` (domingos, solo pagos).
  Envíos = JSON array con UUIDs client-side (pickup con lat/lng; delivery/shipping piden dirección).
  Doble moneda: `productCurrency` (storage) vs `displayCurrency` (checkout); tasa BCV
  (`none`/`bcv_usd`/`bcv_eur`/`custom`). Plantilla de WhatsApp con 9 variables (máx 1000 chars).
- **Gotcha**: `get_public_catalog` (RPC) tiene un SELECT estático → columnas nuevas de
  `tenant_ecommerce_config` hay que agregarlas también ahí; la migración del repo está atrás de prod.
- **Precios sin símbolo de moneda** (2026-07-28): toggle "Mostrar precios sin símbolo de moneda"
  (tab Pagos → card "Monedas del catálogo", visible para TODOS los países, fuera del bloque
  `@if (isVenezuela())`). No agrega columna ni toca el RPC: reusa la columna `currency_symbol`
  guardando el centinela `NO_CURRENCY_SYMBOL` (`'\u200B'`, zero-width space, en
  `ecommerce-config.model.ts`) en **ambas** tablas (`tenant_ecommerce_config` vía
  `draftCurrencySymbol` + `tenant_currency_config` vía `draftCurrency`). El storefront
  (`ecommerce.service.ts`) intercepta el centinela ANTES del split VE/resto y lo mapea a `''`
  (la línea en Bs. de VE usa el literal `"Bs."` aparte, no se afecta). Preview en vivo: el store
  (`ecommerce.store.ts`) mapea el centinela a `''` en modo preview. Los decimales YA se ocultan
  solos en precios enteros (`tenant-price.pipe.ts`), así que no hubo cambio ahí. Default = símbolo
  visible (cero impacto salvo opt-in).
- Editor tiene preview en vivo del catálogo vía `postMessage` (`PreviewMessage`) +
  `unsaved-changes.guard`.
- **Cambio de slug** (tab General → card propia "Dirección del catálogo", al final, debajo de
  Comportamiento — botón "Cambiar dirección" con confirm dialog, a propósito FUERA del
  "Guardar cambios" unificado): RPC `change_tenant_slug`
  (security definer) valida owner, formato, unicidad, subdominios reservados y **máx 2 cambios
  por ventana rodante de 30 días** (historial en `tenant_slug_changes`, RLS de lectura para
  miembros). Al guardar con slug cambiado, el admin redirige a
  `https://<nuevo>.catalogohoy.com/admin/catalog/edit?sb-…-auth-token=<token>` — el mismo
  hand-off de sesión por query param que usa el login (AppComponent lo persiste a localStorage
  del origen nuevo). En dev o custom domain solo recarga. Los links/QR viejos con el slug
  anterior dejan de funcionar (no hay redirect del slug viejo).
