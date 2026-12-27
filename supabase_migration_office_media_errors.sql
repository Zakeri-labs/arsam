BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS voice_error text,
  ADD COLUMN IF NOT EXISTS document_error text;
NOTIFY pgrst,'reload schema';
COMMIT;
