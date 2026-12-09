-- ═══════════════════════════════════════════════════════════════════════════
-- Miembros de equipo adicionales (complemento de USD 3.99/mes cada uno).
--
-- El límite de miembros de un catálogo pasa a ser:
--     plans.max_team_members + tenant_limits.extra_team_members
--
-- Por qué en `tenant_limits` y no en `tenants`: la policy `tenants_update`
-- deja a cualquier miembro editar cualquier columna de su tienda, así que un
-- contador en `tenants` se podría subir desde el navegador. `tenant_limits`
-- solo se lee desde el cliente (RLS select) y se escribe por funciones
-- security definer. `sync_tenant_limits` no toca esta columna, así que los
-- extras sobreviven a cambios de plan.
--
-- Hoy se cobran por pago manual (WhatsApp) y se asignan desde el panel
-- interno con `admin_set_tenant_extra_team_members`. Primer caso: Distribuidora
-- Motofox (Avanzado, tope de 3, quiere 2 vendedores más).
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.tenant_limits
  add column if not exists extra_team_members integer not null default 0;

alter table public.tenant_limits
  drop constraint if exists tenant_limits_extra_team_members_check;
alter table public.tenant_limits
  add constraint tenant_limits_extra_team_members_check
  check (extra_team_members between 0 and 100);

comment on column public.tenant_limits.extra_team_members is
  'Miembros de equipo comprados aparte (USD 3.99/mes c/u). Límite efectivo = plans.max_team_members + este valor. Se escribe solo con admin_set_tenant_extra_team_members.';

-- Panel interno: lee (p_extra null) o fija la cantidad de extras.
-- Devuelve el estado de cupos del equipo para pintarlo sin otra consulta.
create or replace function public.admin_set_tenant_extra_team_members(
  p_tenant_id bigint,
  p_extra integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_plan_max integer;
  v_extra    integer;
  v_accepted integer;
  v_pending  integer;
begin
  perform public._assert_internal_admin();

  select coalesce(p.max_team_members, 0) into v_plan_max
  from public.tenants t join public.plans p on p.id = t.plan_id
  where t.id = p_tenant_id;
  if not found then
    raise exception 'tenant % not found', p_tenant_id;
  end if;

  if p_extra is not null then
    if p_extra < 0 or p_extra > 100 then
      raise exception 'extra_team_members fuera de rango (0-100)';
    end if;
    -- La fila puede no existir si el tenant nunca disparó sync_tenant_limits.
    -- Solo se crea si falta: no re-sincroniza límites a medida existentes.
    if not exists (select 1 from public.tenant_limits where tenant_id = p_tenant_id) then
      perform public.sync_tenant_limits(p_tenant_id);
    end if;
    update public.tenant_limits
       set extra_team_members = p_extra, updated_at = now()
     where tenant_id = p_tenant_id;
  end if;

  select coalesce(extra_team_members, 0) into v_extra
  from public.tenant_limits where tenant_id = p_tenant_id;

  select count(*) filter (where tm.status = 'accepted'),
         count(*) filter (where tm.status = 'pending')
    into v_accepted, v_pending
  from public.team_members tm
  join public.teams te on te.id = tm.team_id
  where te.tenant_id = p_tenant_id;

  return jsonb_build_object(
    'plan_max', v_plan_max,
    'extra', coalesce(v_extra, 0),
    'total', v_plan_max + coalesce(v_extra, 0),
    'accepted', coalesce(v_accepted, 0),
    'pending', coalesce(v_pending, 0)
  );
end;
$$;

revoke all on function public.admin_set_tenant_extra_team_members(bigint, integer) from public, anon;
grant execute on function public.admin_set_tenant_extra_team_members(bigint, integer) to authenticated;
