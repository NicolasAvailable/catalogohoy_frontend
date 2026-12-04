-- Historial general de cada catálogo (pedido de Nicolas, 2026-12-04, caso
-- Motofox: "lo borré y volvió", "el stock no cuadra").
--
-- `activity_log` (Equipo → Historial) solo tiene lo que el panel decide anotar,
-- y no anota nada del dueño (log_activity no-op para el owner), ni del
-- catálogo público, el bot, el MCP, los cron o el SQL directo. Así que cuando
-- un cliente reclamaba no había cómo saber qué pasó.
--
-- Ahora un trigger genérico en las tablas de cada catálogo anota en
-- `tenant_audit_log` cada alta, cambio y baja, venga de donde venga:
--   · qué tabla y qué registro (id + nombre legible)
--   · qué cambió (solo los campos que cambiaron, de → a); en altas y bajas, la
--     fila completa (sirve para ver qué tenía un producto borrado)
--   · quién: miembro del equipo (email), cliente del catálogo público o sistema
--   · por dónde: ruta de PostgREST (/products, /orders, /rpc/decrement_product_stock…)
--   · si el stock lo movió una orden: qué orden y qué cambio de estado
--     ("orden #768: credit → cancelled [Despachado]")
--   · en productos, el stock total antes/después (incluye tallas y variantes)
-- Los secretos (tokens, hashes, claves) se guardan como "***".
--
-- Reemplaza a product_audit_log (20261204130000, aplicada el mismo día y
-- solo con filas de prueba).

drop trigger if exists trg_products_audit on public.products;
drop function if exists public.products_audit();
drop table if exists public.product_audit_log;

create table if not exists public.tenant_audit_log (
  id bigint generated always as identity primary key,
  tenant_id bigint not null,
  -- Tabla de origen (products, orders, categories…)
  entity_type text not null,
  entity_id text,
  entity_name text,
  -- created | updated | deleted
  event text not null,
  -- updated: [{field, from, to}] solo lo que cambió.
  -- created/deleted: la fila completa (sin secretos).
  changes jsonb not null default '[]'::jsonb,
  -- Solo productos: unidades totales (stock + tallas + variantes).
  stock_before numeric,
  stock_after numeric,
  -- equipo | cliente | sistema
  actor_kind text not null,
  actor_auth_id uuid,
  actor_email text,
  -- Ruta de PostgREST o null (SQL directo, cron, trigger sin request).
  source text,
  -- Orden que provocó el cambio (stock movido por orders_sync_stock).
  order_id bigint,
  reason text,
  created_at timestamptz not null default now()
);

comment on table public.tenant_audit_log is
  'Historial general por catálogo: altas/cambios/bajas de las tablas del tenant con actor, origen (request.path) y orden. Lo llena audit_tenant_change(). Solo lectura para miembros.';

create index if not exists tenant_audit_log_tenant_created_idx
  on public.tenant_audit_log (tenant_id, created_at desc);
create index if not exists tenant_audit_log_entity_idx
  on public.tenant_audit_log (tenant_id, entity_type, entity_id, created_at desc);

alter table public.tenant_audit_log enable row level security;

drop policy if exists "Miembros leen el historial del catálogo" on public.tenant_audit_log;
create policy "Miembros leen el historial del catálogo"
  on public.tenant_audit_log for select
  to authenticated
  using (public._is_service_or_member(tenant_id));

-- Nadie escribe directo: solo el trigger (security definer).
revoke insert, update, delete on public.tenant_audit_log from anon, authenticated;

-- Columnas que no se anotan en un cambio (ruido: marcas de tiempo, caches,
-- recordatorios de cron). Si SOLO cambian estas, no se anota nada.
create or replace function public._audit_ignored_column(p_col text)
returns boolean
language sql
immutable
as $$
  select p_col in (
    'updated_at', 'created_at', 'search_blob', 'last_used_at',
    'whatsapp_sent_at', 'credit_reminded_at', 'customer_reminded_at',
    'due_reminded_at', 'overdue_reminded_at', 'last_message_at'
  );
$$;

-- Columnas con secretos: se guarda "***".
create or replace function public._audit_secret_column(p_col text)
returns boolean
language sql
immutable
as $$
  select p_col ~ '(token|secret|hash|password|public_key)';
$$;

