-- Restore only missing suggestions for processed incoming receipts.
-- Keep assignment, confirmations, ledger entries and dismissed items intact.
WITH receipts AS (
  SELECT m.id, m.document_result->>'amount' AS amount,
    m.document_result->>'currency' AS unit, m.document_result->>'reference' AS reference
  FROM public.whatsapp_messages m JOIN public.whatsapp_sync s ON s.id=1
  WHERE NOT m.from_me AND m.sent_at >= s.analysis_since AND m.sent_at >= s.document_since
    AND m.document_result->>'kind'='receipt'
    AND NOT EXISTS (SELECT FROM public.phone_blacklist b WHERE b.phone_key=m.chat_key)
    AND NOT EXISTS (SELECT FROM public.office_ledger e WHERE e.source_id=m.id)
), candidates AS (
  SELECT *, CASE WHEN unit IN ('OMR','ریال عمانی','ریال عمان')
    AND amount ~ '^[0-9]{1,9}([.][0-9]{1,3})?$' THEN amount::numeric END AS value
  FROM receipts
)
UPDATE public.office_links l SET
  proposal=CASE WHEN c.value>0 AND c.value<=100000000 THEN
    jsonb_build_object('kind','payment','amount',c.amount,'reference',c.reference) ELSE l.proposal END,
  insight=CASE WHEN l.request_id IS NULL THEN
    coalesce(l.insight,'{}'::jsonb)||jsonb_build_object('review','manual') ELSE l.insight END
FROM candidates c WHERE c.id=l.message_id AND NOT l.dismissed AND l.assigned_at IS NULL
  AND nullif(l.proposal,'null'::jsonb) IS NULL
  AND ((c.value>0 AND c.value<=100000000) OR (l.request_id IS NULL AND l.insight->>'review' IS NULL));
