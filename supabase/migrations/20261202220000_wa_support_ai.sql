-- CAT-221 · Asistente de IA en el WhatsApp de SOPORTE (tenant 6).
--
-- wa-webhook manda cada mensaje del número de soporte a la edge
-- `wa-support-agent` cuando el asistente está encendido para ese número.
-- Estas tablas son solo para la edge (service role): RLS activa sin policies.

-- Interruptor + lista de números permitidos (una sola fila, id = 1).
--   mode = 'off'       → nadie (vuelve el menú de triaje de siempre)
--   mode = 'allowlist' → solo los teléfonos de `allowlist` (dígitos, con código de país)
--   mode = 'on'        → todos
create table if not exists public.wa_support_ai_settings (
  id smallint primary key default 1 check (id = 1),
  mode text not null default 'allowlist' check (mode in ('off', 'allowlist', 'on')),
  allowlist text[] not null default '{}',
  -- Secreto para el modo simulación de la edge (pruebas sin WhatsApp).
  test_secret text,
  updated_at timestamptz not null default now()
);
insert into public.wa_support_ai_settings (id) values (1) on conflict (id) do nothing;
alter table public.wa_support_ai_settings enable row level security;

-- Estado del asistente por chat: pausa tras pasar a humano y candado para
-- no procesar dos ráfagas del mismo chat a la vez.
create table if not exists public.wa_support_ai_chats (
  chat_id bigint primary key references public.chats(id) on delete cascade,
  paused_until timestamptz,
  pause_reason text,
  busy_until timestamptz,
  turns integer not null default 0,
  last_reply_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.wa_support_ai_chats enable row level security;

-- Registro de cada respuesta del asistente: wamid (para distinguir sus
-- mensajes de los de un humano en la bandeja), uso y
-- herramientas llamadas.
create table if not exists public.wa_support_ai_log (
  id bigserial primary key,
  chat_id bigint references public.chats(id) on delete cascade,
  phone text,
  wa_message_id text,
  reply text,
  tools jsonb,
  model text,
  input_tokens integer,
  output_tokens integer,
  cache_read_tokens integer,
  cache_write_tokens integer,
  cost_usd numeric(10, 4),
  created_at timestamptz not null default now()
);
create index if not exists idx_wa_support_ai_log_chat on public.wa_support_ai_log (chat_id, created_at desc);
create index if not exists idx_wa_support_ai_log_wamid on public.wa_support_ai_log (wa_message_id);
alter table public.wa_support_ai_log enable row level security;

-- Caché del centro de ayuda (help.catalogohoy.com) que usa el asistente.
create table if not exists public.wa_support_ai_kb (
  slug text primary key,
  url text not null,
  title text not null,
  text text not null,
  fetched_at timestamptz not null default now()
);
alter table public.wa_support_ai_kb enable row level security;

-- Candado atómico por chat: devuelve true si lo tomó (nadie más lo tiene).
create or replace function public.wa_support_ai_lock(p_chat_id bigint, p_seconds integer default 90)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  got boolean;
begin
  insert into wa_support_ai_chats (chat_id, busy_until, updated_at)
  values (p_chat_id, now() + make_interval(secs => p_seconds), now())
  on conflict (chat_id) do update
    set busy_until = excluded.busy_until, updated_at = now()
    where wa_support_ai_chats.busy_until is null or wa_support_ai_chats.busy_until < now()
  returning true into got;
  return coalesce(got, false);
end;
$$;
revoke all on function public.wa_support_ai_lock(bigint, integer) from public, anon, authenticated;
