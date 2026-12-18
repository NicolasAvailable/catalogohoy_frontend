-- Cupones de la tienda (Productos → Descuentos → Cupones, pedido de Nicolas
-- 2026-12-14). Reusa lo que ya existía en la base sin frontend:
--   * tabla tenant_discounts (type = 'code' = cupón; value_type 'percent' | 'fixed'),
--   * validate_discount_code(slug, code, subtotal) que llama el checkout,
--   * orders.discount_code / discount_amount / discount_label (los lee el reporte
--     "Descuentos: cupones más usados"),
--   * trigger trg_increment_discount_usage (suma usage_count al crear la orden).
-- Este archivo agrega: el cálculo del monto, un control en el servidor al
-- crear la orden, el permiso para miembros del equipo y que el RPC de
-- descuento masivo acepte llamadas del service role (MCP / asistente).

-- Un código por tienda (sin distinguir mayúsculas): ya lo garantiza el índice
-- existente tenant_discounts_tenant_code_uniq.

-- Miembros del equipo con permiso productos:edit también gestionan cupones
-- (la política existente solo cubre users_tenants).
drop policy if exists tenant_discounts_team_edit on public.tenant_discounts;
create policy tenant_discounts_team_edit on public.tenant_discounts
  for all to authenticated
  using (exists (
    select 1 from team_members tm
    join teams t on t.id = tm.team_id
    join team_member_permissions tmp on tmp.team_member_id = tm.id
    join users u on u.id = tm.user_id
    where t.tenant_id = tenant_discounts.tenant_id and u.auth_user_id = auth.uid()
      and tm.status = 'accepted' and tmp.module = 'productos' and tmp.action = 'edit'
  ))
  with check (exists (
    select 1 from team_members tm
    join teams t on t.id = tm.team_id
    join team_member_permissions tmp on tmp.team_member_id = tm.id
    join users u on u.id = tm.user_id
    where t.tenant_id = tenant_discounts.tenant_id and u.auth_user_id = auth.uid()
      and tm.status = 'accepted' and tmp.module = 'productos' and tmp.action = 'edit'
  ));

-- Monto que descuenta un cupón sobre un subtotal (nunca más que el subtotal).
create or replace function public.coupon_discount_amount(
  p_value_type text, p_value numeric, p_subtotal numeric
) returns numeric
language sql
immutable
as $$
  select greatest(0, least(
    coalesce(p_subtotal, 0),
    case when p_value_type = 'percent'
      then round(coalesce(p_subtotal, 0) * least(coalesce(p_value, 0), 100) / 100.0, 2)
      else round(coalesce(p_value, 0), 2)
    end
  ));
$$;

-- Mismo contrato de antes + `discount` (monto ya calculado) y `min_order`.
create or replace function public.validate_discount_code(
  p_slug text, p_code text, p_subtotal numeric, p_phone text default null
) returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id bigint;
  v_d public.tenant_discounts%rowtype;
begin
  select id into v_tenant_id from public.tenants where slug = p_slug;
  if v_tenant_id is null then
    return json_build_object('valid', false, 'error', 'not_found');
  end if;

  select * into v_d
  from public.tenant_discounts
  where tenant_id = v_tenant_id
    and type = 'code'
    and code is not null
    and lower(code) = lower(trim(p_code))
  limit 1;

  if v_d.id is null or not v_d.is_active then
    return json_build_object('valid', false, 'error', 'not_found');
  end if;
  if v_d.starts_at is not null and v_d.starts_at > now() then
    return json_build_object('valid', false, 'error', 'not_started');
  end if;
  if v_d.ends_at is not null and v_d.ends_at < now() then
    return json_build_object('valid', false, 'error', 'expired');
  end if;
  if v_d.usage_limit is not null and v_d.usage_count >= v_d.usage_limit then
    return json_build_object('valid', false, 'error', 'usage_limit');
  end if;
  if coalesce(p_subtotal, 0) < v_d.min_order then
    return json_build_object('valid', false, 'error', 'min_order', 'min_order', v_d.min_order);
  end if;

  return json_build_object(
    'valid', true,
    'id', v_d.id,
    'name', v_d.name,
    'code', v_d.code,
    'value_type', v_d.value_type,
    'value', v_d.value,
    'min_order', v_d.min_order,
    'free_shipping', v_d.free_shipping,
    'discount', public.coupon_discount_amount(v_d.value_type, v_d.value, p_subtotal)
  );
end;
$$;

