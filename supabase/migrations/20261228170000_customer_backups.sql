-- customer_backups: copias de los clientes de una tienda (pedido de Moto Fox,
-- 2026-12-28: "un borrador con todos los clientes y dejar la base en cero").
-- "Borrar todos" crea la copia y borra en la MISMA transacción: sin copia no hay
-- borrado. Restaurar solo agrega los que faltan, no pisa los actuales. Las
-- órdenes no se tocan (se cruzan por teléfono, no por FK).
-- El navegador solo lee; escriben las RPC.

create table if not exists public.customer_backups (
  id bigint generated always as identity primary key,
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid,
  -- manual | before_delete | before_import | before_restore
  reason text not null default 'manual',
  customer_count integer not null default 0,
  -- Filas de customers + tag_ids (etiquetas) + account_ids (cuentas del catálogo).
  snapshot jsonb not null default '[]'::jsonb
);

create index if not exists customer_backups_tenant_created_idx
  on public.customer_backups (tenant_id, created_at desc);

alter table public.customer_backups enable row level security;
revoke all on public.customer_backups from anon, authenticated;
grant select on public.customer_backups to authenticated;

drop policy if exists customer_backups_member_select on public.customer_backups;
create policy customer_backups_member_select on public.customer_backups
  for select to authenticated
  using (
    exists (
      select 1 from public.users_tenants ut
      join public.users u on u.id = ut.user_id
      where ut.tenant_id = customer_backups.tenant_id
        and u.auth_user_id = auth.uid()
    )
  );

-- Guarda la copia. Devuelve null si la tienda no tiene clientes. Conserva las 20
-- últimas y, aparte, las 3 últimas de "Borrar todos" (que las copias de cada
-- importación no saquen la que de verdad hace falta).
create or replace function public.create_customer_backup(
  p_tenant_id bigint,
  p_reason text default 'manual'
) returns bigint
  language plpgsql
  security definer
  set search_path to public
as $$
declare
  v_id bigint;
  v_snapshot jsonb;
  v_count integer;
begin
  if not public._is_service_or_member(p_tenant_id) then
    raise exception 'not a member of tenant %', p_tenant_id using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(
           to_jsonb(c)
           || jsonb_build_object(
                'tag_ids', coalesce((select jsonb_agg(l.tag_id) from customer_tag_links l
                                      where l.customer_id = c.id), '[]'::jsonb),
                'account_ids', coalesce((select jsonb_agg(a.id) from customer_accounts a
                                          where a.customer_id = c.id), '[]'::jsonb))
           order by c.id), '[]'::jsonb),
         count(*)
    into v_snapshot, v_count
    from customers c
   where c.tenant_id = p_tenant_id;

  if v_count = 0 then
    return null;
  end if;

  insert into customer_backups (tenant_id, created_by, reason, customer_count, snapshot)
  values (p_tenant_id, auth.uid(), coalesce(nullif(p_reason, ''), 'manual'), v_count, v_snapshot)
  returning id into v_id;

  delete from customer_backups b
   where b.tenant_id = p_tenant_id
     and b.id not in (select id from customer_backups where tenant_id = p_tenant_id
                       order by created_at desc, id desc limit 20)
     and b.id not in (select id from customer_backups where tenant_id = p_tenant_id
                         and reason = 'before_delete'
                       order by created_at desc, id desc limit 3);
  return v_id;
end;
$$;

-- Borra todos los clientes de la tienda. SOLO el dueño. Devuelve cuántos borró.
create or replace function public.delete_all_customers(p_tenant_id bigint)
  returns integer
  language plpgsql
  security definer
  set search_path to public
as $$
declare
  v_backup_id bigint;
  v_deleted integer;
begin
  if not exists (
    select 1 from users_tenants ut
    join users u on u.id = ut.user_id
    where ut.tenant_id = p_tenant_id and u.auth_user_id = auth.uid() and ut.role = 'owner'
  ) then
    raise exception 'only the owner can delete all customers' using errcode = '42501';
  end if;

  -- Que nadie edite un cliente entre la copia y el borrado.
  perform 1 from customers where tenant_id = p_tenant_id for update;

  v_backup_id := public.create_customer_backup(p_tenant_id, 'before_delete');
  if v_backup_id is null then
    return 0;
  end if;

  -- Solo lo que quedó en la copia: un cliente creado en este instante se conserva.
  delete from customers c
   using customer_backups b, jsonb_array_elements(b.snapshot) e
   where b.id = v_backup_id
     and c.id = (e ->> 'id')::bigint
     and c.tenant_id = p_tenant_id;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- Repone los clientes de la copia que ya no estén (mismo teléfono = ya está).
-- Conserva el id original, las etiquetas que sigan existiendo y el vínculo con la
-- cuenta del catálogo si quedó suelta. Devuelve cuántos repuso.
create or replace function public.restore_customer_backup(p_backup_id bigint)
  returns integer
  language plpgsql
  security definer
  set search_path to public
as $$
declare
  v_tenant_id bigint;
  v_snapshot jsonb;
  v_ids bigint[];
begin
  select tenant_id, snapshot into v_tenant_id, v_snapshot
    from customer_backups where id = p_backup_id;
  if v_tenant_id is null or not public._is_service_or_member(v_tenant_id) then
    raise exception 'backup % not found', p_backup_id using errcode = '42501';
  end if;

  perform public.create_customer_backup(v_tenant_id, 'before_restore');

  with ins as (
    insert into customers (id, tenant_id, name, phone, email, birthday, address, notes,
                           referral_code, nickname, document, created_at, updated_at)
    overriding system value
    select r.id, v_tenant_id, coalesce(r.name, 'Cliente'), r.phone, r.email, r.birthday, r.address,
           r.notes, r.referral_code, r.nickname, r.document,
           coalesce(r.created_at, now()), now()
      from jsonb_populate_recordset(null::customers, v_snapshot) r
    on conflict do nothing
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from ins;

  insert into customer_tag_links (customer_id, tag_id)
  select (e ->> 'id')::bigint, t.id
    from jsonb_array_elements(v_snapshot) e
    cross join lateral jsonb_array_elements_text(e -> 'tag_ids') x(tag_id)
    join customer_tags t on t.id = x.tag_id::bigint and t.tenant_id = v_tenant_id
   where (e ->> 'id')::bigint = any (v_ids)
  on conflict do nothing;

  update customer_accounts a
     set customer_id = (e ->> 'id')::bigint
    from jsonb_array_elements(v_snapshot) e
    cross join lateral jsonb_array_elements_text(e -> 'account_ids') x(account_id)
   where a.id::text = x.account_id
     and a.tenant_id = v_tenant_id
     and a.customer_id is null
     and (e ->> 'id')::bigint = any (v_ids);

  return cardinality(v_ids);
end;
$$;

revoke execute on function public.create_customer_backup(bigint, text) from public, anon;
revoke execute on function public.delete_all_customers(bigint) from public, anon;
revoke execute on function public.restore_customer_backup(bigint) from public, anon;
grant execute on function public.create_customer_backup(bigint, text) to authenticated;
grant execute on function public.delete_all_customers(bigint) to authenticated;
grant execute on function public.restore_customer_backup(bigint) to authenticated;

notify pgrst, 'reload schema';
