-- Responsable de la orden (Distribuidora Motofox, dic-2026).
--
-- Una orden puede quedar asignada a una persona del equipo (dueño del catálogo
-- o miembro de equipo aceptado), para saber quién la está llevando. Es distinto
-- del vendedor (`seller_id`, CAT-87): el vendedor no entra al panel y solo
-- sirve para comisiones; el responsable es alguien que sí trabaja en el panel.
--
-- `assigned_user_id` → users.id. Nullable, sin default: las órdenes existentes
-- y el checkout público quedan exactamente igual.

alter table public.orders
  add column if not exists assigned_user_id bigint
    references public.users(id) on delete set null;

create index if not exists orders_tenant_assignee_idx
  on public.orders (tenant_id, assigned_user_id, created_at desc)
  where assigned_user_id is not null;

-- ---------------------------------------------------------------------------
-- ¿Puede `p_user_id` ser responsable de órdenes de `p_tenant_id`?
-- Dueño (users_tenants.role = 'owner') o miembro de equipo aceptado.
create or replace function public._is_order_assignee(p_tenant_id bigint, p_user_id bigint)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from users_tenants ut
    where ut.tenant_id = p_tenant_id and ut.user_id = p_user_id and ut.role = 'owner'
  ) or exists (
    select 1 from team_members tm join teams t on t.id = tm.team_id
    where t.tenant_id = p_tenant_id and tm.user_id = p_user_id and tm.status = 'accepted'
  );
$function$;

revoke all on function public._is_order_assignee(bigint, bigint) from public;

-- ¿El usuario logueado trabaja en el panel de este catálogo?
create or replace function public._is_tenant_staff(p_tenant_id bigint)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select exists (
    select 1 from users u
    where u.auth_user_id = auth.uid()
      and public._is_order_assignee(p_tenant_id, u.id)
  ) or exists (
    select 1 from users_tenants ut join users u on u.id = ut.user_id
    where ut.tenant_id = p_tenant_id and u.auth_user_id = auth.uid()
  );
$function$;

revoke all on function public._is_tenant_staff(bigint) from public;
grant execute on function public._is_tenant_staff(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Validación: solo el equipo del catálogo puede asignar, y solo a alguien del
-- mismo catálogo. El checkout público (anon) nunca puede dejar un responsable.
create or replace function public.orders_check_assignee()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if new.assigned_user_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.assigned_user_id is not distinct from old.assigned_user_id then
    return new;
  end if;
  -- Llamadas con service role (edge functions / API pública) no tienen auth.uid();
  -- igual se exige que la persona sea del catálogo.
  if auth.uid() is null and coalesce(auth.role(), '') <> 'service_role' then
    new.assigned_user_id := case when tg_op = 'UPDATE' then old.assigned_user_id else null end;
    return new;
  end if;
  if auth.uid() is not null and not public._is_tenant_staff(new.tenant_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public._is_order_assignee(new.tenant_id, new.assigned_user_id) then
    raise exception 'assignee_not_in_team' using errcode = '23514';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_orders_check_assignee on public.orders;
create trigger trg_orders_check_assignee
  before insert or update of assigned_user_id on public.orders
  for each row execute function public.orders_check_assignee();

-- ---------------------------------------------------------------------------
-- Personas a las que se les puede asignar una orden (para el selector).
-- La puede pedir cualquiera que trabaje en el panel del catálogo.
create or replace function public.get_order_assignees(p_tenant_id bigint)
 returns table(user_id bigint, name text, email text, is_owner boolean)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  with people as (
    select ut.user_id, true as is_owner
      from users_tenants ut
     where ut.tenant_id = p_tenant_id and ut.role = 'owner'
    union
    select tm.user_id, false
      from team_members tm join teams t on t.id = tm.team_id
     where t.tenant_id = p_tenant_id and tm.status = 'accepted' and tm.user_id is not null
  ), dedup as (
    select p.user_id, bool_or(p.is_owner) as is_owner from people p group by p.user_id
  )
  select u.id,
         nullif(btrim(concat_ws(' ', u.name, u.last_name)), ''),
         u.email,
         d.is_owner
    from dedup d join users u on u.id = d.user_id
   where public._is_tenant_staff(p_tenant_id)
   order by d.is_owner desc, lower(coalesce(nullif(btrim(u.name), ''), u.email));
$function$;

revoke all on function public.get_order_assignees(bigint) from public;
grant execute on function public.get_order_assignees(bigint) to authenticated;
