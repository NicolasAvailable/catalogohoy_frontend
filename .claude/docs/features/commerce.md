# Features — Commerce (e-commerce, product, order, category, client)

> Storefront público + gestión de catálogo/órdenes/clientes del admin.

## e-commerce (`@catalogohoy/e-commerce`) — storefront público

- **Rol**: catálogo público del comprador (browse, carrito, checkout, recibo). Rutas: `''`
  = catálogo (grid + filtros + paginación), `product/:id`, `checkout`, `order/:id/invoice`.
- **Stores**: `EcommerceStore` (catálogo, productos con paginación, búsqueda/filtro/orden,
  preview overrides para el editor de diseño, tasa de cambio), `CartStore` (carrito en
  localStorage; tiers mayoreo, tallas, variantes; valida stock).
- **Datos**: `EcommerceService.getPublicCatalog()` = **un solo RPC** que trae catalog info +
  categorías + tasa + estado del plan. `getProducts()` con search/category/sort/paginación.
- **Reglas**:
  - Doble moneda (USD + Bs.) **solo VE** (`country_code='VE'`); otros países muestran 1 precio.
  - Plan gratis: solo ve **N productos** en el catálogo (cap se resuelve una vez al cargar).
  - Carrito deduplica por `productId + tierTitle + size + variantId`.
  - `PageSize = 20` hardcodeado en el store.
  - Usar `effectiveCatalogInfo` (mezcla real + preview), no `catalogInfo()` directo.
  - **Contado y crédito en el checkout** (pedido Moto Fox, 2026-09-28; extensión de CAT-74):
    opt-in por catálogo en Editar catálogo → Pagos (card "Contado y crédito", TODO apagado por
    default). `applyAdjustmentsInCheckout` = el ajuste `__adjust*` del método elegido se aplica
    al resumen/total/mensaje WA y se guarda como snapshot `orders.payment_adjustment` (misma
    forma que el admin → la factura pública y el PDF lo itemizan). `creditEnabled` = selector
    "¿Cómo quieres pagar?"; crédito gateado por `creditMinPurchases` compras previas por
    teléfono (RPC `get_customer_purchase_count`, debounce, fallback PERMISIVO si el RPC falla).
    La orden a crédito nace `pending` + `orders.payment_condition='credit'` (NUNCA status
    `credit` directo: eso descuenta stock y lo decide el comerciante) → chip "Solicitó crédito"
    en el listado + aviso en order-save. Config dentro de `customer_fields` jsonb.
  - **Mostrar stock** (PR #86, 2026-10-27): toggle en **Mi catálogo → Editar → Productos**
    (desde 2026-12-09; antes estaba en el viejo "General (block 2)", que el editor a pantalla
    completa `/admin/catalog/edit` oculta con `designMode()`, así que quedó inaccesible y un
    cliente no lo encontraba). "Orden alfabético" vive al lado por la misma razón. Guardado en
    `customer_fields.showStock` (default false, sin migración). Muestra "Quedan N" en tarjeta
    (`totalStockOf()` suma tallas/variantes) y modal (stock de la selección − carrito), y
    "Stock: N" en el carrito. Los TOPES de stock aplican siempre, con o sin el toggle; el
    `maxStock` de cada línea se persiste en localStorage.
  - **Revalidación del carrito** (pedido de un cliente, 2026-10-29): el carrito vive en
    localStorage y el comprador puede pagar días después. Al abrir el carrito, al pulsar "Ir a
    pagar", al entrar al checkout y justo antes de crear la orden, `CartStore.revalidate()` trae
    los productos actuales (`getCartProducts`) y `revalidateCart()` (domain) recalcula precio
    (promo, variante, mayoreo, adicionales, promo en divisas), stock (compartido por
    producto+variante+talla). Eliminados/ocultos/agotados NO se quitan: quedan como línea
    `unavailable` (gris, "Este producto ya no está disponible", botones Eliminar / Ver otros
    productos; pedido de Nicolas 2026-10-29), no suman al total ni van en la orden
    (`availableItems`), y se rehabilitan solos si vuelve el stock. Los cambios se muestran en
    `<lib-cart-changes-notice>`. Si la consulta falla se sigue (fail-open). Red de seguridad en
    el servidor: trigger `trg_orders_validate_public_cart` (BEFORE INSERT, solo
    `source='public'` y rol anon/authenticated) usa `public_cart_issues(tenant, items)` y
    rechaza con `cart_outdated`; el checkout lo captura, revalida y avisa. Si cambias cómo se
    calcula el precio de una línea, cambia AMBOS (front y función SQL).
- **Orden alfabético** (2026-11-02): toggle "Orden alfabético" en Editar catálogo → General,
  guardado en `tenant_ecommerce_config.customer_fields.sortAlphabetically` (sin migración, como
  `showStock`). El store pide `orderBy: 'name'` cuando está activo; si no, `position` (orden manual
  del admin). Siempre con desempate por `id`. Reemplazó la allowlist hardcodeada de Moto Fox.
  Activo hoy en Moto Fox (2421) y BRACHOMOTOS (3730). Solo afecta la vitrina pública, no el admin.

### Métricas del editor de diseño (panel interno → Uso del editor, 2026-11-15)
- RPC `catalog_editor_usage_admin()` (solo admin, sin demos): una tienda "usa el editor" si
  guardó `tenant_ecommerce_config.design.look`; el tema es `look.theme`. Devuelve KPIs, opciones
  más elegidas, serie de 30 días y la lista de tiendas.
- "Último guardado" = `tenant_ecommerce_config.updated_at`, que cambia con cualquier edición de
  la configuración: la serie por día es aproximada (no hay historial de guardados del diseño).

## product (`@catalogohoy/product`)

- **Rol**: CRUD de productos + IA de imágenes/texto (ver `ai-credits.md`). Rutas:
  `/admin/products` (list), `/create`, `/edit/:id`, `/bulk-edit`.
- **Model `Product`**: name, description, price, pricePromotional, photos[], stock (string|null),
  categoryList, sku, productionCost (informativo), position (orden), isWholesale +
  wholesaleTiers[], isSoldOut, isHidden, isSized + sizes[] (stock por talla), isVariant +
  variants[] (precio/foto propia, tallas propias opcionales).
  **Stock con tallas**: en productos `isSized`, `products.stock` queda NULL y el stock real
  vive en `sizes[].stock`. El listado del admin (columna Stock) usa `stockOf()` para sumar
  tallas (y tallas de variantes); antes leía el NULL como "∞ Infinito" (fix 2026-10-21).
- **Stores/serv**: `ProductStore` (list + loading), `ProductService` (CRUD, search, duplicar,
  borrar, `isLockedByFreePlan()`). `ProductExcelService` (import + plantilla; su `exportToExcel`
  ya no se usa desde la UI). `AiImageService` (fal.ai, ver ai-credits) y `CreditsStore`
  (saldo de créditos) viven acá.
- **Exportar productos**: ya **no** se genera el Excel en el navegador. El tile "Exportar" del
  hub (`import-export-hub`) abre WhatsApp de soporte (`wa.me/584220240947`, mismo número que
  usa el módulo plan) con mensaje prellenado que incluye el slug del tenant; el equipo envía el
  archivo manualmente. Sigue gateado a planes pagos (free = tile deshabilitado con badge Pro).
- **Importar en segundo plano** (2026-11-10): el hub de import (`import-export-hub`) ya **no**
  vive en Productos: está montado en el layout del admin (`base.html`, `@defer` al primer
  `ImportHubLauncher.open()`), así un import sigue corriendo mientras el usuario navega. Cerrar
  el modal (o "Seguir usando la app") con algo corriendo deja un aviso flotante con el avance;
  al terminar: toast + aviso en Productos (`ImportJobBannerComponent`) + correo
  (`send-import-summary`). Aplica a filas de Excel/Sheets/PDF, subida de fotos y a los pasos
  con IA (al terminar avisa "listo para revisar"). Todo sigue corriendo **en el navegador**:
  si se cierra la pestaña/app se corta (hay aviso `beforeunload`); el job queda `running` y el
  banner lo muestra como "interrumpido" tras 3 min sin avance. Tabla `product_import_jobs`
  (cada usuario ve solo los suyos; `failed` = [{name,error}] máx 200). Test:
  `scripts/e2e-import-background.mjs` (todo Supabase simulado).
- **Edición masiva** (CAT-76, pedido de Moto Fox, 2026-11-14): `/admin/products/bulk-edit`
  (botón entre Exportar/Importar y Crear producto, solo escritorio, permiso `productos.edit`).
  Grilla tipo Excel: una fila por producto + variante + talla; columnas nombre, variante/talla,
  inventario, SKU, precio, promocional (solo producto), precio original (solo variante), costo,
  visible, agotado. Celda gris = no aplica a esa fila. Lógica pura en
  `domain/product-bulk-edit.ts` (parseo de números "1.234,50"/"$1,234.50", TSV de Excel,
  parches); guardado en `ProductService.bulkUpdate()`: solo manda las columnas cambiadas y
  aplica variantes/tallas sobre el JSON **recién leído** (no pisa stock descontado por ventas
  mientras se editaba); los productos que fallan quedan marcados con su motivo y conservan el
  cambio. Dibuja solo las filas visibles (catálogos de 1000+ productos). Test:
  `scripts/cuba/bulk-edit.e2e.js`.
- **Descuentos** (pedido de Gaby, 2026-12-14): `/admin/products/discounts` (menú Productos →
  Descuentos y botón en el listado). Descuento masivo en % o monto a todo el catálogo o a unas
  categorías + lista "Productos en oferta" (quitar uno / todos). NO es un modelo nuevo: escribe
  las ofertas que ya existían (`price_promotional`; en variantes `price` = oferta y
  `originalPrice` = precio normal), así checkout, POS, factura, revalidación del carrito y el
  Asistente las entienden sin cambios. RPC `apply_product_offer(tenant, category_ids, mode
  'percent'|'amount'|'clear', value, dry_run, product_ids)` (SECURITY DEFINER, dueño/admin o
  permiso productos:edit), mismas reglas que `bulk_edit_products` del wa-store-bot: el % se
  calcula SIEMPRE desde el precio normal (20% sobre uno que tenía 10% queda en 20%) y si la
  oferta quedaría en 0 o no baja, ese producto se saltea. Campo calculado de PostgREST
  `has_offer(products)` (oferta del producto o de alguna variante visible) → se filtra con
  `.eq('has_offer', true)`. Migración `20261214160000_product_offers.sql`.
  **Catálogo público**: pestaña sintética "Ofertas" (`OFFERS_CATEGORY_ID = '__offers__'`,
  `withOffersTab`) justo después de "Ver todos", solo si hay productos visibles en oferta (y no
  en plan gratis con tope de productos); etiqueta roja "-20%" en la tarjeta (`offerPercentOf`,
  mayor % entre producto y variantes). Link directo: `?category=__offers__` (el deep link de
  categoría que ya existía; `?ofertas=...` se lo come `App.captureQueryParametersToLocalStorage`).
  Test: `scripts/cuba/discounts.e2e.js` (datos reales de la demo, nada se escribe en prod).
  **Cupones** (pestaña Cupones de la misma pantalla, migración `20261214170000_store_coupons.sql`):
  reusan la tabla `tenant_discounts` con `type = 'code'` (código en MAYÚSCULAS, único por tienda
  sin distinguir mayúsculas por el índice `tenant_discounts_tenant_code_uniq`; `value_type`
  'percent'|'fixed', `min_order`, `usage_limit`, `ends_at`, `is_active`). Front:
  `StoreCouponService` + `store-coupon.ts` (`couponStatus`, `couponDiscountOf`). El descuento se
  calcula sobre el subtotal de productos (sin envío) y nunca supera ese subtotal. **Checkout**: el
  campo "¿Tienes un cupón?" sale solo si `store_has_coupons(tenant)` = true; valida con
  `validate_discount_code(slug, code, subtotal)` (errores not_found/expired/not_started/
  usage_limit/min_order), suma el cupón al snapshot `payment_adjustment` (así factura, PDF, admin y
  mensaje de WhatsApp lo itemizan) y manda `discount_code/amount/label`. **POS**: pestaña "Cupón"
  del modal de descuento (`PosCartStore.coupon`, aplica el % o monto como descuento global; cambiar
  el descuento a mano lo quita) y la venta guarda los mismos campos. **Servidor**: trigger
  `trg_orders_check_coupon` (BEFORE INSERT en orders) rechaza un cupón inválido (`coupon_invalid` /
  `coupon_min_order`) y recorta `discount_amount` a lo que da el cupón; `trg_increment_discount_usage`
  (ya existía) suma el uso. Las ofertas masivas y los cupones también están como tools del
  Asistente de WhatsApp y del MCP (`apply_discount`, `list_offers`, `list_coupons`,
  `create_coupon`, `update_coupon`, `delete_coupon`). Ojo: `team_members.team_id` apunta a
  `teams` (que tiene el `tenant_id`), no al tenant: la primera versión de `apply_product_offer` lo
  comparaba directo y dejaba fuera al equipo (lo corrige `_offer_caller_ok`).
  (La pestaña Cupones de esta primera versión ya no existe: los cupones son un tipo más de la lista; su test es `discount-types.e2e.js`.)
  **Descuentos estilo TakeApp (fase 1, migración `20261214190000_discount_types.sql`)**: la pestaña
  "Descuentos" es una lista de todos los `tenant_discounts` con "Crear descuento" → modal de tipos
  (`DISCOUNT_TYPES` en `store-discount.ts`; paquete y Compra X lleva Y salen "Próximamente") →
  formulario `discounts/new?type=…` / `discounts/:id` (`discount-form.ts`, `StoreDiscountService`).
  Tipos: `code` (cupón), `order_value` (automático en el checkout desde una compra mínima, gana el
  mayor y no se suma a un cupón), `automatic` (pone en oferta todo o unos productos/categorías:
  `sync_automatic_discount(id)` al guardar + cron `sync-automatic-discounts-10min` →
  `sync_due_automatic_discounts()` para empezar/terminar por fecha; guarda `applied_product_ids`
  para quitar justo esas ofertas, y borrar el descuento las quita con
  `trg_tenant_discounts_before_delete`) y `free_shipping` (envío en 0 si se cumple el mínimo).
  Columnas nuevas: `applies_to` (order|all|products|categories) + `target_ids`,
  `usage_limit_per_customer` (cuenta órdenes no canceladas con los últimos 8 dígitos del teléfono),
  `max_discount_total`. Cupones: `quote_discount_code(slug, code, items, phone)` (anon) y
  `quote_discount_code_admin(tenant, …)` (POS) cotizan con el carrito; `orders_check_coupon` usa la
  misma cotización (`_coupon_quote`) y además rechaza `coupon_customer_limit` /
  `coupon_not_applicable`. El checkout lee `get_public_catalog → discounts` (ya existía),
  re-cotiza el cupón al cambiar el carrito y muestra "Te faltan $X para …". Tools del asistente /
  MCP: `list_discounts`, `create_discount`, `update_discount`, `delete_discount`, y los cupones
  aceptan `applies_to` + `product_ids`/`category_ids`, `min_items`, `usage_limit_per_customer`,
  `max_discount_total`. Test: `scripts/cuba/discount-types.e2e.js`.
- **Reponer desoculta (CAT-217, migración `20261202150100_product_restock_unhide.sql`)**: trigger
  `trg_products_unhide_on_restock` — si el stock total (producto + tallas + variantes) pasa de 0 a
  >0, se quitan `is_hidden` e `is_sold_out`, salvo que ese mismo UPDATE los cambie a propósito.
- **Búsqueda (CAT-218)**: `@shared/domain` `search.ts` — palabra por palabra, plurales
  ("cauchos"→"caucho") y m/n antes de consonante ("tinsun" = TIMSUN/TIMSUM). `ui-select` con
  `[filter]` usa el modo `words` (todos los campos de `filterBy` juntos) y el POS `matchesSearch`.
- **Reglas**: `isHidden` → fuera del catálogo público pero visible en admin. Variantes y tallas
  son conceptos distintos (una variante puede tener tallas). Duplicar **no** clona imágenes
  (referencia las mismas URLs). `position` = orden en el catálogo.
- **Variantes/tallas/adicionales por Excel** (CAT-116, 2026-11-14): el import lee las columnas
  `variantes`, `tallas`, `adicionales` y `mayoreo` con el MISMO formato de texto que escribe el
  export (`domain/product-excel-format.ts`, ej. `Roja: 15 (antes 18) (stock 5) (sku R) [tallas: S: 2] | Azul: 15 (oculta)`).
  Celda vacía = no se toca lo existente; con contenido = reemplaza la lista. Al actualizar se
  mezcla por nombre: la variante existente conserva id y fotos (y stock/sku/oculta si la celda no
  los dice), el adicional conserva su foto, la talla su SKU. Respeta `maxVariants`/`maxAddons`
  del plan (la fila falla con mensaje). La plantilla trae ejemplos + hoja "Como llenar".
  E2E: `scripts/e2e-import-variants.mjs` (Supabase simulado, valida lo escrito).
- **Componente exportado**: `CreditsWidgetComponent` (chip de créditos del navbar) se importa
  desde el navbar de la app catalogohoy.

## order (`@catalogohoy/order`)

- **Rol**: ciclo de vida de órdenes (admin). Rutas: `/admin/orders` (list), `/create`, `/edit/:id`.
- **Model `Order`**: orderNumber (#N **por tenant**, distinto del id global), products
  (OrderItem[] con snapshot: precio, sku, size, variantId/variantName, isCustom, description),
  status (`pending`/`completed`/`cancelled`), totales USD/Bs, envío (método/dirección/fee),
  deliveryDate (ISO YYYY-MM-DD), **internalNotes** (chat interno con autor + media, nunca al
  cliente).
- **Stores/serv**: `OrderStore` (list filtrable + `pendingCount` separado para el badge del
  sidebar), `OrderRealtimeService` / `OrderBadgeRealtimeService` (Supabase realtime),
  `OrderPdfService` (PDF).
  **Datos del cliente en el PDF** (CAT-271/CAT-268, 2026-12-28): además de nombre, teléfono y
  cédula/NIT (siempre que existan), salen dirección y correo solo si el catálogo los tiene
  visibles en `customer_fields` (`orderCustomerExtras`). La dirección va a la izquierda, bajo el
  nombre del negocio (así lo pidió Moto Fox), rotulada "Dirección del cliente". Vale para el
  admin, la factura por WhatsApp y la factura pública. El servicio llama a
  `configStore.loadConfig` porque `/orders` no lo hace. El select de productos al crear orden tiene **buscador** (`[filter]`).
  **Agotados no se pueden agregar** (crear y editar orden, 2026-12-09, caso Motofox): el select
  lista los productos agotados (misma regla que la tarjeta del catálogo: `isSoldOut` o
  `publicStockOf() ≤ 0`) con la etiqueta "Agotado" pero deshabilitados (`optionDisabled` de
  `ui-select`); igual las variantes sin stock (propio, o el del producto si la variante no tiene).
  Una fila ya guardada con un producto que hoy está agotado se sigue viendo. E2E:
  `scripts/cuba/order-out-of-stock.e2e.js` (MODE=antes muestra el bug).
- **Reglas**: orderNumber lo asigna el server al insertar. Status no cascadea. Realtime requiere
  auth activa (si deslogueás, la suscripción puede caer en silencio).
- **Stock (fix 2026-07-09)**: el inventario se mueve al cruzar la frontera `completed`
  (entrar descuenta, salir repone) vía RPCs `decrement/increment_product_stock`
  (SECURITY DEFINER). Cubre los TRES caminos: cambio de status (lista/modal),
  **crear una orden ya completada** y **editar una orden cambiando su status**
  (estos dos últimos no descontaban antes). Editar los items de una orden ya
  completada repone lo viejo y descuenta lo nuevo. Semántica de variantes: la
  variante SIN talla descuenta el **stock del producto** (las variantes comparten
  stock, solo sus tallas tienen stock propio); antes la RPC las salteaba (bug).
  `stock NULL` = sin control de inventario (se saltea a propósito). Si el RPC
  falla, ahora sale un toast de aviso (antes se tragaba en console.warn).
  **Pendiente NO aparta stock** (solo `completed`/`credit` descuentan). Clientes como
  Motofox a veces creen que sí: revisar el historial en edge_logs antes de "arreglar".
  `updateOrderStatus` usa el status REAL de la BD (no el que trae la pantalla) para decidir.
  **Ledger en la base (CAT-216, 2026-12-02, migración `20261202150000_order_stock_ledger.sql`)**:
  `orders.stock_applied` = ítems que la orden tiene descontados (`[]` = nada; NULL = orden
  previa, se infiere de status). El trigger `trg_orders_zz_sync_stock` (BEFORE INSERT/UPDATE OF
  status, products + BEFORE DELETE) mueve SOLO la diferencia con la fila bloqueada → repetir un
  cambio, doble clic o dos pestañas no descuentan dos veces. Solo mueve stock si el request trae
  el header `x-stock-sync: db` (OrderService lo manda con `.setHeader`); sin header (bundles
  viejos, bot/MCP `catalog-tools`/`wa-store-bot` que aún mueven stock a mano, SQL) solo anota.
  Al migrar las edge functions: quitar su `moveStock` y mandar el header. Motofox: su estado
  propio "Despachado" tiene base `cancelled` (repone stock y no cuenta como venta) — causa del
  "descuento doble" que reportó Saúl el 2 dic.
  **Stock fantasma (2026-12-10, migración `20261210230000_order_stock_applied_real.sql`)**:
  `decrement_product_stock` recorta en 0, pero antes `stock_applied` guardaba lo PEDIDO; una
  orden que pedía 5 con 0 en stock no descontaba nada y al quitar la línea/cancelar se
  "devolvían" 5. Ahora el trigger recorta con `_order_stock_clamp` (después de reponer lo
  previo) y `stock_applied` = solo lo que de verdad descontó. Ojo: por eso `stock_applied`
  puede tener menos que `products`; cualquier UPDATE posterior con header vuelve a intentar
  descontar lo faltante si ya hay stock. En el editor (order-save) la validación de stock
  aplica también al EDITAR: disponible = stock actual + lo que la orden ya tiene descontado;
  solo se bloquea lo que se agrega por encima de lo que la orden traía. Cada línea muestra
  "Disponible: N".
  **"Devolver al inventario al editar o cancelar órdenes" (Motofox, 2026-12-15, migración
  `20261215160000_order_edit_returns_stock.sql`)**: switch de tienda en Órdenes → Estados
  (`tenants.order_edit_returns_stock`, default true = comportamiento de arriba). En false el
  trigger SOLO descuenta: `_order_stock_no_return_diff` compara por línea
  (producto|variante|talla) lo aplicado antes vs lo pedido ahora; descuenta lo que subió
  (con el mismo clamp) y no devuelve lo que bajó, ni al cancelar / pasar a pendiente / borrar.
  `stock_applied` queda = mín(antes, ahora) + lo descontado, así una subida posterior solo
  descuenta la diferencia. E2E UI: `scripts/cuba/order-returns-stock.e2e.js`.
  **Modal "¿Devolver al inventario estos productos?" (2026-12-15, migración
  `20261215170000_order_stock_return_header.sql`)**: con el switch encendido, Editar orden
  (`OrderSave.askReturnStock`) calcula qué unidades descontadas (`stock_applied`) dejarían de
  estar en la orden (fila quitada, cantidad menor, o estado que no descuenta, también en el
  camino de orden completada → `saveStatusOnly`) y pregunta. "Sí, devolver" / "No devolver"
  viajan como header `x-stock-return: yes|no` (`order.service` updateOrder/updateOrderStatus),
  que `_stock_return_override()` lee en `orders_sync_stock` y pisa al switch del tenant.
  Cerrar el modal (X/Esc) no guarda. Sin header (kanban, borrar, bot, POS) manda el switch.
  Con el switch apagado no se pregunta (nunca se devuelve). E2E:
  `scripts/cuba/order-return-stock-modal.e2e.js`.
- **Órdenes completadas (CAT-220)**: en Editar orden una orden cargada como `completed` queda
  bloqueada (banner + cards `inert`); Guardar solo cambia el estado vía `updateOrderStatus`.
- **Ventas por producto (CAT-219)**: Métricas › Productos (antes Órdenes → Métricas), debajo del top 10: selector de
  cualquier producto vendido en el periodo → unidades, ventas, clientes, tabla por cliente e
  historial por orden (mismo periodo y estados que la ganancia). Click en el top 10 lo abre.

- **Estados propios por tienda** (2026-10-29, migración `20261029_order_stages.sql`): tabla
  `order_stages` (label, color hex, `base_status`, position) + `orders.stage_id`. Cada estado
  propio (ej. "Despacho", "Revisión") **se comporta como su `base_status`**, que es lo que se
  guarda en `orders.status`: stock, métricas, notificaciones, bot y reportes no cambian. La UI
  usa claves `OrderStatusKey` = status base | `stage:<uuid>` (`domain/order-stage.ts`,
  `OrderStageStore`). Un filtro base (ej. Pendientes) muestra solo órdenes SIN stage
  (`stageId: null`), así cada orden vive en una sola columna. Trigger `orders_sync_stage`:
  si el status cambia a algo distinto del base del stage (bot, POS, MCP), `stage_id` → NULL.
  Filas con `system_status` = personalización (nombre, color, posición, `is_hidden`) de un
  estado base; no son estados nuevos (el trigger las ignora). Pendiente nunca se oculta.
  Editor (`OrderStagesModal`, botón "Estados" en Órdenes): tamaño fijo, lista + panel, borrador
  local y un solo "Guardar" (`OrderStageStore.saveAll`). Comportamiento = 3 checks escalonados
  (venta ⊂ descuenta stock ⊂ pagada → cancelled/pending/credit/completed, `toggleBehavior`).
  Base: comportamiento fijo. Propio con órdenes: comportamiento bloqueado. Borrar un propio
  deja sus órdenes en el base (FK SET NULL).
  **Vista Tablero** (`OrderBoardComponent`, toggle Lista/Tablero guardado en localStorage
  `orders.viewMode`): una columna por estado visible, CDK drag and drop → `updateOrderStatus`
  optimista (revierte si falla), 30 por columna con "Ver más".

- **Dashboard de ventas** (2026-12-21): salió de Órdenes. Vive en `OrderMetricsComponent`
  (`lib-order-metrics`, input `section: 'sales' | 'products'`) y el periodo elegido se comparte
  entre pestañas con `OrderMetricsPeriodStore`. Lo monta la sección Métricas (supporting.md).
- **Métricas → Ingresos por método de pago** (2026-10-21): la RPC `order_metrics` devuelve
  `byPaymentMethod` (solo órdenes `completed`; pagos divididos del POS suman cada parte de
  `payments[]` a su método; agrupa ignorando acentos/mayúsculas). La sección se oculta si la
  RPC no trae el campo. Migración: `20261021_order_metrics_by_payment_method.sql`.

- **Métricas → Órdenes por día y estado** (2026-11-02): barras apiladas por día (componente
  `ui-stacked-day-chart` de `@ui`, tooltip con cada estado + total), una serie por estado
  incluyendo los propios (`order_stages`) y canceladas; selector Órdenes / Monto. RPC
  `order_metrics_by_day_status` (invoker) con los mismos cortes de día que `order_metrics.byDay`;
  el front mapea `status + stageId` con `statusKeyOf`. Si la RPC no existe o falla, la gráfica
  no se muestra. Migración: `20261102_order_metrics_by_day_status.sql`.

## category (`@catalogohoy/category`)

- **Rol**: categorías (no jerárquicas) para filtrar el catálogo. Rutas: `/admin/categories`, `/edit/:id`.
- **Model**: name, description, isVisible (controla el pill en el catálogo público), position
  (orden ASC), `isViewAll` (la fila sembrada "Ver todos" — no editable/borrable).
- **Gotcha**: borrar una categoría no desasigna automáticamente de los productos.
- **Orden de productos dentro de una categoría** (CAT-209, 2026-12-01): en Productos, al filtrar por
  una categoría el drag-and-drop reordena SOLO esa categoría (`product_categories.category_position`,
  RPC `reorder_category_products`); sin filtro reordena el catálogo completo (`products.position`).
  El storefront, con esa categoría elegida y orden manual, respeta ese orden; los productos nunca
  ordenados en la categoría van al final por el orden global. Con búsqueda o A-Z no se arrastra.
- **Listado admin**: buscador por nombre en el servidor (`getAll(page, size, search)` → `ilike` con
  comodines escapados; debounce 300ms). Con búsqueda activa se desactiva el drag-and-drop (el
  subconjunto renumeraría posiciones). `CategoryStore.categoryList$(page, size)` con página explícita
  usa búsqueda vacía, así los selectores de otras vistas no heredan el filtro del listado.
- **Catálogo público** (`category-filter`, p-tabs scrollable): `scroll-snap` en el viewport para que las
  flechas no dejen el nombre de una categoría cortado (CAT-205). `updateEndSpacer()` agrega margen al
  final para que el tope del scroll también arranque en una pestaña entera, y una máscara (`:has()`)
  oculta lo que queda bajo las flechas (en el tema de la tienda son transparentes).

## client (`@catalogohoy/client`)

- **Rol**: CRM de clientes. Rutas: `/admin/clients` (list), `/:phone` (detalle).
- **Model `Client`**: `phone` = clave natural primaria; name, email, birthday, address, notes,
  referralCode, tags[] (`ClientTag` con color hex), stats (totalOrders, totalSpentUsd/Bs,
  avgOrderUsd, first/lastOrderAt) **computadas server-side** (RPC `get_customers_by_tenant`).
- **Reglas**: clientes se crean manual o se auto-backfillean desde órdenes (nombre/teléfono).
  Tags tenant-scoped para segmentar. Stats son agregados point-in-time (se actualizan al refetch).
  Realtime sobre `customers`.
- **Importar / exportar Excel (CAT-239, 2026-12-09)**: botones en el header de Clientes.
  Exportar = lo filtrado (`ClientExcelService.exportClients`, columnas `CLIENT_EXPORT_HEADERS`, sirve
  de plantilla). Importar = `planClientImport()` (domain, puro y testeado): detecta columnas por
  sinónimos en español, normaliza el teléfono al formato del checkout (`"+58 4121234567"`, usa el
  país de la tienda; "0412…" → "+58 412…") y matchea contra los existentes por los últimos 10
  dígitos. Muestra resumen (nuevos / ya estaban / omitidos) antes de aplicar. Nuevos → upsert
  `ignoreDuplicates`; existentes → **solo llena campos vacíos** (nunca pisa datos del comerciante).
- **"Con cuenta"**: insignia + filtro para los clientes que se registraron en el catálogo (ver
  "Cuentas de compradores" abajo). Sale de `get_customer_accounts_by_tenant` (2º RPC en paralelo;
  si falla, la lista sale igual).

**Copias de seguridad y "Borrar todos"** (Exportar/Importar → Clientes, pedido de Moto Fox): tabla `customer_backups`
(migración `20261228170000`; el navegador solo lee). `delete_all_customers` es **solo del dueño** y crea la copia y borra en la
misma transacción. `restore_customer_backup` solo agrega los que faltan (mismo teléfono = ya está), con su id, etiquetas y
cuenta del catálogo. Importar también crea copia antes; si la copia falla, no importa. Se guardan las 20 últimas + las 3 últimas
de "Borrar todos". Las órdenes no se tocan; un cliente borrado reaparece si vuelve a comprar (`trg_sync_customer_from_order`).

## Cuentas de compradores en el catálogo (CAT-239, 2026-12-09)

- **Qué es**: el comprador entra al catálogo con un **código de 6 dígitos al correo** (sin
  contraseña), guarda nombre/WhatsApp/dirección/cédula, el checkout se autocompleta y ve "Mis
  pedidos" con estado. Opt-in por tienda, "Registro de clientes" (`customer_fields.customerAccounts`,
  default false, sin migración), en DOS lugares que cambian el mismo ajuste (decisión de Nicolas,
  2026-12-18, mirando Take App → Membresía, Tiendanube → Opciones del checkout, Shopify → Cuentas):
  - **Clientes**: solo el aviso "Arma tu base de clientes" cuando está apagado (Nicolas no quiso
    otro botón arriba, 2026-12-21: el encabezado queda con "Exportar/Importar" —un solo botón con
    cuadro de dos opciones, igual que Productos— y "Añadir cliente"). "Activar registro" guarda con
    `CustomerSignupSettingService` (lee `customer_fields` y cambia SOLO esa llave: ese jsonb guarda
    muchas otras opciones del checkout; `updateConfig` con un parcial lo pisaría). Encendido, se
    apaga desde Editar catálogo.
  - **Editar catálogo → Checkout → "Registro de clientes"** (sección propia `clientes`, tab legacy
    `customers`; antes estaba dentro de Envío). La vista previa muestra/oculta "Mi cuenta" en vivo
    (`customerAccounts` va en el `PREVIEW_UPDATE`).
  - **Paso a paso para activarlo** (decisión de Nicolas, 2026-12-18: "Paso a paso tipo onboarding"):
    `CustomerSignupTourComponent` (`ecommerce-config/presenter/components/customer-signup-tour`,
    exportado para que lo use Clientes) = 3 pantallas con clip (mismo estilo que los modales de
    bienvenida por sección) que terminan en "Activar registro" / "Ahora no". Sale la primera vez
    que el dueño va a activarlo (en Clientes al tocar "Activar registro" del aviso; en el
    editor se abre solo al entrar a la sección apagada). Después queda solo el switch (en Clientes
    el aviso activa directo), con "¿Cómo funciona?" para volver a verlo. "Visto" = `localStorage['chy_customer_signup_tour_seen']`
    (cerrar también cuenta). En Clientes "Activar" guarda al instante; en el editor prende el draft
    y se publica con Guardar. Clips: `public/tours/customer-signup/{1,2,3}.mp4`, se regraban con
    `scripts/customer-signup-tour/record-clips.js` (catálogo demo Motorhub en solo lectura,
    `buyer-auth` falso: no manda correos).
- **"Mi cuenta" va a la derecha de todo** (después de WhatsApp en las plantillas no clásicas; después
  del carrito en la clásica). Pedido de Nicolas, 2026-12-21.
- **Checkout "Comprando como Ana" → "Salir"**: confirma con una hoja abajo ("¿Dejar de comprar como
  Ana?" / Cerrar sesión / Seguir como Ana). Cerrar sesión borra del pedido solo los campos que se
  llenaron desde la cuenta y deja el aviso para entrar con otra cuenta o crear una nueva.
- **Íconos de arriba** (plantillas no clásicas): siempre 3. Con "Mi cuenta": compartir, WhatsApp y
  cuenta; sin ella: corazón, compartir y WhatsApp (Nicolas, 2026-12-21). Mientras llega la config se
  ven 3 círculos de carga, así ninguno aparece después que los demás.
- **Solo Pro, Avanzado y Enterprise** (Nicolas, 2026-12-28), igual que **Importar clientes**.
  `CUSTOMER_TOOLS_PLANS` / `isCustomerToolsLocked` (`plan/domain/customer-tools-access.ts`); la edge
  `buyer-auth` repite la lista (cambiar las dos). En gratis/básico el aviso de Clientes, "Importar" y
  el interruptor del editor dicen "Disponible en los planes Pro y Avanzado" y llevan a Planes. Si la
  tienda baja de plan, el ajuste queda guardado pero el catálogo lo apaga (`get_public_catalog`
  devuelve `plan.id`) y vuelve solo al subir. Exportar, copias y "Borrar todos" siguen en todos los
  planes. El bloqueo de importar es solo del panel (el upsert va directo a `customers`).
- **NO usa Supabase Auth** (auth.users es de los dueños y la vitrina comparte app con el panel):
  edge `buyer-auth` manda/valida el código (SES, remitente con el nombre de la tienda) y emite un
  token opaco de 180 días; en la base solo su sha256 (`customer_sessions`). El front lo guarda en
  `localStorage['chy_buyer_<tenantId>']` (`BuyerAccountStore`, lo inicializa el shell `ECommerce`).
- **Ruta** `/cuenta` (standalone como checkout/factura). Desde el checkout: banner "¿Ya compraste
  aquí?" → `/cuenta?volver=checkout` → vuelve al checkout ya lleno. En dev, abrir `/cuenta` directo
  redirige a la portada (como cualquier ruta del catálogo): se entra con el botón.
- **Pedidos de la cuenta**: tabla aparte `customer_account_orders`; el checkout llama
  `buyer_claim_order(token, orderId)` justo después de crear la orden (misma tienda, < 30 min, no
  ligada a otra cuenta). No es columna en `orders` porque anon inserta órdenes y podría colgar un
  pedido a otra cuenta.
- **Clientes (CRM)**: al guardar datos con teléfono, `buyer_account_update` hace upsert en
  `customers` por (tenant, phone) y liga `customer_accounts.customer_id`. Una cuenta nueva se
  precarga con la ficha de Clientes que tenga ese correo.
- **Verificar el correo** (`customer_fields.emailVerification`, default true; solo `false` explícito
  lo apaga). Se configura en Editar catálogo → Registro de clientes, debajo de "Mi cuenta"
  (`config-email-verification`). Apagado: el catálogo ofrece "Crear mi cuenta" con correo, nombre y
  WhatsApp sin código (`buyer-auth` acción `register`, cuenta con `email_verified=false`). Si el
  correo ya tiene cuenta → `needs_code` y se pide el código igual (no se puede entrar a una cuenta
  ajena sin código); otro dispositivo también entra con código. `register` NO precarga desde
  `customers` por correo (filtraría datos). Al entrar con código la cuenta pasa a
  `email_verified=true`. Clientes muestra "Correo confirmado" / "Sin confirmar" y el Excel lo dice
  en "Con cuenta" (Nicolas, 2026-12-21).
- **Datos obligatorios al registrarse** (`customer_fields.signupRequireDocument` /
  `signupRequireAddress`, default false; pedido de Saúl/Motofox 2026-12-26). Editar catálogo →
  Registro de clientes (`config-signup-required`). Con la opción prendida, el registro sin código
  pide cédula/dirección en el mismo formulario (se guardan con `buyer_account_update` justo después
  de `register`), "Completa tus datos" no deja guardar sin ellas, y una cuenta vieja a la que le
  falten va a "Completa tus datos" al abrir Mi cuenta (`accountComplete` en `account.ts`). Solo
  front: no hay chequeo en el servidor. Es independiente de lo que exige cada pedido (Envío →
  Datos del cliente → "Obligatorio").
- Esquema/RPCs: `database.md` → "Cuentas de compradores".

## Vendedores con comisión (`@catalogohoy/sellers`, ruta `/admin/sellers`) — CAT-87 (2026-11-15)

- Cada vendedor (tabla `sellers`, sin acceso al panel) tiene un link `<tienda>/v/<slug>`
  (también con dominio propio; `?v=<slug>` también sirve). Es el MISMO catálogo con una franja
  "Te atiende X". El shell del storefront (`e-commerce.ts → resolveSeller`) resuelve el slug con el
  RPC `get_public_seller`, guarda la atribución en localStorage `ch-seller-<tenantId>` por **30 días**
  (último link gana) y deja la URL en la portada.
- Con vendedor atribuido, `effectiveCatalogInfo.whatsappButtons` se reemplaza por el WhatsApp del
  vendedor (si lo tiene) → el pedido le llega a él. La orden sale con `seller_id`.
- DB: `orders.seller_id` + `seller_commission_pct` (snapshot que copia el trigger
  `orders_attach_seller`, que además valida que el vendedor sea de la misma tienda; el cliente nunca
  manda el %) + `seller_commission_paid_at`. ⚠️ No confundir con `orders.commission` (costo de la venta
  manual, otra cosa).
- Comisión = % del vendedor × (total − envío + comisión manual), **solo órdenes `completed`**; abiertas
  (pending/credit) se informan aparte, canceladas no cuentan. Reporte por mes: RPC
  `get_seller_commissions`; "Marcar pagada": RPC `set_seller_commissions_paid` (por vendedor y mes).
- En la orden manual se puede elegir el vendedor (`order-save`, card "Vendedor").
- Permiso de equipo: módulo `vendedores` (view/create/edit/delete).

## Responsable de la orden (2026-12-10, pedido de Distribuidora Motofox)

- `orders.assigned_user_id` → `users.id`: la persona del equipo que lleva la orden. **No es el
  vendedor** (`seller_id`): el vendedor no entra al panel y existe solo para comisiones; el
  responsable es un dueño (`users_tenants.role='owner'`) o un miembro de equipo `accepted`.
- Trigger `orders_check_assignee`: solo alguien del panel del catálogo puede asignar, y solo a
  alguien del mismo catálogo (`assignee_not_in_team`). El checkout público (anon) no puede dejarlo
  (se ignora). Service role (edge/API) puede, pero igual valida que sea del catálogo.
- RPC `get_order_assignees(p_tenant_id)` → lista para el selector (vacía si no sos del catálogo).
  Front: `OrderAssigneesService` (carga por tienda, `nameFor`).
- UI: card "Responsable" en `order-save`; chip "Responsable: X" en el listado (escritorio y
  móvil) y en el detalle; filtro por responsable en Órdenes → Lista (también aplica al Excel).
  El tablero no filtra por responsable todavía.
- El cambio queda en Equipo → Historial (`assigned_user_id` → "responsable", con el nombre).
- Prueba: `scripts/cuba/order-assignee.e2e.js`.
- Límite por plan: ver `business-rules.md`.

## POS — Punto de Venta (`apps/catalogohoy/src/app/modules/pos/`, ruta `/pos`)

- Full-screen fuera del layout admin; gate por plan (Pro/Avanzado/Enterprise desde
  2026-12-28, `POS_ENABLED_PLANS` en `posEnabledGuard`).
  Settings en `pos-settings.store.ts` (localStorage por tenant): medios de pago, ticket
  (header/footer/logo), impresora térmica (WebUSB ESC/POS, 58/80 mm) y **tamaño del recibo
  imprimible** (`ticket.format`: 58 | 80 | media-carta | carta — los dos últimos con layout de
  factura; generadores `ticketReceiptHtml`/`sheetReceiptHtml` en `views/venta/venta.ts`).
- **Tasa personalizada sin valor (2026-12-28)**: `exchange_rate_type='custom'` con `custom_rate` null
  daba tasa 0 y bloqueaba todo cobro; ahora cobra con BCV USD y lo avisa en el pago (`customRateMissing`).
- **Cliente al cobrar (2026-12-28)**: "Cobrar" pasa primero por un paso OPCIONAL de cliente
  (`openCobrar` → modal `customerStep` pick/form → `openPayment`): buscar uno guardado, crearlo o
  "Continuar sin cliente". Con cliente ya asignado va directo al pago, que permite cambiarlo. No hay
  insert propio: el trigger `sync_customer_from_order` guarda/actualiza el cliente si la venta lleva
  teléfono. Sin permiso `clientes:view` no se muestra la lista, solo el formulario.
- **IVA (CAT-84)**: `buildTaxLine` (venta.ts) agrega el desglose informativo del impuesto del
  catálogo (`tenant_ecommerce_config.tax_rate/tax_label`) a los 3 formatos de recibo.
- **Offline F1+F2 (CAT-85)** — `offline/pos-offline.store.ts`:
  - F1: espejo de productos/config/tasa en IndexedDB al cargar con red; sin red se siembra vía
    `ProductStore.set` + `hydrate()` (EcommerceConfigStore/RateStore).
  - F2: cobrar sin red encola la venta (uuid → `orders.pos_client_id`, índice único por tenant,
    migración `20261006_orders_pos_client_id.sql`) y sincroniza FIFO en el evento `online`;
    duplicado (23505) = ya sincronizada; stock se descuenta al sincronizar. Chips de estado en el
    topbar del shell y badge en la pantalla de éxito.
  - Alcance: sesión ya abierta (corte de luz a mitad de jornada). F3 (service worker para abrir
    sin red + reconciliación multi-dispositivo) pendiente.
- **Ventas (CAT-95)** — `views/ventas`, ruta `/pos/ventas`: historial de tickets del POS (incl.
  devoluciones) agrupado por día con neto diario; detalle con cliente, ítems y medio de pago.
- **Devoluciones (CAT-96)**: una devolución es una orden negativa llamada `Devolución #<ref>` (sin
  FK a la venta). `PosService.getReturnedQuantities` suma lo ya devuelto por línea
  (productId|variantId|size|name) y `processReturn` rechaza devolver más que vendido − devuelto.
- **Tallas del principal (CAT-94)**: en productos con variantes Y tallas propias, "Producto
  original" abre la lista de tallas del principal (`optionsBaseSizes` en venta.ts).
- ⚠️ Gotcha: todo ícono nuevo debe registrarse en
  `libs/catalogohoy/core/src/providers/icons/providers/lucide.provide.ts` (import + lista); un
  ícono sin registrar rompe el render del componente a mitad de change detection.

Cuando falla la publicación del catálogo en Meta, el canal muestra el detalle devuelto por el servicio hasta el siguiente intento y vuelve a consultar la conexión guardada.

Al agregar la primera variante desde el editor se desactiva «Vender también el producto original». El catálogo calcula el precio «Desde» entre variantes visibles disponibles. Los productos existentes con variantes conservan la opción original hasta que el comercio la desactive.
