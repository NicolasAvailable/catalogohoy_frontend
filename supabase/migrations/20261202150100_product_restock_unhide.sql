-- CAT-217 (Motofox): un producto agotado que se repone vuelve a mostrarse.
--
-- Pasaba que un producto quedaba oculto (o marcado "Agotado") mientras no
-- tenía unidades y, al cargarle stock de nuevo (editor, Excel, edición masiva,
-- bot o una orden cancelada que devuelve unidades), seguía fuera del catálogo.
--
-- Regla: cuando el stock total pasa de 0 a más de 0 en un UPDATE, se quita
-- "Agotado" y "Oculto". Si en ese mismo UPDATE alguien marca explícitamente
-- oculto/agotado (el valor cambia), se respeta. Productos con stock ilimitado
-- (NULL en todos lados) no entran en la regla.

-- Unidades totales controladas: stock del producto + tallas + variantes (y sus
-- tallas). NULL = ningún nivel controla stock.
create or replace function public._product_stock_units(
  p_stock numeric,
  p_sizes jsonb,
  p_variants jsonb
)
returns numeric
language sql
immutable
as $$
  with vals as (
    select p_stock as v
    union all
    select (s ->> 'stock')::numeric
    from jsonb_array_elements(
      case when jsonb_typeof(p_sizes) = 'array' then p_sizes else '[]'::jsonb end
    ) s
    where jsonb_typeof(s -> 'stock') = 'number'
       or (jsonb_typeof(s -> 'stock') = 'string' and (s ->> 'stock') ~ '^-?\d+(\.\d+)?$')
    union all
    select (v ->> 'stock')::numeric
    from jsonb_array_elements(
      case when jsonb_typeof(p_variants) = 'array' then p_variants else '[]'::jsonb end
    ) v
    where jsonb_typeof(v -> 'stock') = 'number'
       or (jsonb_typeof(v -> 'stock') = 'string' and (v ->> 'stock') ~ '^-?\d+(\.\d+)?$')
    union all
    select (vs ->> 'stock')::numeric
    from jsonb_array_elements(
      case when jsonb_typeof(p_variants) = 'array' then p_variants else '[]'::jsonb end
    ) v,
    jsonb_array_elements(
      case when jsonb_typeof(v -> 'sizes') = 'array' then v -> 'sizes' else '[]'::jsonb end
    ) vs
    where jsonb_typeof(vs -> 'stock') = 'number'
       or (jsonb_typeof(vs -> 'stock') = 'string' and (vs ->> 'stock') ~ '^-?\d+(\.\d+)?$')
  )
  select sum(greatest(v, 0)) from vals where v is not null;
$$;

create or replace function public.products_unhide_on_restock()
returns trigger
language plpgsql
set search_path to 'public'
as $$
declare
  v_old numeric := public._product_stock_units(old.stock::numeric, old.sizes, old.variants);
  v_new numeric := public._product_stock_units(new.stock::numeric, new.sizes, new.variants);
begin
  if v_old is not null and v_old <= 0 and coalesce(v_new, 0) > 0 then
    if new.is_hidden and old.is_hidden then
      new.is_hidden := false;
    end if;
    if new.is_sold_out and old.is_sold_out then
      new.is_sold_out := false;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_products_unhide_on_restock on public.products;
create trigger trg_products_unhide_on_restock
  before update of stock, sizes, variants on public.products
  for each row execute function public.products_unhide_on_restock();
