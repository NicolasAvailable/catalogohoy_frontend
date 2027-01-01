# Features — Soporte (rate, reports, analytics, home)

## rate (`@catalogohoy/rate`)

- **Rol**: tasas de cambio para Venezuela (BCV dólar/euro/custom) y conversión de moneda.
- `ExchangeRate` (bcv_usd, bcv_eur, custom_rate, active_rate). `RateStore` con
  `loadRates()` (auto-sincroniza BCV), `updateActiveRate()`, `updateCustomRate()`. Ruta `/admin/rates`.
- Tasas globales en tabla `exchange_rates` (id=1) + `bcv_rates`. La tasa activa define el
  símbolo de moneda en la config del catálogo. BCV se scrapea por edge function (`bcv-rates`).
- **Calculadora de divisas** (2026-12-14, `presenter/components/rate-calculator`): debajo de las
  tarjetas en Tasas del día (`/admin/exchange-rates`, solo VE). Arranca en la tasa activa del
  catálogo; el selector (Dólar BCV / Euro BCV / Tasa personalizada si está configurada) es
  **local**: no escribe en `tenant_currency_config`. Convierte en ambos sentidos, acepta "1.234,56"
  y "1234.56" (`parseAmount`), copia montos formateados es-VE. Variación diaria = tasa actual vs.
  la última fila de `bcv_rates` de un día anterior (día de Caracas, UTC-4) vía
  `RateService.getBcvDailyChange()` → `RateStore.bcvDaily`. Fecha en `America/Caracas`.
  E2E: `scripts/cuba/rate-calculator.e2e.js`.

## reports (`@catalogohoy/reports`)

- **Rol**: reportes (semanales / on-demand) con métricas; compartibles públicamente por token.
- `ReportSnapshot` (orders byStatus, sales USD/Bs + avgTicket + byDay, topProducts, topCustomers,
  paymentMethods) — **inmutable**, computado al crear vía RPC `build_report_snapshot`.
- Rutas admin: `/` (list), `/new` (guard `teamPermissionGuard('reportes','create')`), `/:id`.
  Ruta pública: `public/report/:token` (sin auth, RPC `get_public_report`).
- **Borrado lógico** (`deleted_at`) para mantener el quota honesto (límite por plan).
- **Límite mensual** = el del plan (`REPORTS_LIMIT_BY_PLAN` en `list.ts`) + `tenant_limits.extra_reports`
  (adicionales comprados o regalados a esa tienda; se repiten cada mes hasta ponerlos en 0).
- El email de reporte semanal lo manda `send-weekly-report` (cron, ver `business-rules.md`).
- **Plantillas** (tabla `report_templates`, RLS por miembro): título + métricas + periodo
  relativo (`last_7/30/90_days`, `previous_week`, `previous_month`, `current_month`; nunca
  rango fijo). "Generar ahora" crea un `reports` nuevo con `template_id` y cuenta para el
  límite mensual; los anteriores quedan (historial por plantilla en la lista). Borrar una
  plantilla no borra sus reportes (`on delete set null`). Rango en `resolvePresetRange()`.
- **Métricas** (`METRIC_OPTIONS`): además de orders/sales/topProducts/topCustomers, el
  snapshot trae `comparison` (periodo anterior de igual duración), `profit` (igual que
  Órdenes → Métricas: costo actual, sin canceladas; `profit.discounts` = descuentos de la
  orden que restan de la ganancia, CAT-228), `customers` (nuevos vs recurrentes por
  teléfono), `channels` (`orders.source`), `shipping`, `discounts`, `weekdays` (UTC).
  Reportes viejos no tienen esas claves → `normalizeMetricsConfig` las pone en false
  (paymentMethods en true, que antes se mostraba siempre).
