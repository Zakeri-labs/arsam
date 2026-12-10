# WhatsApp Business through 360dialog

The business number (+968 9452 1746) is connected to 360dialog in coexistence mode:
the WhatsApp Business app on the phone keeps working, and 360dialog sends every
event to the panel's webhook, which stores it in «صندوق واتس‌اپ».

Webhook: `https://www.abuarsam.com/api/whatsapp/webhook`

## What arrives

| 360dialog event | Stored as |
|---|---|
| `messages` (customer → business) | message, `from_me = false`, media downloaded |
| `smb_message_echoes` (staff reply from the Business app) | message, `from_me = true`, media downloaded |
| `history` (up to 180 days, sent **once**) | messages; files are not downloaded (Meta's links have expired) |
| `smb_app_state_sync` (contacts on the phone) | `whatsapp_contacts`, shown as the conversation name |
| delivery statuses, groups | ignored |

Reactions and system notices are skipped. Blacklisted numbers are never stored
(checked in code and by the database triggers).

## Rollout (in this order)

Per 360dialog's docs the history and contacts sync starts when the webhook is saved
(or with «Sync now» under "Sync contacts and history" in the Client Hub), and is sent
only once: 360dialog keeps no copy. The hub gives 7 days from connecting the number;
the docs say to do it within 24 hours of onboarding, so the sooner the better.
Everything below must be done **before** step 6.

1. Fill the blacklist in Settings («لیست سیاه شماره‌ها») with every private number,
   with its country code. History brings every 1:1 chat of the last 180 days.
2. Decide on the office Windows agent: if it reads the same number, stop it
   (`remove-task`). Both together store every message twice (different ids).
3. Run `supabase_migration_whatsapp_360dialog.sql` (after the two earlier WhatsApp
   migrations). Owner coordination required.
4. On the host set:
   - `D360_API_KEY`: the 360dialog key (the `.env` name `360_DIALOG` starts with a
     digit; Vercel does not accept that)
   - `WHATSAPP_WEBHOOK_SECRET`: a random string of at least 24 characters
5. Deploy, then open the webhook URL: it must answer `{"ok":true,...}`.
6. Register with the secret header (do **not** paste the bare URL into the hub; it
   would be refused without the secret):

   ```
   node --env-file=.env scripts/register-360dialog-webhook.mjs https://www.abuarsam.com/api/whatsapp/webhook
   ```

   The script first checks that the deployed site accepts the secret, then registers.
   Only if it has to be typed into the 360dialog hub instead, use
   `https://www.abuarsam.com/api/whatsapp/webhook?token=<WHATSAPP_WEBHOOK_SECRET>`
   (the secret then also sits in request logs; prefer the script).
7. If the history has not arrived within a few minutes, press «Sync now» in the hub.
8. Send a test message to the number; Settings shows «آخرین دریافت».

## Limits

- Replying from the panel is not built; staff reply in the WhatsApp Business app and
  their replies show up in the panel.
- A live file that cannot be downloaded within the time budget shows as
  «(… بدون فایل)»; it is not retried.
- Customers known only by a WhatsApp username (no number), and types the inbox cannot
  show (e.g. catalogue orders), are not stored; their count is logged.
- If the Windows agent keeps running on the same number, every message shows twice.
- Vercel refuses bodies over 4.5 MB; Meta keeps webhook payloads under 3 MB.

Self-check of the parser: `node --experimental-strip-types scripts/check-dialog360.mjs`
