BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.office_thread(chat text, mids text[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH cases AS (SELECT r.id,r.service_title,r.created_at,r.queue_status,w.steps,w.worth,w.workflow->>'deadline' AS deadline FROM requests r
 LEFT JOIN office_work w ON w.request_id=r.id WHERE office_phone(r.phone)=chat)
 SELECT jsonb_build_object('cases',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'title',service_title,'created',created_at)
 ORDER BY created_at DESC) FROM cases WHERE coalesce(queue_status,'waiting') NOT IN ('completed','absent')),'[]'::jsonb),
 'items',coalesce((SELECT jsonb_object_agg(m.id,jsonb_build_object('id',c.id,'title',c.service_title,'worth',c.worth,'steps',c.steps,'deadline',c.deadline,
 'previous',EXISTS(SELECT FROM cases x WHERE x.created_at<m.sent_at),'transfers',l.transfers,
 'linked',l.message_id IS NOT NULL,'insight',l.insight,'manual',l.assigned_at,'contact',nullif(m.contact_name,'') IS NOT NULL,
 'locked',EXISTS(SELECT FROM office_ledger WHERE source_id=m.id),
 'status',CASE WHEN l.message_id IS NOT NULL THEN 'done' WHEN m.sent_at<s.analysis_since OR s.analysis_since IS NULL THEN 'archive'
 WHEN m.office_attempts>=3 AND m.office_retry_at<=now() THEN 'failed' WHEN m.kind NOT IN ('text','voice','image','document') THEN 'unsupported' ELSE 'pending' END))
 FROM whatsapp_messages m CROSS JOIN whatsapp_sync s LEFT JOIN office_links l ON l.message_id=m.id LEFT JOIN cases c ON c.id=l.request_id
 WHERE s.id=1 AND m.chat_key=chat AND m.id=ANY(mids) AND NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=chat)),'{}'::jsonb))
 WHERE NOT EXISTS(SELECT FROM phone_blacklist WHERE phone_key=chat)
$$;
REVOKE ALL ON FUNCTION public.office_thread(text,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_thread(text,text[]) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
