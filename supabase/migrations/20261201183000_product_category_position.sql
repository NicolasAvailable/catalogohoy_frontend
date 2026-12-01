-- CAT-209 · Orden de productos DENTRO de cada categoría.
--
-- El listado admin ordena el catálogo completo con `products.position`. Al
-- filtrar por una categoría, el dueño quiere un orden propio de esa categoría
-- (sin tocar el orden global). Se guarda por vínculo producto↔categoría.
--
-- Columna nueva (no se reusa `product_categories.position`: ese campo ya se usa
-- como "orden de las categorías de un producto", p. ej. en
-- `list_tenant_products_admin` y en las herramientas del bot/MCP).
--
-- NULL = nunca se ordenó dentro de la categoría → el catálogo lo muestra al
-- final, por el orden global (`products.position`). Así las categorías que
-- nadie reordena se ven exactamente igual que hoy (sin backfill).

alter table public.product_categories
  add column if not exists category_position integer;

comment on column public.product_categories.category_position is
  'Orden del producto dentro de la categoría (CAT-209). NULL = sin orden propio: va al final, por products.position.';

create index if not exists idx_product_categories_category_position
  on public.product_categories (category_id, category_position);

-- Guarda el orden de una categoría en una sola llamada. `p_product_ids` es la
-- lista completa de productos de la categoría en el orden nuevo (índice 0 =
-- primero). Los vínculos de la categoría que no vengan en la lista vuelven a
-- NULL (al final). SECURITY INVOKER: además del chequeo explícito, la RLS de
-- UPDATE de product_categories limita a miembros del tenant.
create or replace function public.reorder_category_products(
  p_category_id bigint,
  p_product_ids bigint[]
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_tenant_id bigint;
begin
  select c.tenant_id into v_tenant_id
  from public.categories c
  where c.id = p_category_id;

  if v_tenant_id is null or not public._pos_can_access_tenant(v_tenant_id) then
    raise exception 'not allowed to reorder category %', p_category_id
      using errcode = '42501';
  end if;

  update public.product_categories pc
  set category_position = o.ord - 1
  from unnest(coalesce(p_product_ids, '{}'::bigint[])) with ordinality as o(product_id, ord)
  where pc.category_id = p_category_id
    and pc.product_id = o.product_id
    and pc.category_position is distinct from (o.ord - 1)::integer;

  update public.product_categories pc
  set category_position = null
  where pc.category_id = p_category_id
    and pc.category_position is not null
    and not (pc.product_id = any(coalesce(p_product_ids, '{}'::bigint[])));
end;
$$;

revoke all on function public.reorder_category_products(bigint, bigint[]) from public, anon;
grant execute on function public.reorder_category_products(bigint, bigint[]) to authenticated;
