-- 360dialog webhook inbox (Dec 2026). Every call to /api/whatsapp/webhook is first
-- saved as-is to this private bucket, then answered 200, then processed. 360dialog
-- counts an answer slower than 5 seconds as a failure, and the one-off history sync
-- (up to 180 days of chats) is never sent again, so nothing may depend on the
-- database being fast while that call is open.
--
--   pending/...  received, not yet stored in whatsapp_messages (retried automatically,
--                up to 5 times)
--   kept/...     history originals (and shapes the code does not handle) after a
--                successful import, for re-import; deleted automatically after 30 days
--   failed/...   gave up after 5 attempts; kept until checked by hand
-- Raw files hold every chat as received, blacklisted numbers included.
--
-- Runs BEFORE deploying the code that uses it. Idempotent; safe to re-run.
-- Service role only: the bucket is private and has no storage policies.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('whatsapp-inbox', 'whatsapp-inbox', false, 10485760, ARRAY['application/json'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;
