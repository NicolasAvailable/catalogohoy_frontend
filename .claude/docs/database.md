# Supabase Database Schema

Source of truth extracted directly from Supabase table definitions.
All queries use `@supabase/supabase-js` via `inject(SupabaseClientProvider).client`.

---

## Entity Relationship Overview

```
tenants (slug → unique)
  ├── tenant_ecommerce_config  (tenant_id → tenants.id)
  ├── tenant_currency_config   (tenant_id → tenants.id)
  ├── tenant_business_hours    (tenant_id → tenants.id)
  ├── categories               (tenant_id → tenants.id, auth_user_id → users.auth_user_id)
  ├── products                 (tenant_id → tenants.id, auth_user_id → users.auth_user_id)
  │     └── product_categories (product_id + category_id  junction)
  ├── orders                   (tenant_id → tenants.id)
  ├── whatsapp_accounts        (tenant_id → tenants.id)
  └── users_tenants            (tenant_id + user_id  junction, role, is_default)
        └── users              (auth_user_id → Supabase auth.users.id)

exchange_rates                 (singleton id=1 · UNRESTRICTED · no RLS)
```

---

## Tables

### `tenants`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| name | text | NULL | Display name |
| slug | text | NULL | **Unique** — primary storefront filter |
| country_code | text | `'VE'` | ISO country code |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Lectura pública de tenants | SELECT | public | `true` | — |
| public can read tenant slugs | SELECT | public | `true` | — |
| tenant_update | UPDATE | public | `true` | `true` |

**Storefront lookup:**
```typescript
await supabase.from('tenants').select('id, name').eq('slug', slug).single();
```

---

### `tenant_slug_changes` (2026-07-08)

Historial de cambios de slug (auditoría + rate limit). Solo la RPC
`change_tenant_slug` escribe (security definer); RLS SELECT para miembros del
tenant (vía `users_tenants` + `users.auth_user_id`).

| Column | Type | Notes |
| --- | --- | --- |
| id | int8 | PK identity |
| tenant_id | int8 | FK → tenants (cascade) |
| old_slug / new_slug | text | |
| changed_by | uuid | auth.uid() del owner |
| changed_at | timestamptz | default now() |

**RPC `change_tenant_slug(p_tenant_id, p_new_slug)`** → jsonb `{slug, remaining}`.
Valida: sesión, rol `owner`, formato `^[a-z0-9]+(-[a-z0-9]+)*$` (3–40), lista de
subdominios reservados (www/api/auth/admin/…), unicidad, y **máx
`coalesce(tenants.slug_change_limit, 2)` cambios por 30 días rodantes** (override
por tenant; el demo tenant 6 tiene 100). Errores por `raise exception`: `not_authorized`,
`invalid_slug`, `reserved_slug`, `same_slug`, `slug_taken`, `limit_reached`.
Solo `authenticated` puede ejecutarla. Migraciones: `20260708_tenant_slug_change.sql` + `20260708_tenant_slug_change_limit_override.sql` (columna `tenants.slug_change_limit`).

---

### `users`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| name | text | NULL | |
| last_name | text | NULL | |
| email | text | NULL | Unique |
| phone | text | NULL | |
| timezone | text | `'America/Caracas'` | |
| country_code | text | `'VE'` | |
| auth_user_id | uuid | `gen_random_uuid()` | **Unique** — links to `supabase.auth.users.id` |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| users read own row | SELECT | public | `auth.uid() = auth_user_id` | — |
| auth hook can insert users | INSERT | supabase_auth_admin | — | `true` |
| user can update own profile | UPDATE | public | `auth_user_id = auth.uid()` | `auth_user_id = auth.uid()` |
| users can update own profile | UPDATE | public | `auth_user_id = auth.uid()` | `auth_user_id = auth.uid()` |
| users can update their own profile | UPDATE | public | `auth.uid() = auth_user_id` | `auth.uid() = auth_user_id` |
| users update own row | UPDATE | public | `auth.uid() = auth_user_id` | `auth.uid() = auth_user_id` |

> **Note:** There are 4 duplicate UPDATE policies — consider consolidating into one.

**Lookup by auth session:**
```typescript
const { data: { user } } = await supabase.auth.getUser(); // user.id = UUID
await supabase.from('users').select('id').eq('auth_user_id', user.id).maybeSingle();
```

---

### `users_tenants`

Junction table — links users to the tenants they manage.

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| user_id | int8 | NULL | FK → users.id |
| tenant_id | int8 | NULL | FK → tenants.id |
| role | text | NULL | e.g. `'owner'`, `'admin'`, `'member'` |
| is_default | bool | `false` | Primary tenant for this user |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled — **No policies defined**

> **Warning:** RLS is ON but there are zero policies, so all access is **denied** by default. Reads work only through joins from tables that already passed their own RLS checks, or via service-role key.

**Get active tenant for logged-in user:**
```typescript
// Preferred: default tenant
await supabase.from('users_tenants')
  .select('tenant_id, tenants(id, name, slug)')
  .eq('user_id', userData.id)
  .eq('is_default', true)
  .maybeSingle();

// Fallback: first tenant
await supabase.from('users_tenants')
  .select('tenant_id, tenants(id, name, slug)')
  .eq('user_id', userData.id)
  .limit(1).maybeSingle();
```

---

