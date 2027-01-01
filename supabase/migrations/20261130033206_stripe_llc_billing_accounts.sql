-- Only the migration operator may change which account owns a catalog's billing.
-- Insert the route and switch the customer/subscription IDs in one transaction.
create table public.stripe_llc_billing_accounts (
  tenant_id bigint primary key references public.tenants(id) on delete cascade,
  customer_id text not null check (customer_id like 'cus\_%')
);
alter table public.stripe_llc_billing_accounts enable row level security;
revoke all on public.stripe_llc_billing_accounts from public, anon, authenticated;
grant select, insert, update, delete on public.stripe_llc_billing_accounts to service_role;

-- Serialize with the cutover writer (it locks the tenant first), then verify
-- the source account and subscription before updating any entitlements.
create function public.apply_stripe_billing_plan(
  p_tenant_id bigint, p_llc boolean, p_customer text, p_expected_sub text, p_patch jsonb
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  current_tenant public.tenants%rowtype;
  updated public.tenants%rowtype;
  owner_id bigint;
  llc_customer text;
begin
  select * into strict current_tenant from public.tenants where id = p_tenant_id for update;
  select customer_id into llc_customer from public.stripe_llc_billing_accounts where tenant_id = p_tenant_id;
  if (llc_customer is not null) is distinct from p_llc
      or (p_llc and llc_customer is distinct from p_customer)
      or (current_tenant.stripe_customer_id is not null and current_tenant.stripe_customer_id is distinct from p_customer)
      or (nullif(current_tenant.stripe_subscription_id,'') is distinct from nullif(p_expected_sub,'')
          and (not (p_patch ? 'stripe_subscription_id') or current_tenant.stripe_subscription_id is distinct from (p_patch->>'stripe_subscription_id')))
      or exists (select 1 from public.stripe_subscription_deletions where subscription_id = coalesce(p_patch->>'stripe_subscription_id',p_expected_sub))
  then return false; end if;
  updated := jsonb_populate_record(current_tenant,p_patch);
  update public.tenants set plan_id=updated.plan_id, plan_expired=updated.plan_expired,
    stripe_subscription_id=updated.stripe_subscription_id, stripe_subscription_status=updated.stripe_subscription_status,
    plan_started_at=updated.plan_started_at, plan_expires_at=updated.plan_expires_at, locked_plan_price=updated.locked_plan_price,
    trial_used_at=updated.trial_used_at, extra_catalogs=updated.extra_catalogs where id=p_tenant_id;

  select min(user_id) into owner_id from public.users_tenants
    where tenant_id=p_tenant_id and role='owner' having count(*)=1;
  update public.tenants t set
    plan_id=case when p_patch ? 'plan_id' then updated.plan_id else t.plan_id end,
    plan_expired=case when p_patch ? 'plan_expired' then updated.plan_expired else t.plan_expired end,
    plan_expires_at=case when p_patch ? 'plan_expires_at' then updated.plan_expires_at else t.plan_expires_at end,
    locked_plan_price=case when p_patch ? 'locked_plan_price' then updated.locked_plan_price else t.locked_plan_price end,
    stripe_subscription_status=case when p_patch ? 'stripe_subscription_status' then updated.stripe_subscription_status else t.stripe_subscription_status end
    where t.id<>p_tenant_id and t.stripe_subscription_id is null
      and not exists (select 1 from public.stripe_llc_billing_accounts a where a.tenant_id=t.id)
      and exists (select 1 from public.users_tenants u where u.tenant_id=t.id and u.user_id=owner_id and u.role='owner');
  return true;
end;
$$;
revoke all on function public.apply_stripe_billing_plan(bigint,boolean,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.apply_stripe_billing_plan(bigint,boolean,text,text,jsonb) to service_role;

create table public.stripe_addon_activations (
  subscription_id text primary key
);
alter table public.stripe_addon_activations enable row level security;
revoke all on public.stripe_addon_activations from public, anon, authenticated;
grant select, insert on public.stripe_addon_activations to service_role;

create function public.apply_stripe_billing_lifecycle(
  p_tenant_id bigint, p_llc boolean, p_customer text, p_subscription_id text,
  p_addon boolean, p_deleted boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  tenant public.tenants%rowtype;
  llc_customer text;
begin
  select * into strict tenant from public.tenants where id=p_tenant_id for update;
  select customer_id into llc_customer from public.stripe_llc_billing_accounts where tenant_id=p_tenant_id;
  if (llc_customer is not null) is distinct from p_llc or (p_llc and llc_customer is distinct from p_customer)
     or (tenant.stripe_customer_id is not null and tenant.stripe_customer_id is distinct from p_customer)
  then return null; end if;
  if p_deleted then
    return public.apply_stripe_subscription_deletion(p_tenant_id,p_subscription_id,p_addon);
  end if;
  if not p_addon then raise exception 'Unexpected subscription activation'; end if;
  if exists(select 1 from public.stripe_subscription_deletions where subscription_id=p_subscription_id) then return null; end if;
  insert into public.stripe_addon_activations values(p_subscription_id) on conflict do nothing;
  if not found then return null; end if;
  update public.tenants set extra_catalogs=coalesce(extra_catalogs,0)+1 where id=p_tenant_id returning * into tenant;
  return jsonb_build_object('name',tenant.name,'slug',tenant.slug,'extra_catalogs',tenant.extra_catalogs);
end;
$$;
revoke all on function public.apply_stripe_billing_lifecycle(bigint,boolean,text,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.apply_stripe_billing_lifecycle(bigint,boolean,text,text,boolean,boolean) to service_role;
