-- "Gracias por tu mensaje" solo NO es una auto-respuesta: una clienta real (Naho,
-- 2026-12-11) contestó "Hola Nicolás, muchas gracias por tu mensaje" a la
-- bienvenida y Otto la ignoró. Se quita ese patrón suelto; las auto-respuestas
-- reales igual caen por los otros (responderemos pronto, horario de atención…).
create or replace function public.cs_wa_looks_auto_reply(p text)
returns boolean language sql immutable as $$
  select coalesce(lower(p), '') ~ any (array[
    'gracias por (comunicarte|contactarnos|escribirnos|contactarte|contestarte)',
    'bienvenid[oa@]',
    'estar(e|é|emos|á)\w* respondiendo',
    '(responderemos|te respondemos|le respondemos|te responderemos) (pronto|en breve|a la brevedad|lo antes)',
    'horario de atenci(o|ó)n',
    'fuera de (horario|oficina|servicio)',
    'no estamos (en horario|disponibles)',
    '(mensaje|respuesta) autom(a|á)tic[oa]',
    'en (un momento|breve) (te|le|los) atendemos',
    'no (podemos|puedo) atender',
    'haznos saber c(o|ó)mo podemos ayudar',
    '(c(o|ó)mo|en qu(e|é)) (te |le )?podemos ayudar',
    'thanks? for your message',
    'we.ll get back to you'
  ]) or coalesce(p, '') like 'wamid.%';
$$;
