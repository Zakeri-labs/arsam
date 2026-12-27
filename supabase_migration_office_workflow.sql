-- After office_walkthrough and office_monitoring. No backfill: formerly edited plans default to protected.
BEGIN;
ALTER TABLE public.office_work ADD COLUMN IF NOT EXISTS workflow jsonb NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.office_merge_steps(existing jsonb, incoming jsonb, mid text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE
  result jsonb := '[]';
  item jsonb;
  candidate jsonb;
  delta jsonb;
BEGIN
  IF jsonb_typeof(incoming) IS DISTINCT FROM 'array' THEN RETURN existing; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(existing) LOOP
    -- Never guess which of two identically named stages was mentioned.
    SELECT x INTO candidate FROM jsonb_array_elements(incoming) x WHERE x->>'title'=item->>'title';
    IF candidate IS NOT NULL
       AND (SELECT count(*) FROM jsonb_array_elements(existing) x WHERE x->>'title'=item->>'title')=1
       AND (SELECT count(*) FROM jsonb_array_elements(incoming) x WHERE x->>'title'=item->>'title')=1 THEN
      delta := '{}';
      IF candidate->>'done'='true' AND item->>'done'='false' THEN
        delta := delta || '{"done":true}';
      END IF;
      IF candidate->>'due' IS NOT NULL AND candidate->>'due' IS DISTINCT FROM item->>'due'
         AND item->>'done'='false' AND (item->>'start' IS NULL OR candidate->>'due'>=item->>'start') THEN
        delta := delta || jsonb_build_object('due',candidate->>'due');
      END IF;
      IF delta <> '{}' THEN
        IF coalesce((item->>'manual')::boolean,true) THEN
          item := item || jsonb_build_object('suggestion',delta || jsonb_build_object('message',mid));
        ELSE
          item := (item - 'suggestion') || delta;
          IF delta->>'done'='true' THEN item := item || jsonb_build_object('completedAt',now()); END IF;
        END IF;
      END IF;
    END IF;
    result := result || jsonb_build_array(item);
  END LOOP;
  FOR candidate IN SELECT value FROM jsonb_array_elements(incoming) LOOP
    EXIT WHEN jsonb_array_length(result)>=20;
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(result) x WHERE x->>'title'=candidate->>'title') THEN
      result := result || jsonb_build_array(candidate || '{"manual":false,"origin":"ai"}');
    END IF;
  END LOOP;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.office_merge_steps(jsonb,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_merge_steps(jsonb,jsonb,text) TO service_role;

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
 -- office_finish keeps the last human plan intact. Merge under the same row lock
 -- before recording the changes attributed to this message.
 IF rid IS NOT NULL AND prior->>'edited'='true' THEN
   UPDATE office_work SET
     steps=office_merge_steps(steps,payload->'steps',mid),
     next_action=CASE WHEN coalesce((workflow->>'lockNext')::boolean,true)
       THEN next_action ELSE coalesce(payload->>'next',next_action) END,
     worth=CASE WHEN coalesce((workflow->>'lockWorth')::boolean,true)
       THEN worth ELSE coalesce(nullif(payload->>'worth','unknown'),worth) END
   WHERE request_id=rid;
 END IF;
 SELECT to_jsonb(w) INTO applied FROM office_work w WHERE request_id=rid;
 UPDATE office_links SET proposal=coalesce(nullif(payload->'proposal','null'::jsonb),proposal), insight=jsonb_build_object('action',payload->>'action','next',payload->>'next',
  'title',payload->>'title','worth',payload->>'worth','steps',payload->'steps','named',nullif(payload->>'name','') IS NOT NULL,
  'review',payload->>'review','at',now(),
  'changes', (SELECT coalesce(jsonb_object_agg(field,jsonb_build_object('before',prior->field,'after',applied->field)),'{}')
    FROM unnest(array['steps','summary','next_action','worth']) field
    WHERE applied->field IS DISTINCT FROM prior->field)) WHERE message_id=mid;
 UPDATE whatsapp_messages SET office_error=null WHERE id=mid;
END $$;

REVOKE ALL ON FUNCTION public.office_complete(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_complete(uuid,jsonb) TO service_role;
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
 AND (w.workflow->>'deadline'=t.due::text OR EXISTS (SELECT FROM jsonb_array_elements(w.steps) step WHERE step->>'due'=t.due::text AND step->>'done'='false'))
 ORDER BY r.id,t.due ON CONFLICT DO NOTHING RETURNING request_id
 ) SELECT count(distinct request_id) INTO n FROM fresh;
 IF n>0 THEN INSERT INTO office_notices(slot,kind) VALUES(notice_slot,'overdue'); END IF;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.office_reserve_alert(jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_reserve_alert(jsonb,text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
