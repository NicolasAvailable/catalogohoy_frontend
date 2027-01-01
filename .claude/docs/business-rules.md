# Reglas de negocio

> Números y reglas que NO se deducen del código. Si cambian, actualizar acá + el código.

## Planes

> **Reestructura 2026-09**: se eliminó el trimestral (queda mensual + anual −50%),
> Pro subió a $20 y Avanzado a $35, y el **Básico se discontinuó para altas nuevas**
> (grandfathered: los que ya lo pagan siguen igual, su sub está anclada al precio
> viejo en Stripe; el grid de planes lo oculta salvo que sea el plan actual del
> tenant). **2026-10: el Básico volvió a venderse** (landing y app).
> Se agregó **free trial de 7 días CON tarjeta** en la primera suscripción.

| Plan | Precio (mes) | Productos | Catálogos | Miembros equipo | Variantes/producto | Créditos IA/mes | Visible altas nuevas |
|---|---|---|---|---|---|---|---|
| **gratis** | $0 | 10 | 1 | 0 | 1 | **40** | sí |
| **pro** | **$20** | 500 | 1 | 2 | 10 | **350** | sí |
| **avanzado** | **$35** | ilimitados | 2 | 3 | 35 | **500** | sí |
| **basico** | $11.99 | 100 | 1 | 1 | 3 | **200** | sí (volvió a la venta, 2026-10) |
| **enterprise** | a medida (sin checkout) | ilimitados | 10 | 50 | 100 | **2000** | no (flag) |

- **Punto de Venta (2026-12-28)**: desde Pro, en la app y en la web (antes solo Avanzado).
- **Importar clientes y Registro de clientes en el catálogo (2026-12-28)**: solo Pro, Avanzado y
  Enterprise (`CUSTOMER_TOOLS_PLANS`). Exportar, copias y "Borrar todos los clientes": todos los planes.
- **Free trial (2026-09)**: 7 días con tarjeta en la 1ª suscripción de Pro/Avanzado
  (`trial_period_days` en `create-checkout-session`, gate por `tenants.trial_used_at`
  + no tener sub previa). El webhook estampa `trial_used_at` cuando el trial arranca
  (`checkout.session.completed` con `subscription.trial_end`). El status `trialing`
  ya lo trata el webhook como válido → el plan queda activo durante el trial.
- **Precios**: el cobro real sale del `PRICE_MAP` de `create-checkout-session` /
  `change-plan` (price IDs de Stripe, inmutables) — NO de `plans.price`. Cambiar un
  precio = crear price IDs nuevos en Stripe + actualizar ese `PRICE_MAP` +
  `PLAN_BASE_PRICES` (app) + `Pricing.tsx`/`PlanComparison.tsx`/`Precios.tsx` (landing).
- **Sentinela "ilimitado"**: `max_products = 0` significa ilimitado (no -1 ni flag aparte).
  ⚠️ Aplica SOLO a productos: `max_catalogs = 0` daría CERO slots (por eso enterprise usa 10/50/100).
- **Enterprise (agregado 2026-07-07)**: fila real en `plans` (`price 0`, `is_free false`, pos 3,
  `stripe_price_id_* NULL`) pero **sin checkout self-service** — `plan-checkout` redirige si el plan
  no está en `PLAN_BASE_PRICES`. Se muestra como **banda** debajo del grid (admin `plans.html` +
  landing `Pricing.tsx`), CTA "Contactar ventas" → **funnel de calificación** multi-step (negocio,
  escala, estructura, necesidades, contacto) → lead a `enterprise_leads` + Discord (edge function
  `enterprise-lead`). **Filtro suave**: scoring (catálogos 0/1/4/5 · equipo 0/0/2/3 · productos y
  pedidos 0/0/1/2 · necesidades api 2 / otras 1, cap 4); **calificado si score ≥ 4** → link
  Calendly (`CALENDLY_ENTERPRISE_URL` = calendly.com/nicolas-catalogohoy/enterprise-catalogohoy,
  duplicada en admin y landing); si no → recomendación del
  plan Avanzado con Calendly secundario. El scoring vive en 3 copias que deben ir en sync:
  `enterprise.model.ts` (admin), `apps/landing/src/lib/enterprise-lead.ts` (landing) y la edge
  function (fuente de verdad de lo persistido). Se asigna manualmente desde el panel interno
  (tier con precio sugerido $99.99 SIEMPRE ajustable al deal).
