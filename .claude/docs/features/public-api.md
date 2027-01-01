# API pública (tokens por tienda) — 2026-11-05

Pedido de Nicolas: que software externo (primero **Work by Agents**, agentes de IA) gestione
catálogos de clientes de CatalogoHoy.

## Piezas
- **Edge `public-api`** (verify_jwt=false, auth propia). Base: `https://api.catalogohoy.com/functions/v1/public-api`.
  - `GET /docs` docs públicas (markdown, fuente: `public-api/docs.ts`). `GET /v1/me`, `GET /v1/tools`,
    `POST /v1/tools/{name}`, atajos REST `GET /v1/products|orders|categories|customers|store`.
  - `POST /mcp`: servidor MCP (JSON-RPC, Streamable HTTP sin SSE): initialize, tools/list, tools/call.
- **Motor de tools**: `supabase/functions/_shared/catalog-tools.ts` = copia de TOOLS + helpers + runTool de
  `wa-store-bot` (mismas reglas de stock, órdenes, Bs, estados, gastos). El bot sigue con su propia copia:
  **si cambias una tool del bot, replícala aquí** (pendiente: que el bot importe el módulo).
  - La API traduce URLs (`photo_urls`, `logo_url`, `banner_url`, `attachment_urls`) a "fotos pendientes":
    descarga (https, ≤10 MB, jpg/png/webp, pdf en gastos) y sube a S3 `api/{tenantId}/…`.
  - No expone `send_products` ni `discard_photos` (son de WhatsApp).
- **Chats (solo lectura, 2026-12-04)**: `public-api/chat-tools.ts` → `list_chats` (search por nombre/@usuario/teléfono
  por dígitos, `0424…` local también; channel, unread_only, paginado) y `get_chat_messages` (por chat_id o phone; últimos
  N en orden cronológico, `before_id`/`since`, transcripciones, susurros `internal`, notas internas). Scope `chats:read`
  (migración `20261204130000_public_api_chats_scope.sql` + opción "Chats" en Perfil → API). **No hay tool para enviar
  ni para marcar leído**: leer no toca `unread_count`. REST: `GET /v1/chats`, `GET /v1/chats/{id}/messages`.
  Pedido de Nicolas para que Claude lea las conversaciones de soporte por el conector.
- **DB** (migración `20261105_public_api_tokens.sql`): `api_tokens` (hash SHA-256, prefix, scopes, expires,
  revoked) y `api_request_log`. RLS on sin policies. RPCs `api_tokens_list`, `api_token_create` (devuelve el
  token en claro una sola vez), `api_token_revoke`, `api_request_log_list`: exigen owner/admin
  (`api_tenant_admin_user`).
- **Docs para desarrolladores**: https://help.catalogohoy.com/api (`apps/help/src/pages/ApiDocs.tsx`). Mantener al día con scopes/tools.
- **Panel**: pestaña **API** en Perfil (`/admin/profile?tab=api`, componente `libs/catalogohoy/profile/src/presenter/api-access`). Nicolas no la quiere en el menú lateral.

## Reglas de seguridad
- Token `cht_` + 48 hex, en `Authorization: Bearer`, `X-API-Key` o `?key=` en la URL (este último para
  conectores personalizados de claude.ai, que no permiten headers; 2026-11-14). El tenant sale SIEMPRE del token. Scopes: `{products,orders,settings,expenses}:{read,write}`,
  `customers:read`, `chats:read`. Máx. 10 tokens activos por tienda.
- El token muere si se revoca, vence, o su creador deja de ser owner/admin.
- 120 llamadas/min por token (contando `api_request_log`; env `PUBLIC_API_RATE_LIMIT`).
- Disponible para todos los planes (los límites de plan los ponen los triggers de products/orders).
- A futuro: OAuth para que terceros pidan acceso sin que el dueño copie tokens.

## Deploy
El entrypoint desplegado es un stub de 1 línea que importa el `index.ts` real desde
raw.githubusercontent.com fijado a un SHA de main. Para publicar cambios: merge y redeploy del stub con el SHA nuevo.
Los tokens no se editan: para sumar un scope nuevo (p. ej. `chats:read`) se crea otro token o se hace
`update api_tokens set scopes = array_append(scopes,'chats:read') where id = …`. Los clientes MCP (claude.ai) cachean
`tools/list`: tras agregar tools hay que desconectar/reconectar el conector para que aparezcan.

## Otro servidor MCP: edge `mcp` (el de Otto)
No confundir con `public-api`. La edge `mcp` (verify_jwt=false, código en `supabase/functions/mcp/index.ts`,
versionada el 2026-12-14) es el MCP que usa **Otto en Slack** (OpenClaw) con la key `otto-crm` de la tabla
`mcp_api_keys` (hash SHA-256, prefijo `chmcp_`, tenant 6). Tools: productos + CRM (`list_conversations`,
`get_conversation`, `send_message` real por WhatsApp/IG/TikTok/Messenger, `mark_conversation_read`,
`add_internal_note`). `send_message` responde por `chats.channel_account_id` (`pickWhatsappAccount` /
`pickSocialAccount`): hasta la v25 usaba `.maybeSingle()` sobre "la" cuenta activa y desde que el tenant 6 tiene
dos números de WhatsApp (2026-12-09) todo envío fallaba con "La tienda no tiene un número de WhatsApp conectado"
(CAT-229/CAT-247). Deploy: stub que importa `index.ts` desde raw.githubusercontent fijado a un SHA, como `public-api`.
