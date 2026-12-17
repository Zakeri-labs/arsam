# Office workflow rollout

Merge the processing settings change first. Apply `supabase_migration_office.sql` after the sync, blacklist, transcription, document and processing settings migrations. Keep the OpenAI and 360dialog credentials and a random `CRON_SECRET` on the server.

The production office cron checks for an explicitly armed release every three minutes. When armed and all three start times are empty, it sets them once to the database clock in one transaction. The normal media cron runs every five minutes. The inbox webhook also starts processing. No customer message is sent by the case automation. The optional private manager digest requires an approved body template with one text parameter and a separate recipient number confirmed in Settings. Only counts go into the report.

The general manager can change processing times, enable or stop conversation analysis and configure the private report from Settings. Changing settings before activation cancels the pending activation. Turning off analysis stops new case analysis. Voice and document processing have independent switches. Existing results persist. Text and extracted summaries for eligible conversations may be sent to OpenAI, including up to 15 preceding messages and up to 20 open case summaries for that number within the permitted period.

## Daily use

Open Requests for the ranked call list. Expand a card to review the summary, add dated steps, open the source chat or linked documents, and inspect the ledger. Editing the plan manually preserves the steps, next action and commercial classification against later automated updates. The existing request editor still controls completion. Private document links expire after five minutes. Reopen the card to obtain new links.

The ledger uses integer baisa and Omani rials. Billing suggestions come from staff voice notes and incoming receipt images. An operator must verify the amount and reference and confirm each entry. Duplicate references within a transaction type, repeated source messages and identical linked receipt files are rejected. A case with ledger entries cannot be deleted. Staff should mark it completed instead.

The report covers 30 days of WhatsApp traffic. A run of customer messages counts as one waiting turn until a staff response. The staffing estimate uses message volume and the per-person capacity configured by the manager. Hourly staffing adds registered phone and walk-in requests to incoming WhatsApp volume. Each channel has its own hourly capacity in settings. Earlier manual entries recorded as web stay unchanged. Missed calls are tracked independently and do not count as completed demand. Staff attribution covers logged panel edits and financial entries. The shared WhatsApp number does not identify individual typists.

## Operational checks

Run `node scripts/check-office.mjs` with the isolated PGlite dependency described in that file. Verify the three timestamps in Settings after production deployment. With a synthetic customer, create a request, continue it, review the dates, upload a sample receipt and verify the proposed entry. Avoid posting test data to a real ledger. Delayed analyses retry after five minutes, up to three claims. If service access fails, look for messages with three attempts, an expired retry time and no matching office link. Regular phone calls need a separate telephony provider or an authorized device integration. To enable a compatible source, follow the setup below.

## Manager diagnostics

Apply `supabase_migration_office_monitoring.sql` after the office migration. Superadmins can send one test per clock minute to the saved number after confirming it, even with scheduled reports off. The API accepts only the saved configuration revision. Accepted indicates provider acceptance. Delivery and read status depend on callbacks. Review failed or uncertain deliveries before sending another test.

The optional overdue alert requires both report switches. Every office cron run checks open unfinished steps against the Muscat calendar, including at midnight. The first run includes existing overdue dates. Each case and due date is reserved once before sending, even on a network timeout, to prevent duplicate sends. The template contains only a count.

The monitor shows up to 50 expired failures and the last 50 notices. Retrying a failed stage queues it for the next worker run with a fresh attempt budget. Disabled stages, earlier messages, blocked numbers, finished work and active leases are excluded. Retrying document extraction does not overwrite case edits or post ledger entries.

## Mobile reminders, consumption and phone integration

Apply `supabase_migration_office_insights.sql` after the monitoring migration. In office settings the general manager can opt in per device and test a Web Push notification. The daily job uses the Muscat report hour even if WhatsApp is off. Notifications contain a generic reminder to open the admin page. The subscription persists across sessions until disabled, revoked or expired. The server generates the VAPID key pair on first use. The device must support Web Push and grant permission.

The 30-day OpenAI report starts with deployment. It counts recorded responses including retries and excludes unmetered failures. Usage records contain no prompt, transcript or customer identifier. Estimates use [GPT-Transcribe duration pricing](https://developers.openai.com/api/docs/models/gpt-transcribe) and [GPT-4.1 mini standard token pricing](https://developers.openai.com/api/docs/models/gpt-4.1-mini). Update rates in `lib/office-usage.ts` if prices change. The WhatsApp language selector supports an Arabic-only retry with Gulf terminology.

For phone integration the general manager creates a key in office settings. Only the hash persists. A trusted adapter posts JSON to `/api/office/calls` with an Authorization Bearer token, an event value of `missed`, a unique provider event id in `id`, a phone number in `phone`, and an ISO timestamp with offset in `occurredAt`. Duplicate IDs are acknowledged without a second entry. Events preceding key activation are rejected. No phone connection is established by creating a key alone. Staff can log a missed call directly in the priority tab and mark it followed up. Number matching uses request records and highlights known high-value cases.

## Message review and invoicing

Apply `supabase_migration_office_walkthrough.sql` after the office, monitoring and insights migrations and before deploying the updated panel and cron. The migration is repeatable. It does not replay old messages. New analyses record changed fields alongside the proposed plan. Reassigning a message moves its attached media and proposal, preserving the previous plan and the transfer history. A posted ledger entry locks the source message.

In a case, open the WhatsApp conversation and select the case filter to isolate its messages. Type and urgency filters combine across loaded pages. Load earlier messages to extend the results. Request attachments use the request creation date. Refresh links to renew temporary access to private media.

Confirm a charge in the ledger before issuing an invoice. A quote can supply terms and an agreed advance. Confirm incoming funds separately against the bank statement. The print view uses the current ledger. Save a PDF when a dated copy is needed.

The seven-day chart counts distinct open cases per due date in Muscat. Stage, upcoming deadline and confirmed payment alerts are individually opt-in and use the manager template. Claims persist across delivery failures. Review notification history before any manual follow-up.
