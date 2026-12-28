-- Panel interno → "Nuevos registros" (CAT-214): lista de tiendas recién creadas
-- con el WhatsApp del registro, para que Customer Success les escriba a mano
-- (wa.me desde el teléfono, número de Nicolás en coexistencia) con un mensaje
-- predefinido editable. Excluye demos. Gate: _assert_internal_admin.
create or replace function public.cs_recent_signups_admin(p_days int default 7)
returns table(
  tenant_id bigint, slug text, catalog_name text, owner_name text, owner_email text,
  phone text, country_code text, created_at timestamptz,
  onboarding_pending boolean, onboarding_completed_at timestamptz,
  product_count bigint, plan_id text,
  auto_steps text[], last_outbound_at timestamptz, last_inbound_at timestamptz
)
language plpgsql stable security definer
set search_path to ''
as $$
begin
  perform public._assert_internal_admin();

  return query
  with owners as (
    select distinct on (t.id)
      t.id as tenant_id, t.slug, t.name as catalog_name,
      nullif(trim(concat_ws(' ', u.name, u.last_name)), '') as owner_name,
      u.email as owner_email,
      regexp_replace(coalesce(nullif(au.raw_user_meta_data->>'store_whatsapp',''), nullif(u.phone,''), ''), '\D', '', 'g') as phone,
      t.country_code, t.created_at,
      (t.onboarding_step is not null or t.slug ~ '^(mi-)?tienda-') as onboarding_pending,
      t.onboarding_completed_at, t.plan_id::text as plan_id
    from public.tenants t
    join public.users_tenants ut on ut.tenant_id = t.id and ut.role = 'owner'
    join public.users u on u.id = ut.user_id
    join auth.users au on au.id = u.auth_user_id
    where t.created_at > now() - make_interval(days => greatest(least(coalesce(p_days, 7), 60), 1))
      and not coalesce(t.is_demo, false)
    order by t.id, ut.is_default desc nulls last
  )
  select o.tenant_id, o.slug, o.catalog_name, o.owner_name, o.owner_email,
         o.phone, o.country_code, o.created_at,
         o.onboarding_pending, o.onboarding_completed_at,
         (select count(*) from public.products p where p.tenant_id = o.tenant_id) as product_count,
         o.plan_id,
         coalesce((
           select array_agg(distinct split_part(split_part(s.event_key, ':', 1), 'cs_wa_', 2))
           from public.customer_success_sends s
           where s.tenant_id = o.tenant_id and s.event_key like 'cs_wa_%'
         ), '{}') as auto_steps,
         m.last_outbound_at, m.last_inbound_at
  from owners o
  left join lateral (
    select max(cm.created_at) filter (where cm.is_mine and not coalesce(cm.is_internal, false)) as last_outbound_at,
           max(cm.created_at) filter (where not cm.is_mine) as last_inbound_at
    from public.chats c
    join public.chat_messages cm on cm.chat_id = c.id
    where c.tenant_id = 6 and c.channel = 'whatsapp'
      and length(o.phone) >= 8
      and regexp_replace(coalesce(c.customer_phone, ''), '\D', '', 'g') = o.phone
  ) m on true
  order by o.created_at desc;
end;
$$;

revoke all on function public.cs_recent_signups_admin(int) from public, anon;
grant execute on function public.cs_recent_signups_admin(int) to authenticated;