- **Ventas por producto** (métrica `productSales`, 2026-12-04, pedido de Motofox): sección del
  reporte con cada producto vendido; al tocarlo muestra quién lo compró, en qué orden y cuántas
  unidades (+ por cliente), con buscador. NO la calcula `build_report_snapshot`: la arma
  `ProductSalesSnapshotService` en el cliente al generar (ReportStore.create → `extraSnapshot`) con
  `buildProductSales()` (`@catalogohoy/order`), y queda en `snapshot.productSales` (inmutable, se ve
  igual en el link público y sale en el Excel como hoja "Ventas por producto"). Cuenta los estados
  de `defaultProfitStatusKeys` (sin etapas con comportamiento cancelada) y guarda `excluded`
  (cuántas órdenes y de qué estados quedaron fuera). Las líneas escritas a mano (`__custom__` /
  `isCustom`) se suman al producto si su nombre coincide con UN solo producto del catálogo
  (`matchHandwrittenProduct`); si no, salen como "Escrito a mano". Esas líneas no descuentan stock,
  por eso antes "faltaban" ventas.
- **Plantillas sugeridas** (`SUGGESTED_REPORT_TEMPLATES`): en "Nuevo reporte" (Ventas por producto,
  Resumen del mes, Clientes) rellenan título/periodo/métricas y activan "Guardar como plantilla".
  `/admin/reports/new?plantilla=product-sales` la preselecciona.

## expenses (`@catalogohoy/expenses`)

- **Rol**: "Gastos y facturas" (`/admin/expenses`, 2026-10-30, pedido de Distribuidor Motomax):
  la tienda carga facturas de proveedores, compras de mercancía y otros gastos, con foto/PDF,
  categoría, moneda, estado (pagado / por pagar + vencimiento). Vista por mes con totales
  (gastado, pagado, por pagar) y gasto por categoría.
- Gráfica "Gastos por día" (`ui-stacked-day-chart`): barras apiladas por categoría o por
  pagado / por pagar, solo moneda principal, calculada en el front (`dailyBreakdown`).
- Tabla `tenant_expenses`. Adjuntos en `attachments` jsonb `[{url,name,type}]` (máx. 10: fotos,
  PDF, Excel/CSV, Word, XML; nunca SVG) a S3 vía `signedUpload(..., 'invoice', tenantId)`
  (`invoices/{tenantId}/…`, mismo prefijo que las facturas de órdenes). Proveedor, monto,
  moneda, categoría, estado y fecha son obligatorios; el resto se marca "(opcional)".
- Avisos de vencimiento por email + WhatsApp: edge `send-expense-reminders` (ver
  `integrations.md`). Opt-out: `users.notify_expense_reminders` (Perfil → Notificaciones).
- **Estados propios + abonos** (2026-11-02, como los de órdenes): tabla `expense_stages`
  (migración `20261102_expense_stages.sql`). Una fila con `system_status` personaliza un estado
  base (Por pagar / Pagada); sin él es un estado propio ("A crédito") que **se comporta como su
  `base_status`**. `tenant_expenses.status` sigue siendo la verdad (totales, avisos, bot);
  `stage_id` dice en qué estado propio está. Trigger `tenant_expenses_sync_stage` mantiene la
  coherencia (si el status cambia a otro base, sale del estado propio). Borrar un estado deja
  sus gastos en su base (FK `ON DELETE SET NULL`). Claves en el front: `pending|paid|stage:<uuid>`
  (`domain/expense-stage.ts`). Editor: botón "Estados" (`expense-stages-modal`).
  `paid_amount` = abonado de una factura por pagar; Por pagar = amount − paid_amount, Pagado
  incluye abonos; con status `paid` se guarda 0. Avisos y bot usan lo que falta.
- Orden de despliegue: migración ANTES del front (el perfil guarda `notify_expense_reminders`).
- Permiso de equipo **`gastos`** (view/create/edit/delete). Es info financiera: los miembros
  sin ese permiso NO la ven (RLS con `_tenant_module_allowed`, no `_pos_can_access_tenant`).
- Totales separados por moneda (USD y Bs no se suman). Pendiente: balance mensual
  gastos vs. ventas / ganancia (siguiente paso).

## analytics (`@catalogohoy/analytics`) — sección **Métricas** (2026-12-21)

