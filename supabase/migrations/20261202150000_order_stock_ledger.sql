-- CAT-216 (Motofox): el stock de una orden se mueve UNA sola vez, en la base.
--
-- Antes cada cliente (panel, POS, bot de WhatsApp, MCP) leía el estado viejo,
-- escribía la orden y después llamaba a decrement/increment_product_stock.
-- No era atómico: dos cambios de estado casi simultáneos (doble clic, dos
-- pestañas, el bot y el panel a la vez) podían leer el mismo estado viejo y
-- descontar dos veces, y nada dejaba registro de lo que ya se había descontado.
--
-- Ahora `orders.stock_applied` guarda exactamente los ítems que la orden tiene
-- descontados del inventario ('[]' = nada). El trigger compara eso con lo que
-- debería tener descontado según el estado nuevo (completed/credit → products)
-- y mueve solo la diferencia, con la fila de la orden bloqueada por el UPDATE.
-- Repetir el mismo cambio no mueve nada.
--
-- Despliegue sin doble descuento: el trigger solo mueve stock cuando el
-- request trae el header `x-stock-sync: db` (clientes nuevos, que ya no llaman
-- a las RPCs). Sin el header (pestañas abiertas con el bundle viejo, edge
-- functions sin redeploy, SQL directo) el cliente sigue moviendo el stock como
-- antes y el trigger solo anota en `stock_applied` lo que quedó descontado.

alter table public.orders add column if not exists stock_applied jsonb;

comment on column public.orders.stock_applied is
  'Ítems de la orden descontados del inventario ([] = nada; NULL = orden previa al ledger, se infiere de status). Lo mantiene el trigger trg_orders_zz_sync_stock.';

create or replace function public._order_deducts_stock(p_status text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_status in ('completed', 'credit'), false);
$$;

-- ¿El request pidió que la base mueva el stock? (header de PostgREST)
create or replace function public._stock_sync_requested()
returns boolean
language plpgsql
stable
as $$
declare
  v_headers text := current_setting('request.headers', true);
begin
  if v_headers is null or v_headers = '' then
    return false;
  end if;
  return coalesce((v_headers::json ->> 'x-stock-sync') = 'db', false);
exception when others then
  return false;
end;
$$;

-- Lo que la orden tiene descontado hoy: el ledger, o (órdenes viejas) lo que
-- implica su estado.
create or replace function public._order_stock_applied(
  p_applied jsonb,
  p_status text,
  p_products jsonb
)
returns jsonb
language sql
immutable
as $$
  select case
    when p_applied is not null then p_applied
    when public._order_deducts_stock(p_status)
      and jsonb_typeof(p_products) = 'array' then p_products
    else '[]'::jsonb
  end;
$$;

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
      perform public.increment_product_stock(old.tenant_id, v_before);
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
    if jsonb_array_length(v_before) > 0 then
      perform public.increment_product_stock(new.tenant_id, v_before);
    end if;
    if jsonb_array_length(v_after) > 0 then
      perform public.decrement_product_stock(new.tenant_id, v_after);
    end if;
  end if;

  new.stock_applied := v_after;
  return new;
end;
$$;

-- "zz": corre después de los demás BEFORE (sync_stage, validate_public_cart),
-- así el snapshot es el de la fila final.
drop trigger if exists trg_orders_zz_sync_stock on public.orders;
create trigger trg_orders_zz_sync_stock
  before insert or update of status, products on public.orders
  for each row execute function public.orders_sync_stock();

drop trigger if exists trg_orders_zz_sync_stock_delete on public.orders;
create trigger trg_orders_zz_sync_stock_delete
  before delete on public.orders
  for each row execute function public.orders_sync_stock();
