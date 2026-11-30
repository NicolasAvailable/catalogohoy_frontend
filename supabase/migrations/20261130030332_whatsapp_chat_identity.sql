-- Called only by the WhatsApp webhook. An @handle is a mutable label and is
-- never used to associate a message with an existing conversation.
create or replace function public.wa_resolve_chat(
  p_tenant bigint, p_phone text, p_uid text, p_name text, p_username text
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  candidate public.chats%rowtype;
  display_name text := coalesce(nullif(p_name,''), '@' || nullif(p_username,''), p_phone, p_uid);
begin
  if p_phone is null and p_uid is null then raise exception 'Missing WhatsApp identity'; end if;
  if p_uid is not null then
    perform pg_advisory_xact_lock(hashtextextended('wa-id:' || p_tenant || ':' || p_uid,0));
  end if;
  if p_phone is not null then
    perform pg_advisory_xact_lock(hashtextextended('wa-phone:' || p_tenant || ':' || p_phone,0));
  end if;
  select * into candidate from public.chats
    where tenant_id=p_tenant and channel='whatsapp' and (
      (p_uid is not null and external_user_id=p_uid) or
      (p_phone is not null and (p_uid is null or external_user_id is null)
       and regexp_replace(customer_phone,'[^0-9]','','g')=p_phone))
    order by (external_user_id=p_uid) desc nulls last, id limit 1 for update;
  if not found then
    insert into public.chats(tenant_id,channel,customer_phone,external_user_id,customer_name,customer_username)
      values (p_tenant,'whatsapp',p_phone,p_uid,display_name,p_username) returning id into candidate.id;
  else
    update public.chats set
      external_user_id=coalesce(p_uid,external_user_id),
      customer_phone=coalesce(p_phone,customer_phone),
      customer_username=coalesce(p_username,customer_username),
      customer_name=case when nullif(customer_name,'') is null or customer_name=external_user_id
        or customer_name='@' || customer_username or customer_name=customer_phone
        then coalesce(nullif(p_name,''), '@' || nullif(p_username,''), nullif(customer_name,''), display_name) else customer_name end
      where id=candidate.id and (p_uid is distinct from external_user_id and p_uid is not null
        or p_phone is distinct from customer_phone and p_phone is not null
        or p_username is distinct from customer_username and p_username is not null
        or nullif(customer_name,'') is null
        or (customer_name=external_user_id or customer_name='@' || customer_username or customer_name=customer_phone) and p_name is not null);
  end if;
  return candidate.id;
end $$;

create or replace function public.wa_store_inbound(
  p_tenant bigint, p_phone text, p_uid text, p_name text, p_username text,
  p_wamid text, p_quote text, p_content text, p_type text, p_media text
) returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  chat bigint;
  quoted bigint;
begin
  chat := public.wa_resolve_chat(p_tenant,p_phone,p_uid,p_name,p_username);
  if p_wamid is not null and exists(select 1 from public.chat_messages where chat_id=chat and wa_message_id=p_wamid)
    then return chat; end if;
  select id into quoted from public.chat_messages where chat_id=chat and wa_message_id=p_quote limit 1;
  insert into public.chat_messages(chat_id,content,is_mine,message_type,media_url,wa_message_id,reply_to_message_id)
    values(chat,p_content,false,p_type,p_media,p_wamid,quoted);
  update public.chats set last_message=p_content,last_message_at=now(),last_message_is_mine=false where id=chat;
  return chat;
end $$;

revoke all on function public.wa_resolve_chat(bigint,text,text,text,text), public.wa_store_inbound(bigint,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.wa_resolve_chat(bigint,text,text,text,text), public.wa_store_inbound(bigint,text,text,text,text,text,text,text,text,text) to service_role;
