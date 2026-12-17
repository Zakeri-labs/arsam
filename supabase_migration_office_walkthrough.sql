BEGIN;
ALTER TABLE public.office_links ADD COLUMN IF NOT EXISTS insight jsonb,
 ADD COLUMN IF NOT EXISTS transfers jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN IF NOT EXISTS assigned_by text, ADD COLUMN IF NOT EXISTS assigned_at timestamptz;
ALTER TABLE public.whatsapp_messages ADD COLUMN IF NOT EXISTS office_error text;
CREATE TABLE IF NOT EXISTS public.office_invoice(
 request_id text PRIMARY KEY REFERENCES public.requests(id) ON DELETE CASCADE,
 number bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 title text NOT NULL, terms text NOT NULL DEFAULT '', advance bigint NOT NULL DEFAULT 0 CHECK(advance>=0),
 updated_at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL);
CREATE TABLE IF NOT EXISTS public.office_files(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id text NOT NULL REFERENCES public.requests(id) ON DELETE RESTRICT,
 path text NOT NULL UNIQUE, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL);
CREATE TABLE IF NOT EXISTS public.office_events(
 kind text, fingerprint text, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(kind,fingerprint));
ALTER TABLE public.office_invoice ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_invoice,public.office_files,public.office_events FROM anon,authenticated,PUBLIC;
GRANT SELECT,INSERT,UPDATE ON public.office_invoice,public.office_files,public.office_events TO service_role;

CREATE OR REPLACE FUNCTION public.office_invoice_check()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE total numeric;
BEGIN
 SELECT coalesce(sum(baisa),0) INTO total FROM office_ledger
 WHERE request_id=NEW.request_id AND kind='charge';
 IF total=0 OR NEW.advance>total THEN
   RAISE EXCEPTION 'invoice amount' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.office_invoice_check() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS office_invoice_check_trigger ON public.office_invoice;
CREATE TRIGGER office_invoice_check_trigger BEFORE INSERT OR UPDATE ON public.office_invoice
 FOR EACH ROW EXECUTE FUNCTION public.office_invoice_check();

CREATE OR REPLACE FUNCTION public.office_event_claim(event_kind text,event_keys text[],notice_slot text)
RETURNS int LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE n int;
BEGIN
 IF event_kind NOT IN ('near','stage','payment') THEN RAISE EXCEPTION 'event'; END IF;
 INSERT INTO office_events(kind,fingerprint)
 SELECT event_kind,encode(sha256(convert_to(k,'UTF8')),'hex') FROM unnest(event_keys) k ORDER BY 2
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n>0 THEN INSERT INTO office_notices(slot,kind) VALUES(notice_slot,event_kind); END IF;
 RETURN n;
END $$;