- **Precio real en métricas internas (2026-12-04)**: los clientes antiguos que pagan a
  mano conservan su precio viejo (Básico $9.99 si renuevan sin cortar más de 15 días,
  Avanzado $20 o $29.99, anuales negociados). Ese monto va en `tenants.internal_mrr_usd`
  (ver `database.md`); los catálogos adicionales que comparten plan van en 0.
- **Un plan = un pago (2026-12-21)**: los catálogos del mismo dueño que entran en el cupo
  del plan (Avanzado incluye 2) se cuentan **una sola vez** en MRR/ARR/clientes que pagan,
  aunque el operador haya registrado el pago en ambos. Regla en `_shared_plan_tenants()`;
  si uno paga aparte de verdad, cárgale su "Precio real". Los pagos anuales se dividen entre 12.
- **Adicionales desde el panel interno**: "Editar plan / Ajustar plan" guarda catálogos,
  miembros ($4.99/mes c/u, sin el descuento anual), reportes por mes (sin precio definido) y
  créditos ($0.019 c/u, cobro único, no es MRR). En "Plan pagado" el monto ya los incluye; en
  "Adicionales" se cobran aparte (`tenant_limits.extras_mrr_usd`) sin renovar el plan. Si
  paga con Stripe, los catálogos extra solo se cambian desde su suscripción.
- **Billing**: mensual / **trimestral (−10%)** / anual (−50%, "6 meses gratis"). El
  trimestral se retiró en 2026-09 y **volvió el 2026-12-11** (landing, app, checkout y Otto).
  Precios trimestrales vivos en Stripe (cuenta CatalogoHoy): Básico $32.37, Pro $53.97,
  Avanzado $80.97 (creado cuando el Avanzado costaba $29.99; Nicolas decidió mantenerlo
  el 2026-12-11 en vez de crear uno de $94.47 → ~23% off). Ese monto fijo vive en
  `QUARTERLY_PRICE_USD` (plans.ts, plan-checkout.ts, Pricing.tsx de la landing, Otto y
  `plan-cycle.model.ts` del panel interno, que sugiere el monto al asignar un plan manual). Stripe multi-moneda con FX de display;
  los **edge functions de Stripe son la fuente de verdad** del cobro.
- **Add-on de catálogo**: ~$3.99–$5.99/mes; los slots extra son **a nivel de cuenta** (owner),
  agregados a través de cualquier catálogo, pero se acreditan al owner.
- **Expiración / gracia**: el plan expira solo si el flag está seteado **Y** la fecha
  `plan_expires_at` ya pasó (período prepago = flag seteado pero fecha futura). Banner de
  aviso a ≤6 días; período de **gracia ~3 días** post-expiración antes de bajar a gratis.
- **Venezuela paga en USD** aunque la moneda del tenant sea VES.

- **Vendedores con comisión (CAT-87, 2026-11-15)**: Pro 3 · Avanzado 10 · Enterprise sin límite ·
  Gratis/Básico 0. Fuente de verdad: `_seller_limit()` en la DB (trigger de alta en `sellers` y
  `get_public_seller`, que deja de atribuir si el plan ya no incluye vendedores); espejo en
  `sellerLimitForPlan()` del front.

## Créditos de IA  (detalle en `features/ai-credits.md`)

- Asignación mensual por plan: **gratis 40 · básico 200 · pro 350 · avanzado 500 · enterprise 2000**
  (enterprise agregado 2026-07-07; 15/200/500 subidos el 2026-06-30 desde 5/150; histórico:
  100/400 → 150/500 el 2026-06-21). El allowance del owner = **mayor plan** entre sus catálogos.
- **Costo por acción**: quitar fondo 1 · segmentar 1 · generar imagen 3 · mejorar texto 1 ·
  borrador a mano **0** (es canvas local, no pasa por edge function).
- Dos cubetas: **mensual** (se resetea, `reset_due_ai_credits` cron diario) + **comprada**
  (no vence). Se gasta primero la mensual.
