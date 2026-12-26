import { createHash, timingSafeEqual } from 'crypto';
import { supabase } from './supabase';
import { phoneKey } from './phone-key';
import { getBlacklistKeys } from './blacklist';
import { ingest, MAX_BATCH, MEDIA_BUCKET, maybeSweepOrphanMedia, uploadPathFor } from './whatsapp';
import { dialog360MediaUrl, mediaFileName, parseWebhook, type ParsedMessage } from './dialog360';

// Server side of the 360dialog webhook (see lib/dialog360.ts for the payloads).
//
// Environment:
//   D360_API_KEY             the 360dialog API key of the number (360_DIALOG is read too,
//                            but hosting dashboards may refuse a name starting with a digit)
//   WHATSAPP_WEBHOOK_SECRET  a long random string; 360dialog sends it back in the
//                            X-Webhook-Secret header (set by scripts/register-360dialog-webhook.mjs)
//
// Order of work (route.ts + lib/dialog360-inbox.ts): the raw call is saved to the
// private whatsapp-inbox bucket and answered 200 at once; messages are stored after
// that, then media files are fetched, so neither the database nor a slow download
// can make 360dialog count a call as failed.

export const DIALOG360_HOST = 'waba-v2.360dialog.io';
export const SECRET_HEADER = 'x-webhook-secret';
// Vercel refuses request bodies above 4.5 MB before our code runs; Meta keeps
// webhook payloads under 3 MB.
export const MAX_BODY_BYTES = 4.5 * 1024 * 1024;

const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // same cap as the whatsapp-media bucket
const MEDIA_TIMEOUT_MS = 15_000;
const MEDIA_BUDGET_MS = 30_000; // within the route's maxDuration, after the payloads themselves
const MEDIA_PARALLEL = 4;

export function apiKey(): string {
  return (process.env.D360_API_KEY || process.env['360_DIALOG'] || '').trim();
}

const sha256 = (v: string) => createHash('sha256').update(v).digest();

/**
 * True when the request carries the shared secret, in the X-Webhook-Secret header
 * (what the register script sets) or as ?token= (for a URL typed into the
 * 360dialog hub, which cannot add headers). Fails closed: with no secret
 * configured nothing is accepted. Hashing first makes the comparison length-safe.
 */
export function verifyWebhook(request: Request): boolean {
  const secret = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
  if (secret.length < 24) return false;
  const given = (request.headers.get(SECRET_HEADER) || new URL(request.url).searchParams.get('token') || '').trim();
  if (!given) return false;
  return timingSafeEqual(sha256(given), sha256(secret));
}

/**
 * The body as received and parsed: undefined past MAX_BODY_BYTES; payload null when
 * it is not JSON. The raw bytes are what the inbox saves before anything else.
 */
export async function readBodyLimited(request: Request): Promise<{ raw: Buffer; payload: unknown } | undefined> {
  if (Number(request.headers.get('content-length') || 0) > MAX_BODY_BYTES) return undefined;
  if (!request.body) return { raw: Buffer.alloc(0), payload: null };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    chunks.push(value);
  }
  const raw = Buffer.concat(chunks);
  try {
    return { raw, payload: JSON.parse(raw.toString('utf8')) };
  } catch {
    return { raw, payload: null };
  }
}

/**
 * GET on 360dialog with the API key. Redirects are followed by hand and only
 * within 360dialog's own host, so the key is never sent anywhere else.
 */
async function get360(url: string, key: string, deadline: number, timeout = MEDIA_TIMEOUT_MS): Promise<Response> {
  let current = url;
  for (let hops = 0; hops < 3; hops++) {
    const left = Math.min(timeout, deadline - Date.now());
    if (left <= 0) throw new Error('media time budget spent');
    const res = await fetch(current, { headers: { 'D360-API-KEY': key }, redirect: 'manual', signal: AbortSignal.timeout(left) });
    if (res.status < 300 || res.status >= 400) return res;
    const next = new URL(res.headers.get('location') || '', current);
    if (next.protocol !== 'https:' || next.hostname !== DIALOG360_HOST) throw new Error(`refused redirect to ${next.hostname}`);
    current = next.toString();
  }
  throw new Error('too many redirects');
}

// Content type from the stored extension, so the bucket's allow-list always accepts it.
const EXT_MIME: Record<string, string> = {
  opus: 'audio/opus', ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', amr: 'audio/amr',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
  mp4: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', webm: 'video/webm',
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
};

