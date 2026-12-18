-- Modal "¿Quieres que Otto retome la conversación?" (pedido de Nicolas,
-- 2026-12-18). Antes, prender el interruptor "Agente IA" en un chat de WhatsApp
-- del soporte hacía que el agente le respondiera al cliente que quedó esperando
-- (chats_agent_resume_reply, 20261211170000). Ahora la bandeja pregunta primero,
-- y la respuesta viaja en el header `x-agent-resume: yes|no` del update:
--   · no  → el agente solo queda encendido; responde desde el próximo mensaje.
--   · yes o sin header → retoma como antes (otras pantallas, la API, etc.).
create or replace function public.chats_agent_resume_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_headers text := current_setting('request.headers', true);
begin
  if v_headers is not null and v_headers <> ''
     and lower(coalesce(v_headers::json ->> 'x-agent-resume', '')) = 'no' then
    return new;
  end if;
  perform net.http_post(
    url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/inbox-agent',
    headers := jsonb_build_object('Content-Type','application/json','x-webhook-secret', public.internal_get_secret('customer_success_webhook_secret')),
    body := jsonb_build_object('action','resume','chatId', new.id),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  return new; -- nunca romper el cambio del interruptor
end;
$$;
revoke all on function public.chats_agent_resume_reply() from public, anon, authenticated;