### `categories`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| name | text | NULL | Unique |
| description | varchar | NULL | |
| position | numeric | NULL | Display order |
| is_visible | bool | `true` | |
| auth_user_id | uuid | `gen_random_uuid()` | FK → users.auth_user_id |
| tenant_id | int8 | NULL | FK → tenants.id |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Lectura pública de categorías | SELECT | public | `true` | — |
| Users can view own categories | SELECT | public | `auth.uid() = auth_user_id` | — |
| Users can insert own categories | INSERT | public | — | `auth.uid() = auth_user_id` |
| Users can update own categories | UPDATE | public | `auth.uid() = auth_user_id` | — |
| Users can delete own categories | DELETE | public | `auth.uid() = auth_user_id` | — |

**Admin query (by auth user, ordered by position):**
```typescript
await supabase.from('categories')
  .select('*')
  .eq('auth_user_id', user.id)
  .order('position', { ascending: true });
```

**Storefront query (visible only):**
```typescript
await supabase.from('categories')
  .select('id, name')
  .eq('tenant_id', tenant.id)
  .eq('is_visible', true)
  .order('position', { ascending: true });
```

**Reorder (bulk update):**
```typescript
await Promise.all(
  categories.map((cat, index) =>
    supabase.from('categories').update({ position: index }).eq('id', cat.id)
  )
);
```

---

### `products`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| name | text | NULL | |
| description | varchar | NULL | |
| price | numeric | NULL | |
| price_promotional | numeric | NULL | |
| production_cost | numeric | NULL | Cost of production |
| photos | text[] | NULL | PostgreSQL text array (`text[]`) |
| stock | numeric | NULL | |
| sku | text | NULL | Unique product code (optional) |
| auth_user_id | uuid | `gen_random_uuid()` | FK → users.auth_user_id |
| tenant_id | int8 | NULL | FK → tenants.id |
| created_at | timestamp | `now()` | |
| position | int4 | NULL | Orden manual en el catálogo |
| is_hidden | bool | `false` | Oculto del storefront (el sitemap dinámico `api/sitemap.ts` lo excluye) |
| is_sold_out | bool | — | Agotado (se sigue mostrando) |
| is_wholesale / wholesale_tiers | bool / jsonb | — | Precios de mayoreo |
| is_sized / sizes | bool / jsonb | — | Tallas |
| is_variant / variants | bool / jsonb | — | Variantes |
| search_blob | text | NULL | Texto plano para búsqueda |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Lectura pública de productos | SELECT | public | `true` | — |
| Users can view their own products | SELECT | authenticated | `auth.uid() = auth_user_id` | — |
| Users can insert their own products | INSERT | authenticated | — | `auth.uid() = auth_user_id` |
| Users can update their own products | UPDATE | authenticated | `auth.uid() = auth_user_id` | `auth.uid() = auth_user_id` |
| Users can delete their own products | DELETE | authenticated | `auth.uid() = auth_user_id` | — |

**Join with categories (storefront):**
```typescript
await supabase.from('products')
  .select('*, product_categories(categories(*))')
  .eq('tenant_id', tenant.id);
```

**Search + sort (storefront):**
```typescript
let q = supabase.from('products')
  .select('*, product_categories(categories(*))')
  .eq('tenant_id', tenant.id);

if (search) q = q.or(`name.ilike.%${search}%,description.ilike.%${search}%`);
if (orderBy === 'price_asc')  q = q.order('price', { ascending: true });
if (orderBy === 'price_desc') q = q.order('price', { ascending: false });
if (orderBy === 'name_asc')   q = q.order('name',  { ascending: true });
```

---

### `product_categories`

Junction table — many-to-many between products and categories.

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | `nextval(...)` | PK (auto-sequence) |
| product_id | int8 | NULL | FK → products.id |
| category_id | int8 | NULL | FK → categories.id |
| position | int4 | `0` | Orden de las categorías **de un producto** (lo usan `list_tenant_products_admin` y el bot/MCP). No es el orden dentro de la categoría. |
| category_position | int4 | NULL | Orden del producto **dentro de la categoría** (CAT-209, 2026-12-01). NULL = sin orden propio → al final, por `products.position`. Lo escribe la RPC `reorder_category_products(p_category_id, p_product_ids)` (invoker + `_pos_can_access_tenant`). |
| created_at | timestamp | `now()` | |

> **No borrar+reinsertar vínculos** al editar categorías de un producto: se perdería `category_position`. `ProductService.syncCategories`/`replaceCategories` y `relinkCategories` (catalog-tools) solo quitan los que sobran e insertan los nuevos.
>
> **Storefront con categoría + orden manual** consulta desde `product_categories` (`products!inner(*)`), ordena por `category_position nullslast, products(position), product_id` (PostgREST no ordena `products` por una relación a-muchos). Ojo: `order=products(col)` exige que `col` esté en el select embebido.

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Authenticated users can read product categories | SELECT | authenticated | `true` | — |
| Authenticated users can insert product categories | INSERT | authenticated | — | `true` |
| Authenticated users can update product categories | UPDATE | authenticated | `true` | `true` |
| Authenticated users can delete product categories | DELETE | authenticated | `true` | — |

> **Note:** Only `authenticated` role has access. Anonymous/public users cannot read `product_categories` directly — storefront reads products with nested joins which rely on the `products` table's public SELECT policy.

**Insert after product create/update:**
```typescript
await Promise.all(
  categoryIds.map((category_id) =>
    supabase.from('product_categories').insert({ product_id, category_id })
  )
);
```

---

