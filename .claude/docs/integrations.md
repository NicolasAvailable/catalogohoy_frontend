# Edge Functions e Integraciones

> Edge functions Deno en `supabase/functions/`. Algunas están deployadas pero **no en el
> repo** (ver nota al final). Detalle del sistema de IA en `features/ai-credits.md`.

## Edge functions (en el repo)

| Función | Qué hace | Trigger | verify_jwt | Externos / secrets |
|---|---|---|---|---|
| **fal-ai-images** | Quitar fondo (BiRefNet), segmentar (SAM-2), generar + editar imagen (Gemini 2.5 Flash Image / "Nano Banana"). Gateada por créditos (1/1/5/5: quitar-fondo 1, segmentar 1, generar 5, editar 5). Persiste a Storage. `generate` acepta `aspectRatio` (auto/square/landscape/portrait → aspect_ratio de Gemini) y `style` (default/product/studio/lifestyle/minimal/threeD → descriptor del prompt); `edit` (img→img) toma `imageUrl` + instrucción en `prompt`. **No agrega texto a la imagen salvo que el prompt lo pida; si lo pide, va en español.** | front invoke | sí | fal.ai · `FAL_KEY` |
| **improve-text** | Mejora/alarga/acorta descripción (Claude Haiku). Gateada (1). Anti prompt-injection. | front invoke | sí | Anthropic · `ANTHROPIC_API_KEY` |
| **get-credits** | Saldo de créditos del owner (mensual+comprado); `ensure_ai_credits` primero. | front invoke | sí | `SERVICE_ROLE` |
| **create-credit-checkout** | Stripe Checkout de créditos (cantidad libre, precio server-side con descuento por volumen). | front invoke | sí | Stripe · `STRIPE_SECRET_KEY` |
| **confirm-credit-purchase** | Confirma compra de créditos al volver de Stripe (idempotente por session_id) → `add_purchased_credits`. | front invoke | sí | Stripe · `STRIPE_SECRET_KEY` |
| **ai-excel-mapper** | Mapea columnas de Excel a campos de producto con Claude (sonnet). | front invoke | sí | Anthropic |
| **notify-import-event** | Telemetría del hub de import: Slack (canal de errores) cuando un import Excel/PDF/fotos falla o un PDF importa bien, **+ traza en `catalog_imports`** (tenant por slug; `status` mapeado a success/partial/failed —CHECK de la tabla—, evento crudo en `event`, `detail`, page/product_count y el archivo fuente que el front sube lazy a `imports/<slug>/` en el bucket — link en el mensaje de Slack). La fila se inserta aunque el webhook falte. `ImportEventsService.registerFile()` en el front registra el archivo; se sube solo si un evento lo necesita. | front invoke | no (valida JWT a mano) | Slack · `SLACK_IMPORT_EVENTS_WEBHOOK` / Vault `slack_import_events_webhook` · `SERVICE_ROLE` |
| **send-import-summary** | Correo (SES) con el resumen de un import de productos que terminó en segundo plano: cuántos entraron, cuántos fallaron y por qué (máx. 25 en el correo). Solo al usuario que importó y una vez por job (reclama `product_import_jobs.emailed_at` de forma atómica; si SES falla lo libera). | front invoke `{ jobId }` | sí | SES · `SERVICE_ROLE` |
| **notify-error** | Telemetría GENÉRICA de errores → mismo canal de Slack de errores. El front la llama desde 2 ganchos centrales que enchufa `provideSentry()` (core): el parche de `toast.error` (todo error mostrado al usuario, ~90 call sites cubiertos sin tocarlos) y el ErrorHandler global (`uncaught`, además de Sentry). Acepta reportes sin sesión (errores del catálogo público → "visitante"). Anti-ruido en el front: dedupe por mensaje + tope 15/sesión, no reporta en dev. Los errores ESPERADOS (login inválido, límites del plan, créditos, validaciones como imagen JPG/PNG/WEBP) NO se reportan: regex `EXPECTED_USER_ERRORS` en `error-reporter.ts`, duplicada en la edge (mantener en sync). | front invoke (+ anon) | no (JWT opcional a mano) | Slack · mismo webhook |
| **ses-events** | Webhook SNS de eventos de SES (config set catalogohoy-prod): persiste Send/Delivery/Bounce/Complaint/Open/Click/… en `ses_email_events` (RPC `ingest_ses_event`). **Bounce permanente/Complaint/Reject además avisan al canal de Slack de errores; los rebotes temporales (`Transient`: buzón lleno, respuesta automática) solo se guardan, sin aviso (2027-01-01)** (destinatario, asunto, diagnóstico) — cubre los fallos de entrega de TODOS los senders de email en un solo punto. | webhook SNS | no (`?token=` + TopicArn) | AWS SNS/SES · `SES_EVENTS_WEBHOOK_TOKEN`, `SES_EVENTS_TOPIC_ARN` · Slack (mismo webhook) |
| **buyer-auth** | Cuentas de compradores del catálogo público (CAT-239): `send_code` (código de 6 dígitos al correo, remitente = nombre de la tienda, layout con su logo) y `verify` (crea/reusa `customer_accounts`, emite token opaco de 180 días, guarda solo su sha256). `register` (sin código, solo si la tienda apagó `customer_fields.emailVerification`: crea la cuenta con `email_verified=false`; correo existente → `needs_code`; máx. 20 registros sin verificar/hora por tienda). `verify` marca `email_verified=true`. Solo si la tienda tiene `customer_fields.customerAccounts`. Errores como `{ error: <código> }` que traduce `BUYER_AUTH_ERRORS`. | front invoke (anon) | no | SES `AWS_SES_*` · `SERVICE_ROLE` |
| **send-welcome-email** | Email de bienvenida al CREAR la cuenta (no al terminar onboarding). Lo dispara el trigger `on_auth_user_confirmed_send_welcome` / `on_auth_user_created_send_welcome` en `auth.users` (confirmación de email, o INSERT ya confirmado vía Google). Idempotencia `users.welcome_email_sent_at`. | trigger auth.users (`net.http_post`) | no (`x-webhook-secret` = Vault `welcome_email_webhook_secret`) | SES `AWS_SES_*` |
| **manage-stripe-coupons** | Admin interno: cupones + promotion codes de Stripe. | app internal | sí + `_assert_internal_admin()` | Stripe |
| **tenant-stripe-history** | Admin interno (detalle de catálogo `/tenants/:id`): suscripciones + facturas pagadas del `stripe_customer_id` del tenant. Devuelve `paidTotalUsd` = bruto liquidado en USD vía balance_transactions de los charges (⚠️ Adaptive Pricing: la factura puede presentarse en moneda local, p.ej. HNL; NO sumar `amount_paid` como USD). API nueva de Stripe: `current_period_end` sale del subscription item, `invoice.charge` ya no existe. | app internal | sí + `_assert_internal_admin()` | Stripe · `STRIPE_SECRET_KEY` |
| **impersonate-tenant** | Admin interno (whitelist): magic link para impersonar owner. | app internal | sí + whitelist email | `SERVICE_ROLE` |
| **delete-account** | Borra la cuenta del usuario (users, ownerships si es único owner, users_tenants, auth.users). | front invoke | sí | `SERVICE_ROLE` |
| **change-email** | Cambiar el correo de la cuenta: verifica al dueño (código al correo actual, WhatsApp `codigo_verificacion` al teléfono del perfil → del registro → de la tienda, push o idToken de Apple) y luego el correo nuevo; actualiza auth.users + users. Ver `features/auth-verification.md`. | front invoke | no (auth propia) | `SERVICE_ROLE`, `AWS_SES_*`, `WHATSAPP_*`, `PUSH_WEBHOOK_SECRET` |
| **posthog-analytics** | Query a PostHog (HogQL) para el dashboard de analíticas por `tenant_slug`. | front invoke | sí | PostHog · `POSTHOG_PERSONAL_KEY` |
| **countries-proxy** | Proxy + cache 24h de countriesnow.space (estados/ciudades). | front invoke | no | countriesnow.space |
| **notify-checkout-intent** | Discord embed cuando el user inicia checkout de plan. | front invoke | sí | Discord · `DISCORD_CHECKOUT_INTENT_WEBHOOK` |
| **enterprise-lead** | Lead del funnel "Contactar ventas" (plan Enterprise): valida payload (enums whitelist, email, caps, honeypot `company_hp`), re-puntúa el scoring server-side, inserta en `enterprise_leads` (service role) y notifica a Discord. La llama el admin (`functions.invoke`) y la landing (fetch crudo, sin sesión). | front invoke + landing | **no** (la publishable key no es JWT) | Discord · `DISCORD_ENTERPRISE_LEADS_WEBHOOK` (fallback `DISCORD_CHECKOUT_INTENT_WEBHOOK`) · `SERVICE_ROLE` |
| **send-whatsapp-notification** | Templates de WhatsApp (order_received, order_completed, plan_expiring, payment_failed) vía Meta Cloud API. Auth server-to-server por `x-webhook-secret`. Loguea a `whatsapp_notification_logs`. El trigger `notify_order_whatsapp()` la llama **una vez por destinatario**: `order_received` soporta hasta 2 números (`whatsapp_notification_settings.recipient_number` + `recipient_number_2`), el 2º gateado por `tenants.whatsapp_notify_numbers_limit` (null = 1; patrón `slug_change_limit`; hoy solo tenant 149 detalles-cecy = 2). Número emisor de la plataforma: +58 422-1464222 en la WABA `1038950559044032` (portfolio CatalogoHoy LLC verificado, `phone_number_id` `1312355171958953`, re-registrado ago-2026 tras el corte de entrega de la WABA vieja; plantillas re-aprobadas 2026-08-17, `plan_expiry_warning` y `order_pending_reminder` quedaron categoría MARKETING). Gotcha: la WABA necesita **método de pago propio** (Billing Hub → Cuentas de WhatsApp Business) — sin tarjeta asociada Meta acepta el wamid y descarta el mensaje (error 141006 en `GET /{phone_number_id}?fields=health_status`); resuelto 2026-08-17, entrega verificada. | cron/server | no (webhook-secret) | Meta · `WHATSAPP_*` |
| **send-whatsapp-test** | Test de WhatsApp desde el front (template hardcodeado). | front invoke | sí | Meta · `WHATSAPP_*` |
| **whatsapp-stats** | Costo/volumen REAL facturado por Meta para la WABA de plataforma (`pricing_analytics` por día, agregado a mes UTC y por `PRICING_CATEGORY`; fallback `conversation_analytics`). Gated `_assert_internal_admin`. Lo consume el panel interno "Notificaciones WhatsApp" junto con el RPC `whatsapp_notification_stats_admin` (agregado mensual por plantilla de `whatsapp_notification_logs`, filtra `created_at >= 2026-08-14` = re-registro del número en el portfolio nuevo; lo anterior salió por el portfolio viejo). Meta cobra por mensaje ENTREGADO → el volumen facturado es menor que los "sent" de nuestros logs. `WHATSAPP_WABA_ID` opcional (default `1038950559044032`). | front invoke (internal) | sí | Meta · `WHATSAPP_TOKEN` |
| **change-plan** | Upgrade de plan pago→pago más caro con **prorrateo real**: `subscriptions.update` sobre la sub existente (`always_invoice` + `error_if_incomplete`) → cobra SOLO la diferencia con la tarjeta guardada, sin redirect. Deja `plan_id` en el metadata de la sub (el webhook lo confirma) y actualiza el tenant + hermanos del owner. Valida que el caller sea owner/admin del tenant (users_tenants vía users.auth_user_id, si no 403) — cobra off-session, sin este check cualquier user podía cobrarle a otro tenant. Usa el `billingPeriod` pedido (si cambia el período, Stripe cobra el período nuevo completo − lo no usado; mismo plan a período más largo también cuenta como upgrade). Con `preview: true` devuelve el monto exacto (`invoices.createPreview`) sin cambiar nada. Responde `no_active_subscription`/`not_an_upgrade`/`subscription_not_active`/`plan_item_not_found` → el front cae a `create-checkout-session`. ⚠️ PRICE_MAP duplicado de create-checkout-session: mantener sincronizados. Acepta `credits` (créditos de IA en la misma factura, ver `_shared/credit-pack.ts`). | front invoke (plan-checkout `pay()`) | sí | Stripe · `STRIPE_SECRET_KEY`, `SERVICE_ROLE` |
| **update-catalog-slots** | Compra de catálogos adicionales sobre la sub activa (`subscriptionItems.create/update`, `always_invoice` + `error_if_incomplete`). Período del addon según `recurring` del precio del plan. Solo owner/admin. Errores claros en `error` (402 tarjeta, 400 sin plan). | front invoke (new-catalog) | sí | Stripe · `STRIPE_SECRET_KEY`, `SERVICE_ROLE` |
| **referral-payouts-slack** | Avisos del programa de referidos a Slack #referidos: `{event:'requested', payout_id}` desde el trigger `trg_referral_payout_notify` (solo solicitudes en efectivo de < 15 min; sin datos bancarios) y `{event:'weekly'}` desde el cron `referral-payouts-weekly` (viernes 8:00 Caracas, resumen de lo que toca pagar). | trigger + pg_cron | no | Slack · `SLACK_REFERRALS_WEBHOOK` (fallback `SLACK_PAYMENTS_WEBHOOK_URL`) |
| **stripe-webhook** | Webhook de Stripe (firma verificada): checkout completado (alta/upgrade), subscription updated/deleted (updated toma `metadata.plan_id` para upgrades vía `change-plan`; deleted = churn → plan a `gratis` + `previous_plan_id`), invoice succeeded/failed (retries + emails). Califica referidos y registra el 15% de cada pago real como comisión en efectivo del referente (`referral_commissions`), manda Discord + email (SES principal, fallback MailerSend/Resend). **Crítico — no editar a ciegas.** | webhook Stripe | no (firma) | Stripe · SES · Discord · `STRIPE_WEBHOOK_SECRET`, `AWS_SES_*`, `DISCORD_PAYMENTS_WEBHOOK_URL` |
| **stripe-connect-onboard** | Stripe Connect (CAT-163): el dueño de la tienda crea su cuenta conectada (tipo Standard vía controller properties: dashboard completo, pérdidas y comisiones de la tienda) + Account Link. Acciones `onboard` / `sync` / `set_enabled`. Solo `users_tenants.role='owner'`, solo países `US/MX/BR`. | panel (Editar catálogo → Pagos) | sí | Stripe · `STRIPE_CONNECT_SECRET_KEY` |
| **stripe-connect-checkout** | Checkout Session (direct charge, header `Stripe-Account`) para pagar una orden del catálogo con tarjeta. Monto desde `orders.total_usd` en la moneda de referencia del catálogo; reusa la sesión abierta; marca `orders.payment_status='pending'`. | checkout público (anon) | no | Stripe · `STRIPE_CONNECT_SECRET_KEY` |
| **stripe-connect-webhook** | Webhook de Connect (eventos de cuentas conectadas), SEPARADO del de suscripciones. `account.updated`, `checkout.session.completed/async_*/expired`, `charge.refunded`, `charge.dispute.created`, `account.application.deauthorized`. Idempotente por `stripe_connect_events`. | webhook Stripe (Connect) | no (firma) | `STRIPE_CONNECT_WEBHOOK_SECRET`, `STRIPE_CONNECT_SECRET_KEY` |
| **wa-webhook** | Webhook del CRM de WhatsApp (modelo BSP): mensajes entrantes de clientes, `smb_message_echoes` (espejo de lo que el comerciante responde desde su app en coexistencia), `history` (importación del historial, dedupe por wamid) y `smb_app_state_sync` (nombres de contactos). Descarga media entrante a Storage (`chat-media/`). Rutea al tenant por `phone_number_id` y guarda ese `phone_number_id` en `chats.channel_account_id` (un chat por número; Avisos usa el pnid de avisos). **Workflows de la plataforma**: (a) entrantes al número de AVISOS (sin fila en `whatsapp_accounts`) → bandeja de soporte tenant 6 + auto-respuesta 1×24h (dedupe `wa_notify_autoreplies`) apuntando al número de soporte; (b) **bot de triaje del número de SOPORTE** (pnid `1011157635415699`, +58 422-0240947): al escribir un cliente manda menú de 3 botones interactivos (Tengo un problema / Pagar o renovar / Otra consulta) solo si el negocio no envió nada en 24h en ese chat (no interrumpe conversaciones activas + dedupe natural); al elegir responde el mensaje canónico + nota interna `🤖 Triaje` para el agente. Si lo último que envió el negocio fue el cierre por inactividad (prefijo de `wa-support-close`), el menú se re-muestra aunque no hayan pasado 24h — pero SOLO si el mensaje parece un saludo corto («hola», «buenas»…, ≤25 chars): una respuesta contextual tras el cierre pasa directo al agente sin menú. **Flujo VE "adquirir plan"**: si un número +58 manda el CTA de la landing/checkout ("…adquirir el plan X…"), en vez del menú se le ofrecen botones *Pago móvil* / *Transferencia*; al elegir se le mandan los datos reales (constantes `VE_PAGO_MOVIL` / `VE_TRANSFERENCIA`) + monto en Bs = USD del CTA × tasa `bcv_rates` (cron 4h), y nota interna con plan/método para que el agente verifique el comprobante y active. (c) **bot de gestión de tienda** (CAT-78): si quien escribe al número de AVISOS está en `wa_bot_links` o manda «Vincular 123456», el mensaje NO va a soporte: se reenvía a `wa-store-bot`. Apagar: `WA_SUPPORT_BOT=off`; pnid override `WA_SUPPORT_BOT_PNID`. | webhook Meta | no (GET verify token + firma `WA_APP_SECRET`) | Meta · `WA_WEBHOOK_VERIFY_TOKEN` |
| **wa-assistant-launch** | Anuncio del Asistente WhatsApp (2026-10-22): plantilla MARKETING `wa_assistant_launch` + correo SES. Acciones setup/status/audience/test/send; audiencia en RPC `marketing_launch_audience`, envíos en `marketing_sends` (sin repetir). | pg_net manual (`x-webhook-secret` = Vault `wa_launch_secret`) | no | Meta `WHATSAPP_TOKEN` · SES · S3 |
| **send-newsletter** | Newsletter de novedades (CAT-97, 2026-11-02): mensual (día 1) y semanal (domingos). Contenido en `newsletter_issues` (secciones "🚀 Nuevas funcionalidades" con imagen opcional por novedad y "🔧 Ajustes y mejoras" en líneas cortas; panel interno → Newsletter: editar, subir imágenes a cdn `newsletter/`, vista previa, prueba, Aprobar, Enviar). Solo envía números `approved`; audiencia en RPC `newsletter_audience` (tiendas activas, sin rebotes permanentes/quejas/bajas, ni buzones llenos: 3+ `MailboxFull` en 60 días sin ninguna entrega en 30), envíos en `marketing_sends` (campaign `newsletter_<id>`), bajas en `newsletter_unsubscribes` (link HMAC + List-Unsubscribe one-click). Cron `auto_draft` arma el BORRADOR con Claude desde los commits de main en GitHub (repo público) y manda prueba a Nicolas. | panel (JWT admin interno) · pg_cron (`x-webhook-secret` = Vault `newsletter_cron_secret`) · link de baja | no | SES · Anthropic · GitHub API |
| **wa-store-bot** | CAT-78 (beta): bot de WhatsApp para DUEÑOS de tienda en el número de AVISOS. Agente Claude (`WA_BOT_MODEL`, default `claude-opus-5-5`, effort low) con tools scopeadas al tenant: buscar/crear/editar/eliminar productos (fotos del chat → S3 `multimedia/wa_*`), ajustar precios en lote (con confirmación), categorías, consultar órdenes, gastos y facturas de proveedores (`list_expenses`, `create_expense` con la foto o el PDF de la factura adjunto, `update_expense` para marcar pagada, `delete_expense`; permiso de equipo `gastos`) (solo lectura: cambiar estado dispara el trigger de WhatsApp al cliente y el stock, por eso queda en el panel). Notas de voz vía fal whisper. Vínculo: el panel (card en Inicio, solo tiendas beta) pide `create_code` → código de 6 dígitos 15 min en `wa_bot_link_codes` → el dueño manda «Vincular 123456» → `wa_bot_links` (teléfono único → 1 tienda). Memoria corta en `wa_bot_sessions` (16 turnos + fotos pendientes vía RPC `wa_bot_push_photo`), uso/tokens en `wa_bot_usage`. 1 crédito de IA por mensaje (`spend_ai_credits`, refund si falla). Abierto a todas las tiendas desde 2026-10-22 (`isWaBotEnabled` en core). **Documentos**: `send_report` (ventas/inventario en PDF, Excel o Google Sheets, `reports.ts`) y `send_order_invoice` (factura/recibo de una orden en PDF, mismo diseño que el panel, en la moneda del catálogo o todo en Bs con la tasa guardada en la orden o la actual; `invoice.ts`). Ambos se mandan como documento SOLO al chat del dueño vinculado (`sendDocument`). **Sugerencias**: `suggest_assistant_improvement` (`support-feedback.ts`) GUARDA cada pedido en `wa_assistant_requests` y avisa a #soporte por `SLACK_SUPPORT_WEBHOOK`; una tarea diaria las implementa y abre PR (ver `wa-assistant-improvements.md`). **Catálogo e inventario (2026-12-07)**: `show_prices`/`show_stock` en `update_store_settings`, `unlimited_stock`, `update_category`/`delete_category`, filtro `no_category`, `reorder_catalog` (RPC `wa_bot_reorder_products`), `update_stock` (carga masiva desde planilla), `get_inventory_value`, `get_stock_history` (`tenant_audit_log`) y `send_catalog_qr`. **2026-12-09**: `change_catalog_link` (slug, mismas reglas que `change_tenant_slug`) y `get_catalog_visits` (PostHog: visitas y productos más vistos vía evento `product_viewed`; usa `POSTHOG_PERSONAL_KEY`). **2026-12-13**: `get_metrics` con `by_category`/`category_id` y `from_date`/`to_date`; ofertas en variantes (`bulk_edit_products.discount_amount`/`discount_percent`, `price_promotional` también a variantes vía `originalPrice`, `original_price` por variante en `update_product`) y `adjust_prices` ajusta variantes. Staging para probarlo sin tocar producción: `wa-store-bot-staging` (ver el mismo doc). ⚠️ 2026-12-01: la v40 desplegada tenía código que no estaba en git; se sincronizó. Antes de deployar, compará con `get_edge_function` para no pisar cambios hechos fuera del repo. | wa-webhook (`x-internal-secret` = service-role) · panel (JWT owner/admin) | no (auth propia) | Anthropic · Meta `WHATSAPP_TOKEN`/`WHATSAPP_PHONE_NUMBER_ID` · `FAL_KEY` · S3 · PostHog `POSTHOG_PERSONAL_KEY` |
| **inbox-agent** | CAT-221 v2 (2026-12-04): agente IA configurable por tienda para la bandeja de chats (WhatsApp / Instagram; TikTok luego), solo planes Avanzado/Enterprise. Config en `inbox_agents` (personalidad, rasgos, largo, emojis, lectura de imágenes, estado de pedido, canales, `enabled`), biblioteca en `inbox_agent_knowledge`, escenarios de transferencia en `inbox_agent_handoffs` (fijos `payment_proof`/`asks_human`/`frustrated` + sugeridos + propios `custom_<id>`, con pregunta previa opcional), log en `inbox_agent_log` (con 👍/👎). Claude (`INBOX_AGENT_MODEL`, default `claude-sonnet-5-5`) con tools `search_products` (por palabra sobre `search_blob`, sin plurales), `get_product`, `get_order_status` (fuera de prueba solo si coinciden los últimos 8 dígitos del teléfono) y `handoff_to_human`. Hoy solo `action:"simulate"` (paso Probar del onboarding: no envía nada, 0 créditos, tope `INBOX_AGENT_TEST_DAILY_MAX`=150/día). **Fase 2 pendiente** (requiere OK de Nicolas): entrada real desde wa-webhook/ig-webhook respetando `chats.agent_enabled` y `chats.agent_hold_until` (RPC `inbox_agent_hold`, el composer lo renueva cada 5 s mientras hay texto), créditos vía `spend_ai_credits` (1 crédito = US$0,01), handoff apaga el agente en el chat. **Tienda de soporte (tenant 6, `SUPPORT_TENANT_ID`)**: su cerebro es Otto (`wa-support-agent`, PR #214); el paso Probar se reenvía a `wa-support-agent` `{simulate:true}` y en la fase 2 el pnid de soporte `1011157635415699` queda FUERA de inbox-agent (lo enruta `handleSupportBot`). Otto lee `inbox_agents`/`inbox_agent_knowledge`/`inbox_agent_handoffs` del tenant 6 y respeta `agent_enabled`/`agent_hold_until`. **Instagram/TikTok (v6, 2026-12-07)**: `action:"inbound"` (secreto interno = service role) — ig-webhook y tiktok-webhook lo llaman fire-and-forget por cada DM entrante (no echo); responde 202 y en segundo plano: solo tenant 6, allowlist `INBOX_AGENT_CHAT_ALLOWLIST` (default `6911,8118` = cuentas personales de Nicolas; `*` = todos), respeta `agent_enabled`, debounce 7 s, espera `agent_hold_until` hasta 90 s, toma el mensaje de forma atómica (`chats.agent_replied_to`, TikTok a veces entrega el webhook dos veces), pide a Otto `{reply_only:true, chatId}` y envía DIRECTO por la Graph API de IG / TikTok Business API con el token del tenant (no vía `ig-send`/`tiktok-send`: esas autorizan por RLS con el JWT de un miembro y rechazan la service role con "chat lookup failed") (TikTok: burbujas unidas en un solo mensaje por el tope de 10/48 h; IG corta a 1000 caracteres). Cada envío se loguea en `inbox_agent_log` (errores como tool `send_error`). **WhatsApp de Customer Success (v8, 2026-12-11)**: el trigger de BD `cs_wa_inbound_agent` (AFTER INSERT en `chat_messages`; mensaje del cliente en un chat tenant 6 con `channel_account_id`=`1543800455484147`, `agent_enabled` no false; ignora auto-respuestas de WhatsApp Business con `cs_wa_looks_auto_reply` y frena si ya hubo 4+ respuestas en 15 min) llama `action:"inbound"` con `x-webhook-secret` = Vault `customer_success_webhook_secret`. Mismo flujo con Otto, sin allowlist, y envía por la Cloud API con el token de esa cuenta. No responde si en las últimas 24 h hubo un mensaje propio que no sea de Otto (`inbox_agent_log`/`wa_support_ai_log`) ni una plantilla de cs-followups (lo está atendiendo una persona). Marca el mensaje como leído y muestra "escribiendo…" antes de cada burbuja. Apagar: secret `INBOX_AGENT_CS_WA=off`. | panel (JWT de miembro) | no (auth propia) | Anthropic |
| **wa-support-close** | Cierre por inactividad (estilo Zinli) de las conversaciones del número de SOPORTE (tenant 6): cada 10 min (pg_cron job `wa-support-close-10min` → `net.http_post`) busca chats sin actividad hace ≥30 min (`WA_SUPPORT_CLOSE_AFTER_MIN`) pero con último mensaje del cliente dentro de 20h (margen sobre la ventana de 24h) y envía "Esta conversación se cerró por inactividad ⏳ … escribí «hola»". Solo cierra sesiones atendidas ÚNICAMENTE por el bot (todo is_mine matchea `BOT_MESSAGE_PREFIXES` — ⚠️ sincronizar al cambiar copys del bot) y donde el bot tuvo la última palabra: si un humano participó o el cliente quedó esperando respuesta, no se cierra (feedback moto Fox 2026-08-26). El prefijo del mensaje es el marcador que `wa-webhook` usa para re-abrir con el menú — ⚠️ mantenerlos sincronizados. Dedupe: si el último mensaje ya es el cierre, no repite. Opts de prueba: `dryRun`, `closeAfterMin`, `onlyChatId`. | cron (10 min) | no (`x-webhook-secret` = `WA_SUPPORT_CLOSE_SECRET`) | Meta (token tenant 6) · `WA_SUPPORT_CLOSE_SECRET` |
| **wa-onboard** | Cierra el Embedded Signup: intercambia el `code` por token del comerciante (server-side, `FB_APP_SECRET`), suscribe la app a la WABA y upsertea `whatsapp_accounts` (onConflict `phone_number_id`). | front invoke | sí | Meta · `FB_APP_SECRET` |
| **wa-send** | Envía la respuesta del agente por Cloud API con el token DEL tenant, **por el número donde llegó el chat** (`chats.channel_account_id`, ver database.md › Varias cuentas por canal) (texto/imagen/documento, replies citadas). RLS del chat = autorización. 409 si el tenant no tiene número (modo demo → insert directo). | front invoke | sí | Meta (token por tenant en DB) |
| **wa-templates** | CRUD de plantillas del tenant contra la Graph API (list/create con ejemplos de variables/delete). | front invoke | sí | Meta (token por tenant) |
| **wa-transcribe** | Transcribe notas de voz del chat (Whisper vía fal.ai) → `chat_messages.transcript`. Idempotente (re-pedir es gratis). Gateada por créditos IA (1). | front invoke | sí | fal.ai · `FAL_KEY` |
| **ig-webhook** | Webhook de Instagram (Instagram Login, app CatalogoHoy-IG 1454226360079154): DMs entrantes, `is_echo` (respuestas desde la app de IG), `read` (✓✓ azul). Rutea por IGSID → `social_accounts` → tenant; chats con `channel='instagram'`. Media re-hospedada en S3. Avisa a `inbox-agent` (`action:"inbound"`) por cada DM entrante. | webhook Meta | no (verify token + firma) | Meta · `IG_APP_SECRET`, `IG_WEBHOOK_VERIFY_TOKEN` |
| **ig-send** | Respuesta del agente por Instagram DM con el token del tenant (`social_accounts`). Ventana 24h (sin plantillas), texto ≤1000 chars, imagen por URL. | front invoke | sí | Meta (token por tenant) |
| **ig-oauth** | Conexión del comerciante vía Instagram Login: POST (JWT manual) devuelve la URL de autorización con `state` HMAC; GET (redirect de IG) cambia code→token largo (60 días), upsertea `social_accounts` y suscribe webhooks. Redirect fijo server-side → sin problema de dominios por cliente. | front invoke + redirect IG | no (JWT manual en POST) | Meta · `IG_APP_ID`, `IG_APP_SECRET` |
| **tiktok-webhook** | Webhook de TikTok Business Messaging (repo sincronizado con prod v32 el 2026-12-07; antes el repo tenía un stub viejo). Envoltorio `{event, user_openid, content:"<json>"}`, solo `im_receive_msg`/`im_send_msg`; rutea por business open_id → `social_accounts` (channel='tiktok') → tenant; chats `channel='tiktok'`, `external_user_id`=conversation_id; echo = `from_user.role=BUSINESS_ACCOUNT`. Avisa a `inbox-agent` (`action:"inbound"`) por cada DM entrante. ⚠️ Firma aún sin verificar y loguea payload crudo en `_debug_logs`. Reglas del canal: cliente escribe primero, ventana 48 h, máx 10 msgs/ventana. | webhook TikTok | no (firma pendiente) | TikTok Business API |
| **send-credit-reminders** | CAT-79: recordatorios de cobranza de órdenes a crédito. Cron diario `send-credit-reminders-daily` (12:00 UTC = 08:00 VE) → escanea `orders.status='credit'`, detecta vencidas (cuota impaga con `dueDate` pasada en `credit_installments`, o antigüedad > `users.credit_reminder_days` si no hay cuotas) y manda al dueño UN email por tienda (SES, shell branded) + push best-effort vía `send-push-notification`. Anti-spam: `orders.credit_reminded_at` (cooldown 7 días, máx 10 filas por email). Respeta `users.notify_credit_reminders` (opt-out en Perfil → Notificaciones). Montos según la config de moneda del catálogo (`tenant_currency_config` + `exchange_rates`: dual "$X / Bs. Y", solo Bs o solo referencia). State-driven: sin tabla cola; al cobrar (status→completed) sale sola. | cron diario | no (`x-webhook-secret`) | SES `AWS_SES_*` · `PUSH_WEBHOOK_SECRET` |
| **send-customer-credit-reminders** | Complemento PAGO `wa_credit_reminders` ($10/mes fijo desde 2026-11-14; antes $6, no cubría el costo de Meta con avisos diarios ≈ $9–12/1.000 msgs; pedido de Motofox): cobranza automática por WhatsApp al CLIENTE FINAL. Cron `send-customer-credit-reminders-daily` (13:00 UTC = 9 a.m. VE). Solo tiendas con `tenant_addons` vigente + `customer_reminder_settings.enabled` + plan pago. Agrupa órdenes `status='credit'` por teléfono → UN mensaje por cliente con el total; vence = primera cuota impaga o (sin cuotas) fecha + `start_after_days`; avisos: `remind_before_days` antes, el día que vence y luego cada `every_days` (1 = diario), máx. 1/día por cliente, fechas en hora VE (`orders.customer_reminded_at`); tope 1.000/30 días por tienda; respeta `customer_reminder_optouts`. Plantilla UTILITY `credit_reminder_auto` (botón quick-reply payload `STOP_CR:<tenantId>` → `wa-webhook` guarda la baja y, si el cliente escribe otra cosa, le responde con el WhatsApp de la tienda). Fallback a `credit_payment_reminder` si la plantilla no está APPROVED. Log `whatsapp_notification_logs.template_type='credit_reminder_auto'`. Body de prueba: `{tenantId, dryRun, onlyPhone, ignoreCooldown}` · `{action:'template_setup'|'template_status'}`. El complemento se activa a mano en el panel interno (detalle del catálogo → +1 mes / +1 año, RPC `admin_set_tenant_addon`). | cron diario | no (`x-webhook-secret`) | `WHATSAPP_TOKEN` · `WHATSAPP_PHONE_NUMBER_ID` |
| **send-expense-reminders** | Gastos y facturas: avisa al dueño de facturas de proveedores POR PAGAR que vencen en ≤2 días o ya vencieron (máx. 30 días atrás). Cron `send-expense-reminders-daily` (12:30 UTC; el secret lo lee del Vault `expense_reminders_cron_secret`). UN email por tienda (SES, layout de marca) + UN WhatsApp con el template de plataforma **`expense_due_reminder`** (vars: nombre, "1 vencida y 2 por vencer", tienda; se crea y consulta con `{action:"template_setup"|"template_status"}`). Anti-spam: `tenant_expenses.due_reminded_at` / `overdue_reminded_at` (el trigger las limpia si cambia `due_date`). Respeta `users.notify_expense_reminders`. `?dry=1` no envía ni marca. | cron diario | no (`x-webhook-secret` = Vault `expense_reminders_cron_secret`, leído con la RPC `_expense_reminders_cron_secret`, solo service_role) | SES `AWS_SES_*` · `WHATSAPP_WEBHOOK_SECRET` |
| **send-trial-ending-reminders** | Fin de la prueba gratis sin tarjeta: avisa 3 días antes (`d3`) y 1 día antes (`d1`) — días en hora VE. `d0` y `ended` se quitaron del cron el 2026-12-23 (solo se pueden forzar con `stage`). Email SES (layout de marca) + WhatsApp directo a la Cloud API con las plantillas UTILITY `trial_ending` / `trial_ended` (se crean/consultan con `{action:"template_setup"|"template_status"}`, log en `whatsapp_notification_logs`) + push vía `send-push-notification` (route `/admin/plans`). Candidatos: RPC `trial_reminder_candidates`; idempotencia por canal en `trial_reminders`. Respeta `users.notify_plan_expiry`. Prueba: `{tenantId, stage, dryRun}`. | cron diario 13:00 UTC | no (`x-webhook-secret` = Vault `plan_expiry_webhook_secret`) | SES · `WHATSAPP_*` · `PUSH_WEBHOOK_SECRET` |
| **send-order-action** | CAT-80: acciones del menú ⋯ de Órdenes hacia el CLIENTE FINAL por WhatsApp, desde el número de la PLATAFORMA. `notify` → plantilla `credit_payment_reminder` (recordatorio de pago, órdenes credit/pending); `invoice` → plantilla `order_invoice` con **header DOCUMENT** (el PDF real de la factura, generado por el front con jsPDF y subido a Storage `invoices/{tenant}/`); `setup` → crea/edita las plantillas en la WABA (Upload API p/el header_handle de ejemplo). Auth: JWT del usuario + membresía REAL (users_tenants/team_members — la RLS de orders es abierta) + **gate plan pago** (`tenants.plan_id != 'gratis'` — el costo Meta lo paga la plataforma). Montos según config de moneda (dual/Bs/referencia). Log a `whatsapp_notification_logs`. | front invoke (menú ⋯) + setup por secret | no (JWT manual / `x-webhook-secret`) | Meta · `WHATSAPP_*` |
| **cs-followups** | CAT-214: seguimiento de Customer Success por WhatsApp desde el número personal de Nicolás Soto (+58 414-4893123, tenant 6, pnid `1543800455484147`, WABA `1150185004543277` en el portafolio no verificado "CatalogoHoy Support" (la conexión del 2026-12-07, pnid `1521400934390973`, se borró: sus plantillas aprobadas quedaron en la WABA vieja `40458931683755291` y no sirven para el número nuevo), coexistencia; token en `whatsapp_accounts`). Plantillas en esa WABA: `cs_asesor_bienvenida_v4` (10 min tras terminar el onboarding, ≤48 h), `cs_registro_incompleto_v4` (MARKETING: Meta clasificó como marketing todas las versiones del aviso de registro incompleto, incluso la redactada como estado de cuenta) (1 h tras el registro sin terminar el onboarding, ≤72 h), `cs_primer_producto_v4` (24 h tras el onboarding sin productos, ≤7 días). Candidatos: RPC `cs_followup_candidates(p_cs_account)` (tiendas de los últimos 8 días, WhatsApp del registro `store_whatsapp` o `users.phone`, `lead_replied` = el lead ya escribió a ese número → no más automáticos). `tenants.onboarding_completed_at` lo pone el trigger `on_onboarding_finished_set_completed_at` (tiendas anteriores quedan NULL y no reciben bienvenida). Plantilla por paso: la `_v4` (sin emojis) si está aprobada, si no la `_v3` aprobada (`pickTemplates`). Pasos activos: env `CS_ENABLED_STEPS` (default solo `welcome_advisor`). Excluye demos y teléfonos a los que ya escribimos desde esa cuenta (`we_contacted`, p. ej. a mano desde "Nuevos registros"). Cron `cs-followups-live` (pg_cron, :05/:20/:35/:50, `{live:true,limit:60}`). `{welcomeBacklog:true,live:true,limit}` = bienvenida única a los últimos registros que terminaron el onboarding. Reglas: 6 a.m.–9 p.m. VE, 1 aviso por teléfono cada 20 h (la bienvenida no cuenta), ledger `customer_success_sends` `cs_wa_<step>:<tenantId>`. Cada envío queda en la bandeja de soporte (tenant 6). **Respuestas de los leads (2026-12-11)**: las contesta Otto por el mismo número vía inbox-agent (trigger `cs_wa_inbound_agent` en `chat_messages`), salvo que una persona ya haya escrito en el chat en las últimas 24 h. Body: `{action:"template_setup"\|"template_status"}` · `{action:"test",step,phone}` (solo `CS_TEST_PHONES`) · `{dryRun:true}` · `{live:true}` (cron) · `{backlog:true,since}` (envío único a registros incompletos, RPC `cs_onboarding_backlog`: excluye demos y dueños con otra tienda ya configurada). | cron (cuando se encienda) | no (`x-webhook-secret` = Vault `customer_success_webhook_secret`) | Meta (token de la cuenta CS) |
| **wa-template-status** | Solo-lectura: estado de aprobación de plantillas de la WABA de la plataforma (`?names=a,b`). Para monitorear reviews de Meta sin entrar al Business Manager. | server-to-server | no (`x-webhook-secret`) | Meta · `WHATSAPP_TOKEN` |

## Edge functions deployadas pero NO en el repo

`send-weekly-report` (cron domingos), `new-lead-discord` (notificación de lead nuevo),
`send-order-notification`. El `stripe-webhook` en prod puede diferir del repo. **No las
edites a ciegas**; el repo puede estar atrás de prod.

## Triggers / RPCs de negocio (en prod, ver `database.md`)

- **Créditos**: `ensure_ai_credits`, `spend_ai_credits` (atómica, FOR UPDATE, devuelve -1 si
  no alcanza), `refund_ai_credits`, `add_purchased_credits`, `reset_due_ai_credits` (cron
  diario), `sync_ai_credits_on_plan_change` (trigger en `tenants` AFTER UPDATE OF plan_id →
  acredita al subir de plan; defensivo, nunca bloquea el cambio de plan).
- **Anuncios por usuario autenticado**: tabla `user_announcement_views(auth_user_id,
  announcement_key)` + `has_seen_announcement` / `mark_announcement_seen` (SECURITY DEFINER,
  keyean por `auth.uid()`). El modal de IA en Home usa la clave `ai_v1`. **Antes** se guardaba
  en `users.seen_announcements text[]`, pero eso dejaba fuera a los miembros de equipo (no
  tienen fila en `public.users`) → el modal les reaparecía siempre. La migración
  `announcement_views_by_auth_uid` backfilleó los vistos previos.
- **Discord lead on verify**: `notify_new_lead` (trigger en `users_tenants`, solo si el correo
  ya está confirmado) + `notify_lead_on_email_confirm` (trigger en `auth.users` AFTER UPDATE
  OF email_confirmed_at). Así notifica una sola vez, en el momento correcto según el toggle.

## Integraciones externas (dónde se configuran)

| Servicio | Para qué | Dónde |
|---|---|---|
| **Supabase** | Postgres + Auth + Storage + Edge Functions | `core/providers/supabase` · proyecto `yvkurjivijnhliofmfmj` |
| **Stripe** | Planes/suscripciones, packs de crédito, cupones | edge functions de Stripe + public key en env |
| **Anthropic (Claude)** | Mejorar texto (Haiku 4.5) + mapear Excel (Sonnet) | edge functions · `ANTHROPIC_API_KEY` |
| **fal.ai** | Generar/quitar fondo/segmentar imágenes | `fal-ai-images` · `FAL_KEY` |
| **PostHog** | Analíticas (HogQL) | `core/providers/posthog` + `posthog-analytics` |
| **Meta Pixel** | Tracking (solo prod) | `core/providers/meta-pixel` |

### Meta Pixel + Conversions API (dos píxeles distintos)

- **Píxel propio de CatalogoHoy** (`965941839155879` "CatalogoHoy Plataforma", business CatalogoHoy): landing + auth + backoffice de la app + CAPI.
  ⚠️ En la app principal SOLO carga en rutas de la plataforma (`isPlatformUrl` en `meta-pixel.ts`: /admin, /pos,
  /onboarding, /bienvenida, rutas de auth de la app nativa…; en `auth.*` todo cuenta). En el storefront público de las
  tiendas ni se inicializa (antes mandaba ~3.000 PageView/día de compradores de las tiendas y ensuciaba audiencias).
  Es el único conectado a la cuenta publicitaria "Catalogo Hoy Ads" (1735904534047229). Hasta 2026-11-15 la app usaba
  `2650734015311155` (business personal, sin conexión a la cuenta publicitaria): los anuncios nunca vieron registros ni pagos.
  Funnel de la plataforma. Browser: `PageView`, `CompleteRegistration`, `InitiateCheckout`, `Purchase`
  (solo pago de plan por Pago Móvil → WhatsApp; también server-side vía `platform-capi`).
  Los pedidos de catálogos públicos NO van a este píxel (decisión de Nicolas 2026-11-15).
  Advanced matching manual (2026-12-18, para subir la calidad de coincidencia ~6/10): `MetaPixelService` sigue la
  sesión de Supabase, lee `users` (email, phone E.164, name, last_name, country_code) + auth uuid como `external_id`,
  normaliza igual que el server, hashea SHA-256 en el navegador y hace `fbq('init', pixel, userData)` (y re-`init`
  si llega después). Cache solo de hashes en `localStorage.ch_meta_ud` (se borra en SIGNED_OUT). Nunca va a los
  pixels de las tiendas. `InitiateCheckout` del checkout de planes también sale por `platform-capi` (mismo eventID).
  Los eventos de adquisición `Purchase` incluyen `custom_data.purchase_source`: `stripe`, `app_store`, `google_play`, `revenuecat_other` o `pago_movil_whatsapp` (clic hacia WhatsApp). La CAPI registra el origen y el identificador del evento cuando Meta confirma la recepción.
  Server-side (`_shared/meta-platform-capi.ts`, secret `META_PLATFORM_CAPI_TOKEN`; sin secret = no-op):
  - `CompleteRegistration` → edge fn `platform-capi` (verify_jwt **false**: valida JWT o `x-webhook-secret` adentro).
    eventID fijo `CompleteRegistration-<auth uuid>` en el signup web y en el server → dedup.
    Server: trigger `trg_meta_platform_signup` (users_tenants, primer catálogo owner) → `platform-capi` modo `signup`
    (secreto Vault `meta_capi_webhook_secret`, descarta cuentas >24 h, action_source `system_generated`). Cubre Google,
    app nativa y apps viejas que no disparan el evento del navegador.
    Datos del navegador para ese evento: el signup web y el onboarding (`/onboarding`, `/bienvenida`, una vez por
    sesión) llaman `platform-capi` con `eventName: "MatchData"` (+ `fbp`/`fbc`); la fn guarda IP, user agent,
    fbp, fbc y URL en `auth.users.app_metadata.meta_match`. El modo `signup` los usa y, si
    hay user agent, manda `action_source: website`; si no (app nativa), queda `system_generated`.
    Desde 2026-12-21: el panel manda MatchData una vez por día para CUALQUIER cuenta ("último navegador
    visto"), y si una cuenta nueva ya tiene catálogo cuando llegan los datos (el trigger casi siempre sale
    antes: solo ~30% de los registros server-side traían IP), `platform-capi` reenvía el
    `CompleteRegistration` con el mismo event_id y los datos completos (una vez, flag `meta_match.regResent`).
    **Ojo (2026-12-30):** Meta se queda con el PRIMER envío server-side de un event_id y descarta los
    siguientes, así que ese reenvío no servía (Registro seguía con IP/UA en ~60%). Ahora el modo `signup`, si
    todavía no hay user agent, responde enseguida y espera 90 s en segundo plano (`EdgeRuntime.waitUntil`):
    si en ese rato llega MatchData sale primero el reenvío con los datos completos; si no, sale igual como
    `system_generated`. `regResent` se marca en cualquier envío con navegador (signup web directo, trigger o
    reenvío) y los demás caminos no repiten. El signup web llama `MetaPixelService.identifyUser()` antes del
    evento del navegador, para que lleve external_id/email (antes salía sin perfil: 0% external_id).
    **Desde 2026-12-30 (tarde) el registro cuenta al TERMINAR EL ONBOARDING**, no al crear la cuenta (pedido de
    Nicolas: mandar el evento cuando ya tenemos todos los datos). El navegador lo dispara desde
    `OnboardingComponent.complete()` (identifyUser + trackPlatformConversion, event_id
    `CompleteRegistration-<auth uuid>`); el signup ya no lo manda. Server: trigger `trg_meta_platform_registration`
    en `tenants` (onboarding_step → NULL) reemplaza a `trg_meta_platform_signup` (users_tenants). Ventana de 7
    días, suma ciudad/estado del catálogo, y el reenvío de MatchData solo aplica con onboarding terminado.
    ~68% de las cuentas nuevas terminan el onboarding: el volumen de Registro en Meta baja, pero es más real.
    Los PageView "server" del dataset NO los manda nuestro código (ninguna fn manda PageView): los
    diagnósticos de IP compartida / IPv6 de PageView no se arreglan de nuestro lado.
    `fetchOwnerMatchData` suma ese navegador + ciudad/estado de `tenant_ecommerce_config` → las compras de
    Stripe y RevenueCat llegan con IP/UA/fbp/fbc. `buildUserData` saca el apellido de la última palabra de
    `name` si `last_name` está vacío (casi siempre) y manda `ct`/`st` normalizados (a-z sin acentos).
  - Plan web (`stripe-webhook`): alta nueva = `Purchase` (event_id `plan-<session>`), trial = `StartTrial`,
    primer cobro tras trial = `Purchase` (`trialconv-<sub>`). Cambios de plan/renovaciones no se reportan.
    `create-checkout-session` guarda `_fbp/_fbc`/IP/UA en el metadata de la sesión **y de la suscripción**
    (`meta_*`), así el `trialconv-` (días después) también sale con datos del navegador.
  - Plan en la app (`revenuecat-webhook`): `StartTrial` / `Purchase` (`rc-<event id>`), action_source `other`.
  - Opcional: `META_PLATFORM_PIXEL_ID`, `META_PLATFORM_TEST_EVENT_CODE` (para probar en "Eventos de prueba").
- **Píxel de cada tienda** (`tenant_ecommerce_config.meta_pixel_id`): ViewContent/AddToCart/InitiateCheckout/Lead/Purchase
  vía `trackActiveTenant`; `Lead` + `Purchase` también server-side por la edge fn `meta-capi` (trigger de órdenes,
  event_id `order-<id>` para ambos).
| **Sentry** | Errores + performance (tracing) + session replay | `core/providers/sentry` (`initSentry`/`provideSentry`) · DSN en `env/sentry`. MCP en `.mcp.json`. |
| **WhatsApp (Meta Cloud API)** | Notificaciones de órdenes/plan | `send-whatsapp-*` · `WHATSAPP_*` |
| **Discord** | Webhooks de eventos internos (leads, checkout, pagos) | `notify-checkout-intent`, `stripe-webhook`, `new-lead-discord` |
| **Resend** | ⚠️ RETIRADO — todo email va por AWS SES. Solo queda como último fallback en el helper `deliverEmail` (si faltan `AWS_SES_*`). Los emails de Auth (reset/cambio de contraseña, confirmación) salen por el **SMTP de Supabase Auth** (dashboard → Auth → SMTP), que debe apuntar a `email-smtp.sa-east-1.amazonaws.com`, no a `smtp.resend.com`. | `deliverEmail` (stripe-webhook, send-weekly-report, …) |
| **countriesnow.space** | Estados/ciudades por país | `countries-proxy` |
| **Google** | Workspace (correo @catalogohoy.com), OAuth (login), Search Console (SEO), GA4 (pendiente ID) | ver sección "Google" abajo · DNS en Vercel |

## Sentry (errores + performance + replay)

- **Org `catalogohoy-w0`** (`o4512116099776512`), **tres proyectos** (un DSN por app):
  `sentryDsnCatalogohoy`→`admin-dashboard`, `sentryDsnAuth`→`authentication`,
  `sentryDsnInternal`→`internal`, en `libs/catalogohoy/environments/src/sentry/sentry.ts`.
  Los DSN son **públicos** (van en el bundle, como la key de PostHog) — no son secretos.
- **Init**: `initSentry({ dsn, appName })` en cada `apps/*/src/main.ts` **antes** de
  `bootstrapApplication` (captura errores tempranos). **No corre en dev** (`isDevMode()`) ni si
  el DSN está vacío. Distingue apps por el tag `app`.
- **Providers**: `...provideSentry()` en cada `app.config.ts` → `ErrorHandler` de Sentry
  (envuelto en `ChunkAwareErrorHandler`: recupera ChunkLoadError post-deploy recargando + reporta
  a Slack vía notify-error) + `TraceService` (routing). Vive en `core/providers/sentry`.
- **Features activos**: Error Monitoring, **Logs** (`enableLogs: true`), Session Replay
  (`0.1` sesiones / `1.0` con error, `maskAllInputs`), Tracing (`tracesSampleRate 0.1`).
- **⚠️ `tracePropagationTargets: []` (VACÍO A PROPÓSITO)**: NO adjuntar headers `sentry-trace`/
  `baggage` a las requests. Las edge functions de Supabase tienen un `Access-Control-Allow-Headers`
  FIJO → si se agrega el dominio de Supabase, el browser bloquea el POST en el preflight y rompe
  checkout/IA/créditos. NO agregar dominios acá (ver gotchas.md).
- **`ignoreErrors`**: ruido de WebViews in-app (IG/FB/TikTok) + ResizeObserver.
- **Source maps**: ✅ `scripts/sentry-sourcemaps.mjs` corre como postbuild en `build:catalogohoy`/
  `build:authentication`/`build:internal` (inyecta debug ids, sube, borra los `.map`). Fail-safe.
  Requiere en Vercel: `SENTRY_AUTH_TOKEN` (secreto de la org) — `SENTRY_ORG` default `catalogohoy-w0`
  (override por env). Project slugs = args por build (`admin-dashboard`/`authentication`/`internal`).
- **MCP**: `sentry` (remoto, OAuth) en `.mcp.json` → `https://mcp.sentry.dev/mcp` (scope
  `project:write` → crear proyectos/DSN desde acá).

## Google (correo, login, SEO, analytics) — estado 2026-07-13

> El **DNS de `catalogohoy.com` se maneja en Vercel** (`vercel dns ls catalogohoy.com`).
> Nameservers de Vercel; los registros de Google se agregaron el 2026-07-05.

### Google Workspace (correo @catalogohoy.com)

- DNS ya configurado en Vercel: **MX** `1 smtp.google.com`, **DKIM** `google._domainkey`,
  **TXT** `google-site-verification=pN6QMx…` (verificación del dominio ante Google).
- ⚠️ **SPF pendiente**: el TXT actual es `v=spf1 include:zohomail.com ~all` (resto de la
  config vieja de Zoho) — **no incluye a Google**. Correos enviados por Workspace pueden
  fallar SPF (los salva DKIM, pero conviene arreglarlo): cambiar a
  `v=spf1 include:_spf.google.com include:zohomail.com ~all` (o quitar Zoho si ya no se usa).
  Se puede hacer por CLI: `vercel dns` (rm + add).

### Google OAuth (login/signup)

- Vía Supabase Auth (provider Google). Frontend en `libs/catalogohoy/auth`
  (`complete-google-signup.usecase.ts`, botones en login/signup). Config del provider en el
  dashboard de Supabase (Client ID/Secret de Google Cloud Console).

### SEO / Search Console — quién sirve cada robots/sitemap

| Superficie | robots.txt | sitemap.xml |
|---|---|---|
| **Landing** (`catalogohoy.com`) | estático en `apps/landing/public/` (**rama `landing`**) | estático en `apps/landing/public/` (**rama `landing`**, actualizado 2026-07-09: `/`, `/pricing`, `/features`, `/faq`) |
| **Help** (`help.catalogohoy.com`) | estático en `apps/help/public/` | **autogenerado en build** por `apps/help/scripts/gen-sitemap.mjs` (escanea el `dist/` del SSG). No editar a mano. |
| **Storefronts** (`{slug}.catalogohoy.com` + dominios custom) | **dinámico**: `api/robots.ts` | **dinámico**: `api/sitemap.ts` |

- **Storefronts** (funciones Vercel del proyecto `catalogohoy-dashboard`, rama `main`):
  - `vercel.json` (raíz) reescribe `/sitemap.xml → /api/sitemap` y `/robots.txt → /api/robots`
    (antes del catch-all de la SPA). El robots.txt estático de `apps/catalogohoy/public/` se
    **eliminó** — si se recrea, el filesystem le gana al rewrite y mata la versión dinámica.
  - Resolución de tenant igual que `middleware.ts`: subdominio → slug; otro host →
    `tenants.custom_domain` (apex, sin `www.`). Hosts reservados (`www/auth/help/internal/api/mail`)
    o desconocidos (previews `*.vercel.app`) → robots `Disallow: /` y sitemap 404.
  - Sitemap por tenant: portada + `/product/{id}` de productos **no ocultos**
    (`is_hidden`), con `lastmod` = created_at. Si el catálogo está **cerrado**
    (`tenant_ecommerce_config.is_visible=false`) o el **plan vencido** → solo la portada.
    robots deshabilita `/admin/`, `/checkout`, `/order/`, `/public/`, etc.
  - Usa la **anon key** por REST (todas las tablas necesarias tienen SELECT público).
- **Crawlers** (Googlebot incluido) reciben el HTML de `middleware.ts` (matcher `/` y
  `/product/:path*`) — la SPA no se les sirve. Desde 2026-07-13 ese HTML va **enriquecido
  para SEO**: portada con lista real de productos (nombre, precio, link a `/product/{id}`,
  máx 60) + JSON-LD `Store`/`ItemList`; producto con descripción/foto/precio + JSON-LD
  `Product` con `Offer` (precio, moneda, disponibilidad según `is_sold_out`) → habilita
  resultados enriquecidos en Google. Moneda del JSON-LD: `product_currency`, salvo **VE**
  donde los precios se guardan en la referencia → `display_currency` (ver gotcha de
  moneda). Precio 0 = "sin precio": no se muestra ni lleva Offer.

### Google Search Console

- La verificación **ya está** a nivel dominio (TXT en el DNS) → una propiedad de dominio
  `catalogohoy.com` cubre apex + **todos** los subdominios (storefronts incluidos).
- Sitemaps a enviar en la propiedad: `https://catalogohoy.com/sitemap.xml`,
  `https://help.catalogohoy.com/sitemap.xml` y los de tenants clave
  (ej. `https://catalogohoy.catalogohoy.com/sitemap.xml`). Los dominios custom de clientes
  (ej. `3sxpress.com`) necesitarían su propia propiedad — es del cliente, no nuestra.

### Google Analytics 4

- Propiedad GA4 creada 2026-07-13 — **ID de medición `G-TL9DYGTFED`**.
- Snippet gtag en `apps/catalogohoy/src/index.html` (guard: **no** carga en `/admin` ni en
  localhost). Los page_view de navegación SPA los cubre la "medición mejorada" de GA4
  (history changes).
- Landing: snippet estándar de gtag en `apps/landing/index.html` (**rama `landing`**).
- Convive con PostHog (producto) y Meta Pixel (ads); GA4 es para adquisición/SEO/Google Ads.

## Identidad de contactos de WhatsApp

Los webhooks de WhatsApp pueden omitir el teléfono. El CRM vincula el BSUID de Meta a `chats.external_user_id` dentro del catálogo y canal, guarda el usuario visible en `customer_username` y conserva los alias registrados. Si solo se conoce el BSUID, la respuesta usa el campo `recipient` de Cloud API. La migración `whatsapp_chat_identity` debe estar aplicada antes de desplegar `wa-webhook`.

## Diseño de emails

Todos los emails transaccionales usan el mismo layout de marca que las plantillas de
Supabase Auth: fondo `#eaf1ff`, card blanca radio 12px, logo, título `#16367f`, Arial,
botón `#3e7bfa` radio 8px. Vive como bloque copiado `brandEmail()` / `brandButton()` /
`brandRows()` / `brandSection()` al inicio de cada función (no hay `_shared`: cada función
se deploya sola). Si cambiás el diseño, cambialo en todas.
`stripe-webhook` también (su `emailShell` delega en `brandEmail`).
