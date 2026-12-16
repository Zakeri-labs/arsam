BEGIN;
ALTER TABLE public.whatsapp_sync ADD COLUMN IF NOT EXISTS analysis_since timestamptz,
  ADD COLUMN IF NOT EXISTS activate_on_release boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS office_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS office_options jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.office_work (
  request_id text PRIMARY KEY REFERENCES public.requests(id) ON DELETE CASCADE,
  steps jsonb NOT NULL DEFAULT '[]', worth text NOT NULL DEFAULT 'unknown',
  next_action text NOT NULL DEFAULT '', summary text NOT NULL DEFAULT '',
  edited boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(),
  editor text
);
CREATE TABLE IF NOT EXISTS public.office_links (
  message_id text PRIMARY KEY REFERENCES public.whatsapp_messages(id) ON DELETE CASCADE,
  request_id text REFERENCES public.requests(id) ON DELETE SET NULL,
  proposal jsonb, dismissed boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS office_links_case ON public.office_links(request_id);
CREATE TABLE IF NOT EXISTS public.office_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL REFERENCES public.requests(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK(kind IN ('charge','payment')),
  baisa bigint NOT NULL CHECK (baisa > 0 AND baisa <= 100000000000),
  reference text, source_id text UNIQUE, receipt_digest text UNIQUE, actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(kind, reference)
);
CREATE TABLE IF NOT EXISTS public.office_notices (
  slot text PRIMARY KEY, status text NOT NULL DEFAULT 'sending', created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.office_work ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_work,public.office_links,public.office_ledger,public.office_notices FROM anon,authenticated,PUBLIC;
GRANT ALL ON public.office_work,public.office_links,public.office_ledger,public.office_notices TO service_role;

ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS office_claim uuid,
  ADD COLUMN IF NOT EXISTS office_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS office_attempts int NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS office_chat_lock ON public.whatsapp_messages(chat_key) WHERE office_claim IS NOT NULL;
CREATE INDEX IF NOT EXISTS office_unprocessed ON public.whatsapp_messages(sent_at,id) WHERE office_attempts<3;

CREATE OR REPLACE FUNCTION public.office_phone(p text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE d text:=regexp_replace(translate(p,'۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩','01234567890123456789'),'[^0-9]','','g');
BEGIN
 d:=regexp_replace(d,'^00','');
 IF d ~ '^968[0-9]{8}$' THEN d:=substr(d,4); END IF;
 IF d ~ '^980[0-9]{10}$' THEN d:=substr(d,4); END IF;
 IF d ~ '^98[0-9]{10}$' THEN d:=substr(d,3); END IF;
 IF d ~ '^09[0-9]{9}$' THEN d:=substr(d,2); END IF;
 RETURN d;
END $$;

CREATE OR REPLACE FUNCTION public.office_claim_next() RETURNS SETOF public.whatsapp_messages
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('office_claim_next')) THEN RETURN; END IF;
 UPDATE whatsapp_messages SET office_claim=null WHERE office_claim IS NOT NULL AND office_retry_at<=now();
 RETURN QUERY WITH candidate AS (
 SELECT m.id FROM whatsapp_messages m JOIN whatsapp_sync s ON s.id=1
 WHERE m.sent_at>=s.analysis_since AND m.office_attempts<3 AND m.office_claim IS NULL
 AND NOT EXISTS (SELECT FROM office_links WHERE message_id=m.id)
 AND NOT EXISTS (SELECT FROM phone_blacklist WHERE phone_key=m.chat_key)
 AND NOT EXISTS (SELECT FROM whatsapp_messages b WHERE b.chat_key=m.chat_key AND b.office_claim IS NOT NULL)
 AND (m.kind='text' OR (m.kind='voice' AND m.voice_text IS NOT NULL)
 OR (m.kind IN ('image','document') AND m.media_path IS NOT NULL AND
 (m.document_result IS NOT NULL OR s.document_since IS NULL OR m.sent_at<s.document_since OR m.from_me OR m.document_attempts>=3 OR m.media_path !~* '[.](jpe?g|png|webp|pdf)$')))
 ORDER BY m.sent_at,m.id LIMIT 1 FOR UPDATE OF m SKIP LOCKED
 ) UPDATE whatsapp_messages m SET office_claim=gen_random_uuid(),office_retry_at=now()+interval '5 minutes',office_attempts=office_attempts+1
 FROM candidate WHERE m.id=candidate.id RETURNING m.*;
END $$;

CREATE OR REPLACE FUNCTION public.office_finish(token uuid, result jsonb)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE m whatsapp_messages%ROWTYPE; rid text; plan jsonb;
BEGIN
 SELECT * INTO m FROM whatsapp_messages WHERE office_claim=token FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT FROM whatsapp_sync WHERE id=1 AND analysis_since<=m.sent_at)
 OR EXISTS(SELECT FROM phone_blacklist WHERE phone_key=m.chat_key) THEN RETURN NULL; END IF;
 IF result->>'action'='continue' THEN
   SELECT id INTO rid FROM requests WHERE id=result->>'requestId' AND office_phone(phone)=m.chat_key
    AND coalesce(queue_status,'waiting') NOT IN ('completed','absent') FOR UPDATE;
   IF rid IS NULL THEN RAISE EXCEPTION 'case mismatch'; END IF;
 ELSIF result->>'action'='new' AND NOT m.from_me THEN
   rid:='wa_'||gen_random_uuid()::text;
   INSERT INTO requests(id,name,phone,description,service_title,files,source,queue_status,created_at)
   VALUES(rid,coalesce(nullif(result->>'name',''),m.contact_name,m.chat_phone),m.chat_phone,result->>'summary',
     result->>'title','[]','whatsapp','waiting',m.sent_at);
 END IF;
 INSERT INTO office_links(message_id,request_id,proposal) VALUES(m.id,rid,CASE WHEN rid IS NULL THEN NULL ELSE result->'proposal' END);
 IF rid IS NOT NULL THEN
   plan:=coalesce(result->'steps','[]');
   INSERT INTO office_work(request_id,steps,worth,next_action,summary)
   VALUES(rid,plan,result->>'worth',result->>'next',result->>'summary')
   ON CONFLICT(request_id) DO UPDATE SET summary=excluded.summary,updated_at=now(),
    steps=CASE WHEN office_work.edited OR excluded.steps='[]' THEN office_work.steps ELSE excluded.steps END,
    next_action=CASE WHEN office_work.edited THEN office_work.next_action ELSE excluded.next_action END,
    worth=CASE WHEN office_work.edited OR excluded.worth='unknown' THEN office_work.worth ELSE excluded.worth END;
 END IF;
 UPDATE whatsapp_messages SET office_claim=null,office_retry_at=null,office_attempts=3 WHERE id=m.id;
 RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.office_metrics() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH msgs AS (
 SELECT chat_key,chat_phone,contact_name,from_me,sent_at,id,
 lag(from_me) OVER w AS prev_me FROM whatsapp_messages m
 WHERE sent_at>=now()-interval '30 days' AND NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=m.chat_key)
 WINDOW w AS (PARTITION BY chat_key ORDER BY sent_at,id)
 ), turns AS (
 SELECT *,lead(sent_at) OVER(PARTITION BY chat_key ORDER BY sent_at,id) AS replied FROM msgs
 WHERE prev_me IS DISTINCT FROM from_me
 ), incoming AS (SELECT * FROM turns WHERE NOT from_me),
 slots AS (SELECT extract(isodow FROM sent_at AT TIME ZONE 'Asia/Muscat') AS weekday,
 extract(hour FROM sent_at AT TIME ZONE 'Asia/Muscat') AS hour,count(*) AS volume FROM msgs WHERE NOT from_me GROUP BY 1,2)
 SELECT jsonb_build_object(
 'hours',coalesce((SELECT jsonb_agg(slots) FROM slots),'[]'),
 'minutes',(SELECT round(avg(extract(epoch FROM replied-sent_at)/60)) FROM incoming),
 'answered',(SELECT count(replied) FROM incoming),
 'waiting',coalesce((SELECT jsonb_agg(jsonb_build_object('key',chat_key,'phone',chat_phone,'name',contact_name,'since',sent_at) ORDER BY sent_at)
 FROM incoming WHERE replied IS NULL),'[]'))
$$;
REVOKE ALL ON FUNCTION public.office_claim_next(),public.office_finish(uuid,jsonb),public.office_metrics() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_claim_next(),public.office_finish(uuid,jsonb),public.office_metrics() TO service_role;
CREATE OR REPLACE FUNCTION public.office_activate() RETURNS void LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=public AS $$
 UPDATE whatsapp_sync SET voice_since=now(), document_since=now(), analysis_since=now(),
   activate_on_release=false,office_revision=office_revision+1,processing_revision=processing_revision+1
 WHERE id=1 AND activate_on_release AND voice_since IS NULL AND document_since IS NULL AND analysis_since IS NULL;
$$;
REVOKE ALL ON FUNCTION public.office_activate() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_activate() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
