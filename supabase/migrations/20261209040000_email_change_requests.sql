-- Cambiar el correo de la cuenta (Perfil → General → "Cambiar correo").
-- Flujo en la edge function `change-email`:
--   1. Verificar al dueño de la cuenta con un código al correo actual, o por
--      WhatsApp / push si el correo actual no recibe correos (relay privado de
--      Apple, typos), o volviendo a entrar con Apple en la app de iOS.
--   2. Mandar un código al correo nuevo y, al confirmarlo, cambiar el correo en
--      auth.users + public.users (y opcionalmente crear una contraseña).
-- Los códigos se guardan hasheados; la tabla solo la usa la service role.

create table if not exists public.email_change_requests (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  -- Paso 1: cómo se verificó al dueño (email | whatsapp | push | apple).
  current_channel text not null check (current_channel in ('email', 'whatsapp', 'push', 'apple')),
  current_code_hash text,
  current_attempts int not null default 0,
  current_expires_at timestamptz,
  current_verified_at timestamptz,
  -- Paso 2: el correo nuevo y su código.
  new_email text,
  new_code_hash text,
  new_attempts int not null default 0,
  new_expires_at timestamptz,
  new_code_sent_at timestamptz,
  old_email text,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_email_change_requests_user
  on public.email_change_requests (auth_user_id, created_at desc);

alter table public.email_change_requests enable row level security;
-- Sin políticas: solo la service role (edge function) lee y escribe.
revoke all on public.email_change_requests from anon, authenticated;

-- ¿Ya existe una cuenta con ese correo? (auth.users no es accesible por REST.)
create or replace function public.email_change_email_taken(p_email text, p_except uuid)
returns boolean
language sql
security definer
set search_path to ''
as $$
  select exists (
    select 1 from auth.users
     where lower(email) = lower(trim(p_email))
       and id <> p_except
  );
$$;

revoke all on function public.email_change_email_taken(text, uuid) from public, anon, authenticated;
grant execute on function public.email_change_email_taken(text, uuid) to service_role;
