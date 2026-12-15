-- After whatsapp_sync and whatsapp_blacklist_guard. Transcripts die with the message.
BEGIN;
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS voice_text text,
  ADD COLUMN IF NOT EXISTS voice_requested_language text,
  ADD COLUMN IF NOT EXISTS voice_claim uuid,
  ADD COLUMN IF NOT EXISTS voice_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS voice_attempts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS whatsapp_voice_pending ON public.whatsapp_messages(sent_at DESC, id)
  WHERE kind = 'voice' AND media_path IS NOT NULL AND (voice_text IS NULL OR voice_requested_language IS NOT NULL) AND voice_attempts < 3;

-- A worker that crashes releases the job after 15 minutes. A late result cannot
-- overwrite a later attempt since every claim gets a different UUID.
CREATE OR REPLACE FUNCTION public.claim_whatsapp_voice(since_at timestamptz)
RETURNS TABLE (claim_id uuid, object_path text, requested_language text)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = public AS $$
  WITH candidate AS (
    SELECT m.id FROM public.whatsapp_messages m
    WHERE m.kind = 'voice' AND m.media_path IS NOT NULL AND (m.voice_text IS NULL OR m.voice_requested_language IS NOT NULL)
      AND m.sent_at >= since_at AND m.voice_attempts < 3
      AND (m.voice_retry_at IS NULL OR m.voice_retry_at <= now())
      AND NOT EXISTS (SELECT 1 FROM public.phone_blacklist b WHERE b.phone_key = m.chat_key)
    ORDER BY m.sent_at DESC, m.id
    LIMIT 1 FOR UPDATE OF m SKIP LOCKED
  )
  UPDATE public.whatsapp_messages m
  SET voice_claim = gen_random_uuid(), voice_attempts = voice_attempts + 1,
      voice_retry_at = now() + interval '15 minutes'
  FROM candidate WHERE m.id = candidate.id
  RETURNING m.voice_claim, m.media_path, m.voice_requested_language;
$$;

REVOKE ALL ON FUNCTION public.claim_whatsapp_voice(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_voice(timestamptz) TO service_role;
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_voice_claim ON public.whatsapp_messages(voice_claim)
  WHERE voice_claim IS NOT NULL;
COMMIT;
