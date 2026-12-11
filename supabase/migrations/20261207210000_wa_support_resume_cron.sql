-- Otto retoma chats de WhatsApp del soporte que una persona tomó y dejó sin
-- responder 15 min (edge function wa-support-resume). Corre cada minuto.
-- El secreto vive en el Vault como `wa_support_resume_secret` (se crea aparte,
-- con vault.create_secret; no se guarda en el repo).
select cron.unschedule('wa-support-resume-1min')
where exists (select 1 from cron.job where jobname = 'wa-support-resume-1min');

select cron.schedule(
  'wa-support-resume-1min',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://yvkurjivijnhliofmfmj.supabase.co/functions/v1/wa-support-resume',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', public.internal_get_secret('wa_support_resume_secret')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $$
);
