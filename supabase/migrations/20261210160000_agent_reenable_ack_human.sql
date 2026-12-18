-- Agente IA del soporte (Otto, wa-support-agent): no apagarse solo después de
-- que el equipo lo vuelve a prender.
--
-- Bug (2026-12-10, chat Stendencia): Nicolas apaga el interruptor "Agente IA",
-- responde él, lo vuelve a prender; cuando el cliente escribe de nuevo, Otto
-- ve la respuesta de Nicolas como "una persona tomó el chat" y apaga el
-- interruptor otra vez. Pasa porque `humanTookOver` solo marca como vistos
-- (`wa_support_ai_chats.human_seen_at`) los mensajes humanos que revisa
-- mientras el agente está prendido; los que se escribieron con el agente
-- apagado quedaban "sin ver" y disparaban el apagado al primer mensaje del
-- cliente tras prenderlo.
--
-- Arreglo: prender el interruptor es la decisión explícita de devolverle el
-- chat al agente, así que todo lo que el equipo escribió hasta ese momento
-- queda visto. Si después alguien del equipo vuelve a escribir, Otto se
-- aparta igual que siempre.

create or replace function public.chats_agent_reenabled_ack_human()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.wa_support_ai_chats (chat_id, human_seen_at, updated_at)
  values (new.id, now(), now())
  on conflict (chat_id) do update
    set human_seen_at = greatest(public.wa_support_ai_chats.human_seen_at, excluded.human_seen_at),
        updated_at = excluded.updated_at;
  return new;
end;
$$;

revoke all on function public.chats_agent_reenabled_ack_human() from public, anon, authenticated;

drop trigger if exists chats_agent_reenabled_ack_human on public.chats;
create trigger chats_agent_reenabled_ack_human
  after update of agent_enabled on public.chats
  for each row
  when (new.agent_enabled is true and old.agent_enabled is distinct from true
        and new.channel = 'whatsapp' and new.tenant_id = 6)
  execute function public.chats_agent_reenabled_ack_human();
