-- Stock fantasma (Distribuidora Motofox, dic-2026): decrement_product_stock
-- recorta en 0 (GREATEST(0, stock - qty)) pero orders.stock_applied guardaba la
-- cantidad PEDIDA. Si una orden pedía 5 con 0 en inventario, no descontaba
-- nada; al quitar la línea o cancelar, increment devolvía 5 → 5 unidades que
-- no existen. Ahora el trigger guarda en stock_applied solo lo que de verdad
-- descontó, así reponer devuelve exactamente eso.

-- Stock limitado de la unidad que descuenta un ítem, con la MISMA resolución
-- que decrement_product_stock. null = ilimitado / no se toca stock.
create or replace function public._order_item_unit_stock(
  p_tenant_id bigint,
  p_item jsonb
)
returns numeric
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_pid text := coalesce(p_item->>'product_id', p_item->>'productId');
  v_size text := nullif(p_item->>'size', '');
  v_variant_id text := nullif(coalesce(p_item->>'variant_id', p_item->>'variantId'), '');
  v_row products%rowtype;
  v_var jsonb;
  v_sz jsonb;
begin
  if v_pid is null or v_pid !~ '^\d+$' then return null; end if;
  select * into v_row from products where id = v_pid::bigint and tenant_id = p_tenant_id;
  if not found then return null; end if;

  if v_variant_id is not null then
    select v into v_var from jsonb_array_elements(coalesce(v_row.variants, '[]'::jsonb)) v
      where v->>'id' = v_variant_id limit 1;
    if v_size is not null then
      if v_var is null then return null; end if;
      select z into v_sz from jsonb_array_elements(coalesce(v_var->'sizes', '[]'::jsonb)) z
        where z->>'name' = v_size limit 1;
      if v_sz is null or coalesce(jsonb_typeof(v_sz->'stock'), 'null') = 'null' then
        return null;
      end if;
      return (v_sz->>'stock')::numeric;
    end if;
    if v_var is not null and coalesce(jsonb_typeof(v_var->'stock'), 'null') <> 'null' then
      return (v_var->>'stock')::numeric;
    end if;
  end if;

  if v_row.is_sized and v_size is not null then
    select z into v_sz from jsonb_array_elements(coalesce(v_row.sizes, '[]'::jsonb)) z
      where z->>'name' = v_size limit 1;
    if v_sz is null or coalesce(jsonb_typeof(v_sz->'stock'), 'null') = 'null' then
      return null;
    end if;
    return (v_sz->>'stock')::numeric;
  end if;

  return v_row.stock;
end;
$$;

-- Recorta las líneas a lo que hay hoy (sumando varias líneas de la misma
-- unidad). Se llama DESPUÉS de reponer lo que la orden tenía.
create or replace function public._order_stock_clamp(
  p_tenant_id bigint,
  p_items jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_item jsonb;
  v_key text;
  v_qty numeric;
  v_avail numeric;
  v_used jsonb := '{}'::jsonb;
  v_take numeric;
  v_out jsonb := '[]'::jsonb;
begin
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::numeric, 0);
    v_avail := public._order_item_unit_stock(p_tenant_id, v_item);
    if v_avail is null or v_qty <= 0 then
      v_out := v_out || jsonb_build_array(v_item);
      continue;
    end if;
    v_key := coalesce(v_item->>'product_id', v_item->>'productId', '') || '|'
      || coalesce(v_item->>'variant_id', v_item->>'variantId', '') || '|'
      || coalesce(v_item->>'size', '');
    v_take := least(v_qty, greatest(0, v_avail - coalesce((v_used->>v_key)::numeric, 0)));
    v_used := jsonb_set(v_used, array[v_key], to_jsonb(coalesce((v_used->>v_key)::numeric, 0) + v_take));
    if v_take > 0 then
      v_out := v_out || jsonb_build_array(jsonb_set(v_item, '{quantity}', to_jsonb(v_take)));
    end if;
  end loop;
  return v_out;
end;
$$;

create or replace function public.orders_sync_stock()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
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
    v_before := public._order_stock_applied(old.stock_applied, old.status, old.products);
  end if;

  if v_db and v_before is distinct from v_after then
    perform set_config('catalogohoy.audit_order',
      coalesce(new.id::text, '') || '|orden #' || coalesce(new.order_number::text, new.id::text, 'nueva') || ': '
        || case when tg_op = 'INSERT' then 'creada como ' || new.status
                when old.status is distinct from new.status
                  or old.stage_id is distinct from new.stage_id then old.status || ' → ' || new.status
                else 'productos editados (' || new.status || ')' end
        || coalesce(' [' || (select s.label from public.order_stages s where s.id = new.stage_id) || ']', ''),
      true);
    if jsonb_array_length(v_before) > 0 then
      perform public.increment_product_stock(new.tenant_id, v_before);
    end if;
    if jsonb_array_length(v_after) > 0 then
      -- Solo lo que realmente hay: lo que falta no se descuenta ni se anota,
      -- así nunca se "devuelve" después.
      v_after := public._order_stock_clamp(new.tenant_id, v_after);
      if jsonb_array_length(v_after) > 0 then
        perform public.decrement_product_stock(new.tenant_id, v_after);
      end if;
    end if;
    perform set_config('catalogohoy.audit_order', '', true);
    new.stock_applied := v_after;
  elsif not v_db then
    new.stock_applied := v_after;
  end if;
  -- v_db y sin cambios: stock_applied queda como estaba (ya recortado).

  return new;
end;
$function$;

revoke all on function public._order_item_unit_stock(bigint, jsonb) from public, anon;
revoke all on function public._order_stock_clamp(bigint, jsonb) from public, anon;
