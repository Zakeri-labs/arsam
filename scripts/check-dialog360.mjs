// Self-check for lib/dialog360.ts. Run: node --experimental-strip-types scripts/check-dialog360.mjs
import assert from 'node:assert';
import { parseWebhook, dialog360MediaUrl, mediaFileName, worthSaving, isOneOff } from '../lib/dialog360.ts';

const envelope = (field, value) => ({ object: 'whatsapp_business_account', entry: [{ id: 'WABA', changes: [{ field, value }] }] });

// 1. inbound text + voice, name taken from contacts; statuses ignored
{
  const { messages, contacts } = parseWebhook(envelope('messages', {
    messaging_product: 'whatsapp',
    contacts: [{ wa_id: '96891234567', profile: { name: 'Ali' } }],
    messages: [
      { from: '96891234567', id: 'wamid.A', timestamp: '1765350000', type: 'text', text: { body: ' سلام ' } },
      { from: '96891234567', id: 'wamid.B', timestamp: '1765350060', type: 'audio', audio: { id: '111', mime_type: 'audio/ogg; codecs=opus', voice: true } },
    ],
    statuses: [{ id: 'wamid.X', status: 'read' }],
  }));
  assert.equal(messages.length, 2);
  assert.deepEqual(contacts, []);
  const [t, v] = messages;
  assert.equal(t.phone, '96891234567');
  assert.equal(t.from_me, false);
  assert.equal(t.contact_name, 'Ali');
  assert.equal(t.kind, 'text');
  assert.equal(t.body, 'سلام');
  assert.equal(t.sent_at, new Date(1765350000 * 1000).toISOString());
  assert.equal(v.kind, 'voice');
  assert.equal(v.media_id, '111');
  assert.equal(v.body, null);
  assert.equal(v.history, false);
}

// 2. echo from the WhatsApp Business app: customer is the recipient, from_me true
{
  const { messages } = parseWebhook(envelope('smb_message_echoes', {
    message_echoes: [{ from: '96894521746', to: '989123456789', id: 'wamid.E', timestamp: '1765350100', type: 'image', image: { id: '222', mime_type: 'image/jpeg', caption: 'قرارداد' } }],
  }));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].phone, '989123456789');
  assert.equal(messages[0].from_me, true);
  assert.equal(messages[0].kind, 'image');
  assert.equal(messages[0].body, 'قرارداد');
}

// 3. history in 360dialog's { event, data } envelope; direction from the thread id
{
  const { messages } = parseWebhook({
    id: 'EV', event: 'history',
    data: { history: [{ metadata: { phase: 0 }, threads: [{ id: '96891234567', messages: [
      { from: '96891234567', id: 'h1', timestamp: '1700000000', type: 'text', text: { body: 'hi' } },
      { from: '96894521746', to: '96891234567', id: 'h2', timestamp: '1700000100', type: 'document', document: { id: '333', filename: 'a.pdf', mime_type: 'application/pdf' } },
      { from: '96891234567', id: 'h3', timestamp: '1700000200', type: 'unsupported' },
    ] }] }] },
  });
  assert.equal(messages.length, 2);
  assert.equal(messages[0].from_me, false);
  assert.equal(messages[1].from_me, true);
  assert.equal(messages[1].phone, '96891234567');
  assert.equal(messages[1].media_name, 'a.pdf');
  assert.ok(messages.every(m => m.history));
}

// 4. history declined: an error, no messages
assert.deepEqual(parseWebhook({ event: 'history', data: { history: [{ errors: [{ code: 2593109 }] }] } }).messages, []);

// 5. contacts sync, removals skipped
{
  const { contacts } = parseWebhook({ event: 'smb_app_state_sync', data: { state_sync: [
    { type: 'contact', contact: { full_name: 'Sara K', phone_number: '96899998888' }, action: 'add' },
    { type: 'contact', contact: { first_name: 'Reza', phone_number: '989121112233' }, action: 'add' },
    { type: 'contact', contact: { full_name: 'Gone', phone_number: '96811112222' }, action: 'remove' },
  ] } });
  assert.deepEqual(contacts, [{ phone: '96899998888', name: 'Sara K' }, { phone: '989121112233', name: 'Reza' }]);
}

