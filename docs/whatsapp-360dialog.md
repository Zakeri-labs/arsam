# WhatsApp Business through 360dialog

The business number (+968 9452 1746) is connected to 360dialog in coexistence mode:
the WhatsApp Business app on the phone keeps working, and 360dialog sends every
event to the panel's webhook, which stores it in «صندوق واتس‌اپ».

Webhook: `https://www.abuarsam.com/api/whatsapp/webhook`

## How a call is handled

360dialog counts an answer slower than **5 seconds** as a failure, and the history
is sent once only (360dialog keeps no copy; getting it again means re-sharing the
number through Embedded Signup). So every call goes through the private
`whatsapp-inbox` bucket (`lib/dialog360-inbox.ts`):

1. the call is saved exactly as received to `pending/`, then answered `200`
   (after 3 s at most, even if the save is still running);
2. right after, in the same invocation, its messages and contacts are stored;
3. ordinary calls are then deleted; **history originals, shapes we do not handle
   and calls with skipped messages move to `kept/`**, which nothing deletes
   automatically. A call with a file still not downloaded stays in `pending/`;
4. a call whose storing failed stays in `pending/` and is retried by later calls
   (after 5 min, 30 min, 2 h and longer, up to 8 times, then moved to `failed/` and logged loudly);
5. if storage refuses the save, the call is stored before answering instead; a
   failure there answers `500`, so 360dialog retries.

The route runs in Vercel's Seoul region (`icn1`), next to the database, so the save
takes milliseconds. Delivery-status callbacks and empty test calls are not saved.

**Raw files hold every chat as received, blacklisted numbers included** (the
blacklist only filters what goes into the inbox). The bucket is private and
service-role only.

To import a kept or failed file again, move it back to
`pending/<day>/<13-digit ms>-<12 hex>.json`; the next calls pick it up.

## What arrives

| 360dialog event | Stored as |
|---|---|
| `messages` (customer → business) | message, `from_me = false`, media downloaded |
| `smb_message_echoes` (staff reply from the Business app) | message, `from_me = true`, media downloaded |
| `history` (up to 180 days, sent **once**) | messages; a media message is first a placeholder, its file follows for recent media only (about 14 days) and is downloaded |
| `smb_app_state_sync` (contacts on the phone) | `whatsapp_contacts`, shown as the conversation name |
| delivery statuses, groups | ignored |

Reactions and system notices are skipped. Blacklisted numbers never reach the inbox
(checked in code and by the database triggers); their raw calls are in the bucket
until deleted (see above).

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
3. Run `supabase_migration_whatsapp_360dialog.sql` (done 2026-12-11) and
   `supabase_migration_whatsapp_inbox.sql` (the raw-call bucket) **before deploying**.
   Owner coordination required.
4. On the host set:
   - `D360_API_KEY`: the 360dialog key (the `.env` name `360_DIALOG` starts with a
     digit; Vercel does not accept that)
   - `WHATSAPP_WEBHOOK_SECRET`: a random string of at least 24 characters
5. Deploy (the host also needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, as for
   the rest of the panel), then open the webhook URL: it must answer `{"ok":true,...}`,
   and its `x-vercel-id` header must contain `::icn1::` (the function ran in Seoul; the
   first part is only the nearest edge). If it does not, set the project's function
   region to Seoul (icn1) in Vercel, or `"regions": ["icn1"]` in vercel.json.
   Test the save path before registering: a signed POST of a declined-history call
   (`{"event":"history","data":{"history":[{"errors":[{"code":2593109}]}]}}`) must
   answer `{"ok":true,"saved":true}` and leave one file in `kept/`, none in `pending/`.
   It stores no messages; delete that file afterwards.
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
9. Check the import: `kept/` in the `whatsapp-inbox` bucket should hold the history
   files, and `pending/` and `failed/` should be empty. `pending/` also holds calls
   whose files are still downloading; retries run when calls arrive (at most one
   pass a minute, a file again after 5 minutes, then ever longer). Delete `kept/` by hand only once
   the owner has confirmed the inbox is complete (it holds raw chats): check within
   two weeks, and clear it now and then afterwards.

## After the sync: watch `pending/` and `failed/`

Do this on the day of the sync, not later: a file's download link does not last, and
retries only run when a call arrives. On a quiet number, push them along:

```
node --env-file=.env scripts/drain-360dialog-inbox.mjs https://www.abuarsam.com/api/whatsapp/webhook
```

It sends an empty signed call every 65 seconds; stop it (Ctrl+C) once `pending/` is
empty. Nothing in the panel shows a failure, so check after 1 hour, 1 day and 3 days:
the `whatsapp-inbox` bucket (Supabase dashboard → Storage) and the Vercel logs for
`GAVE UP`, `LOST`, `360dialog media failed`, `history files arrived before their
messages` and `D360_API_KEY is not set`.

After fixing a cause, also remove the `-aN` suffix from stuck files in `pending/`, so they
are retried at once instead of after their long wait.

To retry a `failed/` file: fix the cause first, then move it to `pending/<day>/` and
remove the `-aN` suffix (with it, the file goes straight back to `failed/`), e.g.
`pending/2026-12-12/1765450000000-a1b2c3d4e5f6.json`. Keep the number, then run the
command above. Never delete from `failed/` before the owner has confirmed the inbox.
One harmless case ends up there: a file of the business's own message, without a
customer number, in a chat that is blacklisted.

Tell staff beforehand: media older than about 14 days never gets a file. It stays as
«پیام رسانه‌ای» in the inbox and can be seen on the business phone.

## Limits

- Replying from the panel is not built; staff reply in the WhatsApp Business app and
  their replies show up in the panel.
- A file that cannot be downloaded shows as «(… بدون فایل)» while its call is
  retried; after 8 attempts with no progress (spread over about a week) the call moves to
  `failed/`.
- A file over 50 MB is not stored (logged as `media not stored`); it
  exists only on the phone.
- Customers known only by a WhatsApp username (no number), and types the inbox cannot
  show (e.g. catalogue orders), are not stored; their count is logged.
- If the Windows agent keeps running on the same number, every message shows twice.
- Vercel refuses bodies over 4.5 MB before our code runs; Meta documents webhook
  payloads up to 3 MB. A larger history chunk would be lost (accepted risk).
- Leftover calls are retried only when later calls arrive (any status callback
  counts); there is no timer.
- The blacklist is read with PostgREST's default 1000-row cap; fine for a family
  list, but must be paged if it ever grows past that.

Self-check of the parser: `node --experimental-strip-types scripts/check-dialog360.mjs`
