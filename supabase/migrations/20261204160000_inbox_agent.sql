-- Agente IA de la bandeja (CAT-221 v2): cada tienda configura un agente que
-- responde a sus clientes en WhatsApp / Instagram (TikTok cuando exista la API).
-- Onboarding de 5 pasos (Personalización, Biblioteca, Atención humana, Probar,
-- Conectar). Solo planes Avanzado y Enterprise; cada respuesta gasta créditos de IA.

-- 1) Configuración (una fila por tienda) ----------------------------------------
create table if not exists public.inbox_agents (
  tenant_id bigint primary key references public.tenants(id) on delete cascade,
  name text not null default 'Asistente',
  traits text[] not null default array['Amigable','Empático','Cortés']::text[],
  personality text not null default '',
  use_emojis boolean not null default true,
  response_length text not null default 'medio' check (response_length in ('corto','medio','largo')),
  image_reading boolean not null default true,
  order_status boolean not null default true,
  channels text[] not null default '{}'::text[],
  enabled boolean not null default false,
  onboarding_step smallint not null default 1,
  onboarded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2) Biblioteca: información extra que carga la tienda ----------------------------
create table if not exists public.inbox_agent_knowledge (
  id bigint generated always as identity primary key,
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('store_info','custom_order','wholesale','order_change','recommendations','returns','faq','other')),
  title text not null default '',
  content text not null default '' check (char_length(content) <= 8000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inbox_agent_knowledge_tenant_idx on public.inbox_agent_knowledge (tenant_id);

-- 3) Atención humana: escenarios de transferencia --------------------------------
-- builtin: 'payment_proof' | 'asks_human' | 'frustrated' (fijos) y
-- 'order_in_progress' | 'refund' (sugeridos). null = escenario propio.
create table if not exists public.inbox_agent_handoffs (
  id bigint generated always as identity primary key,
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  builtin text,
  name text not null,
  description text not null default '',
  ask_before boolean not null default false,
  question text not null default '',
  assign_to_user_id bigint references public.users(id) on delete set null,
  enabled boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, builtin)
);
create index if not exists inbox_agent_handoffs_tenant_idx on public.inbox_agent_handoffs (tenant_id);

-- 4) Registro de respuestas (prueba y reales) ------------------------------------
create table if not exists public.inbox_agent_log (
  id bigint generated always as identity primary key,
  tenant_id bigint not null references public.tenants(id) on delete cascade,
  chat_id bigint references public.chats(id) on delete set null,
  simulate boolean not null default false,
  wa_message_id text,
  reply text not null default '',
  tools jsonb not null default '[]'::jsonb,
  handoff text,
  credits integer not null default 0,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10,4) not null default 0,
  feedback smallint check (feedback in (-1, 1)),
  created_at timestamptz not null default now()
);
create index if not exists inbox_agent_log_tenant_idx on public.inbox_agent_log (tenant_id, created_at desc);
create index if not exists inbox_agent_log_wamid_idx on public.inbox_agent_log (wa_message_id) where wa_message_id is not null;

-- 5) Por conversación -------------------------------------------------------------
-- agent_enabled: interruptor "Agente" de la cabecera del chat.
-- agent_hold_until: alguien del equipo está escribiendo (el composer lo renueva
-- cada pocos segundos mientras haya texto); el agente espera y no responde.
alter table public.chats add column if not exists agent_enabled boolean not null default true;
alter table public.chats add column if not exists agent_hold_until timestamptz;
alter table public.chats add column if not exists agent_hold_user_id bigint;

-- 6) RLS ---------------------------------------------------------------------------
alter table public.inbox_agents enable row level security;
alter table public.inbox_agent_knowledge enable row level security;
alter table public.inbox_agent_handoffs enable row level security;
alter table public.inbox_agent_log enable row level security;

drop policy if exists inbox_agents_member on public.inbox_agents;
create policy inbox_agents_member on public.inbox_agents for all to authenticated
  using (public._is_service_or_member(tenant_id)) with check (public._is_service_or_member(tenant_id));

drop policy if exists inbox_agent_knowledge_member on public.inbox_agent_knowledge;
create policy inbox_agent_knowledge_member on public.inbox_agent_knowledge for all to authenticated
  using (public._is_service_or_member(tenant_id)) with check (public._is_service_or_member(tenant_id));

drop policy if exists inbox_agent_handoffs_member on public.inbox_agent_handoffs;
create policy inbox_agent_handoffs_member on public.inbox_agent_handoffs for all to authenticated
  using (public._is_service_or_member(tenant_id)) with check (public._is_service_or_member(tenant_id));

-- El log lo escribe la edge function (service role); la tienda lo lee y puede
-- marcar pulgar arriba/abajo.
drop policy if exists inbox_agent_log_select on public.inbox_agent_log;
create policy inbox_agent_log_select on public.inbox_agent_log for select to authenticated
  using (public._is_service_or_member(tenant_id));
drop policy if exists inbox_agent_log_feedback on public.inbox_agent_log;
create policy inbox_agent_log_feedback on public.inbox_agent_log for update to authenticated
  using (public._is_service_or_member(tenant_id)) with check (public._is_service_or_member(tenant_id));

-- 7) Composer: "estoy escribiendo" ------------------------------------------------
-- El front llama cada ~5 s mientras haya texto (p_seconds ≈ 15) y con 0 al
-- vaciar el campo o enviar. Solo miembros de la tienda del chat.
create or replace function public.inbox_agent_hold(p_chat_id bigint, p_seconds integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_tenant bigint; v_user bigint;
begin
  select tenant_id into v_tenant from chats where id = p_chat_id;
  if v_tenant is null or not _is_service_or_member(v_tenant) then raise exception 'forbidden'; end if;
  select id into v_user from users where auth_user_id = auth.uid() limit 1;
  update chats set
    agent_hold_until = case when p_seconds > 0 then now() + make_interval(secs => least(p_seconds, 60)) else null end,
    agent_hold_user_id = case when p_seconds > 0 then v_user else null end
  where id = p_chat_id;
end $$;
revoke all on function public.inbox_agent_hold(bigint, integer) from public, anon;
grant execute on function public.inbox_agent_hold(bigint, integer) to authenticated;
