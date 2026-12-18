-- Candidatos de cs-followups para un rango de fechas de registro (bienvenida a
-- semanas anteriores a la ventana de 8 días del cron). Mismo shape que
-- cs_followup_candidates. Pedido de Nicolas 2026-12-11.
create or replace function public.cs_welcome_range_candidates(p_cs_account text, p_from timestamptz, p_to timestamptz)
returns table(tenant_id bigint, slug text, catalog_name text, owner_name text, phone text, created_at timestamptz,
  onboarding_step smallint, onboarding_completed_at timestamptz, has_product boolean, lead_replied boolean, we_contacted boolean)
language sql stable security definer set search_path to ''
as $function$
  with owners as (
    select distinct on (t.id)
      t.id as tenant_id, t.slug, t.name as catalog_name, u.name as owner_name,
      regexp_replace(coalesce(nullif(au.raw_user_meta_data->>'store_whatsapp',''), nullif(u.phone,''), ''), '\D', '', 'g') as phone,
      t.created_at, t.onboarding_step, t.onboarding_completed_at
    from public.tenants t
    join public.users_tenants ut on ut.tenant_id = t.id and ut.role = 'owner'
    join public.users u on u.id = ut.user_id
    join auth.users au on au.id = u.auth_user_id
    where t.created_at >= p_from and t.created_at < p_to
      and not coalesce(t.is_demo, false)
    order by t.id, ut.is_default desc
  )
  select o.tenant_id, o.slug, o.catalog_name, o.owner_name, o.phone, o.created_at,
         o.onboarding_step, o.onboarding_completed_at,
         exists (select 1 from public.products p where p.tenant_id = o.tenant_id) as has_product,
         exists (
           select 1 from public.chats c
           join public.chat_messages m on m.chat_id = c.id and m.is_mine = false
           where c.tenant_id = 6 and c.channel = 'whatsapp' and c.channel_account_id = p_cs_account
             and regexp_replace(coalesce(c.customer_phone,''), '\D', '', 'g') = o.phone
         ) as lead_replied,
         exists (
           select 1 from public.chats c
           join public.chat_messages m on m.chat_id = c.id and m.is_mine and not coalesce(m.is_internal, false)
           where c.tenant_id = 6 and c.channel = 'whatsapp' and c.channel_account_id = p_cs_account
             and regexp_replace(coalesce(c.customer_phone,''), '\D', '', 'g') = o.phone
         ) as we_contacted
  from owners o
  where length(o.phone) >= 8;
$function$;
revoke all on function public.cs_welcome_range_candidates(text, timestamptz, timestamptz) from public, anon, authenticated;