### `orders`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK (ALWAYS generated) |
| tenant_id | int8 | NULL | FK → tenants.id |
| name | text | NULL | Customer name |
| phone | text | NULL | |
| comments | text | NULL | |
| status | text | `'pending'` | `'pending'` \| `'completed'` \| `'credit'` \| `'cancelled'` |
| products | jsonb | `'[]'::jsonb` | **Embedded order lines** — see `OrderItem` below |
| total_usd | numeric | `0` | |
| total_bs | numeric | `0` | Venezuelan bolivares |
| created_at | timestamp | `timezone('utc')` | |
| updated_at | timestamp | `timezone('utc')` | |
| credit_installments | jsonb | NULL | CAT-79: plan de cuotas `[{dueDate,amount?,paid?}]` de órdenes a crédito (NO es ledger de abonos) |
| credit_reminded_at | timestamptz | NULL | CAT-79: anti-spam del cron `send-credit-reminders` (no repite la misma orden por 7 días) |
| payment_condition | text | NULL | Condición que ELIGIÓ el cliente en el checkout: `'cash'` \| `'credit'` (check constraint). `'credit'` = pidió a crédito pero la orden nace `pending`; pasarla a status `credit` es del comerciante. NULL = sin selector (admin/POS/históricas). Migración `20260928_checkout_credit_conditions.sql` |
| stage_id | uuid | NULL | FK → `order_stages.id` ON DELETE SET NULL. Estado propio de la tienda (ej. "Despacho"); su `base_status` = `orders.status` (trigger `orders_sync_stage` lo limpia si no coincide). Migración `20261029_order_stages.sql` |
| assigned_user_id | int8 | NULL | FK → `users.id` ON DELETE SET NULL. **Responsable** de la orden (dueño o miembro aceptado; ≠ `seller_id`). Trigger `orders_check_assignee` valida que sea del catálogo y que asigne alguien del panel (anon se ignora). RPC `get_order_assignees`. Migración `20261210240000_order_assignee.sql` |

> **RPC `get_customer_purchase_count(p_tenant_id bigint, p_phone text) → int`** (SECURITY DEFINER, grant anon):
> gate "crédito después de N compras" del checkout público. Cuenta órdenes `completed|credit` del tenant
> matcheando por los **últimos 7 dígitos** del teléfono (tolerante a +58/0412/espacios); <7 dígitos → 0.
> Solo expone un conteo. La config del gate vive en `tenant_ecommerce_config.customer_fields`
> (keys `applyAdjustmentsInCheckout`/`creditEnabled`/`creditMinPurchases`/`creditNote` — mismo truco
> sin-migración que delivery-date, NO hay que tocar `get_public_catalog`).

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| lectura_publica | SELECT | anon, authenticated | `true` | — |
| creacion_publica | INSERT | anon, authenticated | — | `true` |
| Allow update orders for authenticated users | UPDATE | authenticated | `true` | `true` |

> **Note:** No DELETE policy — orders cannot be deleted via client.

**`OrderItem` shape (stored in `products` JSONB column):**
```typescript
interface OrderItem {
  productId: string | number;
  name: string;
  price: number;
  quantity: number;
  total: number;
  photo?: string;
}
```

**List with date + search filters:**
```typescript
let q = supabase.from('orders')
  .select('*')
  .eq('tenant_id', tenantId)
  .order('created_at', { ascending: false });

if (date)   q = q.gte('created_at', startOfDay).lt('created_at', endOfDay);
if (search) q = q.ilike('name', `%${search}%`);
```

---

### `tenant_ecommerce_config`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| tenant_id | int8 | NULL | FK → tenants.id (**Unique**) |
| whatsapp_buttons | jsonb | `'[]'` | Array of `{ name, number }` — max 3 WhatsApp sales contacts |
| logo | text | NULL | URL |
| banner | text | NULL | URL |
| description | text | NULL | |
| is_accepting_orders | bool | `true` | |
| is_visible | bool | `true` | Storefront publicly visible |
| currency | text | `'USD'` | |
| currency_symbol | text | `'$'` | |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Lectura pública de configuración e-commerce | SELECT | public | `true` | — |
| tenant_ecommerce_config_select | SELECT | authenticated | `tenant_id IN (SELECT ut.tenant_id FROM users_tenants ut JOIN users u ON u.id = ut.user_id WHERE u.auth_user_id = auth.uid())` | — |
| Usuarios pueden crear config de su tenant | INSERT | authenticated | — | `EXISTS(users_tenants check via auth.uid())` |
| tenant_ecommerce_config_insert | INSERT | authenticated | — | `tenant_id IN (SELECT ut.tenant_id ... WHERE u.auth_user_id = auth.uid())` |
| tenant_ecommerce_config_update | UPDATE | authenticated | `true` | `true` |
| Usuarios pueden eliminar config de su tenant | DELETE | authenticated | `EXISTS(users_tenants check via auth.uid())` | — |

> **Note:** Has duplicate INSERT policies and a permissive UPDATE that allows any authenticated user to update any config. Consider tightening.

**Upsert pattern:**
```typescript
const { data: existing } = await supabase.from('tenant_ecommerce_config')
  .select('id').eq('tenant_id', tenantId).maybeSingle();

if (existing) {
  await supabase.from('tenant_ecommerce_config')
    .update(payload).eq('tenant_id', tenantId).select('id');
} else {
  await supabase.from('tenant_ecommerce_config')
    .insert({ tenant_id: tenantId, ...payload }).select('id');
}
```

---

