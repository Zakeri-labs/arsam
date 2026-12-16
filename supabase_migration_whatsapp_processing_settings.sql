-- Run after whatsapp_sync. Both queues start disabled. Keep existing sync credentials intact.
BEGIN;
ALTER TABLE public.whatsapp_sync
  ADD COLUMN IF NOT EXISTS voice_since timestamptz,
  ADD COLUMN IF NOT EXISTS document_since timestamptz,
  ADD COLUMN IF NOT EXISTS processing_revision integer NOT NULL DEFAULT 0;
INSERT INTO public.whatsapp_sync (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
NOTIFY pgrst, 'reload schema';
COMMIT;
