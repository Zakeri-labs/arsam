BEGIN;
SET LOCAL lock_timeout='4s';
ALTER TABLE public.whatsapp_sync
  ADD COLUMN IF NOT EXISTS reply_mode text NOT NULL DEFAULT 'manual' CHECK(reply_mode IN ('manual','suggest','auto')),
  ADD COLUMN IF NOT EXISTS reply_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reply_since timestamptz;
ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS reply_stage text NOT NULL DEFAULT 'progress'
    CHECK(reply_stage IN ('progress','paused','checking','documents','submitted','collection')),
  ADD COLUMN IF NOT EXISTS reply_stage_at timestamptz;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS reply_live boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS office_reply_recent ON public.whatsapp_messages(sent_at DESC) WHERE reply_live;
CREATE TABLE IF NOT EXISTS public.office_replies (
 message_id text PRIMARY KEY REFERENCES public.whatsapp_messages(id) ON DELETE CASCADE,
 request_id text NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
 signature text NOT NULL, mode text NOT NULL CHECK(mode IN ('suggest','auto')),
 state text NOT NULL CHECK(state IN ('thinking','draft','operator','sending','accepted','sent','delivered','read','failed','unknown')),
 body text, actor text, provider_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.office_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_replies FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.office_replies TO service_role;

-- No documents, private notes, other messages or financial data in reply context.
CREATE OR REPLACE VIEW public.office_reply_candidates WITH (security_invoker=true) AS
 SELECT m.id AS message_id,r.id AS request_id,m.chat_phone,m.sent_at,s.reply_mode AS mode,
   CASE WHEN m.kind='voice' THEN m.voice_text ELSE m.body END AS question,
   r.reply_stage AS stage,jsonb_array_length(coalesce(w.steps,'[]')) AS total,
   (SELECT count(*) FROM jsonb_array_elements(w.steps) step WHERE step->>'done'='true') AS done,
   md5(jsonb_build_array(m.id,m.chat_phone,m.body,m.voice_text,r.id,r.queue_status,r.reply_stage,
      r.reply_stage_at,w.steps,l.assigned_at,s.reply_version,s.analysis_since)::text) AS signature
 FROM public.whatsapp_messages m JOIN public.office_links l ON l.message_id=m.id
 JOIN public.requests r ON r.id=l.request_id LEFT JOIN public.office_work w ON w.request_id=r.id
 JOIN public.whatsapp_sync s ON s.id=1
 WHERE s.reply_mode<>'manual' AND m.sent_at>=s.analysis_since AND m.sent_at<=now()
 AND NOT m.from_me AND m.kind IN ('text','voice') AND m.sent_at>now()-interval '23 hours 59 minutes'
 AND m.chat_phone ~ '^[+]?[1-9][0-9]{7,14}$' AND public.office_phone(m.chat_phone)=m.chat_key
 AND public.office_phone(r.phone)=m.chat_key AND m.chat_key<>coalesce(public.office_phone(s.office_options->>'manager'),'')
 AND coalesce(r.queue_status,'waiting') NOT IN ('completed','absent') AND r.reply_stage<>'paused'
 AND (l.insight->>'review' IS NULL OR l.assigned_at IS NOT NULL)
 AND NOT EXISTS(SELECT FROM public.phone_blacklist WHERE phone_key=m.chat_key)
 AND NOT EXISTS(SELECT FROM public.whatsapp_messages x WHERE x.chat_key=m.chat_key AND x.id<>m.id AND x.sent_at>=m.sent_at)
 AND (s.reply_mode='suggest' OR (
   m.reply_live AND m.sent_at>=s.reply_since AND m.sent_at>now()-interval '10 minutes'
   AND m.sent_at<now()-interval '20 seconds' AND m.sent_at>=coalesce(r.reply_stage_at,r.created_at)
   AND r.created_at<m.sent_at AND l.insight->>'action'='continue' AND l.assigned_at IS NULL
   AND NOT EXISTS(SELECT FROM public.requests other WHERE public.office_phone(other.phone)=m.chat_key
     AND other.id<>r.id AND coalesce(other.queue_status,'waiting') NOT IN ('completed','absent'))
   AND NOT EXISTS(SELECT FROM public.office_replies a WHERE a.request_id=r.id AND a.message_id<>m.id
     AND a.created_at>now()-interval '30 minutes' AND a.state NOT IN ('operator','draft','failed'))
 ));
REVOKE ALL ON public.office_reply_candidates FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.office_reply_candidates TO service_role;

CREATE OR REPLACE FUNCTION public.office_next_reply() RETURNS SETOF public.office_reply_candidates
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT c.* FROM office_reply_candidates c WHERE c.mode='auto' AND c.sent_at>now()-interval '10 minutes'
 AND NOT EXISTS(SELECT FROM office_replies a WHERE a.message_id=c.message_id)
 ORDER BY c.sent_at LIMIT 4
$$;

-- The server chooses both the destination and the current case. Never retry an uncertain send.
CREATE OR REPLACE FUNCTION public.office_claim_reply(mid text, expected text, staff text, content text)
 RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE dest text;
BEGIN
 IF nullif(trim(content),'') IS NULL OR length(content)>1500 THEN RETURN NULL; END IF;
 PERFORM 1 FROM whatsapp_sync WHERE id=1 FOR SHARE;
 UPDATE office_replies a SET state='sending',actor=staff,body=content
 FROM office_reply_candidates c WHERE a.message_id=mid AND c.message_id=mid
   AND a.request_id=c.request_id AND a.signature=expected AND c.signature=expected
   AND a.mode=c.mode AND ((staff IS NULL AND a.mode='auto' AND a.state='thinking')
     OR (staff IS NOT NULL AND a.mode='suggest' AND a.state='draft'))
 RETURNING c.chat_phone INTO dest;
 RETURN dest;
END $$;

CREATE OR REPLACE FUNCTION public.office_accept_reply(mid text, provider text)
 RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE a office_replies%ROWTYPE;
BEGIN
 UPDATE office_replies SET state='accepted',provider_id=provider
 WHERE message_id=mid AND state='sending' RETURNING * INTO a;
 IF NOT FOUND THEN RETURN; END IF;
 INSERT INTO whatsapp_messages(id,chat_key,chat_phone,contact_name,from_me,sent_at,kind,body)
 SELECT provider,chat_key,chat_phone,contact_name,true,now(),'text',a.body FROM whatsapp_messages WHERE id=mid
 ON CONFLICT DO NOTHING;
 INSERT INTO office_links(message_id,request_id,insight)
 SELECT provider,a.request_id,jsonb_build_object('action','reply','mode',a.mode,'at',now())
 FROM whatsapp_messages x JOIN whatsapp_messages m ON m.id=mid
 WHERE x.id=provider AND x.from_me AND x.chat_key=m.chat_key ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.office_next_reply(),public.office_claim_reply(text,text,text,text),public.office_accept_reply(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_next_reply(),public.office_claim_reply(text,text,text,text),public.office_accept_reply(text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
