-- Cuentas de compradores en el catálogo público (CAT-239).
--
-- Cada tienda puede activar "Cuentas de clientes" (customer_fields.customerAccounts,
-- sin migración). El comprador entra al catálogo con un código de 6 dígitos que le
-- llega al correo (sin contraseña), guarda sus datos y ve sus pedidos.
--
-- ⚠️ NO usa Supabase Auth: auth.users es de los dueños de tiendas y la vitrina comparte
-- app con el panel. La edge function `buyer-auth` (service role) manda y valida el
-- código y emite un token opaco de sesión; acá se guarda solo su sha256. Las RPCs
-- `buyer_*` (SECURITY DEFINER, anon) reciben ese token y operan sobre la cuenta.
--
-- Las tres tablas tienen RLS sin políticas: solo service role y las RPCs las tocan.

create table if not exists public.customer_accounts (
  id bigint generated always as identity primary key,
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  email text not null,
  name text,
  -- Mismo formato que orders.phone / customers.phone ("+58 4121234567").
  phone text,
  address text,
  document text,
  -- Ficha del CRM (Clientes) ligada por teléfono; se llena al guardar los datos.
  customer_id bigint references public.customers(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists customer_accounts_tenant_email_idx
  on public.customer_accounts (tenant_id, lower(email));
create index if not exists customer_accounts_customer_idx
  on public.customer_accounts (customer_id);

create table if not exists public.customer_login_codes (
  id uuid primary key default gen_random_uuid(),
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists customer_login_codes_lookup_idx
  on public.customer_login_codes (tenant_id, lower(email), created_at desc);

create table if not exists public.customer_sessions (
  token_hash text primary key,
  account_id bigint not null references public.customer_accounts(id) on delete cascade,
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz
);
create index if not exists customer_sessions_account_idx on public.customer_sessions (account_id);

-- Pedidos hechos con la sesión abierta. Tabla aparte (y no una columna en orders)
-- porque anon puede insertar en orders: así nadie puede colgarle un pedido a otra
-- cuenta desde el insert; solo `buyer_claim_order` con el token liga el pedido.
create table if not exists public.customer_account_orders (
  account_id bigint not null references public.customer_accounts(id) on delete cascade,
  order_id bigint not null references public.orders(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (account_id, order_id)
);
create unique index if not exists customer_account_orders_order_idx
  on public.customer_account_orders (order_id);

alter table public.customer_accounts enable row level security;
alter table public.customer_login_codes enable row level security;
alter table public.customer_sessions enable row level security;
alter table public.customer_account_orders enable row level security;
revoke all on public.customer_accounts, public.customer_login_codes,
  public.customer_sessions, public.customer_account_orders from anon, authenticated;

-- ===== Sesión =====
-- Devuelve la cuenta del token (o null si no existe / venció) y marca last_seen.
create or replace function public._buyer_account_from_token(p_token text)
returns public.customer_accounts
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_hash text;
  v_acc public.customer_accounts;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  select a.* into v_acc
    from public.customer_sessions s
    join public.customer_accounts a on a.id = s.account_id
   where s.token_hash = v_hash and s.expires_at > now();
  if v_acc.id is null then return null; end if;
  update public.customer_sessions set last_seen_at = now()
   where token_hash = v_hash and (last_seen_at is null or last_seen_at < now() - interval '1 hour');
  return v_acc;
end $$;
revoke all on function public._buyer_account_from_token(text) from public, anon, authenticated;

-- ===== Perfil + pedidos =====
create or replace function public.buyer_account_me(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_acc public.customer_accounts;
begin
  v_acc := public._buyer_account_from_token(p_token);
  if v_acc.id is null then return null; end if;
  return jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_acc.id, 'tenantId', v_acc.tenant_id, 'email', v_acc.email,
      'name', v_acc.name, 'phone', v_acc.phone, 'address', v_acc.address,
      'document', v_acc.document, 'createdAt', v_acc.created_at
    ),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'orderNumber', o.order_number, 'status', o.status,
        'stageLabel', case when st.is_hidden then null else st.label end,
        'totalUsd', o.total_usd, 'createdAt', o.created_at,
        'items', coalesce(jsonb_array_length(case when jsonb_typeof(o.products) = 'array' then o.products end), 0)
      ) order by o.created_at desc)
      from public.customer_account_orders cao
      join public.orders o on o.id = cao.order_id
      left join public.order_stages st on st.id = o.stage_id
      where cao.account_id = v_acc.id and o.tenant_id = v_acc.tenant_id
    ), '[]'::jsonb)
  );
