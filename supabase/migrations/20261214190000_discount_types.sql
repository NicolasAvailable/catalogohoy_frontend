-- Descuentos tipo TakeApp (pedido de Nicolas 2026-12-14, fase 1): la pantalla
-- Productos → Descuentos pasa a ser una lista de descuentos con un botón
-- "Crear descuento" y un tipo por descuento. La tabla tenant_discounts ya
-- tenía los tipos ('code', 'automatic', 'order_value', 'package', 'bogo',
-- 'free_shipping', 'first_purchase'), min_items, free_shipping y bogo_*;
-- get_public_catalog ya devuelve los activos que no son cupón.
-- Esta migración agrega lo que pide el formulario:
--   * a qué aplica (pedido / todo / productos / categorías),
--   * límite de usos por cliente y tope del monto total descontado,
--   * el estado del descuento automático (qué productos puso en oferta),
-- y la lógica en el servidor:
--   * quote_discount_code: cotiza un cupón para un carrito (productos,
--     categorías, mínimos, límites) — lo usan el checkout y el POS,
--   * orders_check_coupon usa la misma cotización al crear la orden,
--   * sync_automatic_discount + cron: el descuento automático escribe las
--     ofertas (precio tachado) al empezar y las quita al terminar o pausarse.

alter table public.tenant_discounts
  add column if not exists applies_to text not null default 'order',
  add column if not exists target_ids bigint[] not null default '{}',
  add column if not exists usage_limit_per_customer integer,
  add column if not exists max_discount_total numeric,
  add column if not exists applied_product_ids bigint[],
  add column if not exists applied_at timestamptz;

alter table public.tenant_discounts drop constraint if exists tenant_discounts_applies_to_check;
alter table public.tenant_discounts add constraint tenant_discounts_applies_to_check
  check (applies_to in ('order', 'all', 'products', 'categories'));

-- Cotización de un cupón para unos ítems [{productId, total|price, quantity}].
-- Devuelve el mismo formato que validate_discount_code + eligible_subtotal.
create or replace function public._coupon_quote(
  p_tenant_id bigint, p_code text, p_items jsonb, p_phone text default null
) returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_d public.tenant_discounts%rowtype;
  v_items jsonb := case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end;
  v_subtotal numeric;
  v_qty numeric;
  v_eligible numeric;
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '');
  v_used integer;
  v_spent numeric;
  v_discount numeric;
begin
  select * into v_d
  from public.tenant_discounts
  where tenant_id = p_tenant_id and type = 'code' and code is not null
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

  select
    coalesce(sum(coalesce((i->>'total')::numeric,
      coalesce((i->>'price')::numeric, 0) * coalesce((i->>'quantity')::numeric, 1))), 0),
    coalesce(sum(coalesce((i->>'quantity')::numeric, 1)), 0)
  into v_subtotal, v_qty
  from jsonb_array_elements(v_items) i;

  if v_subtotal < v_d.min_order then
    return json_build_object('valid', false, 'error', 'min_order', 'min_order', v_d.min_order);
  end if;
  if v_qty < v_d.min_items then
    return json_build_object('valid', false, 'error', 'min_items', 'min_items', v_d.min_items);
  end if;

  -- Subtotal de los ítems a los que aplica el cupón.
  select coalesce(sum(coalesce((i->>'total')::numeric,
           coalesce((i->>'price')::numeric, 0) * coalesce((i->>'quantity')::numeric, 1))), 0)
    into v_eligible
  from jsonb_array_elements(v_items) i
  where v_d.applies_to in ('order', 'all')
     or (v_d.applies_to = 'products'
         and nullif(i->>'productId', '')::bigint = any (v_d.target_ids))
     or (v_d.applies_to = 'categories' and exists (
           select 1 from public.product_categories pc
           where pc.product_id = nullif(i->>'productId', '')::bigint
             and pc.category_id = any (v_d.target_ids)));

  if v_eligible <= 0 then
    return json_build_object('valid', false, 'error', 'not_applicable');
  end if;

  -- Usos de este cliente (por teléfono) y monto ya descontado con el cupón.
  if v_d.usage_limit_per_customer is not null and v_phone is not null then
    select count(*) into v_used
    from public.orders o
    where o.tenant_id = p_tenant_id
      and lower(o.discount_code) = lower(v_d.code)
      and coalesce(o.status, '') <> 'cancelled'
      and right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 8) = right(v_phone, 8);
    if v_used >= v_d.usage_limit_per_customer then
      return json_build_object('valid', false, 'error', 'customer_limit');
    end if;
  end if;

  v_discount := public.coupon_discount_amount(v_d.value_type, v_d.value, v_eligible);

  if v_d.max_discount_total is not null then
    select coalesce(sum(o.discount_amount), 0) into v_spent
    from public.orders o
    where o.tenant_id = p_tenant_id
      and lower(o.discount_code) = lower(v_d.code)
      and coalesce(o.status, '') <> 'cancelled';
    if v_spent >= v_d.max_discount_total then
      return json_build_object('valid', false, 'error', 'usage_limit');
    end if;
    v_discount := least(v_discount, round(v_d.max_discount_total - v_spent, 2));
  end if;

  return json_build_object(
    'valid', true, 'id', v_d.id, 'name', v_d.name, 'code', v_d.code,
    'value_type', v_d.value_type, 'value', v_d.value,
    'min_order', v_d.min_order, 'min_items', v_d.min_items,
    'applies_to', v_d.applies_to, 'free_shipping', v_d.free_shipping,
    'eligible_subtotal', v_eligible, 'discount', v_discount
  );
