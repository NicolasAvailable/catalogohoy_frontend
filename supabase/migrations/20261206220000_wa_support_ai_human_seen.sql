-- CAT-221 · Otto: último mensaje de una persona del equipo ya visto. Cuando
-- alguien del equipo responde en el chat, Otto apaga el interruptor del chat;
-- con esta marca no lo vuelve a apagar por el mismo mensaje si lo prenden.
alter table public.wa_support_ai_chats add column if not exists human_seen_at timestamptz;