### `tenant_currency_config`

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| tenant_id | int8 | NULL | FK → tenants.id (**Unique**) |
| product_currency | text | `'USD'` | Currency used for product prices |
| display_currency | text | `'USD'` | Currency shown to customers |
| exchange_rate_type | text | `'none'` | Rate source: `'none'`, `'bcv_usd'`, `'bcv_eur'`, `'custom'` |
| custom_rate | numeric | NULL | Manual exchange rate |
| show_dual_currency | bool | `false` | Show both currencies in storefront |
| currency_symbol | text | `'$'` | |
| decimal_separator | text | `','` | e.g. `,` (Venezuelan format) |
| thousand_separator | text | `'.'` | e.g. `.` (Venezuelan format) |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Lectura pública de config moneda | SELECT | public | `true` | — |
| Usuarios pueden crear config moneda de su tenant | INSERT | authenticated | — | `EXISTS(users_tenants check via auth.uid())` |
| Usuarios pueden modificar config moneda de su tenant | UPDATE | authenticated | `EXISTS(users_tenants check via auth.uid())` | `EXISTS(users_tenants check via auth.uid())` |
| Usuarios pueden eliminar config moneda de su tenant | DELETE | authenticated | `EXISTS(users_tenants check via auth.uid())` | — |

---

### `tenant_business_hours`

Description: *Horarios de apertura por día de la semana*

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | — | PK |
| tenant_id | int8 | NULL | FK → tenants.id |
| day_of_week | int2 | NULL | `0`=Sunday … `6`=Saturday (CHECK: 0–6) |
| open_time | time | `'08:00:00'` | |
| close_time | time | `'20:00:00'` | |
| is_open | bool | `true` | |
| created_at | timestamp | `now()` | |
| updated_at | timestamp | `now()` | |

**RLS:** Enabled

| Policy | Command | Roles | USING (qual) | WITH CHECK |
| --- | --- | --- | --- | --- |
| Lectura pública de horarios | SELECT | public | `true` | — |
| Usuarios pueden crear horarios de su tenant | INSERT | authenticated | — | `EXISTS(users_tenants check via auth.uid())` |
| Usuarios pueden modificar horarios de su tenant | UPDATE | authenticated | `EXISTS(users_tenants check via auth.uid())` | `EXISTS(users_tenants check via auth.uid())` |
| Usuarios pueden eliminar horarios de su tenant | DELETE | authenticated | `EXISTS(users_tenants check via auth.uid())` | — |

**Query today's hours:**
```typescript
const dayOfWeek = new Date().getDay(); // 0-6
await supabase.from('tenant_business_hours')
  .select('open_time, close_time, is_open')
  .eq('tenant_id', tenant.id)
  .eq('day_of_week', dayOfWeek)
  .single();
```

---

### `whatsapp_accounts`

WhatsApp Business API accounts per tenant. RLS: tenant member check via `users_tenants` join.

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | identity | PK |
| tenant_id | int8 | — | FK → tenants.id, ON DELETE CASCADE |
| phone_number | text | — | WhatsApp phone number |
| display_name | text | null | Business display name |
| waba_id | text | null | WhatsApp Business Account ID (Meta) |
| phone_number_id | text | null | Meta phone number ID |
| access_token | text | null | API access token (sensitive, excluded from frontend queries) |
| status | text | `'active'` | CHECK: `active` or `inactive` |
| created_at | timestamptz | `now()` | |
| updated_at | timestamptz | `now()` | |

**RLS Policies:** SELECT / INSERT / UPDATE / DELETE — all require authenticated user to be a tenant member.

### `social_accounts` (fundación omnicanal, 2026-07-22)

Cuentas conectadas de redes sociales por tenant — Instagram / TikTok / Messenger (WhatsApp se queda en `whatsapp_accounts` porque las funciones en prod dependen de ella). Migración `20260722_omnichannel_inbox_foundation.sql`, proyecto Linear "Bandeja omnicanal" (CAT-38..44).

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | identity | PK |
| tenant_id | int8 | — | FK → tenants.id, ON DELETE CASCADE |
| channel | text | — | CHECK: `instagram` / `tiktok` / `messenger` |
| external_account_id | text | — | IG user id / TikTok business id; UNIQUE (channel, external_account_id) |
| username / display_name | text | null | |
| access_token / refresh_token | text | null | ⚠️ IG vence a los 60 días → cron de refresh (CAT-40) |
| token_expires_at | timestamptz | null | |
| status | text | `'active'` | |
| metadata | jsonb | `{}` | |

**RLS + privilegios por columna:** SELECT solo para miembros del tenant y **sin** las columnas de tokens (`revoke all` + `grant select` de columnas públicas); las edge functions leen tokens con service role.

La bandeja también es omnicanal: `chats.channel` (default `'whatsapp'`), `chats.external_user_id` (IGSID/open_id — ruteo en redes sin teléfono) y `chats.customer_username`, con unique parcial `(tenant_id, channel, external_user_id)`.

### Varias cuentas por canal (2026-12-07, migración `20261207130000_inbox_multi_accounts.sql`)

Una tienda puede conectar **varios números de WhatsApp y varias cuentas de IG / TikTok / páginas de FB**. Decisión de Nicolas: **un chat por cuenta** (si el mismo cliente escribe a 2 números son 2 chats; la cabecera muestra "también escribe por…").

