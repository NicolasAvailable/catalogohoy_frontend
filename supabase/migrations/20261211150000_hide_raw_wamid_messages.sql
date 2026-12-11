-- Cuando alguien edita o elimina un mensaje en WhatsApp, Meta manda un evento cuyo único dato
-- es el id del mensaje original y wa-webhook lo guardaba como texto ("wamid.HBg…"), que se veía
-- en la bandeja (reportado por Nicolas 2026-12-11). Se reemplaza por un aviso interno legible.
create or replace function public.chat_messages_hide_raw_wamid()
returns trigger language plpgsql as $$
begin
  if new.content ~ '^wamid\.[A-Za-z0-9+/=_-]{20,}$' then
    new.content := case when new.is_mine then 'Se editó o eliminó un mensaje desde el teléfono' else 'El cliente editó o eliminó un mensaje' end;
    new.is_internal := true;
  end if;
  return new;
end;
$$;
drop trigger if exists chat_messages_hide_raw_wamid on public.chat_messages;
create trigger chat_messages_hide_raw_wamid
before insert on public.chat_messages
for each row execute function public.chat_messages_hide_raw_wamid();

create or replace function public.chats_hide_raw_wamid_preview()
returns trigger language plpgsql as $$
begin
  if new.last_message ~ '^wamid\.[A-Za-z0-9+/=_-]{20,}$' then
    new.last_message := 'Se editó o eliminó un mensaje';
  end if;
  return new;
end;
$$;
drop trigger if exists chats_hide_raw_wamid_preview on public.chats;
create trigger chats_hide_raw_wamid_preview
before insert or update of last_message on public.chats
for each row execute function public.chats_hide_raw_wamid_preview();

update public.chat_messages
set content = case when is_mine then 'Se editó o eliminó un mensaje desde el teléfono' else 'El cliente editó o eliminó un mensaje' end,
    is_internal = true
where content ~ '^wamid\.[A-Za-z0-9+/=_-]{20,}$';
update public.chats set last_message = 'Se editó o eliminó un mensaje'
where last_message ~ '^wamid\.[A-Za-z0-9+/=_-]{20,}$';