- **Rol**: sección **Métricas** del panel (`/admin/metrics`, permiso de equipo `analiticas`/view,
  etiqueta "Métricas"). Junta lo que antes eran Órdenes → tab Métricas y Analíticas. Pestañas
  (`METRICS_ROUTES`, shell `MetricsShellComponent`):
  - `overview` **Visión general**: KPIs últimos 30 días vs 30 anteriores (visitantes únicos,
    órdenes, facturación, ticket, conversión = órdenes/visitantes), visitas por día, ventas por
    día, heatmap "¿Cuándo te visitan más?" con frase del pico y productos más vistos.
  - `sales` **Ventas y clientes**: `<lib-order-metrics section="sales">` (vive en
    `@catalogohoy/order`, ver commerce.md) + bloque Clientes (únicos/una vez/recurrentes,
    mejores clientes, heatmap "¿A qué hora te compran?" por hora local).
  - `products` **Productos**: `<lib-order-metrics section="products">` (gráfica + top vendidos +
    ventas por producto) + "Productos más vistos" (evento `product_viewed` de PostHog).
  - `visits` **Visitas**: el dashboard viejo de analíticas + donut "¿De dónde llegan tus
    visitas?" (`classifyVisitSource`: Instagram/Facebook/WhatsApp/TikTok/Google/Directo/Otros; los
    referrers `*.catalogohoy.com` cuentan como Directo: es navegación dentro del catálogo).
- Redirecciones: `/admin/analytics` → `/admin/metrics/visits`; el tab "Métricas" de Órdenes
  navega a `/admin/metrics/sales` (ya no hay dashboard dentro de Órdenes).
- **Acceso por plan** (`metricsPageLock`, decisión de Nicolas 2026-12-21): **gratis** = todo
  bloqueado; **básico** = Ventas y Visitas abiertas, Visión general y Productos piden **Pro**
  (badge Pro en la pestaña); **pro/avanzado/enterprise** = todo. En una pestaña bloqueada no se
  carga ningún dato: el shell muestra un banner y `lib-metrics-locked` (mockup borroso con
  candados) que abre `MetricsUpgradeDialogComponent` (`requires: 'paid' | 'pro'`) →
  `/admin/plans`. En el sidebar, Métricas lleva badge Pro en plan gratis.
- **Periodo**: un solo selector (`lib-metrics-period-picker`, en el shell) escribe en
  `OrderMetricsPeriodStore` (Hoy/7/30/90 días/rango); todas las pestañas recargan con un
  `effect` sobre `period.current()`. La variación compara contra `previousRange()` (periodo
  anterior del mismo largo). Las visitas también se filtran: el front manda `from`/`to`.
- **Productos**: KPIs del periodo (unidades, ventas, **ganancia total**, **stock parado**) y
  tabla de stock parado (`idleStock`: productos con stock que no se vendieron en el periodo,
  cualquier estado menos cancelada; valor = stock × costo, o × precio si no tiene costo).
- `AnalyticsService` invoca la edge function `posthog-analytics` con el **slug de la URL**
  (no de localStorage — si no, da analíticas en cero al navegar directo).
- La edge function acepta `from`/`to` opcionales (ISO, máx. 400 días; sin ellos, últimos 30
  días) y devuelve `range` (lo que usó) y `rangeDays` (visitas por día del periodo). Si la
  función desplegada no devuelve `range`, Visión general avisa que las visitas son de 30 días.
- La edge function además devuelve `previous` (mismos conteos del periodo anterior),
  `topViewedProducts` y `sources` (utm_source → $referring_domain → `$direct`); valida el slug (solo `a-z0-9-`, sin límite de largo: hay slugs de 270+ caracteres).
  Son opcionales en el front: si la función desplegada es vieja, esos bloques no se muestran.
  Desplegada en producción como v74 (2026-12-21, ya con `from`/`to`).
- Matriz de horas activas: domingo=0…sábado=6, horas 0-23, **en UTC**. Se muestra en la hora
  local del navegador con `shiftHourMatrix(m, localUtcOffsetHours())` (antes Visitas la corría
  fija a Caracas UTC-4).
