-- API pública: nuevo permiso chats:write (2026-12-11).
-- Permite que un token responda chats de WhatsApp con send_chat_message (edge
-- public-api), igual que el botón Enviar de la bandeja. Es un permiso aparte de
-- chats:read: los tokens existentes no lo tienen.
-- Solo cambia la lista de scopes permitidos de api_token_create.

create or replace function public.api_token_create(
  p_tenant_id bigint, p_name text, p_scopes text[], p_expires_days int
)
returns table (id uuid, token text)
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_user bigint := public.api_tenant_admin_user(p_tenant_id);
  v_allowed text[] := array[
    'products:read', 'products:write', 'orders:read', 'orders:write', 'customers:read',
    'chats:read', 'chats:write', 'settings:read', 'settings:write', 'expenses:read', 'expenses:write'
  ];
  v_scopes text[];
  v_token text;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'forbidden';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'name_required';
  end if;
  select coalesce(array_agg(distinct s order by s), '{}') into v_scopes
    from unnest(p_scopes) s where s = any (v_allowed);
  if cardinality(v_scopes) = 0 then
    raise exception 'scopes_required';
  end if;
  if (select count(*) from public.api_tokens t
      where t.tenant_id = p_tenant_id and t.revoked_at is null
        and (t.expires_at is null or t.expires_at > now())) >= 10 then
    raise exception 'too_many_tokens';
  end if;

  v_token := 'cht_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.api_tokens (tenant_id, created_by, name, prefix, token_hash, scopes, expires_at)
  values (
    p_tenant_id, v_user, left(trim(p_name), 60), left(v_token, 12),
    encode(extensions.digest(v_token, 'sha256'), 'hex'), v_scopes,
    case when coalesce(p_expires_days, 0) > 0 then now() + make_interval(days => p_expires_days) end
  )
  returning api_tokens.id into v_id;

  return query select v_id, v_token;
end;
$$;
