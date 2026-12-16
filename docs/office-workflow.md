# Office workflow rollout

Merge the processing settings change first. Apply `supabase_migration_office.sql` after the sync, blacklist, transcription, document and processing settings migrations. Keep the OpenAI and 360dialog credentials and a random `CRON_SECRET` on the server.

The production office cron checks for an explicitly armed release every three minutes. When armed and all three start times are empty, it sets them once to the database clock in one transaction. The normal media cron runs every five minutes. The inbox webhook also starts processing. No customer message is sent by the case automation. The optional private manager digest requires an approved body template with one text parameter and a separate recipient number confirmed in Settings. Only counts go into the report.

The general manager can change processing times, enable or stop conversation analysis and configure the private report from Settings. Changing settings before activation cancels the pending activation. Turning off analysis stops new case analysis. Voice and document processing have independent switches. Existing results persist. Text and extracted summaries for eligible conversations may be sent to OpenAI, including up to 15 preceding messages and up to 20 open case summaries for that number within the permitted period.

## Daily use

Open Requests for the ranked call list. Expand a card to review the summary, add dated steps, open the source chat or linked documents, and inspect the ledger. Editing the plan manually preserves the steps, next action and commercial classification against later automated updates. The existing request editor still controls completion. Private document links expire after five minutes. Reopen the card to obtain new links.

The ledger uses integer baisa and Omani rials. Billing suggestions come from staff voice notes and incoming receipt images. An operator must verify the amount and reference and confirm each entry. Duplicate references within a transaction type, repeated source messages and identical linked receipt files are rejected. A case with ledger entries cannot be deleted. Staff should mark it completed instead.

The report covers 30 days of WhatsApp traffic. A run of customer messages counts as one waiting turn until a staff response. The staffing estimate uses message volume and the per-person capacity configured by the manager. It excludes phone and walk-in demand. Staff attribution covers logged panel edits and financial entries. The shared WhatsApp number does not identify individual typists.

## Operational checks

Run `node scripts/check-office.mjs` with the isolated PGlite dependency described in that file. Verify the three timestamps in Settings after production deployment. With a synthetic customer, create a request, continue it, review the dates, upload a sample receipt and verify the proposed entry. Avoid posting test data to a real ledger. Delayed analyses retry after five minutes, up to three claims. If service access fails, look for messages with three attempts, an expired retry time and no matching office link. Regular phone calls need a separate telephony provider or an authorized device integration. No telephone event source is configured.

## Manager diagnostics

Apply `supabase_migration_office_monitoring.sql` after the office migration. Superadmins can send one test per clock minute to the saved number after confirming it, even with scheduled reports off. The API accepts only the saved configuration revision. Accepted indicates provider acceptance. Delivery and read status depend on callbacks. Review failed or uncertain deliveries before sending another test.

The optional overdue alert requires both report switches. Every office cron run checks open unfinished steps against the Muscat calendar, including at midnight. The first run includes existing overdue dates. Each case and due date is reserved once before sending, even on a network timeout, to prevent duplicate sends. The template contains only a count.

The monitor shows up to 50 expired failures and the last 50 notices. Retrying a failed stage queues it for the next worker run with a fresh attempt budget. Disabled stages, earlier messages, blocked numbers, finished work and active leases are excluded. Retrying document extraction does not overwrite case edits or post ledger entries.
