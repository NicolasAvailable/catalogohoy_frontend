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
   `deploy_edge_function` (verify_jwt false). **No commitear el secreto.**
3. Crear el vínculo de prueba (la tienda 1997 tiene varios dueños desde dic 2026: usar el de
   demo@catalogohoy.com, si no el insert choca con el teléfono único):
   `insert into wa_bot_links (tenant_id, user_id, auth_user_id, phone) select 1997, u.id, u.auth_user_id, '999000001997' from users_tenants ut join users u on u.id = ut.user_id where ut.tenant_id = 1997 and ut.role = 'owner' and u.email = 'demo@catalogohoy.com';`
4. Respaldar lo que la prueba vaya a cambiar en la tienda 1997 (posiciones, stock, diseño…).
5. `WA_STAGING_SECRET=… scripts/wa-bot-staging/say.sh "mensaje" out.json` (multi-turno: la
   sesión queda en `wa_bot_sessions` del teléfono falso). Planillas: `doc.sh archivo.xlsx "texto" out.json`.
6. Al terminar: restaurar la tienda 1997, borrar el vínculo y la sesión del teléfono falso,
   y volver a desplegar el stub que responde 410.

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

## Herramientas agregadas el 2026-12-14

Descuento a la orden completa (solicitud #28, "5% sobre toda la factura sin cambiar el precio de cada
producto"): `create_order` y `update_order` aceptan `discount_percent` o `discount_amount` (0 lo quita).
Se guarda en `orders.payment_adjustment`, el mismo snapshot que el panel usa para el descuento del
método de pago (`{label: "Descuento (5%)", kind: "discount", amount: -x, magnitude: x, visible: true}`),
más `percent` y `order_discount: true`. Así sale como línea en el panel, en la factura (`invoice.ts` y
`order-pdf.service.ts`) y el reporte de ganancia lo cuenta como descuento (lo deduce de `total_usd`
contra las líneas). Un descuento en % del asistente se recalcula si cambian los productos; si la orden
ya tiene el ajuste de su método de pago el bot no lo pisa y pregunta. `update_order` ahora recalcula el
total con el ajuste y la comisión del vendedor (antes los ignoraba). En el panel (`order-save.ts`) una
orden sin método de pago ya no pierde su ajuste guardado al editarla. `orders.discount_amount` /
`discount_code` son de cupones (sin uso hoy) y no se tocan.

## Cómo está desplegado (desde v42, 2026-12-07; v43 = `b4902d38`, 2026-12-10; v44 = `e401e01c`, 2026-12-14)

`wa-store-bot` en producción es un `index.ts` de una línea que importa el código del repo
desde jsDelivr **fijado a un commit** (v42 = `07d340ba`, PR #248). Supabase lo empaqueta al
desplegar, así que en ejecución no depende de jsDelivr. Para saber qué corre en prod, mira el
commit en `get_edge_function`; para volver atrás, despliega el mismo wrapper con el commit
anterior (v41 = rama del PR #210, `b764b43b`). Un deploy normal con
`supabase functions deploy wa-store-bot` desde `main` también sirve y reemplaza al wrapper.
