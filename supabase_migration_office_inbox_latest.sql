-- Apply after office_walkthrough. Never attribute a different case's deadline
-- to the latest customer message, even while that message awaits analysis.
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
   SELECT latest.k,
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
   'due', (SELECT min(s->>'due') FROM jsonb_array_elements(
     CASE WHEN jsonb_typeof(steps) = 'array' THEN steps ELSE '[]'::jsonb END
   ) s WHERE s->>'done' = 'false')
 )), '{}'::jsonb)
 FROM subjects WHERE title IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.office_inbox(text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_inbox(text[]) TO service_role;
