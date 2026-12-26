# Mejoras pedidas desde el Asistente de WhatsApp

Cómo llegan, dónde se guardan y cómo se aplican las mejoras que los comerciantes le piden
al asistente de WhatsApp (`wa-store-bot`). Creado el 2026-12-07.

## Flujo

1. El comerciante pide algo que el bot no sabe hacer. El modelo llama a la tool
   `suggest_assistant_improvement` (`supabase/functions/wa-store-bot/support-feedback.ts`).
2. La tool **guarda** la solicitud en `public.wa_assistant_requests` (status `pending`) y
   además publica "Mejora solicitada desde WhatsApp · Tienda #N" en Slack #soporte
   (`SLACK_SUPPORT_WEBHOOK`, best effort, `slack_sent`).
   - Antes del 2026-12-07 solo iba a Slack: nadie las leía y se perdían. Las 19 anteriores
     se recuperaron de `wa_bot_messages.debug->tools` y se cargaron en la tabla.
3. La **tarea programada diaria** "Mejoras del asistente de WhatsApp" (Claude, decisión de
   Nicolas: abrir PR, no desplegar sola) toma las `pending`, agrupa duplicados
   (`group_key`, `duplicate_of`), implementa las que son claras, las prueba en staging con
   la tienda demo y abre un PR con video. Las grandes o con decisiones de producto pasan a
   `needs_review` y se le preguntan a Nicolas.
4. Al mergear y desplegar, las solicitudes del PR pasan a `done` con `pr_url`.

## Tabla `wa_assistant_requests`

| columna | uso |
| --- | --- |
| `tenant_id`, `summary` | tienda y pedido (sin teléfonos, correos ni links: se enmascaran) |
| `message_id` | `wa_bot_messages.id` del turno, si se conoce |
| `status` | `pending` · `in_progress` · `done` · `duplicate` · `needs_review` · `rejected` |
| `group_key` | clave común para pedidos iguales (ej. `promo_image`, `catalog_order`) |
| `resolution`, `pr_url` | qué se hizo y dónde |

Solo service role (RLS sin políticas). Consultar con SQL:
`select * from wa_assistant_requests where status in ('pending','needs_review') order by created_at;`

## Probar el bot sin tocar producción (staging)

`wa-store-bot-staging` es una edge function aparte que **ningún webhook llama**. Corre el
código real de una rama (importado de jsDelivr con el commit fijo) a través del handler
real (`x-internal-secret`), para la tienda demo **1997 (AutoRepuestos Rodriguez,
demo@catalogohoy.com)** con el teléfono falso `999000001997`. Todo lo que iría a WhatsApp
(textos, imágenes, documentos) se **captura y no se envía**; la respuesta trae `reply`,
`tools` (con inputs/outputs) y `captured`.

Pasos (plantilla en `scripts/wa-bot-staging/`):

1. Pushear la rama (el repo es público: jsDelivr la sirve por commit).
2. Generar un secreto nuevo (`openssl rand -hex 24`), reemplazar `__STAGING_SECRET__` y
   `__COMMIT_SHA__` en `index.template.ts` y desplegar `patch.ts` + `index.ts` con
   `deploy_edge_function` (verify_jwt false). **No commitear el secreto.** Si la prueba usa
   `send_catalog_pdf`, desplegar también `wa-catalog-thumbs-staging`: un `index.ts` de una línea que
   importa `supabase/functions/wa-catalog-thumbs/index.ts` del mismo commit.
3. Crear el vínculo de prueba:
   `insert into wa_bot_links (tenant_id, user_id, auth_user_id, phone) select 1997, u.id, u.auth_user_id, '999000001997' from users_tenants ut join users u on u.id = ut.user_id where ut.tenant_id = 1997 and ut.role = 'owner';`
4. Respaldar lo que la prueba vaya a cambiar en la tienda 1997 (posiciones, stock, diseño…).
5. `WA_STAGING_SECRET=… scripts/wa-bot-staging/say.sh "mensaje" out.json` (multi-turno: la
   sesión queda en `wa_bot_sessions` del teléfono falso). Planillas: `doc.sh archivo.xlsx "texto" out.json`.
6. Al terminar: restaurar la tienda 1997, borrar el vínculo y la sesión del teléfono falso,
   y volver a desplegar el stub que responde 410 (en las dos funciones de staging).

Los créditos de IA se descuentan del dueño de la tienda demo (cuenta de prueba).
El catálogo público se ve con el dev server (`DEV_TENANT_SLUG='autorepuestos-rodriguez'`,
revertir antes de commitear) y Playwright: el proxy del sandbox bloquea `*.catalogohoy.com`.

## Herramientas agregadas el 2026-12-07 (PR de este flujo)