/** Downloads one media file into the private bucket; null when it is too large. */
async function storeMedia(msg: ParsedMessage, key: string, deadline: number): Promise<{ path: string; mime: string } | null> {
  if (!msg.media_id || !/^[A-Za-z0-9_.-]{1,200}$/.test(msg.media_id)) return null;
  const meta = await get360(`https://${DIALOG360_HOST}/${encodeURIComponent(msg.media_id)}`, key, deadline);
  if (!meta.ok) throw new Error(`media lookup ${meta.status}`);
  const info: any = await meta.json().catch(() => null);
  const url = typeof info?.url === 'string' ? dialog360MediaUrl(info.url) : null;
  if (!url) throw new Error('media lookup returned no usable url');
  if (Number(info?.file_size || 0) > MAX_MEDIA_BYTES) return null;

  // a large file may use whatever is left of the budget
  const file = await get360(url, key, deadline, Infinity);
  if (!file.ok) throw new Error(`media download ${file.status}`);
  if (Number(file.headers.get('content-length') || 0) > MAX_MEDIA_BYTES) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length) throw new Error('media download was empty'); // tried again later
  if (bytes.length > MAX_MEDIA_BYTES) return null;

  const sent = (msg.media_mime || info?.mime_type || file.headers.get('content-type') || '').split(';')[0].trim();
  const path = uploadPathFor(mediaFileName({ ...msg, media_mime: sent || null }));
  const mime = EXT_MIME[path.slice(path.lastIndexOf('.') + 1)] || 'application/octet-stream';
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType: mime });
  if (error) throw error;
  return { path, mime };
}

/**
 * Fetches the files of messages that were just stored, a few at a time and within
 * a time budget, and attaches them. A file that cannot be fetched leaves its
 * message as it is; the inbox shows it as "(voice without file)".
 */
export async function fetchPendingMedia(pending: ParsedMessage[], until?: number): Promise<{ attached: number; missing: number }> {
  if (!pending.length) return { attached: 0, missing: 0 };
  const key = apiKey();
  if (!key) {
    console.error('360dialog: D360_API_KEY is not set; %d media files not downloaded', pending.length);
    return { attached: 0, missing: pending.length };
  }
  // never past the invocation's own end (until), so a cut-off run does not hang mid-upload
  const deadline = Math.min(Date.now() + MEDIA_BUDGET_MS, until ?? Infinity);
  if (deadline - Date.now() < 3_000) {
    console.warn('360dialog: no time left for %d media files', pending.length);
    return { attached: 0, missing: pending.length };
  }
  // random order, so a few files that always hang cannot keep the rest from being tried
  const queue = pending.map(m => ({ m, r: Math.random() })).sort((a, b) => a.r - b.r).map(x => x.m);
  let next = 0;
  let attached = 0;
  let settled = 0; // attached, or never going to be (too large, or blacklisted)
  const worker = async () => {
    while (next < pending.length && Date.now() < deadline) {
      const msg = queue[next++];
      try {
        const stored = await storeMedia(msg, key, deadline);
        if (!stored) {
          console.warn('360dialog media not stored (too large):', msg.id);
          settled++;
          continue;
        }
        const { data, error } = await supabase
          .from('whatsapp_messages')
          .update({ media_path: stored.path, media_mime: stored.mime })
          .eq('id', msg.id)
          .is('media_path', null)
          .select('id');
        if (error) throw error;
        // no row: the number was blacklisted meanwhile; the sweep removes the file
        if (data?.length) attached++;
        settled++;
      } catch (err: any) {
        console.error('360dialog media failed:', msg.id, err?.message || err);
      }
    }
  };
  await Promise.all(Array.from({ length: MEDIA_PARALLEL }, worker));
  if (attached < pending.length) console.warn('360dialog: %d of %d media files attached', attached, pending.length);
  // files whose message was blacklisted meanwhile are cleared, at most every 30 minutes
  await maybeSweepOrphanMedia().catch(err => console.error('WhatsApp orphan sweep failed:', err?.message || err));
  return { attached, missing: pending.length - settled };
}

/** Gives a history placeholder row the type and caption its file call carries. */
async function fillPlaceholders(messages: ParsedMessage[]): Promise<void> {
  for (let i = 0; i < messages.length; i += 10) {
    await Promise.all(
      messages.slice(i, i + 10).map(async m => {
        const { error } = await supabase
          .from('whatsapp_messages')
          .update({ kind: m.kind, media_mime: m.media_mime, media_name: m.media_name, ...(m.body ? { body: m.body } : {}) })
          .eq('id', m.id)
          .eq('kind', 'other')
          .is('media_path', null);
        if (error) throw error;
      }),
    );
  }
}

