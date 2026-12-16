# WhatsApp transcription on the server

1. Apply `supabase_migration_whatsapp_voice.sql` after the WhatsApp sync and blacklist migrations.
2. Apply `supabase_migration_whatsapp_processing_settings.sql` and keep `OPENAI_API_KEY` in the server secret store. In the admin panel open Settings → پردازش هوشمند واتساپ and enable voice transcription. Choose the save time to exclude history, or enter the earliest permitted message time in Muscat time. Changes take effect without a deployment.
3. Deploy and send a synthetic WhatsApp recording. Verify the transcript below the recording in the inbox and case. Review names, dates and amounts before acting on them.
4. For recovery during quiet periods, configure a scheduler to GET `/api/whatsapp/voice` with a bearer token matching a separate server-side `CRON_SECRET`. Without a scheduler, pending jobs wait for another webhook or manual reprocessing. Do not use the OpenAI key as a scheduler token.

After the webhook response, the server claims up to three recordings within its time budget. It sends the audio to OpenAI's gpt-transcribe endpoint using a generic filename. This includes incoming and outgoing recordings and incurs API usage charges. The original recording and caption stay intact. A failed claim becomes eligible again after 15 minutes, up to three attempts. Staff can retry or choose a language in the inbox. Previously saved text stays visible until replacement. Removing a message also removes its transcript.

Only supported audio containers up to 25 MB are submitted. Ogg Opus is detected by its header. Unsupported media and oversized files require conversion before they can be processed. The server does not split them.

Run `node scripts/check-voice-openai.mjs` for offline request checks and `node scripts/check-voice-queue.mjs` for the isolated database checks described in that script.
