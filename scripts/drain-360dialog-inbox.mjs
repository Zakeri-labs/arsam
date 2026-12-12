// Pushes along calls left in pending/ (retries only run when a call arrives):
//
//   node --env-file=.env scripts/drain-360dialog-inbox.mjs https://<domain>/api/whatsapp/webhook
//
// Sends an empty signed event every 65 s, which stores nothing. Stop with Ctrl+C.
const url = process.argv[2];
const secret = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
if (!url || !/^https:\/\//.test(url) || secret.length < 24) {
  console.error('usage: node --env-file=.env scripts/drain-360dialog-inbox.mjs <webhook url> (needs WHATSAPP_WEBHOOK_SECRET)');
  process.exit(1);
}
for (;;) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': secret },
    body: JSON.stringify({ object: 'whatsapp_business_account', entry: [] }),
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  console.log(new Date().toLocaleTimeString(), res?.status ?? 'no answer');
  await new Promise(r => setTimeout(r, 65000));
}