- **Velocidad (2026-12-28)**: lo lento son las visitas (`posthog-analytics`: mediana 1,7 s, p90 3,8 s,
  picos de 16 s; las órdenes ~0,1 s). Reglas: ningún bloque espera a otro (cada KPI/gráfica de Visión
  general tiene su propia carga; Ventas pinta los totales sin esperar la lista de órdenes);
  `AnalyticsStore` guarda las visitas en `localStorage` (`analytics-cache.ts`, por tienda y periodo,
  2 días): se muestran de una vez y se actualizan por detrás (`isRefreshing` → "Actualizando
  visitas…" en el shell); con menos de 5 min no se vuelven a pedir. "Hoy" y los rangos pasados solo
  sirven con la fecha exacta. El shell pide las visitas al entrar a cualquier pestaña. Las órdenes
  se recuerdan solo en memoria (`OrderMetricsCache`) y siempre se vuelven a pedir. Si las visitas
  fallan sin datos guardados se muestra "—" y un aviso, nunca 0.
- E2E: `scripts/cuba/metrics.e2e.js` (planes avanzado, básico y gratis; video y capturas) y
  `scripts/cuba/metrics-speed.e2e.js` (teléfono, con las demoras reales; imprime los tiempos).
- Sidebar: los menús con hijos pueden tener `data.defaultRoute` (sidebar.constants.ts). Al abrir
  un menú colapsado que no está activo, `toggle()` navega a esa ruta: Métricas → Visión general,
  Productos → Listado de productos. Productos arranca abierto; Métricas colapsado.
- Ganancia total vive en **Ventas y clientes** (`data-testid="metrics-sales-profit"`), siempre visible:
  sin costos cargados muestra "—" y "Carga el costo de tus productos para verla". Productos ya no la repite.
- KPIs de Productos (unidades, ventas, productos distintos) suman `soldProducts` (todos los vendidos
  del periodo); `topProducts` es solo el top 10 de la gráfica/tabla. Antes sumaban solo el top 10
  (Librería Tauro: $10.687 vs $62.602 facturados).
- Heatmaps día×hora (¿A qué hora te compran?, ¿Cuándo te visitan más?, Horas activas): siempre a
  ancho completo, dentro de `overflow-x-auto` (`data-testid="heatmap-scroll"`) con `min-w-[720px] h-72`,
  así en teléfono hacen scroll horizontal en vez de aplastarse. `heatmapOptions(..., '100%')`.
- Skeletons: `lib-metrics-skeleton` (order lib, `data-testid="metrics-skeleton"`) en Ventas/Productos
  (`showSkeleton` hasta que llegan `order_metrics` + órdenes del periodo, no en recargas silenciosas)
  y en Visión general (mientras cargan órdenes o visitas). Productos más vistos usa `ui-skeleton-list`.
  En el E2E, tras cambiar el periodo el KPI desaparece por el skeleton: esperar la petición, no el texto.
- Parámetros de transloco (`{count}`): la clave TIENE que existir en es/en/fr/pt.json, si no
  se muestra el texto crudo con las llaves.

## home (`@catalogohoy/home`)

- **Rol**: dashboard de inicio con KPIs de órdenes del tenant. `HomeStore` lee
  `OrderService.getHomeStats(tenantId)`.
- El **modal de anuncio "Llegó la IA"** ya **no** vive acá: se movió al shell del admin
  (`app-base`, componente `AiAnnouncement` en `apps/catalogohoy/.../layouts/components/ai-announcement/`)
  para que aparezca en **cualquier** vista del admin, no solo el Home. Una vez por **usuario
  autenticado** vía tabla `user_announcement_views` + RPCs `has_seen_announcement`/`mark_announcement_seen`,
  clave `ai_v1`; se abre en `ngAfterViewInit` después de hidratar la sesión. Botones Cerrar /
  Explorar (→ `/admin/products/create`). Imagen hero en `apps/catalogohoy/public/ai-generate-preview.png`.

## Modales de bienvenida por sección ("¿Cómo funciona?", 2026-12-18)

- La **primera vez** que un usuario entra a Inicio, Productos, Órdenes, Categorías,
  Clientes, Tasas del día, Editar catálogo, Gastos y facturas, Vendedores, Reportes,
  Equipo, Analíticas, Referidos, Chat (conversaciones), Punto de venta (`/admin/pos`),
  Instagram y Facebook (`/admin/meta`), Asistente WhatsApp o Perfil se abre un modal de 2-3 pasos con un clip corto por paso
  (`SectionTourComponent` en `apps/catalogohoy/.../layouts/components/section-tour/`, montado
  en `app-base`). Pasos, textos y artículo de "Saber más" en `section-tours.ts`.
- Solo en la ruta exacta de la lista (no en crear/editar). Planes no tiene modal a
  propósito (es la página de precios/pago), ni el POS de pantalla completa `/pos`. "Visto" por **usuario** y entre
  dispositivos con las mismas RPC de anuncios (`has_seen_announcement` /
  `mark_announcement_seen`), clave `section_tour_<id>_v<version>`, cacheado en localStorage
  (`chy_seen_<clave>_<uid>`). Cerrar con X/Esc/fondo también cuenta como visto. Subir
  `version` vuelve a mostrar esa sección a todos. PostHog: `section_tour_shown` /
  `_completed` / `_dismissed`.
- Clips: `apps/catalogohoy/public/tours/<seccion>/<n>.mp4` (800x500, h264, sin audio, en
  bucle). Se regeneran con `scripts/section-tours/record-clips.js` (Playwright + ffmpeg,
  backend falso con datos de la cuenta demo en `fixtures.js`). E2E:
  `scripts/section-tours/section-tours.e2e.js`. Para sumar una sección: agregarla a
  `SECTION_TOURS`, su clip en `CLIPS` del grabador y los textos en los 4 i18n.

## core / environments

- Ver `architecture.md` (Core: SupabaseClientProvider, MetaPixel, iconos, PrimeNG; Environments:
  config por sub-módulo, se importa de `@catalogohoy/env`).

## Agente IA de la bandeja (`@catalogohoy/chat`, ruta `/admin/chat/agent`) — CAT-221 v2 (2026-12-04)

- Onboarding de 5 pasos estilo Tiendanube (`AgentSetupComponent`): Personalización → Biblioteca → Atención humana → Probar → Conectar. Cada "Próximo paso" guarda (`onboarding_step`); se reabre desde el ⋮ de la bandeja ("Configurar agente IA").
- Estado: `InboxAgentStore` (`isActive` = `enabled && onboardedAt`) + `InboxAgentService` (CRUD, `simulate`, `feedback`, `hold`).
- Interruptor "Agente" en la cabecera de cada conversación (`chats.agent_enabled`, default true), visible solo si el agente está activo en el canal del chat.
- Si alguien del equipo tiene texto en el composer, el agente NO se apaga: se marca `chats.agent_hold_until` (RPC `inbox_agent_hold`, máx. 60 s, renovado cada 5 s) y aparece el aviso "Estás escribiendo…". Al borrar el texto o salir del chat se libera.
- **Beta (2026-12-06): solo visible en la tienda de soporte (tenant 6)** vía `isAgentBetaTenant` / `AGENT_BETA_TENANT_IDS` (menú ⋮, ruta con `canMatch`, interruptor por chat). Para abrirlo a todos, quitar ese filtro. En el tenant 6 la primera fila de `inbox_agents` nace `enabled=true, channels=['whatsapp']` para no apagar a Otto (que con mode=on se apaga si la fila existe y está apagada).
- Solo Avanzado/Enterprise (`canConnectChannels`); en otros planes se puede configurar y probar pero no activar. Cada respuesta real gasta créditos de IA.
- Backend: edge function `inbox-agent` (ver `integrations.md`). Prueba E2E: `/mnt/project-files/agente-ia-bandeja/e2e-agente.mjs` (bloquea todos los `*-send`).
