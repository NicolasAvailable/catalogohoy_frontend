-- Descuentos masivos (pedido de Gaby, 2026-12-14): "poner descuento a todos
-- los productos del catálogo". Reusa las ofertas que ya existen (precio normal
-- tachado): products.price_promotional y, en variantes, price = oferta +
-- originalPrice = precio normal. Mismas reglas que bulk_edit_products del
-- Asistente de WhatsApp (wa-store-bot: offerOp / offerVariants).

-- ── ¿El producto está en oferta? ────────────────────────────────────────────
-- Campo calculado de PostgREST: el catálogo público filtra la pestaña
-- "Ofertas" con `.eq('has_offer', true)` sin columnas nuevas ni triggers.
create or replace function public.has_offer(p public.products)
returns boolean
language sql
immutable
set search_path = public
as $$
  select
    (coalesce(p.price_promotional, 0) > 0 and p.price_promotional < coalesce(p.price, 0))
    or (
      jsonb_typeof(p.variants) = 'array'
      and exists (
        select 1 from jsonb_array_elements(p.variants) v
        where jsonb_typeof(v) = 'object'
          and coalesce((v->>'isHidden')::boolean, false) = false
          and coalesce(nullif(v->>'originalPrice', '')::numeric, 0) > coalesce(nullif(v->>'price', '')::numeric, 0)
          and coalesce(nullif(v->>'price', '')::numeric, 0) > 0
      )
    );
$$;

grant execute on function public.has_offer(public.products) to anon, authenticated;

-- ── Precio de oferta desde un precio normal ─────────────────────────────────
-- NULL = no aplica (quedaría en 0 o no baja el precio).
create or replace function public._offer_price(p_base numeric, p_mode text, p_value numeric)
returns numeric
language sql
immutable
as $$
  select case when v > 0 and v < p_base then v end
  from (
    select case p_mode
      when 'percent' then round(p_base * (1 - p_value / 100.0), 2)
      when 'amount' then round(p_base - p_value, 2)
    end as v
  ) s;
$$;