CREATE OR REPLACE FUNCTION public.office_complete(claim_id uuid, payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE mid text; rid text; prior jsonb; applied jsonb;
BEGIN
 SELECT id INTO mid FROM whatsapp_messages WHERE office_claim=claim_id FOR UPDATE;
 IF mid IS NULL THEN RETURN; END IF;
 IF payload->>'action'='continue' THEN
  PERFORM 1 FROM requests WHERE id=payload->>'requestId' FOR UPDATE;
  SELECT to_jsonb(w) INTO prior FROM office_work w WHERE request_id=payload->>'requestId' FOR UPDATE;
 END IF;
 rid:=office_finish(claim_id,payload);
 SELECT to_jsonb(w) INTO applied FROM office_work w WHERE request_id=rid;
 UPDATE office_links SET proposal=coalesce(nullif(payload->'proposal','null'::jsonb),proposal), insight=jsonb_build_object('action',payload->>'action','next',payload->>'next',
  'title',payload->>'title','worth',payload->>'worth','steps',payload->'steps','named',nullif(payload->>'name','') IS NOT NULL,
  'review',payload->>'review','at',now(),
  'changes', (SELECT coalesce(jsonb_object_agg(field,jsonb_build_object('before',prior->field,'after',applied->field)),'{}')
    FROM unnest(array['steps','summary','next_action','worth']) field
    WHERE applied->field IS DISTINCT FROM prior->field)) WHERE message_id=mid;
 UPDATE whatsapp_messages SET office_error=null WHERE id=mid;
END $$;

CREATE OR REPLACE FUNCTION public.office_assign(mid text, expected text, target text, new_title text, staff text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE m whatsapp_messages%ROWTYPE; rid text; old_id text;
BEGIN
 SELECT * INTO m FROM whatsapp_messages WHERE id=mid FOR UPDATE;
 IF NOT FOUND OR length(m.chat_key)<8 OR EXISTS(SELECT FROM phone_blacklist WHERE phone_key=m.chat_key)
 OR office_phone(m.chat_phone) IS DISTINCT FROM m.chat_key
 OR (m.office_claim IS NOT NULL AND m.office_retry_at>now()) THEN RETURN NULL; END IF;
 SELECT request_id INTO old_id FROM office_links WHERE message_id=mid FOR UPDATE;
 IF old_id IS DISTINCT FROM expected OR old_id=target OR EXISTS(SELECT FROM office_ledger WHERE source_id=mid) THEN RETURN NULL; END IF;
 IF target IS NULL THEN
  IF nullif(trim(new_title),'') IS NULL OR length(new_title)>200 THEN RETURN NULL; END IF;
  rid:='wa_'||gen_random_uuid()::text;
  INSERT INTO requests(id,name,phone,description,service_title,files,source,queue_status,created_at)
  VALUES(rid,coalesce(nullif(m.contact_name,''),m.chat_phone),m.chat_phone,new_title,new_title,'[]','whatsapp','waiting',now());
 ELSE
  SELECT id INTO rid FROM requests WHERE id=target AND office_phone(phone)=m.chat_key
    AND coalesce(queue_status,'waiting') NOT IN ('completed','absent') FOR UPDATE;
  IF rid IS NULL THEN RETURN NULL; END IF;
 END IF;
 INSERT INTO office_links(message_id,request_id,assigned_by,assigned_at,transfers)
 VALUES(mid,rid,staff,now(),jsonb_build_array(jsonb_build_object(
   'at',now(),'from',(SELECT service_title FROM requests WHERE id=old_id),
   'to',(SELECT service_title FROM requests WHERE id=rid),'created',target IS NULL)))
 ON CONFLICT(message_id) DO UPDATE SET request_id=excluded.request_id,assigned_by=staff,assigned_at=now(),
   transfers=office_links.transfers||excluded.transfers;
 UPDATE whatsapp_messages SET office_claim=null,office_retry_at=null,office_error=null WHERE id=mid;
 RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.office_check_source()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW.source_id IS NOT NULL THEN
  PERFORM 1 FROM office_links WHERE message_id=NEW.source_id AND request_id=NEW.request_id
    AND NOT dismissed AND proposal->>'kind'=NEW.kind FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'source changed' USING ERRCODE='23505'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS office_check_source_trigger ON public.office_ledger;
CREATE TRIGGER office_check_source_trigger BEFORE INSERT ON public.office_ledger FOR EACH ROW EXECUTE FUNCTION public.office_check_source();

CREATE OR REPLACE FUNCTION public.office_inbox(keys_in text[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH active AS (
  SELECT office_phone(r.phone) AS k,r.service_title,w.worth, r.created_at,
    (SELECT min(s->>'due') FROM jsonb_array_elements(w.steps) s WHERE s->>'done'='false') due
  FROM requests r LEFT JOIN office_work w ON w.request_id=r.id
  WHERE coalesce(r.queue_status,'waiting') NOT IN ('completed','absent') AND office_phone(r.phone)=ANY(keys_in)
 ), ranked AS (
  SELECT DISTINCT ON(k) * FROM active ORDER BY k,due ASC NULLS LAST,created_at DESC
 )
 SELECT coalesce(jsonb_object_agg(k,jsonb_build_object('title',service_title,'due',due,'worth',worth)),'{}'::jsonb)
 FROM ranked WHERE NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=k)
$$;
REVOKE ALL ON FUNCTION public.office_inbox(text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_inbox(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.office_thread(chat text, mids text[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH cases AS (SELECT r.id,r.service_title,r.created_at,r.queue_status,w.steps,w.worth FROM requests r
 LEFT JOIN office_work w ON w.request_id=r.id WHERE office_phone(r.phone)=chat)
 SELECT jsonb_build_object('cases',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'title',service_title,'created',created_at)
 ORDER BY created_at DESC) FROM cases WHERE coalesce(queue_status,'waiting') NOT IN ('completed','absent')),'[]'::jsonb),
 'items',coalesce((SELECT jsonb_object_agg(m.id,jsonb_build_object('id',c.id,'title',c.service_title,'worth',c.worth,'steps',c.steps,
 'previous',EXISTS(SELECT FROM cases x WHERE x.created_at<m.sent_at),'transfers',l.transfers,
 'linked',l.message_id IS NOT NULL,'insight',l.insight,'manual',l.assigned_at,'contact',nullif(m.contact_name,'') IS NOT NULL,
 'locked',EXISTS(SELECT FROM office_ledger WHERE source_id=m.id),
 'status',CASE WHEN l.message_id IS NOT NULL THEN 'done' WHEN m.sent_at<s.analysis_since OR s.analysis_since IS NULL THEN 'archive'
 WHEN m.office_attempts>=3 AND m.office_retry_at<=now() THEN 'failed' WHEN m.kind NOT IN ('text','voice','image','document') THEN 'unsupported' ELSE 'pending' END))
 FROM whatsapp_messages m CROSS JOIN whatsapp_sync s LEFT JOIN office_links l ON l.message_id=m.id LEFT JOIN cases c ON c.id=l.request_id
 WHERE s.id=1 AND m.chat_key=chat AND m.id=ANY(mids) AND NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=chat)),'{}'::jsonb))
 WHERE NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=chat)
$$;
REVOKE ALL ON FUNCTION public.office_event_claim(text,text[],text),public.office_complete(uuid,jsonb),public.office_assign(text,text,text,text,text),public.office_thread(text,text[]),public.office_check_source() FROM anon,authenticated,PUBLIC;
GRANT EXECUTE ON FUNCTION public.office_event_claim(text,text[],text),public.office_complete(uuid,jsonb),public.office_assign(text,text,text,text,text),public.office_thread(text,text[]) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
