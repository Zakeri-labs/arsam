BEGIN;
SET LOCAL lock_timeout='5s';
CREATE OR REPLACE FUNCTION public.office_reminder_claim(event_keys text[],notice_slot text)
RETURNS int LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE n int;
BEGIN
  INSERT INTO office_events(kind,fingerprint)
    SELECT DISTINCT 'reminder',encode(sha256(convert_to(k,'UTF8')),'hex')
    FROM unnest(event_keys) k WHERE nullif(k,'') IS NOT NULL ORDER BY 2
    ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT;
  IF n>0 THEN INSERT INTO office_notices(slot,kind) VALUES(notice_slot,'reminder'); END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.office_reminder_claim(text[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_reminder_claim(text[],text) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
