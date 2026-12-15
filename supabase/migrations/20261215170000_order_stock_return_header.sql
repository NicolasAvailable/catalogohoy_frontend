-- Decisión por orden de devolver (o no) el stock al editar.
--
-- El editor de órdenes pregunta "¿Devolver al inventario estos productos?"
-- cuando una edición quita o reduce productos de una orden que ya descontó
-- stock. La respuesta viaja en el header `x-stock-return: yes|no` y tiene
-- prioridad sobre tenants.order_edit_returns_stock. Sin header, manda el
-- switch del tenant (comportamiento anterior).

create or replace function public._stock_return_override()
 returns boolean
 language plpgsql
 stable
as $function$
declare
  v_headers text := current_setting('request.headers', true);
  v_value text;
begin
  if v_headers is null or v_headers = '' then
    return null;
  end if;
  v_value := v_headers::json ->> 'x-stock-return';
  return case v_value when 'yes' then true when 'no' then false else null end;
exception when others then
  return null;
end;
$function$;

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
    public._stock_return_override(),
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
