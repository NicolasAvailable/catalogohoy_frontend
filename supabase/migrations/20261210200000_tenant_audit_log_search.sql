-- Bitácora con buscador (Equipo → Bitácora). Pedido de Nicolas, 2026-12-10,
-- caso Motofox: "¿qué pasó con este producto?" sin tener que pedírselo a
-- soporte.
--
-- Lee `tenant_audit_log` (20261204140000) con filtros: texto (nombre del
-- registro o motivo: "#923" trae lo que hizo esa orden), persona, tipo,
-- registro puntual (historial de un producto), fecha y "solo stock".
--
-- Ruido que se junta: cuando una orden ya descontada se vuelve a guardar,
-- orders_sync_stock devuelve y descuenta cada producto en la misma
-- transacción → dos filas con el mismo created_at (+N y −N). Aquí se juntan
-- por (tabla, registro, orden, created_at) en una sola fila con el stock neto,
-- y las que quedan en cero (no cambió nada) se omiten. En Motofox (10 dic)
-- 7.594 filas quedan en 3.207 entradas (~230 ms sin filtros).
--
-- SECURITY DEFINER con chequeo explícito de miembro (una vez por llamada, en
-- vez de evaluar la política RLS fila por fila).

create or replace function public.get_tenant_audit_log(
  p_tenant_id bigint,
  p_search text default null,
  p_actor text default null,
  p_entity text default null,
  p_entity_type text default null,
  p_entity_id text default null,
  p_since timestamptz default null,
  p_stock_only boolean default false,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id bigint,
  entity_type text,
  entity_id text,
  entity_name text,
  event text,
  changes jsonb,
  stock_before numeric,
  stock_after numeric,
  actor_kind text,
  actor_email text,
  source text,
  order_id bigint,
  reason text,
  created_at timestamptz,
  merged_rows integer,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_search text := nullif(trim(coalesce(p_search, '')), '');
begin
  if not public._is_service_or_member(p_tenant_id) then
    raise exception 'No tienes acceso a este catálogo' using errcode = '42501';
  end if;

  -- Escapar comodines de LIKE en lo que escribe el usuario.
  if v_search is not null then
    v_search := replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_');
  end if;

  return query
  with base as (
    select a.*
    from tenant_audit_log a
    where a.tenant_id = p_tenant_id
      and (p_since is null or a.created_at >= p_since)
      and (p_entity_type is null or a.entity_type = p_entity_type)
      and (p_entity_id is null or a.entity_id = p_entity_id)
      and (
        p_entity is null
        or (p_entity = 'products' and a.entity_type in ('products', 'product_categories'))
        or (p_entity = 'orders' and a.entity_type = 'orders')
        or (p_entity = 'categories' and a.entity_type = 'categories')
        or (p_entity = 'other' and a.entity_type not in ('products', 'product_categories', 'orders', 'categories'))
      )
      and (
        p_actor is null
        or (p_actor like 'kind:%' and a.actor_kind = substr(p_actor, 6))
        or (p_actor not like 'kind:%' and lower(a.actor_email) = lower(p_actor))
      )
      and (
        v_search is null
        or a.entity_name ilike '%' || v_search || '%'
        or a.reason ilike '%' || v_search || '%'
      )
  ),
  grouped as (
    select
      max(b.id) as id,
      b.entity_type,
      b.entity_id,
      (array_agg(b.entity_name order by b.id desc))[1] as entity_name,
      (array_agg(b.event order by b.id desc))[1] as event,
      (array_agg(b.changes order by b.id desc))[1] as changes,
      (array_agg(b.stock_before order by b.id asc))[1] as stock_before,
      (array_agg(b.stock_after order by b.id desc))[1] as stock_after,
      (array_agg(b.actor_kind order by b.id desc))[1] as actor_kind,
      (array_agg(b.actor_email order by b.id desc))[1] as actor_email,
      (array_agg(b.source order by b.id desc))[1] as source,
      b.order_id,
      (array_agg(b.reason order by b.id desc))[1] as reason,
      b.created_at,
      count(*)::integer as merged_rows
    from base b
    group by b.entity_type, b.entity_id, b.order_id, b.created_at
  ),
  visible as (
    select g.*
    from grouped g
    where not (g.merged_rows > 1 and g.stock_before is not distinct from g.stock_after)
      and (
        not p_stock_only
        or (g.entity_type = 'products' and g.stock_before is distinct from g.stock_after)
      )
  )
  select
    v.id, v.entity_type, v.entity_id, v.entity_name, v.event, v.changes,
    v.stock_before, v.stock_after, v.actor_kind, v.actor_email, v.source,
    v.order_id, v.reason, v.created_at, v.merged_rows,
    count(*) over () as total_count
  from visible v
  order by v.created_at desc, v.id desc
  limit greatest(least(coalesce(p_limit, 20), 100), 1)
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

comment on function public.get_tenant_audit_log(bigint, text, text, text, text, text, timestamptz, boolean, integer, integer) is
  'Bitácora del catálogo con filtros (Equipo → Bitácora). Junta los pares devolver/descontar de una misma orden y omite los netos en cero.';

-- Personas que aparecen en la bitácora (para el filtro "Persona").
create or replace function public.get_tenant_audit_actors(p_tenant_id bigint)
returns table (actor_email text, entries bigint, last_at timestamptz)
language plpgsql
stable
security definer
set search_path to 'public'
as $$
begin
  if not public._is_service_or_member(p_tenant_id) then
    raise exception 'No tienes acceso a este catálogo' using errcode = '42501';
  end if;

  return query
  select lower(a.actor_email), count(*), max(a.created_at)
  from tenant_audit_log a
  where a.tenant_id = p_tenant_id
    and a.actor_kind = 'equipo'
    and a.actor_email is not null
  group by lower(a.actor_email)
  order by max(a.created_at) desc;
end;
$$;

revoke all on function public.get_tenant_audit_log(bigint, text, text, text, text, text, timestamptz, boolean, integer, integer) from public, anon;
revoke all on function public.get_tenant_audit_actors(bigint) from public, anon;
grant execute on function public.get_tenant_audit_log(bigint, text, text, text, text, text, timestamptz, boolean, integer, integer) to authenticated, service_role;
grant execute on function public.get_tenant_audit_actors(bigint) to authenticated, service_role;
