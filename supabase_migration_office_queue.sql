-- After office_workflow. Count and page the same snapshot, excluding blocked chats.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.office_review_page(page_in int, filter_in text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH eligible AS (
   SELECT l.message_id AS id,l.request_id IS NOT NULL AS linked,m.chat_key,m.chat_phone,
          m.contact_name,m.sent_at,m.kind,m.from_me
   FROM office_links l JOIN whatsapp_messages m ON m.id=l.message_id
   WHERE l.assigned_at IS NULL AND l.insight->>'review' IS NOT NULL
     AND NOT EXISTS (SELECT FROM phone_blacklist b WHERE b.phone_key=m.chat_key)
     AND CASE filter_in WHEN 'linked' THEN l.request_id IS NOT NULL
       WHEN 'free' THEN l.request_id IS NULL WHEN 'files' THEN m.kind IN ('image','document')
       WHEN 'voice' THEN m.kind='voice' ELSE filter_in='all' END
 ), page_rows AS (
   SELECT * FROM eligible ORDER BY sent_at DESC,id DESC LIMIT 25 OFFSET greatest(0,page_in-1)::bigint * 25
 )
 SELECT jsonb_build_object('total',(SELECT count(*) FROM eligible),
   'items',coalesce((SELECT jsonb_agg(p ORDER BY p.sent_at DESC,p.id DESC) FROM page_rows p),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.office_review_page(int,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_review_page(int,text) TO service_role;
CREATE OR REPLACE FUNCTION public.office_inbox(keys_in text[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH latest AS (
   SELECT k, msg.id
   FROM unnest(keys_in) AS keys(k)
   CROSS JOIN LATERAL (
     SELECT m.id FROM whatsapp_messages m
     WHERE m.chat_key = k AND NOT m.from_me
     ORDER BY m.sent_at DESC, m.id DESC LIMIT 1
   ) msg
   WHERE NOT EXISTS (SELECT FROM phone_blacklist WHERE phone_key = k)
 ), subjects AS (
   SELECT latest.k, w.worth, w.workflow->>'deadline' AS deadline,
     coalesce(CASE WHEN l.assigned_at IS NULL THEN nullif(trim(l.insight->>'title'),'') END,
              nullif(r.service_title,'')) AS title,
     CASE WHEN r.id IS NOT NULL THEN w.steps ELSE l.insight->'steps' END AS steps
   FROM latest
   JOIN office_links l ON l.message_id = latest.id
   LEFT JOIN requests r ON r.id = l.request_id AND office_phone(r.phone) = latest.k
   LEFT JOIN office_work w ON w.request_id = r.id
   WHERE r.id IS NOT NULL OR (l.request_id IS NULL
     AND (l.insight->>'action' IS DISTINCT FROM 'ignore' OR l.insight->>'review' IS NOT NULL)
     AND l.insight->>'resolution' IS DISTINCT FROM 'unrelated')
 )
 SELECT coalesce(jsonb_object_agg(k, jsonb_build_object(
   'latestInbound', true, 'title', title,
   'worth', worth, 'due', least(deadline, (SELECT min(s->>'due') FROM jsonb_array_elements(
     CASE WHEN jsonb_typeof(steps) = 'array' THEN steps ELSE '[]'::jsonb END
   ) s WHERE s->>'done' = 'false'))
 )), '{}'::jsonb)
 FROM subjects WHERE title IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.office_inbox(text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_inbox(text[]) TO service_role;

CREATE OR REPLACE FUNCTION public.office_media_page(page_in int, filter_in text, search_in text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 WITH eligible AS (
   SELECT m.id, m.chat_key AS "chatKey",m.chat_phone AS phone,
     coalesce(m.contact_name,m.chat_phone) AS name,m.sent_at AS at,l.request_id AS "caseId",
     coalesce(l.dismissed,false) AS dismissed,'file' AS kind,left(coalesce(m.media_name,''),180) AS summary,
     CASE WHEN m.media_path !~* '[.](jpe?g|png|webp|pdf)$' THEN 'unsupported'
          WHEN s.document_since IS NULL OR m.sent_at<s.document_since THEN 'archive'
          WHEN m.document_attempts>=3 AND m.document_retry_at<=now() THEN 'failed'
          ELSE 'queue' END AS state
   FROM whatsapp_messages m JOIN whatsapp_sync s ON s.id=1
   LEFT JOIN office_links l ON l.message_id=m.id
   LEFT JOIN requests r ON r.id=l.request_id AND office_phone(r.phone)=m.chat_key
   WHERE NOT m.from_me AND m.kind IN ('image','document') AND m.media_path IS NOT NULL AND m.document_result IS NULL
     AND NOT EXISTS (SELECT FROM phone_blacklist b WHERE b.phone_key IN (m.chat_key,office_phone(m.chat_phone)))
     AND (search_in='' OR strpos(lower(regexp_replace(translate(concat_ws(' ',m.contact_name,m.chat_phone,m.media_name,r.name,r.service_title),
       '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹يك','01234567890123456789یک'),'[[:space:]‌]+','','g')),lower(search_in))>0)
 ), filtered AS (
   SELECT * FROM eligible WHERE filter_in='all' OR state=filter_in
 ), page_rows AS (
   SELECT *, CASE state WHEN 'failed' THEN 1 WHEN 'queue' THEN 2 WHEN 'archive' THEN 3 ELSE 4 END AS rank
   FROM filtered ORDER BY rank,at DESC,id DESC LIMIT 25 OFFSET greatest(0,page_in-1)::bigint * 25
 )
 SELECT jsonb_build_object('total',(SELECT count(*) FROM filtered),
   'counts',(SELECT jsonb_object_agg(state,n) FROM (SELECT state,count(*) n FROM eligible GROUP BY state) counts),
   'items',coalesce((SELECT jsonb_agg(p ORDER BY rank,at DESC,id DESC) FROM page_rows p),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION public.office_media_page(int,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_media_page(int,text,text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
