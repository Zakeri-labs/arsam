BEGIN;
SET LOCAL lock_timeout='4s';

-- Flag history for verification without changing ownership or reconstructing AI decisions.
UPDATE public.office_links l
SET insight=coalesce(l.insight,'{}'::jsonb)||jsonb_build_object('review','chronology')
FROM public.whatsapp_messages m, public.requests r, public.whatsapp_sync s
WHERE s.id=1 AND m.id=l.message_id AND l.request_id=r.id AND m.sent_at>=s.analysis_since
 AND r.created_at>m.sent_at AND l.assigned_at IS NULL AND l.insight->>'review' IS NULL
 AND l.insight->>'reviewedAt' IS NULL AND public.office_phone(r.phone)=m.chat_key
 AND NOT EXISTS(SELECT FROM public.phone_blacklist WHERE phone_key=m.chat_key);

ALTER TABLE public.office_links ADD COLUMN IF NOT EXISTS reviewed_by text;
CREATE OR REPLACE FUNCTION public.office_resolve_review(mid text, expected text, staff text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF nullif(trim(staff),'') IS NULL THEN RETURN false; END IF;
 UPDATE office_links l SET reviewed_by=staff, insight=(l.insight-'review')||jsonb_build_object(
   'reviewedAt',now(),'reviewReason',l.insight->>'review',
   'resolution',CASE WHEN expected IS NULL THEN 'unrelated' ELSE 'confirmed' END)
 FROM whatsapp_messages m
 WHERE m.id=mid AND l.message_id=m.id AND l.assigned_at IS NULL
   AND l.request_id IS NOT DISTINCT FROM expected AND l.insight->>'review' IS NOT NULL
   AND NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=m.chat_key)
   AND ((expected IS NOT NULL AND EXISTS(SELECT FROM requests r WHERE r.id=expected AND office_phone(r.phone)=m.chat_key))
    OR (expected IS NULL AND nullif(l.proposal,'null'::jsonb) IS NULL
        AND m.document_result->>'kind' IS DISTINCT FROM 'receipt'));
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.office_resolve_review(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_resolve_review(text,text,text) TO service_role;
-- Queue future long transcripts only. Existing recordings are never backfilled here.
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS summary_queued boolean DEFAULT false NOT NULL;
CREATE OR REPLACE FUNCTION public.office_queue_summary() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW.kind='voice' AND NEW.voice_text IS DISTINCT FROM OLD.voice_text THEN
  NEW.summary_queued:=coalesce(length(NEW.voice_text)>=200,false) AND EXISTS(
    SELECT FROM whatsapp_sync WHERE id=1 AND NEW.sent_at>=voice_since AND NEW.sent_at>=analysis_since);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.office_queue_summary() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS office_queue_summary ON public.whatsapp_messages;
CREATE TRIGGER office_queue_summary BEFORE UPDATE OF voice_text ON public.whatsapp_messages
 FOR EACH ROW EXECUTE FUNCTION public.office_queue_summary();
NOTIFY pgrst,'reload schema';
COMMIT;
