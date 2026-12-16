-- Run after WhatsApp sync and blacklist guard. Deleting a message also removes its analysis.
BEGIN;
ALTER TABLE public.whatsapp_messages
  ADD COLUMN IF NOT EXISTS document_result jsonb,
  ADD COLUMN IF NOT EXISTS document_claim uuid,
  ADD COLUMN IF NOT EXISTS document_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS document_attempts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS whatsapp_document_pending ON public.whatsapp_messages(sent_at DESC, id)
  WHERE NOT from_me AND kind IN ('image','document') AND media_path IS NOT NULL
    AND document_result IS NULL AND document_attempts < 3;
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_document_claim ON public.whatsapp_messages(document_claim)
  WHERE document_claim IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_whatsapp_document(since_at timestamptz)
RETURNS TABLE (claim_id uuid, object_path text)
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = public AS $$
  WITH candidate AS (
    SELECT m.id FROM public.whatsapp_messages m
    WHERE NOT m.from_me AND m.kind IN ('image','document') AND m.media_path IS NOT NULL
      AND m.media_path ~* '[.](jpe?g|png|webp|pdf)$'
      AND m.document_result IS NULL AND m.document_attempts < 3 AND m.sent_at >= since_at
      AND (m.document_retry_at IS NULL OR m.document_retry_at <= now())
      AND NOT EXISTS (SELECT 1 FROM public.phone_blacklist b WHERE b.phone_key = m.chat_key)
    ORDER BY m.sent_at DESC, m.id
    LIMIT 1 FOR UPDATE OF m SKIP LOCKED
  )
  UPDATE public.whatsapp_messages m
  SET document_claim = gen_random_uuid(), document_attempts = document_attempts + 1,
      document_retry_at = now() + interval '15 minutes'
  FROM candidate WHERE m.id = candidate.id
  RETURNING m.document_claim, m.media_path;
$$;
REVOKE ALL ON FUNCTION public.claim_whatsapp_document(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_document(timestamptz) TO service_role;
COMMIT;