`update_store_settings.show_prices` (`design.look.showPrice`, la misma opción del editor de
diseño: oculta el precio de las tarjetas, no el del detalle ni el carrito) ·
`update_store_settings.show_stock` (`customer_fields.showStock`) ·
`update_product.unlimited_stock` · `update_category` · `delete_category` ·
`list_products.no_category` · `reorder_catalog` (productos vía RPC
`wa_bot_reorder_products`, que también reescribe `product_categories.category_position`;
categorías por `categories.position`, y si el diseño ordenaba A-Z lo pasa a manual) ·
`update_stock` (carga masiva por id/SKU/nombre exacto, talla o variante; confirmar con
`use_last_preview`) · `get_inventory_value` · `get_stock_history` (lee `tenant_audit_log`,
que existe desde el 2026-12-04; antes de eso estima el stock inicial con las ventas) ·
`send_catalog_qr` (PNG con `npm:qrcode`).

## Herramientas agregadas el 2026-12-09

`change_catalog_link` (cambia el slug con las mismas reglas que la RPC `change_tenant_slug`
del panel: solo el dueño, 2 cambios cada 30 días o `tenants.slug_change_limit`, slugs
reservados, sin dominio propio; registra en `tenant_slug_changes`. La RPC exige `auth.uid()`
y el bot corre con service role, por eso la regla está replicada en el bot) ·
`get_catalog_visits` (PostHog HogQL con `POSTHOG_PERSONAL_KEY`, igual que
`posthog-analytics`: `$pageview` por `tenant_slug` (incluye slugs viejos del período), y
productos más vistos = personas distintas con el evento `product_viewed` que manda la ficha
del catálogo (`PosthogService.captureStorefront`) o con `/product/<id>` o `?product=<id>`
en la URL. Solo planes pagos: el catálogo gratis no manda eventos).

## Herramientas agregadas el 2026-12-13

`get_metrics.by_category` / `category_id` (unidades, monto y órdenes pagadas por categoría, desde
`orders.products` + `product_categories`; un producto en varias categorías suma en cada una, los
borrados o sin categoría caen en "Sin categoría") y `from_date`/`to_date` (días en hora de Venezuela;
las órdenes se leen paginadas hasta 5000) · ofertas en variantes: `bulk_edit_products` acepta
`discount_amount` / `discount_percent` (oferta = precio normal menos eso) y `price_promotional` ahora
también va a las variantes (en el JSON de la variante `price` = oferta y `originalPrice` = precio
tachado, igual que el panel; conserva id, fotos, tallas, SKU y stock). Con precio fijo solo se aplica a
variantes que cuestan lo mismo que el producto; `price_promotional=0` las quita (`price` vuelve a
`originalPrice`). `include_variants=false` lo limita al producto. `update_product`/`create_product`
aceptan `original_price` por variante · `adjust_prices` ahora sube/baja también el precio (y el
tachado) de las variantes, como el ajuste por categoría del panel.

Solicitudes de ese día: #25 (ventas perfumes vs decants por categoría) y #26 (oferta en variantes)
implementadas; #27 (catálogo a precio normal y descuento automático por unidad al facturar) quedó en
`needs_review` porque cambia el checkout y los totales.

## Herramientas agregadas el 2026-12-26

`send_catalog_pdf` (`catalog-pdf.ts`): el catálogo en PDF **con fotos**, estilo página web (foto, nombre,
precio y oferta, equivalente en Bs si la tienda lo muestra, tallas/opciones, descripción, link a la ficha),
agrupado por categoría en el orden del catálogo. Filtros: `category_id`, `product_ids`, `search`, `on_sale`,
`in_stock`, `show_prices`. Solo productos visibles; respeta "ocultar agotados", "ocultar precios" y el tope de
productos del plan gratis. Un producto en varias categorías sale una sola vez. Máximo 100 productos por archivo
y un archivo por mensaje (`next_offset` para la parte siguiente). `send_report` sigue siendo la tabla sin fotos.

Las fotos las reduce otra edge function, **`wa-catalog-thumbs`** (WEBP/JPG/PNG → JPEG de 420 px, códecs WASM
`@jsquash` que se bajan de jsDelivr con versión fija). Va aparte por dos límites de Supabase medidos en staging:

- **CPU: 2 s por instancia, no por pedido.** Reducir fotos dentro de `wa-store-bot` apagaba la instancia, con las
  conversaciones que estuviera atendiendo.
- **Unas 25-30 llamadas por minuto entre funciones de un mismo pedido** (`Rate limit exceeded for trace`). Por eso
  100 productos por archivo en tandas de 8.

⚠️ Deploy: primero `wa-catalog-thumbs` (verify_jwt false, auth `x-internal-secret`), después `wa-store-bot`. En
staging hay que desplegar también `wa-catalog-thumbs-staging` con el mismo commit (`patch.ts` redirige las llamadas).

Solicitud de ese día: #32 (PDF del catálogo con imágenes).

## Cómo está desplegado (desde v42, 2026-12-07; v43 = `b4902d38`, 2026-12-10)

`wa-store-bot` en producción es un `index.ts` de una línea que importa el código del repo
desde jsDelivr **fijado a un commit** (v42 = `07d340ba`, PR #248). Supabase lo empaqueta al
desplegar, así que en ejecución no depende de jsDelivr. Para saber qué corre en prod, mira el
commit en `get_edge_function`; para volver atrás, despliega el mismo wrapper con el commit
anterior (v41 = rama del PR #210, `b764b43b`). Un deploy normal con
`supabase functions deploy wa-store-bot` desde `main` también sirve y reemplaza al wrapper.
