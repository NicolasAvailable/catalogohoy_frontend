-- Esquema mínimo para la prueba local (scripts/e2e-internal-plan-extras.mjs). No es el esquema real.
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key, email text);
insert into auth.users values('00000000-0000-0000-0000-000000000001','nicaso3006@gmail.com');
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('t.uid',true),'')::uuid$$;
create table plans(id text primary key,name text,price numeric,max_products int default 0,max_photos int default 3,max_variants int default 1,max_addons int default 2,max_catalogs int,max_team_members int,is_free bool default false);
insert into plans(id,name,price,max_catalogs,max_team_members,is_free) values('gratis','Gratis',0,1,0,true),('basico','Básico',11.99,1,1,false),('pro','Pro',19.99,1,2,false),('avanzado','Avanzado',34.99,2,3,false),('enterprise','Enterprise',0,10,50,false);
create table tenants(id bigint primary key,name text,slug text,plan_id text default 'gratis',created_at timestamptz default now(),updated_at timestamptz,plan_started_at timestamptz default now(),plan_expires_at timestamptz,plan_expired bool default false,stripe_customer_id text,stripe_subscription_id text,stripe_subscription_status text,extra_catalogs int default 0,iap_store text,is_demo bool default false,manual_trial_ends_at timestamptz,internal_mrr_usd numeric(10,2),internal_mrr_note text,referral_credit_usd numeric default 0,referral_credit_used_usd numeric default 0);
create table users(id bigint primary key,name text);
create table users_tenants(id bigserial,user_id bigint,tenant_id bigint,role text,is_default bool default true);
create table tenant_limits(tenant_id bigint primary key,max_products int,max_photos int,max_variants int,max_addons int,is_custom bool default false,note text,updated_at timestamptz default now(),extra_team_members int not null default 0);
create table tenant_subscriptions(id bigserial primary key,tenant_id bigint,tier text,cycle text,amount_usd numeric,payment_method text,payment_reference text,notes text,status text default 'active',started_at timestamptz default now(),expires_at timestamptz,created_by uuid,created_at timestamptz default now(),updated_at timestamptz,is_trial bool default false);
create table ai_credits(user_id bigint primary key,monthly_balance int,monthly_allowance int,purchased_balance int default 0,reset_at timestamptz,updated_at timestamptz);
create table ai_credit_purchases(id bigint generated always as identity,stripe_session_id text not null unique,user_id bigint not null,credits int not null,amount int,currency text,created_at timestamptz default now());
create table mrr_snapshots(month_start date,tenant_id bigint,plan_id text,mrr_usd numeric(12,2),captured_at timestamptz default now(),primary key(month_start,tenant_id));
create table orders(id bigserial,tenant_id bigint,created_at timestamptz);
create table _debug_logs(fn_name text,message text);
create function apply_referral_reward(bigint,numeric,text,text) returns jsonb language sql as $$select '{}'::jsonb$$;
create function _assert_internal_admin() returns void language plpgsql security definer set search_path to public as $$BEGIN IF NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id=auth.uid() AND au.email='nicaso3006@gmail.com') THEN RAISE EXCEPTION 'unauthorized'; END IF; END;$$;
create function ensure_ai_credits(p_user_id bigint) returns void language sql as $$insert into ai_credits(user_id,monthly_allowance,monthly_balance) values(p_user_id,500,500) on conflict do nothing$$;
create function add_purchased_credits(p_user_id bigint,p_amount int) returns void language plpgsql as $$begin perform ensure_ai_credits(p_user_id); update ai_credits set purchased_balance=purchased_balance+p_amount where user_id=p_user_id; end$$;
create function sync_tenant_limits(p_tenant_id bigint) returns void language sql as $$insert into tenant_limits(tenant_id,max_products,max_photos,max_variants,max_addons) select t.id,p.max_products,p.max_photos,p.max_variants,p.max_addons from tenants t join plans p on p.id=t.plan_id where t.id=p_tenant_id on conflict(tenant_id) do update set max_products=excluded.max_products$$;
create function trg() returns trigger language plpgsql as $$begin perform sync_tenant_limits(new.id); return new; end$$;
create trigger trg_tenants_sync_limits after update of plan_id on tenants for each row execute function trg();
CREATE FUNCTION public.assign_tenant_plan_admin(p_tenant_id bigint, p_tier text, p_cycle text, p_amount_usd numeric DEFAULT NULL, p_payment_method text DEFAULT NULL, p_payment_reference text DEFAULT NULL, p_notes text DEFAULT NULL, p_consume_credit_usd numeric DEFAULT NULL)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_history_id bigint; v_months int; v_now timestamptz := now(); v_cur_expires timestamptz; v_cur_started timestamptz; v_cur_tier text; v_started timestamptz; v_expires timestamptz; v_current_credit numeric; v_cash_paid numeric; v_referral_result jsonb;
BEGIN
  PERFORM public._assert_internal_admin();
  IF p_tier NOT IN ('basico', 'avanzado', 'pro', 'enterprise') THEN RAISE EXCEPTION 'invalid tier: %', p_tier; END IF;
  v_months := CASE p_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'annual' THEN 12 ELSE 1 END;
  SELECT plan_expires_at, plan_started_at, plan_id INTO v_cur_expires, v_cur_started, v_cur_tier FROM public.tenants WHERE id = p_tenant_id;
  IF v_cur_expires IS NOT NULL AND v_cur_expires > v_now AND v_cur_tier = p_tier THEN v_started := COALESCE(v_cur_started, v_now); v_expires := v_cur_expires + (v_months || ' months')::interval;
  ELSE v_started := v_now; v_expires := v_now + (v_months || ' months')::interval; END IF;
  UPDATE public.tenants SET plan_id = p_tier, plan_started_at = v_started, plan_expires_at = v_expires, plan_expired = false, updated_at = now() WHERE id = p_tenant_id;
  UPDATE public.tenant_subscriptions SET status = 'expired', updated_at = now() WHERE tenant_id = p_tenant_id AND status = 'active';
  INSERT INTO public.tenant_subscriptions (tenant_id, tier, cycle, amount_usd, payment_method, payment_reference, notes, status, started_at, expires_at, created_by)
  VALUES (p_tenant_id, p_tier, p_cycle, p_amount_usd, p_payment_method, p_payment_reference, p_notes, 'active', v_started, v_expires, auth.uid()) RETURNING id INTO v_history_id;
  RETURN v_history_id;
END;$function$;
-- la sobrecarga de 7 parámetros que también existe en producción
CREATE FUNCTION public.assign_tenant_plan_admin(p_tenant_id bigint, p_tier text, p_cycle text, p_amount_usd numeric DEFAULT NULL, p_payment_method text DEFAULT NULL, p_payment_reference text DEFAULT NULL, p_notes text DEFAULT NULL) RETURNS bigint LANGUAGE sql AS $$select -1::bigint$$;
