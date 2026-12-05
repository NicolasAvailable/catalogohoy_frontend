-- Formulario "Háblanos de tu negocio" de la landing: cada envío queda guardado
-- aunque la persona no llegue a mandar el mensaje en WhatsApp.
-- Nadie (anon/authenticated) lee ni escribe la tabla directo: solo se inserta
-- por el RPC submit_landing_lead, que valida y limita el volumen.
create table if not exists public.landing_leads (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null,
  business_name text not null,
  phone text not null,
  sector text,
  products_range text,
  message text,
  status text not null default 'new' check (status in ('new', 'contacted', 'won', 'lost'))
);

create index if not exists landing_leads_created_at_idx on public.landing_leads (created_at desc);

alter table public.landing_leads enable row level security;
revoke all on public.landing_leads from anon, authenticated;

create or replace function public.submit_landing_lead(
  p_name text,
  p_business_name text,
  p_phone text,
  p_sector text default null,
  p_products_range text default null,
  p_message text default null,
  p_hp text default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_business text := left(btrim(coalesce(p_business_name, '')), 160);
  v_phone text := left(btrim(coalesce(p_phone, '')), 40);
  v_digits text := regexp_replace(v_phone, '\D', '', 'g');
begin
  -- Campo trampa: un bot lo llena, una persona no lo ve.
  if coalesce(p_hp, '') <> '' then
    return true;
  end if;

  if v_name = '' or v_business = '' or length(v_digits) not between 7 and 15 then
    return false;
  end if;

  -- Doble clic o reenvío de lo mismo: no se duplica.
  if exists (
    select 1 from public.landing_leads l
    where l.created_at > now() - interval '10 minutes'
      and regexp_replace(l.phone, '\D', '', 'g') = v_digits
      and l.business_name = v_business
      and l.message is not distinct from nullif(left(btrim(coalesce(p_message, '')), 2000), '')
  ) then
    return true;
  end if;

  -- Tope global contra spam.
  if (select count(*) from public.landing_leads l where l.created_at > now() - interval '1 hour') >= 200 then
    return false;
  end if;

  insert into public.landing_leads (name, business_name, phone, sector, products_range, message)
  values (
    v_name, v_business, v_phone,
    nullif(left(btrim(coalesce(p_sector, '')), 80), ''),
    nullif(left(btrim(coalesce(p_products_range, '')), 40), ''),
    nullif(left(btrim(coalesce(p_message, '')), 2000), '')
  );
  return true;
end;
$$;

revoke all on function public.submit_landing_lead(text, text, text, text, text, text, text) from public;
grant execute on function public.submit_landing_lead(text, text, text, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
