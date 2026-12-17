BEGIN;
SET LOCAL lock_timeout='4s';

-- Resolve ownership on every read, including late downloads and moved messages.
CREATE OR REPLACE VIEW public.office_case_files WITH (security_invoker=true) AS
 SELECT r.id AS request_id, 'wa-'||m.id AS file_id, m.media_path AS path, m.media_name AS name,
        m.media_mime AS mime, m.sent_at AS attached_at, m.kind, 'whatsapp'::text AS origin
 FROM public.office_links l JOIN public.whatsapp_messages m ON m.id=l.message_id
 JOIN public.requests r ON r.id=l.request_id AND public.office_phone(r.phone)=m.chat_key
 WHERE m.kind IN ('image','document') AND m.media_path IS NOT NULL
 AND NOT EXISTS (SELECT FROM public.phone_blacklist WHERE phone_key=m.chat_key)
 UNION ALL
 SELECT r.id,'upload-'||f.id::text,f.path,f.name,NULL,f.created_at,
        CASE WHEN f.path ILIKE '%.pdf' THEN 'document' ELSE 'image' END,'office'
 FROM public.office_files f JOIN public.requests r ON r.id=f.request_id
 WHERE NOT EXISTS (SELECT FROM public.phone_blacklist WHERE phone_key=public.office_phone(r.phone));
REVOKE ALL ON public.office_case_files FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.office_case_files TO service_role;

-- Do not guess which project owns a file just because the phone number matches.
UPDATE public.office_links l SET insight=coalesce(l.insight,'{}'::jsonb)||jsonb_build_object('review','attachment')
FROM public.whatsapp_messages m, public.whatsapp_sync s
WHERE l.message_id=m.id AND s.id=1 AND m.sent_at>=s.analysis_since
 AND NOT m.from_me AND m.kind IN ('image','document') AND m.media_path IS NOT NULL
 AND l.request_id IS NULL AND l.assigned_at IS NULL AND NOT l.dismissed
 AND l.insight->>'review' IS NULL AND l.insight->>'reviewedAt' IS NULL
 AND m.chat_key<>coalesce(public.office_phone(s.office_options->>'manager'),'')
 AND NOT EXISTS(SELECT FROM public.phone_blacklist WHERE phone_key=m.chat_key);

ALTER TABLE public.office_ledger ADD COLUMN IF NOT EXISTS payment_method text
 CHECK(payment_method IN ('bank_reza','bank_mohammadi','cash_reza','cash_mohammadi'));
ALTER TABLE public.car_transactions ADD COLUMN IF NOT EXISTS office_entry_id uuid UNIQUE
 REFERENCES public.office_ledger(id) ON DELETE RESTRICT;

-- One atomic insert: a failed accounting write rolls back the case payment too.
CREATE OR REPLACE FUNCTION public.office_post_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW.kind<>'payment' THEN RETURN NEW; END IF;
 INSERT INTO car_transactions(id,office_entry_id,customer_name,amount,type,payment_method,
   description,transaction_date,created_at,payment_status,recorded_by,received_at,received_by)
 SELECT 'office-'||NEW.id::text,NEW.id,r.name,NEW.baisa::numeric/1000,'other_income',NEW.payment_method,
   'دریافت پرونده دفتر · مرجع '||coalesce(NEW.reference,'')||' · '||r.id,
   (NEW.created_at AT TIME ZONE 'Asia/Muscat')::date,NEW.created_at,'paid',NEW.actor,NEW.created_at,NEW.actor
 FROM requests r WHERE r.id=NEW.request_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'missing case'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS office_post_payment ON public.office_ledger;
CREATE TRIGGER office_post_payment AFTER INSERT ON public.office_ledger
 FOR EACH ROW EXECUTE FUNCTION public.office_post_payment();

CREATE OR REPLACE FUNCTION public.office_protect_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF OLD.office_entry_id IS NOT NULL THEN RAISE EXCEPTION 'linked case payment is locked'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS office_protect_payment ON public.car_transactions;
CREATE TRIGGER office_protect_payment BEFORE UPDATE OR DELETE ON public.car_transactions
 FOR EACH ROW EXECUTE FUNCTION public.office_protect_payment();
REVOKE ALL ON FUNCTION public.office_post_payment(),public.office_protect_payment() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
