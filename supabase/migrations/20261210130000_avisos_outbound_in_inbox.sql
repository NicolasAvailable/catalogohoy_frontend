-- =============================================================================
-- Bandeja de soporte: mostrar lo que el número de AVISOS le envió al cliente.
--
-- Antes, un chat de Avisos (tenant 6, cuenta receive_only) solo mostraba la
-- respuesta del cliente ("??", "¿Y de qué es esto?") y la nota interna: el
-- equipo no veía QUÉ le habíamos mandado. Los envíos de plantillas quedan en
-- whatsapp_notification_logs (template_type + variables), así que:
--
--   1) wa_template_bodies: el texto de cada plantilla de la WABA de la
--      plataforma (lo sincroniza la edge function avisos-outbound-sync desde
--      Meta, cron diario).
--   2) avisos_render_log(log): arma el texto que vio el cliente.
--   3) avisos_sync_chat(chat): copia al chat los envíos de los últimos 30 días
--      a ese teléfono (dedupe por wamid). La llama el trigger
--      chat_messages_avisos_sync cuando el cliente escribe al número de Avisos.
--   4) Trigger en whatsapp_notification_logs: si el teléfono YA tiene chat de
--      Avisos, el envío nuevo aparece en vivo. No crea chats (no se llena la
--      bandeja con cada aviso de pedido); el chat nace cuando el cliente
--      responde y en ese momento se trae el historial.
-- =============================================================================

create table if not exists public.wa_template_bodies (
  name       text not null,
  language   text not null default 'es',
  category   text,
  status     text,
  header     text,
  header_format text,
  body       text,
  footer     text,
  buttons    jsonb,
  synced_at  timestamptz not null default now(),
  primary key (name, language)
);
alter table public.wa_template_bodies enable row level security;
-- Sin policies: solo service role / funciones security definer.

create index if not exists whatsapp_logs_recipient_idx
  on public.whatsapp_notification_logs (recipient, created_at desc);
create index if not exists chats_tenant_phone_idx
  on public.chats (tenant_id, customer_phone);

-- Cuenta de Avisos del tenant de soporte (receive_only en inbox_account_settings).
create or replace function public.avisos_account_key()
returns text
language sql stable security definer set search_path = public
as $$
  select account_key from inbox_account_settings
  where tenant_id = 6 and channel = 'whatsapp' and receive_only
  order by id limit 1
$$;

-- Texto del envío tal como lo vio el cliente.
create or replace function public.avisos_render_log(p_log public.whatsapp_notification_logs)
returns text
language plpgsql stable security definer set search_path = public
as $$
declare
  v_name text;
  v_tpl  wa_template_bodies%rowtype;
  v_vars text[];
  v_body text;
  v_out  text := '';
  v_btn  jsonb;
  v_i    int;
begin
  -- Nombre real en Meta: los avisos al comerciante se configuran por tienda
  -- (whatsapp_notification_settings); el resto usa template_type = nombre.
  select s.meta_template_name into v_name
  from whatsapp_notification_settings s
  where s.tenant_id = p_log.tenant_id and s.type = p_log.template_type
  limit 1;
  v_name := coalesce(nullif(v_name, ''), p_log.template_type);

  select * into v_tpl from wa_template_bodies t
  where t.name = v_name
  order by (t.language = 'es') desc, (t.language like 'es%') desc, t.synced_at desc
  limit 1;

  select coalesce(array_agg(x order by o), '{}') into v_vars
  from jsonb_array_elements_text(
    case when jsonb_typeof(p_log.variables) = 'array' then p_log.variables else '[]'::jsonb end
  ) with ordinality as e(x, o);

  -- Cobranza automática: la 5.ª variable logueada es la plantilla usada
  -- (credit_reminder_auto o el fallback credit_payment_reminder), no el contacto.
  if p_log.template_type = 'credit_reminder_auto'
     and v_vars[5] in ('credit_reminder_auto', 'credit_payment_reminder') then
    v_name := v_vars[5];
    v_vars := v_vars[1:4];
    select * into v_tpl from wa_template_bodies t
    where t.name = v_name
    order by (t.language = 'es') desc, t.synced_at desc
    limit 1;
  end if;

  if v_tpl.body is null then
    -- Plantilla aún no sincronizada: al menos el nombre y los datos.
    return '📨 Plantilla «' || v_name || '»'
      || case when array_length(v_vars, 1) > 0
              then E'\n' || array_to_string(v_vars, ' · ') else '' end;
  end if;

  v_body := v_tpl.body;
  if array_length(v_vars, 1) > 0 then
    -- De mayor a menor para que {{1}} no pise {{10}}.
    for v_i in reverse array_length(v_vars, 1)..1 loop
      v_body := replace(v_body, '{{' || v_i || '}}', coalesce(v_vars[v_i], ''));
    end loop;
  end if;
  -- Variables que el envío no logueó (p. ej. el monto en send-order-action).
  v_body := regexp_replace(v_body, '\{\{\d+\}\}', '…', 'g');

  if v_tpl.header_format = 'DOCUMENT' then
    v_out := '📄 Documento adjunto' || E'\n\n';
  elsif v_tpl.header_format = 'IMAGE' then
    v_out := '🖼️ Imagen' || E'\n\n';
  elsif v_tpl.header_format = 'VIDEO' then
    v_out := '🎬 Video' || E'\n\n';
  elsif coalesce(v_tpl.header, '') <> '' then
    v_out := '*' || v_tpl.header || '*' || E'\n\n';
  end if;
  v_out := v_out || v_body;
  if coalesce(v_tpl.footer, '') <> '' then
    v_out := v_out || E'\n\n_' || v_tpl.footer || '_';
  end if;
  if jsonb_typeof(v_tpl.buttons) = 'array' and jsonb_array_length(v_tpl.buttons) > 0 then
    v_out := v_out || E'\n';
    for v_btn in select * from jsonb_array_elements(v_tpl.buttons) loop
      if coalesce(v_btn->>'text', '') <> '' then
        v_out := v_out || E'\n🔘 ' || (v_btn->>'text');
      end if;
    end loop;
  end if;
  return v_out;
