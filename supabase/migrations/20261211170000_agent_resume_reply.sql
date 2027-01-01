-- "Reanudar" el agente IA en un chat de WhatsApp del soporte (tenant 6).
-- Pedido de Nicolas 2026-12-11: cuando el equipo le devuelve el chat al agente
-- (botón "Reanudar" o el interruptor "Agente IA"), si el cliente quedó esperando
-- respuesta, el agente lee la conversación y contesta solo.
--
-- Este trigger corre después de chats_agent_reenabled_ack_human (orden
-- alfabético), que marca como vistos los mensajes del equipo. inbox-agent
-- {action:"resume"} decide si hay que responder (último mensaje del cliente,
-- dentro de las 24 h de WhatsApp, que no sea una respuesta automática) y a qué
-- agente va: Customer Success (inbox-agent) o soporte (wa-support-agent).
create or replace function public.chats_agent_resume_reply()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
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

drop trigger if exists chats_agent_resume_reply on public.chats;
create trigger chats_agent_resume_reply
  after update of agent_enabled on public.chats
  for each row
  when (new.agent_enabled is true and old.agent_enabled is distinct from true
        and new.channel = 'whatsapp' and new.tenant_id = 6)
  execute function public.chats_agent_resume_reply();