/** id → media_path of the stored rows among these ids. */
async function mediaRows(ids: string[]): Promise<Map<string, string | null>> {
  const found = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('whatsapp_messages').select('id, media_path').in('id', ids.slice(i, i + 100));
    if (error) throw error;
    for (const r of data || []) found.set(r.id, r.media_path);
  }
  return found;
}

/** Names saved on the business phone, in one call. Throws so 360dialog retries the one-off sync. */
async function saveContacts(contacts: { phone: string; name: string }[], blocked: Set<string>): Promise<number> {
  const byKey = new Map<string, { chat_key: string; chat_phone: string; name: string; updated_at: string }>();
  const now = new Date().toISOString();
  for (const c of contacts) {
    const key = phoneKey(c.phone);
    if (key.length < 8 || key.length > 15 || blocked.has(key)) continue;
    byKey.set(key, { chat_key: key, chat_phone: c.phone, name: c.name, updated_at: now });
  }
  const rows = [...byKey.values()];
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await supabase.from('whatsapp_contacts').upsert(rows.slice(i, i + 1000), { onConflict: 'chat_key' });
    if (error) throw error;
  }
  return rows.length;
}

/** Best effort: the Settings status line. Never fails the webhook. */
async function touchWebhook(count: number): Promise<void> {
  const { error } = await supabase
    .from('whatsapp_sync')
    .update({ webhook_last_at: new Date().toISOString(), webhook_last_count: count })
    .eq('id', 1);
  if (error) console.error('360dialog status update failed:', error.code, error.message);
}

/**
 * Stores the messages and contacts of one webhook call and returns the messages
 * whose media still has to be fetched. Throws on a database error so 360dialog retries
 * (storing is idempotent on the message id).
 */
export async function handleWebhook(payload: unknown) {
  const { messages, contacts, dropped } = parseWebhook(payload);
  if (dropped) console.warn('360dialog: %d messages without a usable id, number, time or showable content were not stored', dropped);
  if (!messages.length && !contacts.length) return { stored: 0, skipped: 0, contacts: 0, dropped, orphans: 0, pending: [] as ParsedMessage[] };

  // strict: if the blacklist cannot be read nothing is stored and 360dialog retries
  const blocked = await getBlacklistKeys({ strict: true });
  const wanted = messages.filter(m => !blocked.has(phoneKey(m.phone)));
  // a file follow-up may not name the customer; it only completes an existing row
  const rows = wanted.filter(m => m.phone).map(m => ({
    id: m.id,
    // shown like the office agent's numbers
    phone: `+${m.phone.replace(/^\+/, '')}`,
    contact_name: m.contact_name,
    from_me: m.from_me,
    sent_at: m.sent_at,
    kind: m.kind,
    body: m.body,
    media_path: null,
    media_mime: m.media_mime,
    media_name: m.media_name,
  }));

  // Only verified live inbound webhooks may trigger automatic customer replies.
  const liveIds=new Set(wanted.filter(m=>!m.history && !m.from_me).map(m=>m.id));
  const newIds = new Set<string>();
  for (let i = 0; i < rows.length; i += MAX_BATCH) {
    const r = await ingest(rows.slice(i, i + MAX_BATCH),liveIds);
    for (const id of r.ids) newIds.add(id);
  }
  const media = wanted.filter(m => m.media_id);
  await fillPlaceholders(media.filter(m => m.history || !newIds.has(m.id)));

  const rejected = rows.length - newIds.size;
  if (rejected) console.warn('360dialog: %d messages already stored or refused', rejected);

  const savedContacts = contacts.length ? await saveContacts(contacts, blocked) : 0;
  // only messages count as "receiving"; a contacts-only sync does not
  if (wanted.length) await touchWebhook(newIds.size);

  // every file not attached yet, so a retried call tries again what failed before
  const rowsNow = await mediaRows(media.map(m => m.id));
  const pending = [...new Map(media.filter(m => rowsNow.get(m.id) === null).map(m => [m.id, m])).values()];
  // files whose message is not here yet: the call is retried, without holding up the others
  const orphans = media.filter(m => !m.phone && !rowsNow.has(m.id)).length;
  if (orphans) console.warn('360dialog: %d history files arrived before their messages', orphans);
  return { stored: newIds.size, skipped: messages.length - newIds.size, contacts: savedContacts, dropped, orphans, pending };
}
