// Points the 360dialog number at the panel's webhook. Run once after deploying:
//
//   node --env-file=.env scripts/register-360dialog-webhook.mjs https://www.abuarsam.com/api/whatsapp/webhook
//
// Reads D360_API_KEY (or 360_DIALOG) and WHATSAPP_WEBHOOK_SECRET from the environment
// (one env file holding both, or several --env-file flags); the secret must be the
// same value the deployed site has. 360dialog starts the one-off contacts + history
// sync when the webhook is saved, so the script first proves the deployed webhook
// accepts this secret, and stops otherwise.

const url = process.argv[2];
const key = (process.env.D360_API_KEY || process.env['360_DIALOG'] || '').trim();
const secret = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();

if (!url || !/^https:\/\//.test(url)) {
  console.error('usage: node --env-file=.env scripts/register-360dialog-webhook.mjs https://<domain>/api/whatsapp/webhook');
  process.exit(1);
}
if (!key) {
  console.error('D360_API_KEY (or 360_DIALOG) is not set');
  process.exit(1);
}
if (secret.length < 24) {
  console.error('WHATSAPP_WEBHOOK_SECRET must be set (at least 24 characters, same as on the server)');
  process.exit(1);
}

const health = await fetch(url, { signal: AbortSignal.timeout(15000) }).catch(() => null);
if (!health?.ok) {
  console.error(`${url} does not answer GET with 200; deploy the webhook first`);
  process.exit(1);
}
// an empty event: stores nothing, but fails unless the site has the same secret
const probe = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': secret },
  body: JSON.stringify({ object: 'whatsapp_business_account', entry: [] }),
  redirect: 'manual',
  signal: AbortSignal.timeout(15000),
}).catch(() => null);
if (probe?.status !== 200) {
  console.error(`${url} refused a signed test call (${probe?.status ?? 'no answer'}); check WHATSAPP_WEBHOOK_SECRET on the host and that the URL does not redirect`);
  process.exit(1);
}

const res = await fetch('https://waba-v2.360dialog.io/v1/configs/webhook', {
  method: 'POST',
  headers: { 'D360-API-KEY': key, 'Content-Type': 'application/json' },
  body: JSON.stringify({ url, headers: { 'X-Webhook-Secret': secret } }),
  signal: AbortSignal.timeout(30000),
});
const text = await res.text();
// the answer echoes the headers back; never print the secret
console.log(res.status, text.split(secret).join('***'));
process.exit(res.ok ? 0 : 1);