- `chats.channel_account_id` (texto): cuenta por donde llegó el chat — `phone_number_id` en WhatsApp, `external_account_id` en redes. Texto y no FK porque el número de **Avisos** de la plataforma no tiene fila en `whatsapp_accounts`. Índice único `(tenant_id, channel, coalesce(channel_account_id,''), external_user_id)`. Backfill: la cuenta activa de cada tienda; en la tienda de soporte (6) todo WhatsApp viejo quedó como Soporte (lo de Avisos no se podía separar).
- `inbox_account_settings` (tenant, channel, account_key, `label`, `color`, `receive_only`): nombre y color que pone la tienda. `receive_only=true` = cuenta sin fila propia que solo recibe (Avisos, tenant 6): se responde por la principal.
- Vista `inbox_accounts` (security_invoker, sin tokens): une `whatsapp_accounts` + `social_accounts` + settings `receive_only`. La usa la bandeja (chips, filtro, "Respondiendo desde").
- `wa_resolve_chat(…, p_account)` y `wa_store_inbound(…, p_account)`: overloads con la cuenta; las firmas viejas siguen y se comportan igual (compatibilidad durante el deploy). Un chat sin cuenta se adopta y queda marcado.
- Tope por canal: `inbox_accounts_limit(tenant)` = `tenants.inbox_accounts_limit` o por plan (avanzado = 3, resto = 1; tienda 6 = 20). Con tope 1 conectar otra cuenta **reemplaza** a la anterior (comportamiento de antes); con tope >1 lleno se rechaza (`wa-onboard` 403 `account_limit`, `ig-oauth`/`fb-oauth` → `?ig=limit` / `?fb=limit`).
- Envíos: `_shared/inbox-accounts.ts` (`pickWhatsappAccount` / `pickSocialAccount`): la cuenta del chat si está activa, si no la principal (activa más antigua). Nunca más `.maybeSingle()` sobre "la" cuenta de la tienda.
- `social_comments.channel_account_id`: cuenta que recibió el comentario (para responder con su token).
- **Front en beta cerrada** (`MULTI_ACCOUNT_BETA_SLUGS` en `chat/domain/inbox-account.ts`: `catalogohoy-demo`, `catalogohoy`): solo esas tiendas ven filtro/chips (`isMultiAccount`), «+ Conectar otra cuenta» y el panel ⋮ → «Personalizar canales» (nombre y color, `channels-customize-drawer`). Para abrirlo a todos, quitar el gate.
- `tiktok-oauth` (v32) pide `/business/get/` para guardar @usuario; POST `{action:'profile', tenantId}` completa cuentas viejas sin @usuario (lo llama Conectar canales). Log en `_debug_logs` (`fn_name='tiktok-oauth'`).

**Frontend query pattern:**
```ts
this.client
  .from('whatsapp_accounts')
  .select('id, tenant_id, phone_number, display_name, waba_id, phone_number_id, status, created_at, updated_at')
  .eq('tenant_id', tenantId)
```

---

### `exchange_rates`

Singleton — always `id = 1`. **UNRESTRICTED** (no Row Level Security).

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | `1` | Always 1 (CHECK: id = 1) |
| bcv_usd | numeric | `0` | BCV official USD rate |
| bcv_eur | numeric | `0` | BCV official EUR rate |
| custom_rate | numeric | `0` | Manual override |
| active_rate | text | `'bcv_usd'` | `'bcv_usd'` \| `'bcv_eur'` \| `'custom'` |
| updated_at | timestamp | `now()` | |

**RLS:** Disabled

**Storefront — get active rate:**
```typescript
await supabase.from('exchange_rates')
  .select('bcv_usd, bcv_eur, custom_rate, active_rate')
  .order('updated_at', { ascending: false })
  .limit(1).single();
```

**Admin — update active rate:**
```typescript
await supabase.from('exchange_rates')
  .update({ active_rate: rateType, updated_at: new Date().toISOString() })
  .eq('id', 1);
```

---

### `enterprise_leads`

Leads del funnel "Contactar ventas" del plan Enterprise (2026-07-07). **RLS ON sin policies**
= anon/authenticated denegados; solo escribe/lee la edge function `enterprise-lead` (service role).

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | identity | |
| source | text | — | `'landing'` \| `'admin'` (CHECK) |
| tenant_slug | text | NULL | Solo cuando viene del admin |
| business_name / country / website | text | — | country/website opcionales |
| name / email / phone | text | — | Contacto (phone opcional) |
| products_range / orders_range | text | — | `lt_100\|100_500\|500_2000\|gt_2000` |
| catalogs_needed | text | — | `1\|2_3\|4_10\|gt_10` |
| team_size | text | — | `solo\|2_5\|6_15\|gt_15` |
| needs | text[] | `{}` | Whitelist de 8 necesidades |
| score / qualified | int / bool | — | Re-calculados server-side (≥4 = qualified) |
| status | text | `'new'` | `new\|contacted\|demo_scheduled\|won\|lost` (CHECK) |
| answers | jsonb | NULL | Payload crudo (future-proof) |

Índices: `created_at desc`, `status`.

RPCs admin (SECURITY DEFINER + `_assert_internal_admin`): `list_enterprise_leads_admin()`
y `update_enterprise_lead_status_admin(id, status)` — las usa el módulo "Leads Enterprise"
del panel interno (tabla con filtros, detalle expandible y pipeline de estado).

**RPCs con planes hardcodeados** (actualizados 2026-07-07 para incluir `'enterprise'`):
`assign_tenant_plan_admin` (2 overloads, valida `p_tier IN (...)`), `list_paying_clients_admin`
y `list_expired_clients_admin` (`plan_id IN (...)`), y el CASE de créditos IA en
`ensure_ai_credits` / `reset_due_ai_credits` / `sync_ai_credits_on_plan_change`
(`WHEN 'enterprise' THEN 2000`). Si se agrega otro plan pago, tocar TODOS estos.

**`list_paying_clients_admin`** (2026-07-09): devuelve también `stripe_subscription_status`
para que "Catálogos activos" del panel interno muestre el estado **"En gracia"**
(`past_due` = la renovación ya extendió `plan_expires_at` — el webhook lo trata como
válido — pero Stripe sigue reintentando el cobro; por fechas solas parecerían activos).

