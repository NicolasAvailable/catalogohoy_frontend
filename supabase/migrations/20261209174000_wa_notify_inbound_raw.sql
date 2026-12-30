-- Número de AVISOS: copia cruda de todo mensaje entrante (códigos de
-- verificación, plantillas, botones, interactivos…) para no perder nunca el
-- contenido aunque la bandeja no sepa mostrar el tipo. Solo service_role.
create table if not exists public.wa_notify_inbound_raw (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  phone_number_id text not null,
  wamid text unique,
  sender text,
  message_type text,
  payload jsonb not null
);
create index if not exists wa_notify_inbound_raw_sender_idx on public.wa_notify_inbound_raw (sender, created_at desc);
alter table public.wa_notify_inbound_raw enable row level security;
revoke all on public.wa_notify_inbound_raw from anon, authenticated;

-- Reclamo ATÓMICO de la auto-respuesta (1 cada 24 h por teléfono). Dos
-- webhooks simultáneos ya no mandan dos auto-respuestas ni dos notas.
create or replace function public.wa_notify_claim_autoreply(p_phone text)
returns table (claimed boolean, prev_replied_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_prev timestamptz;
begin
  select last_replied_at into v_prev from wa_notify_autoreplies where customer_phone = p_phone for update;
  if not found then
    insert into wa_notify_autoreplies (customer_phone, last_replied_at) values (p_phone, now())
      on conflict (customer_phone) do nothing;
    if found then return query select true, null::timestamptz; else return query select false, null::timestamptz; end if;
    return;
  end if;
  if v_prev > now() - interval '24 hours' then
    return query select false, v_prev; return;
  end if;
  update wa_notify_autoreplies set last_replied_at = now() where customer_phone = p_phone;
  return query select true, v_prev;
end $$;

-- Si el envío a Meta falla, se devuelve el dedupe a como estaba.
create or replace function public.wa_notify_release_autoreply(p_phone text, p_prev timestamptz)
returns void language sql security definer set search_path = public as $$
  update wa_notify_autoreplies set last_replied_at = coalesce(p_prev, 'epoch'::timestamptz) where customer_phone = p_phone;
$$;

revoke all on function public.wa_notify_claim_autoreply(text) from public, anon, authenticated;
revoke all on function public.wa_notify_release_autoreply(text, timestamptz) from public, anon, authenticated;
grant execute on function public.wa_notify_claim_autoreply(text) to service_role;
grant execute on function public.wa_notify_release_autoreply(text, timestamptz) to service_role;