-- ── Aplicar / quitar descuento a muchos productos ───────────────────────────
-- p_category_ids NULL o vacío = todos los productos del catálogo.
-- p_product_ids (opcional) limita a esos productos (ej. quitar la oferta de uno).
-- p_mode: 'percent' (p_value entre 0 y 100), 'amount' (p_value > 0) o 'clear'
-- (quita las ofertas). El descuento se calcula SIEMPRE desde el precio normal,
-- así aplicar 20% sobre un producto que ya tenía 10% lo deja en 20%, no 28%.
-- p_dry_run: no guarda; devuelve el conteo y ejemplos para la confirmación.
-- Devuelve { total, changed, skipped, sample: [{name, price, offer}] }.
drop function if exists public.apply_product_offer(bigint, bigint[], text, numeric, boolean);
create or replace function public.apply_product_offer(
  p_tenant_id bigint,
  p_category_ids bigint[],
  p_mode text,
  p_value numeric,
  p_dry_run boolean default false,
  p_product_ids bigint[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user_id bigint;
  v_all boolean := p_category_ids is null or cardinality(p_category_ids) = 0;
  r record;
  v_promo numeric;
  v_new_promo numeric;
  v_variants jsonb;
  v_new_variants jsonb;
  v_var jsonb;
  v_vars_out jsonb;
  v_cur numeric;
  v_orig numeric;
  v_base numeric;
  v_offer numeric;
  v_var_changed boolean;
  v_prod_changed boolean;
  v_total integer := 0;
  v_changed integer := 0;
  v_skipped integer := 0;
  v_sample jsonb := '[]'::jsonb;
  v_show_price numeric;
  v_show_offer numeric;
begin
  if v_uid is null then raise exception 'unauthorized'; end if;
  if p_mode not in ('percent', 'amount', 'clear') then raise exception 'invalid_mode'; end if;
  if p_mode = 'percent' and not (p_value > 0 and p_value < 100) then raise exception 'invalid_percent'; end if;
  if p_mode = 'amount' and not (p_value > 0) then raise exception 'invalid_value'; end if;

  select id into v_user_id from users where auth_user_id = v_uid;
  if v_user_id is null then raise exception 'forbidden'; end if;

  if not exists (
        select 1 from users_tenants
        where tenant_id = p_tenant_id and user_id = v_user_id
          and role in ('owner', 'admin')
     ) and not exists (
        select 1 from team_members tm
        join team_member_permissions tmp on tmp.team_member_id = tm.id
        where tm.team_id = p_tenant_id and tm.user_id = v_user_id
          and tm.status = 'accepted'
          and tmp.module = 'productos' and tmp.action = 'edit'
     ) then
    raise exception 'forbidden';
  end if;

  for r in
    select p.id, p.name, p.price, p.price_promotional, p.variants
    from products p
    where p.tenant_id = p_tenant_id
      and (v_all or exists (
        select 1 from product_categories pc
        where pc.product_id = p.id and pc.category_id = any (p_category_ids)
      ))
      and (p_product_ids is null or cardinality(p_product_ids) = 0 or p.id = any (p_product_ids))
    order by p.position nulls last, p.id
  loop
    v_total := v_total + 1;
    v_prod_changed := false;
    v_show_price := null;
    v_show_offer := null;

    -- Producto
    v_promo := nullif(coalesce(r.price_promotional, 0), 0);
    v_new_promo := v_promo;
    if p_mode = 'clear' then
      v_new_promo := null;
    elsif coalesce(r.price, 0) > 0 then
      v_offer := _offer_price(r.price, p_mode, p_value);
      if v_offer is not null then
        v_new_promo := v_offer;
        v_show_price := r.price;
        v_show_offer := v_offer;
      end if;
    end if;
    if v_new_promo is distinct from v_promo then v_prod_changed := true; end if;

    -- Variantes: price = oferta, originalPrice = precio normal (tachado).
    v_variants := r.variants;
    v_new_variants := v_variants;
    if jsonb_typeof(v_variants) = 'array' and jsonb_array_length(v_variants) > 0 then
      v_vars_out := '[]'::jsonb;
      v_var_changed := false;
      for v_var in select value from jsonb_array_elements(v_variants) loop
        if jsonb_typeof(v_var) <> 'object' then
          v_vars_out := v_vars_out || jsonb_build_array(v_var);
          continue;
        end if;
        v_cur := coalesce(nullif(v_var->>'price', '')::numeric, 0);
        v_orig := coalesce(nullif(v_var->>'originalPrice', '')::numeric, 0);
        v_base := greatest(v_cur, v_orig);
        if p_mode = 'clear' then
          if v_orig > 0 then
            v_var := v_var || jsonb_build_object('price', v_base, 'originalPrice', 0);
            v_var_changed := true;
          end if;
        elsif v_base > 0 then
          v_offer := _offer_price(v_base, p_mode, p_value);
          if v_offer is not null and not (v_offer = v_cur and v_orig = v_base) then
            v_var := v_var || jsonb_build_object('price', v_offer, 'originalPrice', v_base);
            v_var_changed := true;
            if v_show_price is null then
              v_show_price := v_base;
              v_show_offer := v_offer;
            end if;
          end if;
        end if;
        v_vars_out := v_vars_out || jsonb_build_array(v_var);
      end loop;
      if v_var_changed then
        v_new_variants := v_vars_out;
        v_prod_changed := true;
      end if;
    end if;

    if not v_prod_changed then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_changed := v_changed + 1;
    if jsonb_array_length(v_sample) < 3 and p_mode <> 'clear' and v_show_price is not null then
      v_sample := v_sample || jsonb_build_array(jsonb_build_object(
        'name', r.name, 'price', v_show_price, 'offer', v_show_offer));
    end if;

    if not p_dry_run then
      update products
         set price_promotional = v_new_promo,
             variants = v_new_variants
       where id = r.id;
    end if;
  end loop;

  return jsonb_build_object(
    'total', v_total,
    'changed', v_changed,
    'skipped', v_skipped,
    'sample', v_sample
  );
end;
$$;

revoke all on function public.apply_product_offer(bigint, bigint[], text, numeric, boolean, bigint[]) from public, anon;
grant execute on function public.apply_product_offer(bigint, bigint[], text, numeric, boolean, bigint[]) to authenticated;
