-- =============================================================================
-- Miniaturas de portada para la lista de productos del catálogo público.
--
-- La lista descargaba la foto completa (~200 KB) de cada producto. La edge
-- `product-thumbs` genera `thumbs/<key>.webp` (600 px) en S3 y el storefront la
-- pide con la original como respaldo (productThumbUrl en @shared/domain).
--
-- Acá vive la cola: un trigger en `products` encola la portada (primera foto que
-- no es video) y pg_cron llama a la edge cada minuto solo si hay pendientes.
-- El mismo camino cubre panel, bot de WhatsApp, API pública e IA.
--
-- Esta migración NO encola las fotos que ya existen: eso se arranca a mano con
--   select public.product_thumbs_seed();
-- =============================================================================

create table if not exists public.product_thumbs (
  key         text primary key,
  status      text not null default 'pending'
              check (status in ('pending', 'working', 'done', 'error')),
  attempts    int not null default 0,
  error       text,
  claimed_at  timestamptz,
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists product_thumbs_open_idx
  on public.product_thumbs (created_at) where status <> 'done';

alter table public.product_thumbs enable row level security;
-- Sin policies: solo service_role (la edge) y las funciones de abajo.

-- Key en S3 de la portada: primera foto que no es video y vive en el CDN.
-- La lista de extensiones es la misma de isVideoUrl() en @shared/domain.
create or replace function public.product_thumb_key(p_photos text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select case when c.u like 'https://cdn.catalogohoy.com/%'
              then substr(split_part(split_part(c.u, '?', 1), '#', 1), 29) end
  from (
    select x.u
    from unnest(p_photos) with ordinality as x(u, o)
    where x.u !~* '\.(mp4|webm|ogg|ogv)(\?|$|#)'
    order by x.o
    limit 1
  ) c;
$$;

create or replace function public._product_thumbs_enqueue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  v_key := public.product_thumb_key(new.photos);
  if v_key is not null and v_key <> '' then
    insert into public.product_thumbs (key) values (v_key) on conflict (key) do nothing;
  end if;
  return new;
exception when others then
  -- Una miniatura nunca puede impedir guardar un producto.
  return new;
end;
$$;

drop trigger if exists product_thumbs_enqueue on public.products;
create trigger product_thumbs_enqueue
  after insert or update of photos on public.products
  for each row execute function public._product_thumbs_enqueue();

-- Encola las portadas que ya existen. Re-ejecutable.
create or replace function public.product_thumbs_seed()
returns int
language sql
security definer
set search_path = ''
as $$
  with ins as (
    insert into public.product_thumbs (key)
    select distinct k.key
    from public.products p
    cross join lateral (select public.product_thumb_key(p.photos) as key) k
    where k.key <> ''
    on conflict (key) do nothing
    returning 1
  )
  select count(*)::int from ins;
$$;

-- Reclama un lote: pendientes, colgadas >10 min o con error y <3 intentos.
-- Lo más nuevo primero, para que una foto recién subida no espere al backfill.
create or replace function public.product_thumbs_claim(p_limit int)
returns setof public.product_thumbs
language sql
security definer
set search_path = ''
as $$
  update public.product_thumbs t
     set status = 'working', claimed_at = now(), attempts = t.attempts + 1
   where t.key in (
     select q.key from public.product_thumbs q
      where q.status <> 'done'
        and q.attempts < 3
        and (q.status <> 'working' or q.claimed_at < now() - interval '10 minutes')
      order by q.created_at desc
      limit p_limit
      for update skip locked
   )
  returning t.*;
$$;

-- Dispara la edge en paralelo según lo pendiente. Cada llamada hace pocas fotos
-- porque las edge functions tienen ~2 s de CPU y cada foto cuesta ~0,3 s.
create or replace function public.product_thumbs_tick()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open  int;
  v_calls int;
begin
  select count(*) into v_open from (
    select 1 from public.product_thumbs
     where status <> 'done' and attempts < 3
       and (status <> 'working' or claimed_at < now() - interval '10 minutes')
     limit 45
  ) s;
  v_calls := ceil(v_open / 3.0);
  for i in 1..v_calls loop
    perform net.http_post(
      url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/product-thumbs',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-secret', public.internal_get_secret('product_thumbs_secret')
      ),
      body := '{"limit":3}'::jsonb,
      timeout_milliseconds := 60000
    );
  end loop;
  return v_calls;
end;
$$;

revoke all on function public._product_thumbs_enqueue() from public, anon, authenticated;
revoke all on function public.product_thumbs_seed() from public, anon, authenticated;
revoke all on function public.product_thumbs_claim(int) from public, anon, authenticated;
revoke all on function public.product_thumbs_tick() from public, anon, authenticated;
grant execute on function public.product_thumbs_seed() to service_role;
grant execute on function public.product_thumbs_claim(int) to service_role;

-- Secreto cron → edge, generado en el Vault (nunca pasa por el repo).
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'product_thumbs_secret') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'product_thumbs_secret'
    );
  end if;
end $$;

select cron.schedule('product-thumbs-1min', '* * * * *', $$select public.product_thumbs_tick()$$);