end;
$$;

revoke all on function public._coupon_quote(bigint, text, jsonb, text) from public, anon, authenticated;

-- Pública (checkout por slug).
create or replace function public.quote_discount_code(
  p_slug text, p_code text, p_items jsonb, p_phone text default null
) returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tenant_id bigint;
begin
  select id into v_tenant_id from public.tenants where slug = p_slug;
  if v_tenant_id is null then
    return json_build_object('valid', false, 'error', 'not_found');
  end if;
  return public._coupon_quote(v_tenant_id, p_code, p_items, p_phone);
end;
$$;

grant execute on function public.quote_discount_code(text, text, jsonb, text) to anon, authenticated;

-- POS / panel (por tenant, solo miembros del catálogo).
create or replace function public.quote_discount_code_admin(
  p_tenant_id bigint, p_code text, p_items jsonb, p_phone text default null
) returns json
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public._offer_caller_ok(p_tenant_id) and not exists (
    select 1 from users_tenants ut join users u on u.id = ut.user_id
    where ut.tenant_id = p_tenant_id and u.auth_user_id = auth.uid()
  ) and not exists (
    select 1 from team_members tm join teams t on t.id = tm.team_id join users u on u.id = tm.user_id
    where t.tenant_id = p_tenant_id and u.auth_user_id = auth.uid() and tm.status = 'accepted'
  ) then
    raise exception 'forbidden';
  end if;
  return public._coupon_quote(p_tenant_id, p_code, p_items, p_phone);
end;
$$;

grant execute on function public.quote_discount_code_admin(bigint, text, jsonb, text) to authenticated;

-- La orden usa la misma cotización: un cupón que no aplica no entra y el
-- descuento guardado nunca supera lo cotizado.
create or replace function public.orders_check_coupon()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_q json;
  v_err text;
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

  v_q := public._coupon_quote(new.tenant_id, new.discount_code, new.products, new.phone);
  if not coalesce((v_q->>'valid')::boolean, false) then
    v_err := coalesce(v_q->>'error', 'not_found');
    raise exception '%', case v_err
      when 'min_order' then 'coupon_min_order'
      when 'min_items' then 'coupon_min_order'
      when 'customer_limit' then 'coupon_customer_limit'
      when 'not_applicable' then 'coupon_not_applicable'
      else 'coupon_invalid' end
      using errcode = 'P0001';
  end if;

  v_max := coalesce((v_q->>'discount')::numeric, 0);
  new.discount_code := v_q->>'code';
  new.discount_amount := least(coalesce(new.discount_amount, v_max), v_max);
  new.discount_label := coalesce(nullif(trim(new.discount_label), ''), v_q->>'name');
  return new;
end;
$$;

-- El cron (pg_cron corre como postgres, sin auth.uid()) también puede aplicar
-- ofertas: lo usa el descuento automático al empezar / terminar.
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
  if v_uid is null and session_user = 'postgres' then return true; end if;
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