end $$;

-- Guarda los datos del comprador y los refleja en la ficha de Clientes (por teléfono).
create or replace function public.buyer_account_update(
  p_token text, p_name text, p_phone text, p_address text, p_document text
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_acc public.customer_accounts;
  v_name text := nullif(left(btrim(coalesce(p_name, '')), 120), '');
  v_phone text := nullif(left(btrim(coalesce(p_phone, '')), 40), '');
  v_address text := nullif(left(btrim(coalesce(p_address, '')), 500), '');
  v_document text := nullif(left(btrim(coalesce(p_document, '')), 40), '');
  v_customer_id bigint;
begin
  v_acc := public._buyer_account_from_token(p_token);
  if v_acc.id is null then return false; end if;

  if v_phone is not null and length(regexp_replace(v_phone, '\D', '', 'g')) >= 7 then
    insert into public.customers (tenant_id, name, phone, email, document, address)
    values (v_acc.tenant_id, coalesce(v_name, 'Cliente'), v_phone, v_acc.email, v_document, v_address)
    on conflict (tenant_id, phone) do update
      set name = coalesce(excluded.name, customers.name),
          email = coalesce(customers.email, excluded.email),
          document = coalesce(excluded.document, customers.document),
          address = coalesce(excluded.address, customers.address),
          updated_at = now()
    returning id into v_customer_id;
  end if;

  update public.customer_accounts
     set name = v_name, phone = v_phone, address = v_address, document = v_document,
         customer_id = coalesce(v_customer_id, customer_id), updated_at = now()
   where id = v_acc.id;
  return true;
end $$;

-- Liga un pedido recién creado a la cuenta (el checkout lo llama justo después de
-- crear la orden con la sesión abierta). Solo pedidos de la misma tienda, de los
-- últimos 30 minutos y que no estén ligados a otra cuenta.
create or replace function public.buyer_claim_order(p_token text, p_order_id bigint)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_acc public.customer_accounts;
  v_ok boolean;
begin
  v_acc := public._buyer_account_from_token(p_token);
  if v_acc.id is null then return false; end if;
  select true into v_ok from public.orders o
   where o.id = p_order_id and o.tenant_id = v_acc.tenant_id
     and o.created_at > now() - interval '30 minutes';
  if not coalesce(v_ok, false) then return false; end if;
  insert into public.customer_account_orders (account_id, order_id)
  values (v_acc.id, p_order_id)
  on conflict do nothing;
  return exists (select 1 from public.customer_account_orders
                  where order_id = p_order_id and account_id = v_acc.id);
end $$;

create or replace function public.buyer_logout(p_token text)
returns boolean
language sql
security definer
set search_path to 'public'
as $$
  delete from public.customer_sessions
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  returning true;
$$;

grant execute on function public.buyer_account_me(text) to anon, authenticated;
grant execute on function public.buyer_account_update(text, text, text, text, text) to anon, authenticated;
grant execute on function public.buyer_claim_order(text, bigint) to anon, authenticated;
grant execute on function public.buyer_logout(text) to anon, authenticated;

-- ===== Admin: quién tiene cuenta (Clientes) =====
create or replace function public.get_customer_accounts_by_tenant(p_tenant_id bigint)
returns table(customer_id bigint, email text, created_at timestamptz, last_login_at timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $$
  select a.customer_id, a.email, a.created_at, a.last_login_at
    from public.customer_accounts a
   where a.tenant_id = p_tenant_id and a.customer_id is not null
     and public._is_service_or_member(p_tenant_id);
$$;
grant execute on function public.get_customer_accounts_by_tenant(bigint) to authenticated;
