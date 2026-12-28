alter table public.chats add column if not exists agent_replied_to bigint;
comment on column public.chats.agent_replied_to is 'inbox-agent: id del último mensaje del cliente que el agente ya tomó (evita respuestas dobles si el webhook llega repetido).';
