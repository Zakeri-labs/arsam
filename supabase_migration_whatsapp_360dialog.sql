-- WhatsApp through 360dialog (Dec 2026): the business number's webhook
-- (app/api/whatsapp/webhook) fills the same inbox as the office agent.
-- Runs AFTER supabase_migration_whatsapp_sync.sql and
-- supabase_migration_whatsapp_blacklist_guard.sql, and BEFORE the webhook is
-- registered in 360dialog (the one-off contacts + history sync starts then).
-- Idempotent; safe to re-run. Server-only like every other table.

BEGIN;

-- 1. Names saved on the business phone (smb_app_state_sync). They usually arrive
--    before the chats themselves, so they are kept per number, not on message rows.
CREATE TABLE IF NOT EXISTS public.whatsapp_contacts (
  chat_key   text PRIMARY KEY,          -- normalised phone, like whatsapp_messages.chat_key
  chat_phone text NOT NULL,
  name       text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_contacts FROM anon, authenticated;
GRANT ALL ON public.whatsapp_contacts TO service_role;

-- A blacklisted number keeps no saved name either.
CREATE OR REPLACE FUNCTION public.whatsapp_contacts_skip_blacklisted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.phone_blacklist b WHERE b.phone_key = NEW.chat_key) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS whatsapp_contacts_skip_blacklisted ON public.whatsapp_contacts;
CREATE TRIGGER whatsapp_contacts_skip_blacklisted
  BEFORE INSERT OR UPDATE ON public.whatsapp_contacts
  FOR EACH ROW EXECUTE FUNCTION public.whatsapp_contacts_skip_blacklisted();

CREATE OR REPLACE FUNCTION public.whatsapp_contacts_purge_on_blacklist()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.whatsapp_contacts WHERE chat_key = NEW.phone_key;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS phone_blacklist_purge_whatsapp_contacts ON public.phone_blacklist;
CREATE TRIGGER phone_blacklist_purge_whatsapp_contacts
  AFTER INSERT OR UPDATE OF phone_key ON public.phone_blacklist
  FOR EACH ROW EXECUTE FUNCTION public.whatsapp_contacts_purge_on_blacklist();

DELETE FROM public.whatsapp_contacts c USING public.phone_blacklist b WHERE b.phone_key = c.chat_key;

REVOKE ALL ON FUNCTION public.whatsapp_contacts_skip_blacklisted() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.whatsapp_contacts_purge_on_blacklist() FROM PUBLIC, anon, authenticated;

-- 2. When the webhook last delivered something, for the status line in Settings.
INSERT INTO public.whatsapp_sync (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.whatsapp_sync ADD COLUMN IF NOT EXISTS webhook_last_at timestamptz;
ALTER TABLE public.whatsapp_sync ADD COLUMN IF NOT EXISTS webhook_last_count int;

-- 3. Conversation list: same as in the blacklist-guard migration, except the name
--    saved on the business phone wins over the customer's own WhatsApp profile name.
CREATE OR REPLACE FUNCTION public.whatsapp_conversations(q text DEFAULT '', qdigits text DEFAULT '', lim int DEFAULT 30, off int DEFAULT 0)
RETURNS TABLE (
  chat_key text, chat_phone text, contact_name text, last_at timestamptz,
  last_body text, last_kind text, last_from_me boolean, msg_count bigint, total bigint
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH ranked AS (
    SELECT m.chat_key, m.chat_phone, m.sent_at, m.body, m.kind, m.from_me,
           row_number() OVER w AS rn,
           count(*) OVER (PARTITION BY m.chat_key) AS n,
           coalesce(c.name, first_value(m.contact_name) OVER (
             PARTITION BY m.chat_key ORDER BY (m.contact_name IS NULL), m.sent_at DESC
           )) AS name
    FROM public.whatsapp_messages m
    LEFT JOIN public.whatsapp_contacts c ON c.chat_key = m.chat_key
    WHERE NOT EXISTS (SELECT 1 FROM public.phone_blacklist b WHERE b.phone_key = m.chat_key)
    WINDOW w AS (PARTITION BY m.chat_key ORDER BY m.sent_at DESC, m.id DESC)
  ),
  filtered AS (
    SELECT * FROM ranked r
    WHERE r.rn = 1
      AND (
        coalesce(q, '') = ''
        OR r.name ILIKE '%' || q || '%'
        OR r.chat_phone ILIKE '%' || q || '%'
        OR (length(coalesce(qdigits, '')) >= 3 AND (
              regexp_replace(r.chat_phone, '[^0-9]', '', 'g') LIKE '%' || qdigits || '%'
              OR (length(ltrim(qdigits, '0')) >= 3 AND r.chat_key LIKE '%' || ltrim(qdigits, '0') || '%')
            ))
      )
  )
  SELECT f.chat_key, f.chat_phone, f.name, f.sent_at, f.body, f.kind, f.from_me, f.n,
         count(*) OVER () AS total
  FROM filtered f
  ORDER BY f.sent_at DESC, f.chat_key
  LIMIT greatest(1, least(lim, 100)) OFFSET greatest(off, 0);
$$;

REVOKE ALL ON FUNCTION public.whatsapp_conversations(text, text, int, int) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_conversations(text, text, int, int) TO service_role;

COMMIT;