-- Descuento automático: pone (o quita) la oferta en los productos de su
-- alcance según esté vigente. Al re-aplicarse (edición) primero quita la
-- oferta de los productos que tenía y después pone la nueva.
create or replace function public.sync_automatic_discount(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_d public.tenant_discounts%rowtype;
  v_live boolean;
  v_ids bigint[];
  v_res jsonb := '{}'::jsonb;
begin
  select * into v_d from public.tenant_discounts where id = p_id;
  if v_d.id is null or v_d.type <> 'automatic' then
    return jsonb_build_object('error', 'not_found');
  end if;
  if not public._offer_caller_ok(v_d.tenant_id) then
    raise exception 'forbidden';
  end if;

  v_live := v_d.is_active
    and (v_d.starts_at is null or v_d.starts_at <= now())
    and (v_d.ends_at is null or v_d.ends_at >= now())
    and v_d.value > 0;

  -- Quita lo que había puesto antes.
  if v_d.applied_at is not null and coalesce(cardinality(v_d.applied_product_ids), 0) > 0 then
    perform public.apply_product_offer(v_d.tenant_id, null, 'clear', 0, false, v_d.applied_product_ids);
  end if;

  if not v_live then
    update public.tenant_discounts set applied_at = null, applied_product_ids = null where id = p_id;
    return jsonb_build_object('live', false);
  end if;

  select coalesce(array_agg(p.id), '{}') into v_ids
  from public.products p
  where p.tenant_id = v_d.tenant_id
    and (
      v_d.applies_to in ('all', 'order')
      or (v_d.applies_to = 'products' and p.id = any (v_d.target_ids))
      or (v_d.applies_to = 'categories' and exists (
            select 1 from public.product_categories pc
            where pc.product_id = p.id and pc.category_id = any (v_d.target_ids)))
    );

  if cardinality(v_ids) > 0 then
    v_res := public.apply_product_offer(
      v_d.tenant_id, null,
      case when v_d.value_type = 'fixed' then 'amount' else 'percent' end,
      least(v_d.value, case when v_d.value_type = 'fixed' then v_d.value else 99 end),
      false, v_ids);
  end if;

  update public.tenant_discounts
     set applied_at = now(), applied_product_ids = v_ids
   where id = p_id;
  return jsonb_build_object('live', true) || v_res;
end;
$$;

grant execute on function public.sync_automatic_discount(bigint) to authenticated, service_role;

-- Borrar un descuento automático vigente quita sus ofertas.
create or replace function public.tenant_discounts_before_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.type = 'automatic' and old.applied_at is not null
     and coalesce(cardinality(old.applied_product_ids), 0) > 0 then
    perform public.apply_product_offer(old.tenant_id, null, 'clear', 0, false, old.applied_product_ids);
  end if;
  return old;
end;
$$;

drop trigger if exists trg_tenant_discounts_before_delete on public.tenant_discounts;
create trigger trg_tenant_discounts_before_delete
  before delete on public.tenant_discounts
  for each row execute function public.tenant_discounts_before_delete();

-- Cron: empieza / termina los descuentos automáticos programados.
create or replace function public.sync_due_automatic_discounts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id from public.tenant_discounts
    where type = 'automatic' and (
      (applied_at is null and is_active and value > 0
        and (starts_at is null or starts_at <= now())
        and (ends_at is null or ends_at >= now()))
      or (applied_at is not null and (
        not is_active or (ends_at is not null and ends_at < now())))
    )
  loop
    begin
      perform public.sync_automatic_discount(r.id);
      n := n + 1;
    exception when others then
      raise warning 'sync_automatic_discount %: %', r.id, sqlerrm;
    end;
  end loop;
  return n;
end;
$$;

revoke all on function public.sync_due_automatic_discounts() from public, anon, authenticated;

select cron.unschedule('sync-automatic-discounts-10min')
where exists (select 1 from cron.job where jobname = 'sync-automatic-discounts-10min');
select cron.schedule('sync-automatic-discounts-10min', '*/10 * * * *',
  'select public.sync_due_automatic_discounts();');

-- El catálogo público ya devuelve los descuentos activos que no son cupón
-- (get_public_catalog → 'discounts'); el checkout aplica los de tipo
-- order_value y free_shipping. ¿Hay cupones? → store_has_coupons.