grant execute on function public.validate_discount_code(text, text, numeric, text) to anon, authenticated;

-- Control en el servidor: una orden con cupón solo se crea si el cupón es
-- válido para esa tienda, y el descuento guardado nunca supera lo que el
-- cupón da sobre el subtotal de los productos (evita que un comprador mande
-- un monto inventado). Sin cupón, el descuento por cupón queda en NULL.
create or replace function public.orders_check_coupon()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_d public.tenant_discounts%rowtype;
  v_subtotal numeric;
  v_max numeric;
begin
  if nullif(trim(coalesce(new.discount_code, '')), '') is null then
    new.discount_code := null;
    if coalesce(new.source, 'public') = 'public' then
      -- orders.discount_amount es NOT NULL default 0: null rompía todos los
      -- pedidos públicos sin cupón (incidente 2026-12-14 18:24–18:53 UTC).
      new.discount_amount := 0;
    end if;
    return new;
  end if;

  select * into v_d
  from public.tenant_discounts
  where tenant_id = new.tenant_id and type = 'code' and code is not null
    and lower(code) = lower(trim(new.discount_code))
    and is_active
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now())
    and (usage_limit is null or usage_count < usage_limit)
  limit 1;

  if v_d.id is null then
    raise exception 'coupon_invalid' using errcode = 'P0001';
  end if;

  select coalesce(sum(coalesce((p->>'total')::numeric,
           coalesce((p->>'price')::numeric, 0) * coalesce((p->>'quantity')::numeric, 1))), 0)
    into v_subtotal
  from jsonb_array_elements(case when jsonb_typeof(new.products) = 'array' then new.products else '[]'::jsonb end) p;

  if v_subtotal < v_d.min_order then
    raise exception 'coupon_min_order' using errcode = 'P0001';
  end if;

  v_max := coalesce(public.coupon_discount_amount(v_d.value_type, v_d.value, v_subtotal), 0);
  new.discount_code := v_d.code;
  new.discount_amount := least(coalesce(new.discount_amount, v_max), v_max);
  new.discount_label := coalesce(nullif(trim(new.discount_label), ''), v_d.name);
  return new;
end;
$$;

drop trigger if exists trg_orders_check_coupon on public.orders;
create trigger trg_orders_check_coupon
  before insert on public.orders
  for each row execute function public.orders_check_coupon();

-- Quién puede aplicar descuentos masivos: dueño/admin, miembro del equipo con
-- productos:edit (team_members.team_id apunta a teams, que tiene el tenant;
-- la versión anterior comparaba team_id con el tenant y dejaba fuera al
-- equipo) o el service role (MCP / Asistente, la edge function ya filtró por
-- el tenant de su token).
create or replace function public._offer_caller_ok(p_tenant_id bigint)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_user_id bigint;
begin
  if coalesce(auth.role(), '') = 'service_role' then return true; end if;
  if v_uid is null then return false; end if;
  select id into v_user_id from users where auth_user_id = v_uid;
  if v_user_id is null then return false; end if;
  return exists (
      select 1 from users_tenants
      where tenant_id = p_tenant_id and user_id = v_user_id and role in ('owner', 'admin')
    ) or exists (
      select 1 from team_members tm
      join teams t on t.id = tm.team_id
      join team_member_permissions tmp on tmp.team_member_id = tm.id
      where t.tenant_id = p_tenant_id and tm.user_id = v_user_id
        and tm.status = 'accepted' and tmp.module = 'productos' and tmp.action = 'edit'
    );
end;
$$;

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
  if p_mode not in ('percent', 'amount', 'clear') then raise exception 'invalid_mode'; end if;
  if p_mode = 'percent' and not (p_value > 0 and p_value < 100) then raise exception 'invalid_percent'; end if;
  if p_mode = 'amount' and not (p_value > 0) then raise exception 'invalid_value'; end if;

  if not public._offer_caller_ok(p_tenant_id) then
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

grant execute on function public.apply_product_offer(bigint, bigint[], text, numeric, boolean, bigint[]) to service_role;

-- ¿La tienda tiene algún cupón usable? El checkout público solo muestra el
-- campo "¿Tienes un cupón?" cuando sí (sin exponer los códigos).
create or replace function public.store_has_coupons(p_tenant_id bigint)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.tenant_discounts
    where tenant_id = p_tenant_id and type = 'code' and code is not null
      and is_active
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
      and (usage_limit is null or usage_count < usage_limit)
  );
$$;

grant execute on function public.store_has_coupons(bigint) to anon, authenticated;