create or replace function public._audit_clean_row(p_row jsonb)
returns jsonb
language sql
immutable
as $$
  select coalesce(jsonb_object_agg(
    k,
    case when public._audit_secret_column(k) and v is not null and v <> 'null'::jsonb
      then to_jsonb('***'::text) else v end
  ), '{}'::jsonb)
  from jsonb_each(p_row) as e(k, v)
  where k not in ('search_blob');
$$;

create or replace function public.audit_tenant_change()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_claims jsonb;
  v_role text;
  v_uid uuid;
  v_email text;
  v_kind text;
  v_path text;
  v_ctx text;
  v_order_id bigint;
  v_reason text;
  v_changes jsonb := '[]'::jsonb;
  v_event text;
  v_tenant bigint;
  v_entity_id text;
  v_name text;
  v_stock_before numeric;
  v_stock_after numeric;
  k text;
begin
  if tg_op = 'INSERT' then
    v_new := to_jsonb(new); v_row := v_new; v_event := 'created';
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old); v_row := v_old; v_event := 'deleted';
  else
    v_old := to_jsonb(old); v_new := to_jsonb(new); v_row := v_new; v_event := 'updated';
    for k in select jsonb_object_keys(v_new) loop
      if public._audit_ignored_column(k) then continue; end if;
      if (v_old -> k) is distinct from (v_new -> k) then
        v_changes := v_changes || jsonb_build_object(
          'field', k,
          'from', case when public._audit_secret_column(k) then to_jsonb('***'::text) else v_old -> k end,
          'to', case when public._audit_secret_column(k) then to_jsonb('***'::text) else v_new -> k end
        );
      end if;
    end loop;
    if jsonb_array_length(v_changes) = 0 then
      return null;
    end if;
  end if;

  -- Catálogo dueño del registro.
  if tg_table_name = 'tenants' then
    v_tenant := (v_row ->> 'id')::bigint;
  elsif tg_table_name = 'product_categories' then
    select p.tenant_id into v_tenant from products p where p.id = (v_row ->> 'product_id')::bigint;
  else
    v_tenant := nullif(v_row ->> 'tenant_id', '')::bigint;
  end if;
  if v_tenant is null then
    return null;
  end if;

  if v_event <> 'updated' then
    v_changes := public._audit_clean_row(v_row);
  end if;

  v_entity_id := coalesce(v_row ->> 'id', v_row ->> 'tenant_id');
  if tg_table_name = 'tenant_addons' then
    v_entity_id := v_row ->> 'addon';
  elsif tg_table_name = 'whatsapp_notification_settings' then
    v_entity_id := v_row ->> 'type';
  end if;

  v_name := case tg_table_name
    when 'orders' then 'orden #' || coalesce(v_row ->> 'order_number', v_row ->> 'id')
                       || coalesce(' · ' || nullif(trim(v_row ->> 'name'), ''), '')
    when 'product_categories' then 'producto ' || (v_row ->> 'product_id') || ' ↔ categoría ' || (v_row ->> 'category_id')
    when 'tenant_business_hours' then 'día ' || (v_row ->> 'day_of_week')
    else coalesce(v_row ->> 'name', v_row ->> 'label', v_row ->> 'title', v_row ->> 'display_name',
                  v_row ->> 'shortcut', v_row ->> 'supplier', v_row ->> 'domain', v_row ->> 'code',
                  v_row ->> 'type', v_row ->> 'tier', v_row ->> 'url')
  end;

  if tg_table_name = 'products' then
    begin
      if v_old is not null then
        v_stock_before := public._product_stock_units((v_old ->> 'stock')::numeric, v_old -> 'sizes', v_old -> 'variants');
      end if;
      if v_new is not null then
        v_stock_after := public._product_stock_units((v_new ->> 'stock')::numeric, v_new -> 'sizes', v_new -> 'variants');
      end if;
    exception when others then
      null;
    end;
  end if;

  -- Quién y por dónde.
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  begin
    v_uid := auth.uid();
  exception when others then
    v_uid := null;
  end;
  v_role := coalesce(v_claims ->> 'role', '');
  v_path := nullif(current_setting('request.path', true), '');
  if v_uid is not null then
    v_kind := 'equipo';
    select u.email into v_email from auth.users u where u.id = v_uid;
  elsif v_role = 'anon' then
    v_kind := 'cliente';
  else
    v_kind := 'sistema';
  end if;

  -- Contexto que deja orders_sync_stock: "<order_id>|<texto>"
  v_ctx := nullif(current_setting('catalogohoy.audit_order', true), '');
  if v_ctx is not null then
    v_order_id := nullif(split_part(v_ctx, '|', 1), '')::bigint;
    v_reason := nullif(split_part(v_ctx, '|', 2), '');
  end if;

  insert into public.tenant_audit_log (
    tenant_id, entity_type, entity_id, entity_name, event, changes,
    stock_before, stock_after, actor_kind, actor_auth_id, actor_email,
    source, order_id, reason
  ) values (
    v_tenant, tg_table_name, v_entity_id, left(v_name, 300), v_event, v_changes,
    v_stock_before, v_stock_after, v_kind, v_uid, v_email,
    v_path, v_order_id, v_reason
  );
  return null;