end $$;

-- Copia un envío al chat (idempotente por wamid). Devuelve true si insertó.
create or replace function public.avisos_insert_log_message(p_chat_id bigint, p_log public.whatsapp_notification_logs)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  v_text text;
begin
  if p_log.message_id is null or p_log.status <> 'sent' then return false; end if;
  if exists (select 1 from chat_messages where wa_message_id = p_log.message_id) then
    return false;
  end if;
  v_text := avisos_render_log(p_log);
  insert into chat_messages (chat_id, content, is_mine, message_type, wa_message_id, delivery_status, delivery_error, created_at)
  values (p_chat_id, v_text, true, 'text', p_log.message_id,
          coalesce(p_log.delivery_status, 'sent'), p_log.delivery_error, p_log.created_at);
  update chats set
    last_message = v_text,
    last_message_at = p_log.created_at,
    last_message_is_mine = true
  where id = p_chat_id
    and (last_message_at is null or last_message_at <= p_log.created_at);
  return true;
end $$;

-- Trae al chat de Avisos los envíos recientes a ese teléfono.
create or replace function public.avisos_sync_chat(p_chat_id bigint, p_days int default 30)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_chat chats%rowtype;
  v_log  whatsapp_notification_logs%rowtype;
  v_n    int := 0;
begin
  select * into v_chat from chats where id = p_chat_id;
  if v_chat.id is null or v_chat.tenant_id <> 6 or v_chat.channel <> 'whatsapp'
     or v_chat.channel_account_id is distinct from avisos_account_key()
     or coalesce(v_chat.customer_phone, '') = '' then
    return 0;
  end if;
  for v_log in
    select * from whatsapp_notification_logs
    where recipient = regexp_replace(v_chat.customer_phone, '\D', '', 'g')
      and status = 'sent' and message_id is not null
      and created_at > now() - make_interval(days => greatest(p_days, 1))
    order by created_at
  loop
    if avisos_insert_log_message(p_chat_id, v_log) then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- En vivo: envío nuevo a alguien que ya tiene chat de Avisos.
create or replace function public.avisos_log_to_inbox()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_key text;
  v_chat_id bigint;
begin
  if new.status <> 'sent' or new.message_id is null then return new; end if;
  begin
    v_key := avisos_account_key();
    if v_key is null then return new; end if;
    for v_chat_id in
      select id from chats
      where tenant_id = 6 and channel = 'whatsapp' and channel_account_id = v_key
        and customer_phone = new.recipient
    loop
      perform avisos_insert_log_message(v_chat_id, new);
    end loop;
  exception when others then
    -- Nunca romper el log del envío por esto.
    raise warning 'avisos_log_to_inbox: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists whatsapp_logs_to_avisos_inbox on public.whatsapp_notification_logs;
create trigger whatsapp_logs_to_avisos_inbox
  after insert or update of status, message_id on public.whatsapp_notification_logs
  for each row execute function public.avisos_log_to_inbox();

revoke all on function public.avisos_sync_chat(bigint, int) from public, anon, authenticated;
revoke all on function public.avisos_insert_log_message(bigint, public.whatsapp_notification_logs) from public, anon, authenticated;
revoke all on function public.avisos_render_log(public.whatsapp_notification_logs) from public, anon, authenticated;
revoke all on function public.avisos_account_key() from public, anon, authenticated;
grant execute on function public.avisos_sync_chat(bigint, int) to service_role;
grant execute on function public.avisos_account_key() to service_role;

-- Texto de las plantillas al día (Meta → wa_template_bodies), una vez al día.
select cron.schedule(
  'avisos-outbound-sync-daily',
  '20 6 * * *',
  $cron$
  select net.http_post(
    url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/avisos-outbound-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', public.internal_get_secret('whatsapp_webhook_secret')
    ),
    body := '{}'::jsonb
  );
  $cron$
);

-- Cuando el cliente escribe en un chat de Avisos, se trae el historial de
-- envíos a ese chat (idempotente: dedupe por wamid). Va en la base y no en
-- wa-webhook para no depender de un redeploy del webhook.
create or replace function public.avisos_sync_on_inbound()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.is_mine or coalesce(new.is_internal, false) then return new; end if;
  begin
    if exists (
      select 1 from chats c
      where c.id = new.chat_id and c.tenant_id = 6 and c.channel = 'whatsapp'
        and c.channel_account_id = avisos_account_key()
    ) then
      perform avisos_sync_chat(new.chat_id);
    end if;
  exception when others then
    raise warning 'avisos_sync_on_inbound: %', sqlerrm;
  end;
  return new;
end $$;

drop trigger if exists chat_messages_avisos_sync on public.chat_messages;
create trigger chat_messages_avisos_sync
  after insert on public.chat_messages
  for each row execute function public.avisos_sync_on_inbound();
