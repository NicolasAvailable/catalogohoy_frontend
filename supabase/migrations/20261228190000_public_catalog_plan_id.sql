-- get_public_catalog: el bloque `plan` ahora trae también `id`, para que la
-- vitrina apague el registro de clientes fuera de Pro/Avanzado/Enterprise.
-- Parcha la definición VIVA (puede diferir del repo) y falla si no encuentra el
-- fragmento, en vez de pisar la función con una copia vieja.
do $m$
declare
  v_def text;
  v_old constant text := 'SELECT t.plan_expired, COALESCE(pl.is_free, true) AS is_free';
  v_new constant text := 'SELECT t.plan_id AS id, t.plan_expired, COALESCE(pl.is_free, true) AS is_free';
begin
  select pg_get_functiondef(oid) into strict v_def
    from pg_proc where pronamespace = 'public'::regnamespace and proname = 'get_public_catalog';
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'get_public_catalog: no se encontró el bloque plan esperado';
  end if;
  execute replace(v_def, v_old, v_new);
end $m$;

notify pgrst, 'reload schema';