exception when others then
  -- El historial nunca debe impedir guardar nada.
  raise warning 'audit_tenant_change(%): %', tg_table_name, sqlerrm;
  return null;
end;
$$;

-- Tablas del catálogo que se auditan. Fuera quedan las que ya son un registro
-- en sí (chats/mensajes, logs, backups, envíos, métricas, colas del bot).
do $$
declare
  t text;
  v_tables text[] := array[
    'tenants', 'products', 'product_categories', 'categories',
    'orders', 'order_stages', 'customers', 'customer_tags',
    'payment_methods', 'tenant_payment_accounts',
    'tenant_ecommerce_config', 'tenant_currency_config', 'tenant_business_hours',
    'tenant_discounts', 'sellers', 'users_tenants',
    'tenant_domains', 'tenant_expenses', 'expense_stages',
    'quick_replies', 'pipeline_statuses', 'whatsapp_notification_settings',
    'customer_reminder_settings', 'report_templates',
    'tenant_limits', 'tenant_subscriptions', 'tenant_addons',
    'api_tokens', 'mcp_api_keys', 'social_accounts', 'whatsapp_accounts',
    'pos_cash_sessions', 'pos_cash_movements', 'tenant_uploads'
  ];
begin
  foreach t in array v_tables loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('drop trigger if exists trg_zz_audit on public.%I', t);
    execute format(
      'create trigger trg_zz_audit after insert or update or delete on public.%I
         for each row execute function public.audit_tenant_change()', t);
  end loop;
end;
$$;

-- orders_sync_stock: igual que en 20261202150000_order_stock_ledger.sql, pero
-- deja el contexto de la orden para que el historial diga qué orden movió el
-- stock y por qué cambio de estado.
create or replace function public.orders_sync_stock()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_db boolean := public._stock_sync_requested();
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op = 'DELETE' then
    v_before := public._order_stock_applied(old.stock_applied, old.status, old.products);
    if v_db and jsonb_array_length(v_before) > 0 then
      perform set_config('catalogohoy.audit_order',
        old.id || '|orden #' || coalesce(old.order_number::text, old.id::text) || ' eliminada', true);
      perform public.increment_product_stock(old.tenant_id, v_before);
      perform set_config('catalogohoy.audit_order', '', true);
    end if;
    return old;
  end if;

  v_after := case
    when public._order_deducts_stock(new.status)
      and jsonb_typeof(new.products) = 'array' then new.products
    else '[]'::jsonb
  end;

  if tg_op = 'INSERT' then
    v_before := '[]'::jsonb;
  else
    -- El ledger no se edita desde afuera: siempre se parte del valor guardado.
    v_before := public._order_stock_applied(old.stock_applied, old.status, old.products);
  end if;

  if v_db and v_before is distinct from v_after then
    perform set_config('catalogohoy.audit_order',
      coalesce(new.id::text, '') || '|orden #' || coalesce(new.order_number::text, new.id::text, 'nueva') || ': '
        || case when tg_op = 'INSERT' then 'creada como ' || new.status
                when old.status is distinct from new.status
                  or old.stage_id is distinct from new.stage_id then old.status || ' → ' || new.status
                else 'productos editados (' || new.status || ')' end
        -- Nombre del estado propio de la tienda (ej. "Despachado").
        || coalesce(' [' || (select s.label from public.order_stages s where s.id = new.stage_id) || ']', ''),
      true);
    if jsonb_array_length(v_before) > 0 then
      perform public.increment_product_stock(new.tenant_id, v_before);
    end if;
    if jsonb_array_length(v_after) > 0 then
      perform public.decrement_product_stock(new.tenant_id, v_after);
    end if;
    perform set_config('catalogohoy.audit_order', '', true);
  end if;

  new.stock_applied := v_after;
  return new;
end;
$$;
