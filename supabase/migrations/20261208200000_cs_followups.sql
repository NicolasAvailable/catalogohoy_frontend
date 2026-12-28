-- Seguimiento de Customer Success por WhatsApp (CAT-214).
-- Los mensajes salen del número de Nicolás Soto (+58 414-4893123, tenant 6,
-- phone_number_id 1521400934390973) vía la edge function `cs-followups`.
--
-- 1) tenants.onboarding_completed_at: hora en que el wizard se cerró
--    (onboarding_step pasa de un número a NULL). Antes no se guardaba.
-- 2) cs_followup_candidates(): dueños de tiendas recientes con su WhatsApp del
--    registro y el estado de activación. Solo service_role.

alter table public.tenants add column if not exists onboarding_completed_at timestamptz;

create or replace function public.set_onboarding_completed_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.onboarding_step is not null and new.onboarding_step is null
     and new.onboarding_completed_at is null then
    new.onboarding_completed_at := now();
  end if;
  return new;
end $$;

drop trigger if exists on_onboarding_finished_set_completed_at on public.tenants;
create trigger on_onboarding_finished_set_completed_at
before update of onboarding_step on public.tenants
for each row execute function public.set_onboarding_completed_at();

-- Una fila por tienda creada en los últimos 8 días (dueño = owner por defecto).
-- phone: WhatsApp del registro (auth metadata store_whatsapp) o users.phone,
-- solo dígitos. has_product: al menos un producto. lead_replied: el lead ya
-- escribió al número de Customer Success (entonces no le mandamos más
-- automáticos; la conversación la lleva una persona).
create or replace function public.cs_followup_candidates(p_cs_account text)
returns table (
  tenant_id bigint,
  slug text,
  catalog_name text,
  owner_name text,
  phone text,
  created_at timestamptz,
  onboarding_step smallint,
  onboarding_completed_at timestamptz,
  has_product boolean,
  lead_replied boolean
) language sql stable security definer set search_path = '' as $$
  with owners as (
    select distinct on (t.id)
      t.id as tenant_id, t.slug, t.name as catalog_name, u.name as owner_name,
      regexp_replace(coalesce(nullif(au.raw_user_meta_data->>'store_whatsapp',''), nullif(u.phone,''), ''), '\D', '', 'g') as phone,
      t.created_at, t.onboarding_step, t.onboarding_completed_at
    from public.tenants t
    join public.users_tenants ut on ut.tenant_id = t.id and ut.role = 'owner'
    join public.users u on u.id = ut.user_id
    join auth.users au on au.id = u.auth_user_id
    where t.created_at > now() - interval '8 days'
    order by t.id, ut.is_default desc
  )
  select o.tenant_id, o.slug, o.catalog_name, o.owner_name, o.phone, o.created_at,
         o.onboarding_step, o.onboarding_completed_at,
         exists (select 1 from public.products p where p.tenant_id = o.tenant_id) as has_product,
         exists (
           select 1 from public.chats c
           join public.chat_messages m on m.chat_id = c.id and m.is_mine = false
           where c.tenant_id = 6 and c.channel = 'whatsapp'
             and c.channel_account_id = p_cs_account
             and regexp_replace(coalesce(c.customer_phone,''), '\D', '', 'g') = o.phone
         ) as lead_replied
  from owners o
  where length(o.phone) >= 8;
$$;

revoke all on function public.cs_followup_candidates(text) from public, anon, authenticated;
grant execute on function public.cs_followup_candidates(text) to service_role;

-- Envío único a registros incompletos desde una fecha (backlog). Excluye
-- demos y dueños que ya tienen otra tienda configurada.
create or replace function public.cs_onboarding_backlog(p_since timestamptz, p_cs_account text)
returns table (tenant_id bigint, slug text, owner_name text, phone text, created_at timestamptz, onboarding_step smallint, lead_replied boolean)
language sql stable security definer set search_path = '' as $$
  with t as (
    select t.* from public.tenants t
    where t.created_at >= p_since and not coalesce(t.is_demo, false)
      and (t.onboarding_step is not null or t.slug ~ '^(mi-)?tienda-[a-z0-9-]+$')
  ), o as (
    select distinct on (t.id) t.id as tenant_id, t.slug, u.id as user_id, u.name as owner_name,
      regexp_replace(coalesce(nullif(au.raw_user_meta_data->>'store_whatsapp',''), nullif(u.phone,''), ''), '\D', '', 'g') as phone,
      t.created_at, t.onboarding_step
    from t
    join public.users_tenants ut on ut.tenant_id = t.id and ut.role = 'owner'
    join public.users u on u.id = ut.user_id
    join auth.users au on au.id = u.auth_user_id
    order by t.id, ut.is_default desc
  )
  select o.tenant_id, o.slug, o.owner_name, o.phone, o.created_at, o.onboarding_step,
    exists (
      select 1 from public.chats c join public.chat_messages m on m.chat_id = c.id and m.is_mine = false
      where c.tenant_id = 6 and c.channel = 'whatsapp' and c.channel_account_id = p_cs_account
        and regexp_replace(coalesce(c.customer_phone,''), '\D', '', 'g') = o.phone
    ) as lead_replied
  from o
  where length(o.phone) >= 8
    and not exists (
      select 1 from public.users_tenants ut2 join public.tenants t2 on t2.id = ut2.tenant_id
      where ut2.user_id = o.user_id and ut2.tenant_id <> o.tenant_id
        and t2.onboarding_step is null and t2.slug !~ '^(mi-)?tienda-[a-z0-9-]+$'
    );
$$;
revoke all on function public.cs_onboarding_backlog(timestamptz, text) from public, anon, authenticated;
grant execute on function public.cs_onboarding_backlog(timestamptz, text) to service_role;
