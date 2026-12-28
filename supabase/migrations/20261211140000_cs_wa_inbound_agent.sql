-- Otto responde en el WhatsApp de Customer Success (Nicolás Soto, pnid 1543800455484147, tenant 6).
-- Cada mensaje nuevo de un cliente en ese número llama a inbox-agent {action:"inbound"}
-- (pedido de Nicolas 2026-12-11). Guardas: no contesta auto-respuestas de WhatsApp
-- Business del otro lado (bot vs bot) y frena si Otto ya mandó 4+ mensajes en 15 min.
create or replace function public.cs_wa_looks_auto_reply(p text)
returns boolean language sql immutable as $$
  select coalesce(lower(p), '') ~ any (array[
    'gracias por (tu|su) mensaje',
    'gracias por (comunicarte|contactarnos|escribirnos|contactarte|contestarte)',
    'bienvenid[oa@]',
    'estar(e|é|emos|á)\w* respondiendo',
    '(responderemos|te respondemos|le respondemos|te responderemos) (pronto|en breve|a la brevedad|lo antes)',
    'horario de atenci(o|ó)n',
    'fuera de (horario|oficina|servicio)',
    'no estamos (en horario|disponibles)',
    '(mensaje|respuesta) autom(a|á)tic[oa]',
    'en (un momento|breve) (te|le|los) atendemos',
    'no (podemos|puedo) atender',
    'haznos saber c(o|ó)mo podemos ayudar',
    '(c(o|ó)mo|en qu(e|é)) (te |le )?podemos ayudar',
    'thanks? for your message',
    'we.ll get back to you'
  ]) or coalesce(p, '') like 'wamid.%';
$$;

create or replace function public.cs_wa_inbound_agent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_chat record;
  -- Lista de chats habilitados (null = todos).
  v_allow bigint[] := null;
begin
  if new.is_mine is distinct from false or coalesce(new.is_internal, false) or new.wa_message_id is null then
    return new;
  end if;
  if new.created_at < now() - interval '10 minutes' then
    return new; -- historial importado
  end if;
  if public.cs_wa_looks_auto_reply(new.content) then
    return new; -- auto-respuesta del WhatsApp Business del cliente
  end if;
  select id, tenant_id, channel, channel_account_id, agent_enabled into v_chat from chats where id = new.chat_id;
  if v_chat.id is null or v_chat.tenant_id <> 6 or v_chat.channel <> 'whatsapp'
     or v_chat.channel_account_id <> '1543800455484147' or v_chat.agent_enabled is false then
    return new;
  end if;
  if v_allow is not null and not (v_chat.id = any(v_allow)) then
    return new;
  end if;
  if (select count(*) from inbox_agent_log l where l.chat_id = v_chat.id and not l.simulate
      and l.created_at > now() - interval '15 minutes') >= 4 then
    return new; -- freno anti-bucle
  end if;
  perform net.http_post(
    url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/inbox-agent',
    headers := jsonb_build_object('Content-Type','application/json','x-webhook-secret', public.internal_get_secret('customer_success_webhook_secret')),
    body := jsonb_build_object('action','inbound','chatId', v_chat.id),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  return new; -- nunca romper la ingesta del webhook
end;
$$;
revoke all on function public.cs_wa_inbound_agent() from public, anon, authenticated;

drop trigger if exists cs_wa_inbound_agent on public.chat_messages;
create trigger cs_wa_inbound_agent
after insert on public.chat_messages
for each row execute function public.cs_wa_inbound_agent();
