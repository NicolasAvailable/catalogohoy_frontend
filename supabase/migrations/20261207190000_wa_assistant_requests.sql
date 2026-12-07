-- Mejoras pedidas desde el asistente de WhatsApp (pedido de Nicolas, 2026-12-07).
--
-- Hasta hoy la tool `suggest_assistant_improvement` del bot (wa-store-bot) solo
-- publicaba "Mejora solicitada desde WhatsApp · Tienda #N" en #soporte por un
-- webhook de Slack. Nada leía esos avisos ni los guardaba: por eso nunca se
-- "autoaplicaban". Ahora cada solicitud queda en esta tabla con su estado, y la
-- tarea programada "Mejoras del asistente de WhatsApp" toma las `pending`,
-- las implementa y las marca.
--
-- status:
--   pending      recién llegada, nadie la miró
--   in_progress  alguien (persona o tarea) la está implementando
--   done         implementada (pr_url / resolution dicen dónde)
--   duplicate    igual a otra (duplicate_of)
--   needs_review muy grande o con decisiones de producto: espera a Nicolas
--   rejected     no se hará (resolution dice por qué)

create table if not exists public.wa_assistant_requests (
  id bigint generated always as identity primary key,
  tenant_id bigint not null,
  summary text not null,
  -- wa_bot_messages.id del turno que la generó (si se conoce).
  message_id bigint,
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'done', 'duplicate', 'needs_review', 'rejected')),
  -- Agrupa pedidos iguales de tiendas distintas (ej. 'promo_image').
  group_key text,
  duplicate_of bigint references public.wa_assistant_requests(id) on delete set null,
  resolution text,
  pr_url text,
  slack_sent boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists wa_assistant_requests_status_idx
  on public.wa_assistant_requests (status, created_at);

comment on table public.wa_assistant_requests is
  'Mejoras que los comerciantes piden al asistente de WhatsApp (tool suggest_assistant_improvement). Las escribe wa-store-bot con service role; las procesa la tarea programada de mejoras.';

alter table public.wa_assistant_requests enable row level security;
-- Sin políticas: solo service role (edge functions y SQL del equipo).
revoke all on public.wa_assistant_requests from anon, authenticated;

-- Reordena el catálogo de una tienda en una sola llamada (tool reorder_catalog
-- del bot). p_ids = productos en el orden deseado; los que no vienen quedan
-- después, en su orden actual. También reescribe el orden dentro de cada
-- categoría (product_categories.category_position) con el mismo criterio,
-- porque el catálogo ordena cada categoría por ahí antes que por position.
create or replace function public.wa_bot_reorder_products(p_tenant_id bigint, p_ids bigint[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  with wanted as (
    select id, ord from unnest(p_ids) with ordinality as u(id, ord)
  ),
  ranked as (
    select p.id,
           row_number() over (order by w.ord nulls last, p.position nulls last, p.id) as pos
    from products p
    left join wanted w on w.id = p.id
    where p.tenant_id = p_tenant_id
  )
  update products p set position = r.pos
  from ranked r
  where p.id = r.id and p.tenant_id = p_tenant_id and p.position is distinct from r.pos;
  get diagnostics v_count = row_count;

  with ranked as (
    select pc.id,
           row_number() over (partition by pc.category_id order by p.position nulls last, p.id) - 1 as pos
    from product_categories pc
    join products p on p.id = pc.product_id
    where p.tenant_id = p_tenant_id
  )
  update product_categories pc set category_position = r.pos
  from ranked r
  where pc.id = r.id and pc.category_position is distinct from r.pos;

  return v_count;
end;
$$;

revoke all on function public.wa_bot_reorder_products(bigint, bigint[]) from public, anon, authenticated;
grant execute on function public.wa_bot_reorder_products(bigint, bigint[]) to service_role;
