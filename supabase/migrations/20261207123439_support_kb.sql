-- Base de conocimiento de Otto (wa-support-agent): el centro de ayuda como grafo.
-- La llena la edge function `support-kb-sync` desde https://help.catalogohoy.com/kb.json
-- (generado en cada build del centro de ayuda). Búsqueda: RPC `support_kb_search`.
-- Solo contenido público (artículos del centro de ayuda); nada interno.

create table if not exists public.support_kb (
  id text primary key,                 -- 'article:<slug>' | 'category:<slug>'
  type text not null check (type in ('article', 'category')),
  slug text not null,
  title text not null,
  description text,
  category text,
  category_title text,
  url text,
  content text,
  related text[] not null default '{}',
  title_norm text,
  desc_norm text,
  content_norm text,
  fts tsvector generated always as (
    setweight(to_tsvector('spanish', coalesce(title_norm, '')), 'A') ||
    setweight(to_tsvector('spanish', coalesce(desc_norm, '')), 'B') ||
    setweight(to_tsvector('spanish', coalesce(content_norm, '')), 'C')
  ) stored,
  updated_at timestamptz not null default now()
);
create index if not exists support_kb_fts_idx on public.support_kb using gin (fts);

create table if not exists public.support_kb_sync (
  id int primary key default 1 check (id = 1),
  generated_at text,
  synced_at timestamptz,
  nodes int,
  edges int
);

alter table public.support_kb enable row level security;
alter table public.support_kb_sync enable row level security;
-- Contenido público, pero solo se lee vía RPC / service role.

create or replace function public.support_kb_search(p_query text, p_limit int default 5)
returns table (
  id text, type text, title text, url text, description text, category_title text,
  content text, related jsonb, rank real
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_words text[];
  v_tsq tsquery;
begin
  select array_agg(distinct w) into v_words
  from regexp_split_to_table(lower(public.unaccent(coalesce(p_query, ''))), '[^a-z0-9ñ]+') as w
  where length(w) >= 3;
  if v_words is null then
    return;
  end if;
  v_tsq := to_tsquery('spanish', array_to_string(v_words, ' | '));
  return query
  with hits as (
    select k.*, ts_rank_cd(k.fts, v_tsq, 32) as r
    from support_kb k
    where k.fts @@ v_tsq
    order by r desc, (k.type = 'article') desc
    limit greatest(1, least(coalesce(p_limit, 5), 10))
  )
  select h.id, h.type, h.title, h.url, h.description, h.category_title,
         left(h.content, 2500),
         coalesce((
           select jsonb_agg(jsonb_build_object('title', r.title, 'url', r.url))
           from support_kb r
           where r.id = any (select 'article:' || unnest(h.related))
         ), '[]'::jsonb),
         h.r::real
  from hits h
  order by h.r desc;
end;
$$;

revoke all on function public.support_kb_search(text, int) from public, anon, authenticated;
grant execute on function public.support_kb_search(text, int) to service_role;

-- Sincronización cada hora (aplicado aparte con execute_sql; job 'support-kb-sync-hourly'):
-- select cron.schedule('support-kb-sync-hourly', '7 * * * *', $$select net.http_post(
--   url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/support-kb-sync',
--   headers := '{"Content-Type":"application/json"}'::jsonb, body := '{}'::jsonb)$$);
