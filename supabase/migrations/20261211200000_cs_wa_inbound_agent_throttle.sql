-- El freno anti-bucle (4 respuestas en 15 min) cortaba conversaciones reales:
-- tras la tanda de bienvenidas, clientes que preguntaban seguido quedaban sin
-- respuesta a partir del 5.º mensaje. Las auto-respuestas ya se filtran con
-- cs_wa_looks_auto_reply, así que el freno ahora solo corta ráfagas de bot:
-- 6+ respuestas en 3 min, o 20+ en 15 min.
create or replace function public.cs_wa_inbound_agent()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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
      and l.created_at > now() - interval '3 minutes') >= 6
     or (select count(*) from inbox_agent_log l where l.chat_id = v_chat.id and not l.simulate
      and l.created_at > now() - interval '15 minutes') >= 20 then
    return new; -- freno anti-bucle (ráfaga de bot)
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
$function$;
