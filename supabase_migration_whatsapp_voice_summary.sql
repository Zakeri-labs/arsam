BEGIN;
SET LOCAL lock_timeout='4s';
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS voice_summary text,
  ADD COLUMN IF NOT EXISTS voice_summary_started timestamptz;

CREATE OR REPLACE FUNCTION public.clear_stale_voice_summary()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
  NEW.voice_summary := NULL;
  NEW.voice_summary_started := NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.clear_stale_voice_summary() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS clear_stale_voice_summary ON public.whatsapp_messages;
CREATE TRIGGER clear_stale_voice_summary BEFORE UPDATE OF voice_text ON public.whatsapp_messages
  FOR EACH ROW WHEN (NEW.voice_text IS DISTINCT FROM OLD.voice_text)
  EXECUTE FUNCTION public.clear_stale_voice_summary();
NOTIFY pgrst,'reload schema';
COMMIT;
