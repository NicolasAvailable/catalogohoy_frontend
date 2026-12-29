# Features — Auth y verificación de correo

> App `authentication` (puerto 5200, `auth.catalogohoy.com`, deploya de la rama `authentication`).
> Lib `@catalogohoy/auth`.

## Flujo de auth

- Login / signup (email + Google OAuth popup) / forgot-password / reset-password / accept-invite /
  **confirm-email**. Rutas en `apps/authentication/.../app.routes.ts`.
- **Cross-app**: tras autenticarse, `_buildRedirectUrl(slug, customDomain)` arma la URL del admin
  (`http://localhost:4200/admin?<authConfigKey>=<value>` en dev; `https://<host>/admin?...` en prod)
  y hace `window.location.href = url`. La app catalogohoy lee ese param para establecer la sesión
  cross-app.
- El rediseño de login/signup (card en desktop + hero con mockups reales) vive en la rama
  `authentication` (commits `feat(auth): card…` / `hero…`).

## Verificación de correo — ESTADO ACTUAL: **DESHABILITADA**

- El toggle **"Confirm email"** en Supabase Auth está **OFF** (la gente no confirmaba). Con OFF,
  `signUp()` devuelve sesión al instante → el registro va **directo al admin**, como siempre.
- El **código de verificación queda intacto**; re-activar = prender el toggle de nuevo (sin deploy).

### Cómo funciona el gate (clave para entender por qué OFF = comportamiento viejo)

`authentication.service.ts → signup()`:
```ts
const { data, error } = await this.client.auth.signUp({ ..., options: {
  emailRedirectTo: `${window.location.origin}/confirm-email`, data: {...} } });
if (error) return E.left(...);
if (!data.session) return E.right(SIGNUP_CONFIRM_EMAIL);   // ← SOLO si NO hay sesión (toggle ON)
// ... original: get_my_tenant → _buildRedirectUrl → admin
```
- Toggle **OFF** → `data.session` presente → el `if` es falso → corre el flujo original → admin.
  La pantalla "Revisá tu correo" es **imposible** de ver con el toggle OFF.
- Toggle **ON** → `signUp` no devuelve sesión → retorna el sentinel `SIGNUP_CONFIRM_EMAIL` → el
  componente `signup` muestra el overlay **"Revisá tu correo"** (layout de 2 paneles).
- `emailRedirectTo` solo se usa cuando se manda un correo de verificación (toggle ON); con OFF es inerte.

### Callback de confirmación (cuando esté ON)

- Componente `ConfirmEmail` + ruta `/confirm-email`: lee los tokens del **fragment** de la URL
  (implicit flow, igual que reset-password) → `confirmEmail()` (`setSession` + `get_my_tenant` +
  `_buildRedirectUrl`) → redirige al admin del tenant.
- Plantilla del email: `supabase/templates/confirm-signup.html` (pegar en Dashboard → Auth →
  Email Templates → "Confirm signup"). Usa `{{ .ConfirmationURL }}`.

### Grandfathering

- Al activar la verificación, los usuarios existentes **ya están confirmados** (todos tienen
  `email_confirmed_at`), así que el toggle ON solo afecta a registros **nuevos**; nadie queda bloqueado.

### Re-activar (checklist)

1. Pegar la plantilla en Confirm signup.
2. Agregar `https://auth.catalogohoy.com/confirm-email` (y `http://localhost:5200/confirm-email`)
   a las Redirect URLs (ya configuradas).
3. Prender "Confirm email" (en ese orden, para que ningún registro nuevo quede sin poder confirmar).

## Notificación a Discord de lead nuevo

- Debe llegar **solo cuando el usuario verifica su correo**. Resuelto con dos triggers
  (ver `integrations.md` / `database.md`): `notify_new_lead` (en `users_tenants`, solo si el correo
  ya está confirmado → cubre toggle OFF) + `notify_lead_on_email_confirm` (en `auth.users` al
  confirmar → cubre toggle ON). Nunca duplica ni pierde, según el estado del toggle.

## Cambiar el correo de la cuenta (2026-12-09)

Perfil → General → botón **"Cambiar correo"** (`lib-change-email`, servicio `EmailChangeService`,
edge `change-email`, tabla `email_change_requests`). Antes no se podía y era un pedido frecuente
de soporte, sobre todo de quienes se registraron con **Iniciar sesión con Apple** y quedaron con un
correo `@privaterelay.appleid.com` (no recibe nuestros correos, ver gotchas.md).