**`list_expired_clients_admin`** (2026-07-10): histórico completo de vencidos para el tab
"Vencidos" — todos los que tuvieron plan pago y hoy no tienen uno vigente. Une (A) plan_id
pago con `plan_expires_at` pasado (sin degradar aún, excluye `past_due`) y (B) degradados
a gratis con historial en `tenant_subscriptions` o `previous_plan_id` (al degradar se
nullea `plan_expires_at`, así que tier/ciclo/fechas salen de la última suscripción).
Excluye checkouts que nunca pagaron (`incomplete_expired` sin historial). Mismo shape que
`list_paying_clients_admin`; el filtro por rango de fechas se hace client-side en la UI.

### `business_expenses`

Gastos del negocio (2026-07-09): suscripciones/servicios que paga la empresa (Supabase,
Vercel, Google Workspace, …), administrados desde la sección "Gastos" del panel interno.
**RLS ON sin policies** = acceso solo vía RPCs.

| Column | Type | Default | Notes |
| --- | --- | --- | --- |
| id | int8 | identity | |
| name / company | text | — | Nombre del servicio y de la empresa |
| amount_usd | numeric(10,2) | — | CHECK ≥ 0 |
| period | text | `'monthly'` | `monthly\|yearly\|one_time` (CHECK) |
| expense_month | date | NULL | Solo `one_time` (día 1 del mes del pago); CHECK: NOT NULL ⇔ one_time (2026-10-23) |
| created_at / updated_at | timestamptz | `now()` | |

RPCs admin (SECURITY DEFINER + `_assert_internal_admin`): `list_business_expenses_v2_admin()` (con
`expense_month`; la vieja `list_business_expenses_admin()` sigue pero el panel ya no la usa),
`save_business_expense_admin(id, name, company, amount_usd, period[, expense_month])` (id NULL = insert;
overload de 6 args para pagos únicos, el de 5 delega en él con mes NULL) y
`delete_business_expense_admin(id)`. El panel normaliza totales (anual/12 para el mensual) y tiene
selector de mes: el total del mes = recurrentes + pagos únicos de ese mes.

---

### `tenant_audit_log` (historial general, 2026-12-04)

