-- CAT-192: el comprador sube su comprobante de pago al hacer el pedido.
--
-- customer_payment_proof  jsonb  { url, key, contentType, fileName, uploadedAt }
--   Lo escribe SOLO la edge function `order-payment-proof` (service role) tras
--   validar el token del comprador. Distinto de `payment_evidence`, que es el
--   respaldo interno que carga el comerciante desde el panel.
-- payment_proof_token_hash  text  sha256(hex) de un token aleatorio que genera
--   el checkout al crear la orden. La tabla orders es de lectura pública (la
--   factura del comprador la lee), por eso se guarda el hash y no el token.
alter table public.orders
  add column if not exists customer_payment_proof jsonb,
  add column if not exists payment_proof_token_hash text;

comment on column public.orders.customer_payment_proof is
  'Comprobante de pago subido por el comprador en el checkout {url,key,contentType,fileName,uploadedAt}. Solo lo escribe la edge order-payment-proof.';
comment on column public.orders.payment_proof_token_hash is
  'sha256 hex del token que el checkout usa para adjuntar el comprobante (order-payment-proof).';

-- Un comprador anónimo no puede inventarse el comprobante al insertar la orden
-- ni tocarlo después: solo la edge (service role) lo escribe.
create or replace function public.orders_guard_customer_payment_proof()
returns trigger
language plpgsql
as $$
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.customer_payment_proof := null;
    elsif new.customer_payment_proof is distinct from old.customer_payment_proof then
      new.customer_payment_proof := old.customer_payment_proof;
    end if;
    if tg_op = 'UPDATE' then
      new.payment_proof_token_hash := old.payment_proof_token_hash;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_guard_customer_payment_proof on public.orders;
create trigger trg_orders_guard_customer_payment_proof
  before insert or update on public.orders
  for each row execute function public.orders_guard_customer_payment_proof();
