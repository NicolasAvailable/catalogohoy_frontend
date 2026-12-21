-- Registro de clientes sin verificar el correo (CAT-239, pedido de Nicolas 2026-12-21).
-- La tienda puede apagar la verificación (customer_fields.emailVerification = false):
-- el comprador se registra sin código, pero entrar con un correo que ya tiene
-- cuenta sigue pidiendo código. email_verified marca quién confirmó su correo.
-- Las cuentas que ya existen entraron con código: quedan como verificadas.

alter table public.customer_accounts
  add column if not exists email_verified boolean not null default true;

-- Clientes muestra "Correo confirmado" / "Sin confirmar": se agrega la columna.
drop function if exists public.get_customer_accounts_by_tenant(bigint);
create function public.get_customer_accounts_by_tenant(p_tenant_id bigint)
returns table(customer_id bigint, email text, created_at timestamptz, last_login_at timestamptz, email_verified boolean)
language sql
stable
security definer
set search_path to 'public'
as $$
  select a.customer_id, a.email, a.created_at, a.last_login_at, a.email_verified
    from public.customer_accounts a
   where a.tenant_id = p_tenant_id and a.customer_id is not null
     and public._is_service_or_member(p_tenant_id);
$$;
revoke execute on function public.get_customer_accounts_by_tenant(bigint) from public, anon;
grant execute on function public.get_customer_accounts_by_tenant(bigint) to authenticated;