Un trigger genérico `trg_zz_audit` → `audit_tenant_change()` (security definer) en ~34 tablas del
catálogo (tenants, products, product_categories, categories, orders, order_stages, customers,
payment_methods, configs, sellers, users_tenants, gastos, tokens…) anota cada alta/cambio/baja:
`entity_type`, `entity_id`, `entity_name`, `event` (created/updated/deleted), `changes` (en
updated `[{field,from,to}]` solo lo que cambió; en altas/bajas la fila completa), `stock_before/after`
(solo productos, unidades totales), `actor_kind` (equipo/cliente/sistema), `actor_email`, `source`
(`request.path` de PostgREST), `order_id` + `reason` cuando el stock lo movió una orden
(`orders_sync_stock` deja el GUC `catalogohoy.audit_order`, p. ej. "orden #768: credit → cancelled
[Despachado]"). Ignora columnas de ruido (`_audit_ignored_column`) y enmascara secretos
(`_audit_secret_column` → "***"). Nunca bloquea un guardado (exception → warning). RLS: solo
lectura para miembros (`_is_service_or_member`); nadie escribe directo. Reemplazó a
`product_audit_log` (vivió unas horas el mismo día).

**UI (2026-12-10): Equipo → Bitácora** (`lib-audit-log-panel`, reemplaza la pestaña "Historial" que
leía `activity_log`). Lee la RPC `get_tenant_audit_log(p_tenant_id, p_search, p_actor, p_entity,
p_entity_type, p_entity_id, p_since, p_stock_only, p_limit, p_offset)` (security definer con chequeo
`_is_service_or_member`): busca en `entity_name` y `reason` ("orden #923" trae también los
movimientos de stock que hizo esa orden), `p_actor` = email o `kind:cliente`/`kind:sistema`,
`p_entity` = products/orders/categories/other. Junta las filas con el mismo (tabla, registro,
orden, created_at) —el devolver+descontar que deja una orden al volver a guardarse— en una sola con
el stock neto, y omite las que quedan en cero. `get_tenant_audit_actors(p_tenant_id)` da los emails
para el filtro "Persona". Desde Productos, menú ⋯ → "Ver historial" abre
`/admin/teams?tab=bitacora&tipo=products&id=<id>&nombre=<nombre>`.

### Cuentas de compradores (CAT-239, migración `20261209190000_customer_accounts.sql`)

Cuatro tablas con **RLS ON sin políticas** (solo service role y RPCs SECURITY DEFINER):
`customer_accounts` (tenant_id, email único por tienda en `lower(email)`, name/phone/address/document,
`customer_id` → `customers`, last_login_at), `customer_login_codes` (código hasheado
`sha256(id:code)`, 10 min, 5 intentos, máx. 6/hora y 1/min por correo — lo aplica la edge),
`customer_sessions` (`token_hash` = sha256 hex del token, 180 días) y `customer_account_orders`
(account_id, order_id único).
RPCs anon: `buyer_account_me(p_token)` → `{account, orders[]}` (orders con `stageLabel` de
`order_stages` si no está oculta), `buyer_account_update(p_token, name, phone, address, document)`
(upsert en `customers`), `buyer_claim_order(p_token, p_order_id)`, `buyer_logout(p_token)`.
Admin: `get_customer_accounts_by_tenant(p_tenant_id)` (`_is_service_or_member`; desde
`20261221190000_customer_accounts_email_verified.sql` también devuelve `email_verified`).
`customer_accounts.email_verified` (bool, default true): false si se registró sin código; pasa a
true al entrar con código.
Helper interno `_buyer_account_from_token` (sin grant). Hash con `extensions.digest` (pgcrypto).

## RLS Summary

| Table | RLS | Public SELECT | Auth INSERT | Auth UPDATE | Auth DELETE | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| tenants | ON | `true` | — | `true` (public!) | — | UPDATE too permissive |
| users | ON | own row | auth_admin only | own row | — | 4 duplicate UPDATE policies |
| users_tenants | ON | **none** | **none** | **none** | **none** | No policies = all denied |
| categories | ON | `true` | own (`auth_user_id`) | own | own | |
| products | ON | `true` | own (`auth_user_id`) | own | own | |
| product_categories | ON | authenticated only | authenticated | authenticated | authenticated | No anon/public read |
| orders | ON | anon + auth | anon + auth | authenticated | — | No DELETE |
| tenant_ecommerce_config | ON | `true` | tenant member | any auth (!) | tenant member | UPDATE too permissive |
| tenant_currency_config | ON | `true` | tenant member | tenant member | tenant member | |
| tenant_business_hours | ON | `true` | tenant member | tenant member | tenant member | |
| exchange_rates | OFF | — | — | — | — | Singleton, no RLS |
| enterprise_leads | ON | **none** | **none** | **none** | **none** | Solo service role (edge fn `enterprise-lead`) |
| tenant_expenses | ON | — | owner / `gastos:create` | owner / `gastos:edit` | owner / `gastos:delete` | SELECT = owner / `gastos:view`. Helper `_tenant_module_allowed(tenant, module, action)` (dueño o permiso de equipo) — reutilizable para módulos con info sensible |

**"Tenant member" check pattern:**
```sql
EXISTS (
  SELECT 1 FROM users_tenants ut
  WHERE ut.tenant_id = <table>.tenant_id
    AND ut.user_id = (SELECT users.id FROM users WHERE users.auth_user_id = auth.uid())
)
```

---

## Auth Flow

```text
supabase.auth.getUser()
  └── user.id (UUID)
        └── users.auth_user_id
              └── users.id
                    └── users_tenants.user_id
                          └── users_tenants.tenant_id → tenants
```

- Supabase auth UUID ≠ `users.id` — always join via `auth_user_id`
- Default tenant: `users_tenants.is_default = true`
- Fallback: first row in `users_tenants` for that user

## RPCs del panel interno (SECURITY DEFINER + `_assert_internal_admin`)

Los listados usan búsqueda+paginación server-side (`p_search/p_limit/p_offset` +
`total_count`, migración `20260811_internal_lists_search_pagination.sql`):
`list_all_tenants_admin`, `list_all_users_admin`, `list_paying_clients_admin`,
`channel_connections_admin`, `list_enterprise_leads_admin`.

**`platform_showcase_metrics_admin(p_days)`** (2026-12-20, migración
`20261220200000_platform_showcase_metrics.sql`): alimenta la vista **Resumen** del interno
(`/resumen`, y `/captura` = misma vista como tarjeta sobre fondo azul de marca, sin menú, para
capturas de LinkedIn). Ojo al leer el total: Distribuidora Motofox (USD, mayorista) es ~57% de
las ventas. `p_days` NULL = desde la primera orden; >62 días agrupa por semana. Suma ventas de
**todas las monedas en USD** con la tabla nueva **`fx_reference_rates`** (`currency`,
`units_per_usd`; tasas aproximadas sembradas a dic-2026 — actualizarlas con un UPDATE; RLS sin
policies). Gotcha: los catálogos **VES** guardan `total_usd` en USD de verdad (total_bs = usd ×
BCV), así que no se convierten. "Ventas" = solo `completed` (el crédito va aparte en
`creditUsd`); "Pedidos recibidos" = todo
lo no cancelado menos pendientes > 5.000 USD equivalentes (hay pendientes de prueba de 40k–440k).
Suscriptores = plan ≠ gratis, no vencido, sin free trial (manual ni Stripe `trialing`), por plan y
canal (Stripe / pago local / App Store / Google Play). Sin demos. El MRR de la vista sale de la
edge fn `admin-revenue-metrics` (si falla, la vista se muestra sin MRR).

**`cs_recent_signups_admin(p_days)`** (CAT-214, 2026-12-09, migración
`20261209220000_cs_recent_signups_admin.sql`): tiendas creadas en los últimos
`p_days` días (1–60, sin demos) con el WhatsApp del registro (`store_whatsapp`
o `users.phone`, solo dígitos), onboarding pendiente, nº de productos, plan,
seguimientos automáticos ya enviados (`customer_success_sends` `cs_wa_*`) y
último mensaje nuestro / del lead en chats de WhatsApp del tenant 6. Lo consume
la vista "Nuevos registros" del internal (`/nuevos-registros`): botón Escribir
→ `wa.me` con mensaje predefinido editable, enviado desde la app de WhatsApp
Business del número de Customer Success (coexistencia → queda en la bandeja).

**`platform_orders_stats_admin()` / `list_platform_orders_admin(p_limit)`**
(fix 2026-08-26, migración `20260826_platform_orders_currency.sql`): ⚠️
`orders.total_usd` guarda el monto en la **moneda del catálogo** (no siempre
USD) — nunca sumar cross-tenant. Stats: `revenueUsd` = solo catálogos USD +
`revenueByCurrency` [{currency, orders, total}]; el listado devuelve
`currency` por fila (moneda = COALESCE(tcc.display_currency, tec.currency,
'USD')).

**`get_tenant_detail_admin(p_tenant_id)` → jsonb** (2026-08-26, migración
`20260826_internal_tenant_detail.sql`): detalle completo de un catálogo en un
round-trip — tenant+config, plan, miembros, historial de `tenant_subscriptions`
(pagos/renovaciones **manuales**; las renovaciones de Stripe NO están ahí, el
webhook solo actualiza `tenants.plan_*`), órdenes (totales/30d/por mes últimos
12), checklist de configuración inicial (mismos criterios que el card "primeros
pasos" del Inicio), counts (productos/categorías/customers/chats/miembros),
chats por canal, canales conectados y actividad. Lo consume la vista
`/tenants/:id` del internal (`tenant-detail.ts`).

**Cuentas demo — `tenants.is_demo`** (2026-11-10, migración
`20261110_demo_accounts_metrics.sql`): catálogos de demo/prueba (de Nicolas)
que tienen plan pero no pagan. **Toda métrica del negocio los excluye**:
`business_metrics_admin`, `get_churn_metrics_admin`, `get_revenue_metrics_admin`,
`mrr_movement_admin`, `trial_funnel_admin`, `snapshot_mrr_monthly`,
`admin_manual_*`, `list_paying_clients_admin`, `list_expired_clients_admin` y la
edge `admin-revenue-metrics` (por subscription/customer id de Stripe). Se marca
desde Catálogos → detalle ("Marcar como demo") vía `set_tenant_demo_admin`;
un trigger (`_guard_tenant_is_demo`) impide que el dueño la cambie. Regla: toda
RPC/métrica nueva del panel interno debe filtrar `not is_demo`.
Nuevas: `signup_conversion_daily_admin(p_days)` (registros por día de `users`
y cuántos son dueños de un catálogo que paga o estuvo en `mrr_snapshots`; día
en America/Caracas) y `churn_summary_admin()` (churn por catálogo desde
`mrr_snapshots`: foto del día 1 vs pago vigente hoy + cierre del mes anterior).

**Planes compartidos y adicionales (`20261221210000`)** — `_shared_plan_tenants()`
(tenant_id, payer_id) dice qué catálogos cubre el plan de otro del mismo dueño; lo usan
todos los RPC de MRR. `tenant_limits.extra_team_members / extra_reports / extras_mrr_usd`
guardan los adicionales; `admin_get_tenant_plan_extras(p_tenant_id)` los lee y
`admin_save_tenant_plan(p_tenant_id, p_mode 'paid'|'extras', …)` guarda plan + adicionales
en una transacción (cantidades = total final; `p_add_credits` suma al saldo del dueño).
`admin_extras_mrr_rows()` alimenta la edge `admin-revenue-metrics`: **aplicar la migración
antes de desplegar la función**, si no responde 500.

**Precio real por catálogo — `tenants.internal_mrr_usd` / `internal_mrr_note`**
(2026-12-04, migración `20261204013000_internal_real_price.sql`): lo que de verdad
paga ese catálogo por mes, para las métricas internas. `NULL` = como antes (último
pago manual de `tenant_subscriptions`, o precio de lista); `0` = catálogo adicional
que comparte el plan de otro del mismo dueño (no suma ni cuenta como pago); `> 0` =
monto real (clientes antiguos con precio viejo: Básico $9.99, Avanzado $20, anuales
negociados). Lo usan `admin_manual_paying_rows` (→ edge `admin-revenue-metrics`,
que no cambió), `snapshot_mrr_monthly` y `business_metrics_admin`. Se edita en
Catálogos → detalle ("Precio real para métricas") vía
`set_tenant_internal_mrr_admin(p_tenant_id, p_amount, p_note)`; trigger
`_guard_tenant_internal_mrr` impide que el dueño lo cambie. **No** es el badge
"precio de cliente" (`locked_plan_price`, visible al dueño). Regla: al activar a
mano un plan con precio distinto al de lista, o un catálogo extra que comparte plan,
cargar acá el precio real.

**Días hasta el primer pago + frecuencia (CAT-107/108, 2026-11-15)** — migración
`20261115_time_to_pay_admin.sql`, RPC `time_to_pay_admin(p_days, p_stripe_first,
p_stripe_active)`. El **primer cobro de Stripe no está en la base**
(`tenant_subscriptions` solo guarda pagos manuales + algunos IAP), así que la edge
`admin-time-to-pay` lee de Stripe los invoices `paid` > $0 de suscripción (primer
pago por customer; los trials de $0 no cuentan) y las subs `active/past_due`
(intervalo), y se los pasa al RPC con el JWT del caller. El RPC suma App Store/Play
(primer `INITIAL_PURCHASE` en `iap_webhook_events`, fallback `plan_started_at`) y
manual (primer `tenant_subscriptions.amount_usd > 0`), lo lleva al usuario dueño y
devuelve cohortes por día (America/Caracas), tramos de días y frecuencia.
Snapshot 2026-11-15: 265 usuarios pagaron alguna vez; 53% el mismo día, 81% en la
1ª semana, mediana 0 días.

## Defaults & Conventions

| Convention | Value |
| --- | --- |
| Default country | `VE` (Venezuela) |
| Default timezone | `America/Caracas` |
| Default currency | `USD` |
| Decimal separator | `,` (Venezuelan format) |
| Thousand separator | `.` (Venezuelan format) |
| Default order status | `pending` |
| Default exchange rate | `bcv_usd` |
| Business hours open | `08:00 – 20:00` |