- Si cambian los allowances: actualizar el CASE en `ensure_ai_credits`,
  `reset_due_ai_credits`, `sync_ai_credits_on_plan_change` (DB) + `plans.ts` (app) +
  `Pricing.tsx` (landing). Al subirlos, bumpear a los existentes (sumar la diferencia al saldo).

- **Bot de WhatsApp (wa-store-bot)**: cobra por costo real (v12, 2026-10-22): 1 crédito por cada
  $0.01 de Claude Sonnet 5.5 (env `WA_BOT_CREDIT_USD`), mínimo 1. Pregunta corta ≈1, consulta ≈2,
  producto con foto ≈3–4. Pedidos grandes (>3 productos o >10 créditos) piden confirmación antes;
  el agente se detiene si se acaba el saldo. Avisa en la respuesta cuántos créditos usó y cuántos quedan.

## Packs de crédito (compra)

- Compra de **cantidad libre** con descuento por volumen (precio **autoritativo en el
  servidor**, `create-credit-checkout`). Base **$0.019/crédito** (`BASE_CENTS_PER_CREDIT=1.9`),
  min 100, max 5000, paso 50. Descuentos: ≥300→5% · ≥600→6% · ≥1000→8% · ≥2000→10%.
- Stripe Checkout `mode:payment` con `price_data` inline (no hay productos pre-creados).
  Fulfillment por **verify-on-redirect** (`confirm-credit-purchase`, idempotente por
  `stripe_session_id`). No se tocó el `stripe-webhook` de suscripciones.

## Aviso de vencimiento / renovación del plan

Un **solo aviso** por renovación, **6 días antes** de `plan_expires_at`, por email (SES) y WhatsApp (template `plan_expiry_warning`). Lo manda el cron diario `send-plan-expiry-warnings-daily` → `send-plan-expiry-warning` (`THRESHOLDS = [6]`). Antes salían 4 (6/4/2/0 días) y los clientes se quejaban de recibir el mismo aviso repetido (cambiado 2026-10-27). No se avisa en free trial (`trialing`) ni si el dueño apagó `notify_plan_expiry`. El CHECK de `tenant_expiry_warnings.days_before` solo admite 0/2/4/6: para usar otro día hay que cambiar ese CHECK.

## Free trials manuales (interno, 2026-12-01)

- En el interno, **Asignar plan → pestaña "Free trial"**: plan + N días (1–365, atajos 7/14/30).
  RPC `assign_tenant_trial_admin(tenant, tier, days)`: setea `plan_expires_at = now()+N días`,
  `tenants.manual_trial_ends_at` (= ese vencimiento), estampa `trial_used_at` (el checkout ya no
  ofrece el trial de Stripe) y deja una fila `$0` en `tenant_subscriptions` con `is_trial = true`.
- Al vencer, el cron **horario** `expire-manual-trials` (`expire_manual_trials()`, minuto 5) baja el
  catálogo a **Gratis sin días de gracia** (guarda `previous_plan_id` y `manual_trial_ended_at`).
  El panel muestra banner violeta "Estás probando gratis el plan X · termina en N días" durante la
  prueba y, al terminar, "Tu prueba gratis terminó… Elige un plan" por 30 días (CTA → `/admin/plans`).
- Trigger `trg_manual_trial_bookkeeping`: si el plan cambia por otra vía (pago manual, Stripe,
  quitar plan → cambia `plan_expires_at` o pasa a gratis) se limpia `manual_trial_ends_at`, así el
  cron nunca baja un plan ya pagado.
- **Los free trials no cuentan como pago**: ni los manuales ni los de Stripe (`trialing`) suman en
  MRR/ARR (`admin-revenue-metrics`, `admin_manual_paying_rows`, `get_revenue_metrics_admin`,
  `snapshot_mrr_monthly`), ni en `payingCount`/Clientes que pagan. Se ven en la vista **Free trials**
  (columna Tipo: Manual / Stripe). Tampoco reciben el aviso de vencimiento por email/WhatsApp.
- **Catálogos activos** tiene tarjeta + tab **Free trials** (mismo RPC `list_trialing_tenants_admin`):
  no suman en "Total con plan vigente" ni en los otros tabs. "Vencidos" (`list_expired_clients_admin`)
  ignora filas `is_trial` y asignaciones anuladas (`cancelled` en `$0`), así quien solo probó gratis
  no figura como cliente vencido. El free trial se puede dar desde **todos** los "Asignar/Editar/Ajustar
  plan" (Catálogos, detalle, Catálogos activos, Clientes pagos): todos ramifican por `payload.trialDays`.

