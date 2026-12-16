BEGIN;
ALTER TABLE public.office_notices
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'daily',
  ADD COLUMN IF NOT EXISTS error_code text,
  ADD COLUMN IF NOT EXISTS provider_id text;
CREATE INDEX IF NOT EXISTS office_notices_recent ON public.office_notices(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS office_notices_provider ON public.office_notices(provider_id) WHERE provider_id IS NOT NULL;

CREATE OR REPLACE VIEW public.office_failures WITH (security_invoker = true) AS
SELECT m.id, m.sent_at, right(m.chat_key,4) AS suffix, f.stage, f.expired
FROM public.whatsapp_messages m JOIN public.whatsapp_sync s ON s.id=1
CROSS JOIN LATERAL (VALUES
 ('voice',m.voice_retry_at,m.kind='voice' AND m.media_path IS NOT NULL AND m.voice_attempts>=3
   AND (m.voice_text IS NULL OR m.voice_requested_language IS NOT NULL) AND m.sent_at>=s.voice_since),
 ('document',m.document_retry_at,NOT m.from_me AND m.kind IN ('image','document')
   AND m.media_path ~* '[.](jpe?g|png|webp|pdf)$' AND m.document_attempts>=3
   AND m.document_result IS NULL AND m.sent_at>=s.document_since),
 ('analysis',m.office_retry_at,m.office_attempts>=3 AND m.sent_at>=s.analysis_since
   AND NOT EXISTS(SELECT 1 FROM public.office_links l WHERE l.message_id=m.id))
) AS f(stage,expired,eligible)
WHERE f.eligible AND f.expired<=now()
 AND NOT EXISTS (SELECT 1 FROM public.phone_blacklist b WHERE b.phone_key=m.chat_key);
REVOKE ALL ON public.office_failures FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.office_failures TO service_role;

CREATE OR REPLACE FUNCTION public.office_retry_failed(mid text, job text, expired_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 PERFORM 1 FROM whatsapp_sync WHERE id=1 FOR SHARE;
 PERFORM 1 FROM whatsapp_messages WHERE id=mid FOR UPDATE;
 IF NOT EXISTS (SELECT FROM office_failures WHERE id=mid AND stage=job AND expired=expired_at) THEN RETURN false; END IF;
 IF job='voice' THEN
   UPDATE whatsapp_messages SET voice_claim=null,voice_attempts=0,voice_retry_at=null WHERE id=mid;
 ELSIF job='document' THEN
   UPDATE whatsapp_messages SET document_claim=null,document_attempts=0,document_retry_at=null WHERE id=mid;
 ELSE
   UPDATE whatsapp_messages SET office_claim=null,office_attempts=0,office_retry_at=null WHERE id=mid;
 END IF;
 RETURN true;
END $$;

-- Reserve only newly overdue case/deadline pairs, even with concurrent cron runs.
CREATE TABLE IF NOT EXISTS public.office_alerted (
 request_id text REFERENCES public.requests(id) ON DELETE CASCADE, due date, PRIMARY KEY(request_id,due)
);
ALTER TABLE public.office_alerted ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_alerted FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.office_alerted TO service_role;
CREATE OR REPLACE FUNCTION public.office_reserve_alert(batch jsonb, notice_slot text)
RETURNS int LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE n int;
BEGIN
 WITH fresh AS (
 INSERT INTO office_alerted(request_id,due)
 SELECT DISTINCT r.id,t.due FROM jsonb_to_recordset(batch) AS t(id text,due date)
 JOIN requests r ON r.id=t.id JOIN office_work w ON w.request_id=r.id
 WHERE coalesce(r.queue_status,'waiting') NOT IN ('completed','absent')
 AND t.due < (now() AT TIME ZONE 'Asia/Muscat')::date
 AND EXISTS (SELECT FROM jsonb_array_elements(w.steps) step WHERE step->>'due'=t.due::text AND step->>'done'='false')
 ORDER BY r.id,t.due ON CONFLICT DO NOTHING RETURNING request_id
 ) SELECT count(distinct request_id) INTO n FROM fresh;
 IF n>0 THEN INSERT INTO office_notices(slot,kind) VALUES(notice_slot,'overdue'); END IF;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.office_retry_failed(text,text,timestamptz),public.office_reserve_alert(jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_retry_failed(text,text,timestamptz),public.office_reserve_alert(jsonb,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
