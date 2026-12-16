# Incoming WhatsApp document analysis

Apply `supabase_migration_whatsapp_documents.sql` after the WhatsApp sync and blacklist guard migrations. Deploy the panel and set server-only `OPENAI_API_KEY` and `WHATSAPP_DOCUMENT_SINCE`. The latter must contain a date, time and offset, for example `2026-12-15T18:00:00+04:00`. Choose the actual activation time to exclude earlier messages. Leaving the setting empty disables submissions independently of voice transcription.

Eligible incoming JPG, PNG, WebP and PDF attachments up to 10 MB are sent in full to the OpenAI Responses API using gpt-5-mini and store=false. This includes personal details visible in the image and incurs API usage costs. The server uses a generic filename and omits chat context. Only enable processing for documents the office is authorized to share. A PDF may contain multiple pages. Include that in usage planning.

The inbox and case thread display unverified results under each message. This does not record payments, change customer identity, or create tasks. Review against the original. Unreadable documents and missing fields need human review. Results are stored on the message and removed when it is purged.

Webhook completion starts the document queue alongside voice processing. The existing authenticated scheduler endpoint `GET /api/whatsapp/voice` now drains both queues. Set `CRON_SECRET` and send it as a bearer token from a scheduler for recovery during quiet periods. Without a scheduler, processing waits for new events. Failed claims retry after 15 minutes, with a manual retry after three attempts. Oversized or unsupported files require a supported replacement.

Run `node scripts/check-document-openai.mjs` and `node scripts/check-document-queue.mjs` for offline tests. The queue test uses the same temporary PGlite dependency as the voice tests. After deployment, send a synthetic receipt and verify the extracted amount and currency in the inbox and case. Verify a new outbound file is skipped.
