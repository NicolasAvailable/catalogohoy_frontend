-- newsletter_audience() hacía 4 subconsultas por usuario sobre users_tenants sin índice
-- en user_id y tardaba ~16 s (timeout de 8 s del authenticator). Con el índice: ~0,5 s.
create index if not exists users_tenants_user_id_idx on public.users_tenants (user_id);