## Prueba gratuita al terminar el onboarding (CAT-226, 2026-12-05)

- Al cerrar el wizard (`onboarding.ts → complete()`) se va a **`/bienvenida`** (`modules/welcome`):
  "Activar mi prueba gratuita" (siempre **Avanzado, 7 días**) o "Escribir a mi asesor" (WhatsApp
  de Customer Success 584144893123, con el mensaje escrito; también sale tras activar la prueba). Un link chico "Seguir con el plan gratuito" lleva al panel.
- **Venezuela → sin tarjeta**, un botón: RPC `start_self_service_trial(tenant)` (mismo modelo que los
  manuales: `manual_trial_ends_at`, `trial_used_at`, fila `$0` `is_trial`, nota "Free trial automático
  onboarding"). Vence con el mismo cron `expire-manual-trials` → Gratis sin gracia.
- **Sin tarjeta para todos (decisión de Nicolas 2026-12-05):** `get_my_trial_offer` devuelve `requires_card = false` en todos los países (interruptor `v_card_outside_ve` en `20261206040000_trial_without_card_for_all.sql`). Para volver a pedir tarjeta fuera de Venezuela: ponerlo en `true`; el frontend ya tiene el camino con tarjeta (y oculta la oferta si `requiresCard`, ver PR #229).
- **Resto de países → con tarjeta**: checkout de Stripe de Avanzado mensual (`create-checkout-session`
  ya da 7 días de trial en la 1ª sub). En la **app nativa (iOS y Android)** va a `/admin/plans` (compra de Apple/Google; el trial depende de la oferta configurada en cada tienda).
- "Venezuela" lo decide el **servidor** (`get_my_trial_offer`): `tenants.country_code = 'VE'` **y** el
  WhatsApp de ventas (`whatsapp_buttons[0].number`) vacío o `+58`. El 2º chequeo existe porque
  `handle_new_user` siembra `'VE'` si el signup no mandó país.
- Elegible solo si: dueño del catálogo, plan `gratis`, `trial_used_at IS NULL`, sin sub de Stripe/IAP
  y sin pagos manuales > $0. Si no, `/bienvenida` muestra solo "Escribir a mi asesor" e "Ir a mi panel".
- PostHog (`captureOnboarding`): `trial_offer_shown`, `trial_activated`, `trial_card_checkout_started`,
  `advisor_whatsapp_clicked`
  (antes `trial_offer_support_clicked`).
- **Por qué el cliente escribe primero (2027-01-01):** la bienvenida automática de `cs-followups` es
  plantilla MARKETING (≈ $0,074 por mensaje en Venezuela). Si
  escribe el cliente no hay plantilla: las respuestas son mensajes de servicio, 1.000 gratis al mes por
  número y después ≈ $0,011 en Venezuela. La bienvenida automática **sigue encendida** (decisión
  de Nicolas 2027-01-01) y el botón se suma: a quien escribe antes de los 10 min no se le manda la plantilla.

### Avisos de órdenes por WhatsApp según el plan (2027-01-01)

- Básico, Pro, Avanzado, Enterprise y prueba: sí. **Gratis: no.** El panel ya lo mostraba bloqueado, pero
  el envío no miraba el plan; ahora `send-whatsapp-notification` lo salta (`skipped`, "plan gratis").

### Fin de la prueba (2026-12-06)

- **Aviso en el panel** (`expiration-banner`): morado durante la prueba; **rojo** cuando faltan 3 días o
  menos ("Tu prueba gratis se está acabando… ¿Quieres adquirir un plan?" + **Comprar plan** → `/admin/plans`).
- **Planes durante la prueba** (`plans` web y `iap-paywall` app): ningún plan es "Plan actual"; todos se
  pueden comprar y el probado lleva el badge "En prueba gratis".
- **Pagar durante la prueba:** el plan pagado **arranca cuando termina la prueba** (decisión de Nicolas).
  Stripe: `create-checkout-session` manda `trial_end = manual_trial_ends_at` si es el mismo plan, sin
  catálogos/créditos extra y con ≥ 48 h de margen (regla de Stripe); si no, se cobra de una. Pago Móvil:
  `assign_tenant_plan_admin` del mismo plan ya extiende desde el fin de la prueba. IAP (App Store/Play):
  la tienda cobra al comprar.
- **Al pagar, la prueba se convierte:** trigger `tenants_convert_manual_trial` limpia
  `manual_trial_ends_at` (llega `stripe_subscription_id`, `iap_subscription_status='active'` o cambia
  `plan_expires_at`), así `expire_manual_trials()` no lo baja a Gratis. El primer pago después de la
  prueba cuenta para referidos (`is_trial` no cuenta como pago previo).
- **Avisos** (`send-trial-ending-reminders`, cron `send-trial-ending-reminders-daily` 13:00 UTC): **solo dos**
  desde 2026-12-23 (antes cuatro): **3 días antes** (`d3`) y **un día antes** (`d1`), por email (SES),
  WhatsApp (plantilla UTILITY `trial_ending`) y push a la app. Idempotente por `trial_reminders`. Respeta `notify_plan_expiry`.

## Programa de referidos con retiro en efectivo (2026-12-14)

- **Abierto a todos** los dueños de tienda (incluso plan gratis): sección **Referidos** del admin
  (`/admin/referrals`, `ReferralPanel` + `ReferralService` en `libs/catalogohoy/profile`). Link
  `catalogohoy.com/?ref=CODIGO` (cookie en la landing → `register_referral` al crear la tienda).
- **Regla (Nicolas, 2026-12-15):** el referente gana **15% de CADA pago real** del referido
  **mientras siga pagando** (renovaciones, upgrades, pagos manuales), sin mínimo. Historia: el
  14-dic se acordó 20% solo del primer pago; el 15-dic cambió a 15% recurrente. El invitado tiene
  20% off en su primer pago. Todo vive en `referral_config` (`commission_pct`=15,
  `commission_min_usd`=0, `commission_hold_days`=30, `payout_min_usd`=10,
  `monthly_qualified_cap`=10, `referred_qualification_window_days`=60): cambiar montos = UPDATE.
- **Una comisión por pago** en `referral_commissions` (idempotente por `source_ref`: id del checkout
  o de la factura de Stripe, `manual:<tenant_subscriptions.id>`), retenida hasta `available_at`
  (pago + 30 días, por reembolsos). `referrals.commission_usd` = total acumulado.
  `admin_cancel_referral_commission(commission_id)` anula una. `apply_referral_reward(…, source_ref)`
  califica en el primer pago y registra comisión en todos; solo con pago > $0 (el checkout de una
  prueba gratis llega en $0 y se ignora; califica en el primer cobro). Stripe: `checkout.session.completed`
  + `invoice.payment_succeeded` (`subscription_cycle` y `subscription_update`); otras monedas se
  pasan a USD con las tasas fijas de `CHECKOUT_FX_RATES` (copiadas en el webhook). Manual:
  `assign_tenant_plan_admin` en cada pago, sobre efectivo (monto − crédito consumido). Pagos por la
  app móvil (RevenueCat) todavía **no** generan comisión.
- Ya **no** se suma $5 a `tenants.referral_credit_usd` ni se crea balance en Stripe. Los referidos
  viejos conservan su crédito para planes y sus pagos futuros también generan el 15%.
- **Antifraude** (`apply_referral_reward`): mismo correo o **mismo teléfono** (últimos 10 dígitos de
  `users.phone`) entre dueños, correo desechable, tope mensual. Fallar → `expired` + `fraud_flag`.
- **Saldo** = `_referral_balance(tenant)`: comisiones liberadas (`referral_commissions`) − retiros (`requested` + `paid`).
- **Retiros** (`referral_payouts`): `request_referral_payout` (owner) por `pago_movil` (Bs a tasa BCV;
  banco, cédula, teléfono), `binance` (USDT; Pay ID), `zelle` (cuenta + titular), mínimo $10, una
  solicitud abierta a la vez; o `credit` (sin mínimo, se paga al instante sumando a
  `referral_credit_usd`). El equipo los paga a mano en **panel interno → Referidos y retiros**
  (`/referidos`, `admin_list_referral_payouts` / `admin_process_referral_payout` con referencia
  obligatoria al marcar pagado; rechazar devuelve el saldo). `admin_list_referrers` = quién trae clientes.
- **Solo Pago Móvil (regla de Nicolas, 2026-12-17)**: el programa de efectivo es para Venezuela y
  los retiros son en bolívares. Binance y Zelle se muestran como "Próximamente" (deshabilitados) y la
  base los rechaza: trigger `trg_referral_payout_check_method` contra `referral_config.payout_methods`
  (default `{pago_movil}`; `credit` siempre permitido). Para habilitarlos: agregarlos a ese array y
  quitar `comingSoon` en `referral-panel.ts`.
- **Pago semanal (regla de Nicolas, 2026-12-17)**: los retiros en efectivo se pagan a mano **una vez
  por semana, los viernes**, y la solicitud tiene que llegar con **al menos 4 días de antelación**
  (nunca "de jueves para viernes"): lo pedido hasta el **lunes** (hora de Caracas) se paga ese
  viernes; desde el martes pasa al viernes siguiente. Configurable en `referral_config`
  (`payout_weekday` = 5, `payout_notice_days` = 4). Cada retiro guarda `scheduled_for` (trigger
  BEFORE INSERT con `_referral_next_payout_date`); `get_referral_wallet` devuelve
  `next_payout_date` para que el dueño vea el día antes de pedir. El panel interno marca
  "Toca pagar hoy" / "Atrasado".
- **Slack**: canal privado **#referidos** (ID `C0CTLPP8JDP`, creado 2026-12-17). Trigger
  `trg_referral_payout_notify` → edge function `referral-payouts-slack` avisa cada solicitud nueva
  (tienda, monto, método, fecha de pago; **sin** cédula ni cuentas: esos datos solo en el panel) y
  el cron `referral-payouts-weekly` (viernes 12:00 UTC = 8:00 Caracas) manda el resumen de lo que
  toca pagar. Webhook: secret `SLACK_REFERRALS_WEBHOOK` (incoming webhook del canal #referidos);
  mientras no exista, cae en `SLACK_PAYMENTS_WEBHOOK_URL`. Ojo: el equipo trabaja en **Slack**
  (no Discord) para avisos internos nuevos.
- Origen: tarea [CAT-202](https://linear.app/catalogohoy/issue/CAT-202) (programa de partners).

## Reportes semanales (email)

- Se envían **solo a planes pagos** (`plan_id IS DISTINCT FROM 'gratis'`) con el toggle
  `notify_weekly_report` ON (default ON). Hoy en prod = básico + avanzado + enterprise
  (gratis excluido; enterprise entra solo por el filtro "no gratis").
- ⚠️ El filtro es *"no gratis"* (no *"is pago"*): si un tenant queda con `plan_id = NULL` o
  un plan nuevo, se colaría. Hoy no hay NULLs. Cron domingos vía `send-weekly-report` (deployada,
  no en repo) → RPC `weekly_report_candidates` / `build_report_snapshot` / `weekly_report_recipients`.

## Roles y permisos de equipo

- Roles en `users_tenants.role`: **owner > admin > member**. Un team por tenant.
- Permisos granulares `module:action` (módulos: catalogo, ordenes, clientes, analiticas,
  tasas, productos, equipo, reportes; acciones: view/create/edit/delete/invite) en
  `team_member_permissions`. Owner tiene todo; member el subset asignado.
- `canInviteMore` = miembros aceptados < `maxTeamMembers` del plan.

## Verificación de correo

- **Estado actual: DESHABILITADA** (toggle "Confirm email" en Supabase = OFF) — la gente no
  confirmaba. Con OFF, el registro va directo al admin (comportamiento de siempre). El código
  de verificación queda intacto; re-activar = prender el toggle. Ver `features/auth-verification.md`.

### Conversión por canal de adquisición

En el panel interno, General suma Meta Ads y Orgánicos. Meta Ads requiere una fuente de Meta y un medio pago en los metadatos del registro; una visita social de Instagram por sí sola entra en Orgánicos. Orgánicos incluye los registros sin atribución y muestra cuántos son. Los gráficos agrupan por fecha de registro en Caracas y cuentan una vez a cada dueño con primer pago identificado por la misma consulta de Stripe, tiendas móviles y pagos manuales.
