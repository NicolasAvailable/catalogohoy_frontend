-- "Devolver al inventario al editar órdenes" (pedido Motofox, 2026-12-15).
--
-- Por defecto (true) el trigger orders_sync_stock mantiene el inventario
-- espejado con la orden: quitar productos, bajar cantidades, cancelar,
-- pasar a pendiente o borrar una orden que descontaba DEVUELVE esas unidades.
--
-- Con `tenants.order_edit_returns_stock = false` la orden solo descuenta:
--   * subir cantidades / agregar productos → descuenta la diferencia (con el
--     mismo tope de stock disponible de siempre);
--   * bajar, quitar, cancelar, pasar a un estado que no descuenta o borrar →
--     NO devuelve nada; la tienda suma a mano lo que regrese físicamente.
-- `stock_applied` queda = lo que la orden tiene descontado hoy (por línea:
-- mín(antes, ahora) + lo que se descontó de más), para que una subida
-- posterior descuente solo la diferencia.

alter table public.tenants
  add column if not exists order_edit_returns_stock boolean not null default true;

comment on column public.tenants.order_edit_returns_stock is
  'false = editar/cancelar/borrar una orden que descontó stock NO lo devuelve al inventario (solo descuenta). Default true.';

-- Diferencia por línea (producto|variante|talla) entre lo aplicado antes y lo
-- que la orden pide ahora, sin devolver nada.
-- Devuelve { "deduct": [items a descontar], "keep": [items que quedan
-- aplicados sin moverse] }.
create or replace function public._order_stock_no_return_diff(p_before jsonb, p_after jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_item jsonb;
  v_key text;
  v_before jsonb := '{}'::jsonb;   -- key -> qty aplicada antes
  v_after jsonb := '{}'::jsonb;    -- key -> qty pedida ahora
  v_sample jsonb := '{}'::jsonb;   -- key -> item de muestra (de after)
  v_b numeric;
  v_a numeric;
  v_deduct jsonb := '[]'::jsonb;
  v_keep jsonb := '[]'::jsonb;
begin
  for v_item in select * from jsonb_array_elements(coalesce(p_before, '[]'::jsonb)) loop
    v_key := coalesce(v_item->>'product_id', v_item->>'productId', '') || '|'
      || coalesce(v_item->>'variant_id', v_item->>'variantId', '') || '|'
      || coalesce(v_item->>'size', '');
    v_before := jsonb_set(v_before, array[v_key],
      to_jsonb(coalesce((v_before->>v_key)::numeric, 0) + coalesce((v_item->>'quantity')::numeric, 0)));
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_after, '[]'::jsonb)) loop
    v_key := coalesce(v_item->>'product_id', v_item->>'productId', '') || '|'
      || coalesce(v_item->>'variant_id', v_item->>'variantId', '') || '|'
      || coalesce(v_item->>'size', '');
    v_after := jsonb_set(v_after, array[v_key],
      to_jsonb(coalesce((v_after->>v_key)::numeric, 0) + coalesce((v_item->>'quantity')::numeric, 0)));
    if not (v_sample ? v_key) then
      v_sample := jsonb_set(v_sample, array[v_key], v_item);
    end if;
  end loop;

  for v_key in select jsonb_object_keys(v_after) loop
    v_a := (v_after->>v_key)::numeric;
    v_b := coalesce((v_before->>v_key)::numeric, 0);
    if least(v_a, v_b) > 0 then
      v_keep := v_keep || jsonb_build_array(jsonb_set(v_sample->v_key, '{quantity}', to_jsonb(least(v_a, v_b))));
    end if;
    if v_a > v_b then
      v_deduct := v_deduct || jsonb_build_array(jsonb_set(v_sample->v_key, '{quantity}', to_jsonb(v_a - v_b)));
    end if;
  end loop;

  return jsonb_build_object('deduct', v_deduct, 'keep', v_keep);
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
  v_returns boolean;
  v_diff jsonb;
  v_deduct jsonb;
begin
  v_returns := coalesce(
    (select t.order_edit_returns_stock from public.tenants t
      where t.id = case when tg_op = 'DELETE' then old.tenant_id else new.tenant_id end),
    true);

  if tg_op = 'DELETE' then
    v_before := public._order_stock_applied(old.stock_applied, old.status, old.products);
    if v_db and v_returns and jsonb_array_length(v_before) > 0 then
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

    if v_returns then
      if jsonb_array_length(v_before) > 0 then
        perform public.increment_product_stock(new.tenant_id, v_before);
      end if;
      if jsonb_array_length(v_after) > 0 then
        v_after := public._order_stock_clamp(new.tenant_id, v_after);
        if jsonb_array_length(v_after) > 0 then
          perform public.decrement_product_stock(new.tenant_id, v_after);
        end if;
      end if;
    else
      -- Solo descuenta: nada vuelve al inventario.
      v_diff := public._order_stock_no_return_diff(v_before, v_after);
      v_deduct := v_diff->'deduct';
      if jsonb_array_length(v_deduct) > 0 then
        v_deduct := public._order_stock_clamp(new.tenant_id, v_deduct);
        if jsonb_array_length(v_deduct) > 0 then
          perform public.decrement_product_stock(new.tenant_id, v_deduct);
        end if;
      end if;
      v_after := (v_diff->'keep') || v_deduct;
    end if;

    perform set_config('catalogohoy.audit_order', '', true);
    new.stock_applied := v_after;
  elsif not v_db then
    new.stock_applied := v_after;
  end if;

  return new;
end;
$function$;