1. **Verificar al dueño** (paso 1), según lo que tenga la cuenta:
   - código de 6 dígitos al **correo actual** (solo si es entregable);
   - código por **WhatsApp** (plantilla AUTHENTICATION `codigo_verificacion`, botón "Copiar código")
     al **Teléfono (WhatsApp) de Perfil → General → Datos personales** (`users.phone`, E.164); si
     está vacío, al WhatsApp obligatorio del registro (`user_metadata.store_whatsapp`); si tampoco,
     al número de avisos del catálogo (`resolve_billing_wa_recipient`). Si no hay ninguno, el
     diálogo sugiere "Agregar teléfono" y lleva al campo;
   - código por **push** a la app (`send-push-notification`, si hay `device_push_tokens`);
   - **Verificar con Apple** (solo app iOS): idToken fresco de Apple; la edge valida firma (JWKS),
     `aud=com.catalogohoy.app`, antigüedad ≤ 10 min y que el `sub` sea la identidad Apple de la cuenta.
   - Sin ningún canal → link a soporte por WhatsApp.
2. **Correo nuevo** (paso 2): código al correo nuevo; al confirmarlo `auth.admin.updateUserById`
   (`email_confirm: true`) + `public.users.email`. Si la cuenta no tiene identidad `email`, ofrece
   **crear contraseña** para poder entrar con correo y contraseña desde otro dispositivo. La identidad
   de Apple/Google sigue funcionando (se empareja por `sub`, no por correo). Aviso al correo viejo si
   es entregable.
- **Teléfono en Datos personales**: `ui-input-phone` (mismo componente y formato que el registro).
  Muestra `users.phone` o, si está vacío, `user_metadata.store_whatsapp` (el registro guarda el
  número solo ahí: al 2026-12-09, 693 de 5829 cuentas tenían `users.phone` y 1074 el metadata).
  "Guardar" escribe nombre + teléfono juntos (`ProfileService.updatePersonalData`). Es opcional en
  el perfil para no trabar a cuentas viejas sin número.
- Códigos hasheados (sha256 de `requestId:código`), 10 min, 5 intentos, 60 s entre envíos y máx. 6
  por hora. La tabla no tiene políticas RLS (solo service role).
- La plantilla se crea/consulta con `{ action: "template_setup" | "template_status" }` y
  `x-webhook-secret` = Vault `plan_expiry_webhook_secret` (se puede llamar desde SQL con `net.http_post`).
- Deploy de la edge con `verify_jwt: false` (hace su propia auth, como `delete-account`).

## Cuentas creadas por Otto desde WhatsApp (2026-12-14)

Los anuncios mandan leads directo al WhatsApp (Nicolás Ventas +58 414-4893123 y Soporte
+58 422-0240947). Otto (`wa-support-agent`, herramienta `create_account`, código en
`wa-support-agent/signup.ts`) les crea la cuenta con **correo + nombre de la tienda**:

1. `auth.admin.createUser` (sin contraseña, `email_confirm: true`, metadata igual al registro web:
   `store_name`, `store_country_code` por el prefijo del teléfono, `store_whatsapp` = el número que
   escribe). **Ojo:** el hook `handle_new_user` (before-user-created) NO corre con la API admin;
   `signup.ts` lo llama a mano con `rpc('handle_new_user', { event })` y queda igual que el registro web.
   Al crear el usuario sale el correo de bienvenida (trigger `on_auth_user_created_send_welcome`).
2. `auth.admin.generateLink({ type: "recovery" })` → `hashed_token`. Otto manda en un mensaje
   aparte `https://auth.catalogohoy.com/reset-password?th=<token_hash>&nueva=1`.
3. La página `reset-password` con `?th=` muestra **"Crea tu contraseña"** y recién al confirmar
   canjea el token (`verifyOtp({ token_hash, type: 'recovery' })` + `updateUser({ password })`),
   así la vista previa de WhatsApp o un antivirus no lo gastan. Con `nueva=1` va al wizard de
   onboarding (ahí se ofrece la prueba gratis); sin `nueva`, al login normal. Link de un solo uso.
- **La contraseña nunca pasa por el chat.** Si el correo ya tiene cuenta, Otto no crea nada ni manda
  accesos (salvo reenviar el link de una cuenta que él creó desde ese mismo chat/número y que nunca
  entró; máx. 5 links). Máx. 3 cuentas por número en 30 días.
- **Origen**: `tenants.signup_source` (`whatsapp_ventas` | `whatsapp_soporte` | `instagram` |
  `tiktok`; null = web/app) y `tenants.signup_campaign` (por el mensaje prellenado del anuncio, ver
  `CAMPAIGNS` en `signup.ts`: "Hola, quiero saber cómo funciona CatalogoHoy" →
  `meta_wa_ve_siempre_activa`). Detalle en `whatsapp_signups` (chat, número, primer mensaje,
  links enviados y `activated_at` = primera vez que entró, por trigger en `auth.users`).
- El link del auth app se cambia con el secret `WA_SIGNUP_AUTH_URL`. La página nueva deploya desde
  la rama `authentication` (hay que llevar el cambio ahí, ver deployment.md).
- Gotcha (2026-12-14): `delete-account` deja el catálogo huérfano porque el trigger
  `_block_view_all_category_delete` no deja borrar la categoría "Ver todos" al borrar el tenant.
