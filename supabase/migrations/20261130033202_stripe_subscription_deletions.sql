-- The terminal event is unique per Stripe subscription even if multiple
-- deliveries have different event IDs. Keep the receipt and entitlement change
-- in the same transaction so retries after a rollback can still succeed.
create table public.stripe_subscription_deletions (
  subscription_id text primary key,
  processed_at timestamptz not null default now()
);
alter table public.stripe_subscription_deletions enable row level security;
revoke all on public.stripe_subscription_deletions from public, anon, authenticated;
grant select, insert on public.stripe_subscription_deletions to service_role;

create function public.apply_stripe_subscription_deletion(
  p_tenant_id bigint, p_subscription_id text, p_is_addon boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  tenant public.tenants%rowtype;
  owner_id bigint;
  remaining integer;
begin
  if nullif(p_subscription_id, '') is null or p_is_addon is null then
    raise exception 'Missing subscription deletion parameters';
  end if;
  select * into strict tenant from public.tenants where id = p_tenant_id for update;
  if not p_is_addon and tenant.stripe_subscription_id is distinct from p_subscription_id then
    return null;
  end if;

  insert into public.stripe_subscription_deletions(subscription_id) values (p_subscription_id)
    on conflict do nothing;
  if not found then return null; end if;

  if p_is_addon then
    update public.tenants set extra_catalogs = greatest(0, coalesce(extra_catalogs, 0) - 1)
      where id = p_tenant_id returning extra_catalogs into remaining;
  else
    -- Plan inheritance uses a single owner. An ambiguous owner must not
    -- propagate a cancellation into another owner's catalogs.
    select min(user_id) into owner_id from public.users_tenants
      where tenant_id = p_tenant_id and role = 'owner' having count(*) = 1;
    update public.tenants t set
      previous_plan_id = case when tenant.plan_id <> 'gratis' then tenant.plan_id else t.previous_plan_id end,
      plan_id = 'gratis', plan_expired = true, plan_expires_at = null,
      stripe_subscription_status = 'canceled', locked_plan_price = null,
      extra_catalogs = case when t.id = p_tenant_id then 0 else t.extra_catalogs end
    where t.id = p_tenant_id or (
      t.stripe_subscription_id is null and exists (
        select 1 from public.users_tenants u where u.user_id = owner_id
          and u.role = 'owner' and u.tenant_id = t.id
      )
    );
  end if;

  return jsonb_build_object('name', tenant.name, 'slug', tenant.slug,
    'previous_plan', tenant.plan_id, 'extra_catalogs', remaining);
end;
$$;
revoke all on function public.apply_stripe_subscription_deletion(bigint, text, boolean) from public, anon, authenticated;
grant execute on function public.apply_stripe_subscription_deletion(bigint, text, boolean) to service_role;