// 6. location becomes text; reactions skipped; bad messages dropped and counted
{
  const { messages, dropped } = parseWebhook(envelope('messages', { messages: [
    { from: '96891234567', id: 'L', timestamp: '1765350000', type: 'location', location: { latitude: 23.58, longitude: 58.4, name: 'Office' } },
    { from: '96891234567', id: 'R', timestamp: '1765350000', type: 'reaction', reaction: { emoji: '👍', message_id: 'wamid.A' } },
    { from: '96891234567', id: 'R2', timestamp: '1765350000', type: 'reaction', reaction: { emoji: '', message_id: 'wamid.A' } },
    { from: '96891234567', id: '', timestamp: '1765350000', type: 'text', text: { body: 'no id' } },
    { from: '96891234567', id: 'T', timestamp: 'x', type: 'text', text: { body: 'bad time' } },
    { from: '96891234567', id: 'O', timestamp: '1765350000', type: 'order', order: { catalog_id: '1' } },
  ] }));
  assert.deepEqual(messages.map(m => m.id), ['L']);
  assert.equal(messages[0].kind, 'text');
  assert.equal(dropped, 3); // no id, bad time, an order the inbox cannot show; reactions are skipped, not counted
  assert.match(messages[0].body, /Office .*maps\.google\.com\/\?q=23\.58,58\.4/);
}

// 7. junk payloads
for (const p of [null, {}, { entry: 'x' }, { entry: [{ changes: [{ field: 'messages', value: null }] }] }, { event: 'history', data: null }]) {
  assert.deepEqual(parseWebhook(p), { messages: [], contacts: [], dropped: 0 });
}

// 8. media URL: only Meta's CDN, rewritten to 360dialog, escaped slashes undone
assert.equal(
  dialog360MediaUrl('https:\\/\\/lookaside.fbsbx.com\\/whatsapp_business\\/attachments\\/?mid=1&ext=2&hash=h'),
  'https://waba-v2.360dialog.io/whatsapp_business/attachments/?mid=1&ext=2&hash=h',
);
for (const bad of ['https://evil.example/whatsapp_business/attachments/?mid=1', 'http://lookaside.fbsbx.com/x', 'https://lookaside.fbsbx.com.evil.io/x', 'nonsense']) {
  assert.equal(dialog360MediaUrl(bad), null, bad);
}

// 9. file names for storage
assert.equal(mediaFileName({ media_name: 'contract.pdf', media_mime: null, kind: 'document' }), 'contract.pdf');
assert.equal(mediaFileName({ media_name: null, media_mime: 'audio/ogg; codecs=opus', kind: 'voice' }), 'voice.ogg');
assert.equal(mediaFileName({ media_name: 'noext', media_mime: 'text/html', kind: 'document' }), 'document.bin');

// 10. what the inbox saves first, and what it keeps after import
{
  const statuses = envelope('messages', { statuses: [{ id: 'x', status: 'read' }] });
  const inbound = envelope('messages', { messages: [{ from: '96891234567', id: 'a', timestamp: '1', type: 'text', text: { body: 'x' } }] });
  const history = { event: 'history', data: { history: [] } };
  const contacts = { event: 'smb_app_state_sync', data: { state_sync: [] } };
  const echo = envelope('smb_message_echoes', { message_echoes: [] });
  const unknown = { something: 'new' };
  assert.equal(worthSaving(statuses), false);
  assert.equal(worthSaving({ object: 'whatsapp_business_account', entry: [] }), false); // register-script probe
  for (const p of [inbound, history, contacts, echo, unknown]) assert.equal(worthSaving(p), true);
  assert.equal(isOneOff(inbound), false);
  assert.equal(isOneOff(echo), false);
  assert.equal(isOneOff(contacts), false); // repeats when contacts change
  for (const p of [history, unknown, envelope('history', { history: [] }), envelope('account_update', {})]) assert.equal(isOneOff(p), true);
  assert.equal(worthSaving(envelope('account_update', {})), true);
  // an error-only messages change carries nothing to store
  assert.equal(worthSaving(envelope('messages', { errors: [{ code: 1 }] })), false);
}

console.log('dialog360 ok');

// 11. history media: placeholder first, the file in a later call
{
  const at = { id: 'wamid.P', timestamp: '1765350000' };
  const history = value => parseWebhook(envelope('history', { metadata: { display_phone_number: '968 9452 1746' }, ...value }));
  const [p] = history({ history: [{ threads: [{ id: '96891234567', messages: [{ ...at, from: '96891234567', type: 'media_placeholder' }] }] }] }).messages;
  assert.equal(p.kind, 'other');
  assert.equal(p.media_id, null);
  const image = { ...at, type: 'image', image: { id: '555', mime_type: 'image/jpeg' } };
  const [inbound] = history({ messages: [{ ...image, from: '96891234567' }] }).messages;
  assert.deepEqual([inbound.id, inbound.phone, inbound.from_me, inbound.media_id, inbound.history], ['wamid.P', '96891234567', false, '555', true]);
  const [echo] = history({ message_echoes: [{ ...image, from: '96894521746', to: '96891234567' }] }).messages;
  assert.deepEqual([echo.phone, echo.from_me], ['96891234567', true]);
  // ours, without "to": still parsed, so the placeholder can be completed by id
  const [ours] = history({ messages: [{ ...image, from: '96894521746' }] }).messages;
  assert.deepEqual([ours.phone, ours.from_me, ours.media_id], ['', true, '555']);
}

console.log('dialog360 history media ok');
