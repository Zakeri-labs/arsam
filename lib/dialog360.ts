// 360dialog (WhatsApp Business API) webhook → the office WhatsApp inbox.
//
// The business number runs in coexistence: the WhatsApp Business app on the phone
// keeps working, and 360dialog forwards to our webhook
//   - messages             customer → business (Cloud API envelope)
//   - smb_message_echoes   what staff send from the WhatsApp Business app
//   - history              up to 180 days of earlier chats, once, right after onboarding
//   - smb_app_state_sync   the phone's saved contacts (names)
// Delivery statuses and anything else are ignored.
//
// This file only parses; it has no database or network access, so it can be
// checked on its own (scripts/check-dialog360.mjs). Messages come out in the same
// shape the Windows agent posts, and are stored through lib/whatsapp.ts ingest(),
// so the blacklist guard and the inbox screen treat both sources the same way.

export interface ParsedMessage {
  id: string;
  phone: string;
  contact_name: string | null;
  from_me: boolean;
  sent_at: string;
  kind: string;
  body: string | null;
  media_id: string | null; // 360dialog media id, downloaded before storing
  media_mime: string | null;
  media_name: string | null;
  history: boolean; // from the one-off history sync (media there is usually expired)
}

export interface ParsedContact {
  phone: string;
  name: string;
}

export interface ParsedWebhook {
  messages: ParsedMessage[];
  contacts: ParsedContact[];
  dropped: number; // messages with no usable id, number, time or content (logged by the caller)
}

interface Change {
  field: string;
  value: any;
}

const MEDIA_KIND: Record<string, string> = {
  image: 'image',
  video: 'video',
  document: 'document',
  sticker: 'sticker',
  audio: 'voice',
};

const SKIP_TYPES = new Set(['unsupported', 'system', 'request_welcome', 'reaction', 'ephemeral', 'revoke', 'edit']);

const s = (v: unknown, max = 20000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * The (field, value) pairs of a payload. 360dialog uses Meta's envelope
 * { object, entry: [{ changes: [{ field, value }] }] } for live events and its own
 * { event, data } envelope for some coexistence events (history, smb_app_state_sync).
 */
export function changesOf(payload: any): Change[] {
  const out: Change[] = [];
  if (Array.isArray(payload?.entry)) {
    for (const entry of payload.entry) {
      for (const ch of Array.isArray(entry?.changes) ? entry.changes : []) {
        if (typeof ch?.field === 'string' && ch.value && typeof ch.value === 'object') out.push({ field: ch.field, value: ch.value });
      }
    }
  } else if (typeof payload?.event === 'string' && payload.data && typeof payload.data === 'object') {
    out.push({ field: payload.event, value: payload.data });
  }
  return out;
}

/** True for calls worth saving: anything but delivery-status-only callbacks and empty test calls. */
export function worthSaving(payload: any): boolean {
  if (Array.isArray(payload?.entry) && payload.entry.length === 0) return false; // empty test call
  const changes = changesOf(payload);
  if (!changes.length) return true; // a shape we do not know: keep it rather than lose it
  return changes.some(c => c.field !== 'messages' || (Array.isArray(c.value?.messages) && c.value.messages.length > 0));
}

const HANDLED_FIELDS = new Set(['messages', 'smb_message_echoes', 'history', 'smb_app_state_sync']);

/**
 * Calls whose original is kept after import: the one-off history, and any shape or
 * field we do not handle (so it is not lost if it turns out to matter). Contacts
 * syncs repeat whenever the phone's contacts change, so they are not kept.
 */
export function isOneOff(payload: any): boolean {
  const changes = changesOf(payload);
  return !changes.length || changes.some(c => c.field === 'history' || !HANDLED_FIELDS.has(c.field));
}

/** Text shown for a message: its text, caption, or a short stand-in for non-media types. */
function bodyOf(m: any): string | null {
  const type = s(m?.type, 40);
  const part = m?.[type];
  switch (type) {
    case 'text':
      return s(part?.body) || null;
    case 'image':
    case 'video':
    case 'document':
    case 'audio':
    case 'sticker':
      return s(part?.caption) || null;
    case 'button':
      return s(part?.text) || null;
    case 'interactive':
      return s(part?.button_reply?.title) || s(part?.list_reply?.title) || null;
    case 'location': {
      const lat = Number(part?.latitude);
      const lng = Number(part?.longitude);
      const place = [s(part?.name, 200), s(part?.address, 300)].filter(Boolean).join(' - ');
      if (Number.isFinite(lat) && Number.isFinite(lng)) return `📍 ${place ? `${place} ` : ''}https://maps.google.com/?q=${lat},${lng}`;
      return place ? `📍 ${place}` : null;
    }
    case 'contacts': {
      const names = (Array.isArray(part) ? part : [])
        .map((c: any) => [s(c?.name?.formatted_name, 120), s(c?.phones?.[0]?.phone, 40)].filter(Boolean).join(' '))
        .filter(Boolean);
      return names.length ? `👤 ${names.join('، ')}` : null;
    }
    default:
      return null;
  }
}

const BAD = 'bad' as const;

// followUp: the separate history call that carries a placeholder's file. The row is
// matched by id, so it is usable even when the call does not say whose chat it is.
function toMessage(m: any, phone: string, fromMe: boolean, name: string | null, history: boolean, followUp = false): ParsedMessage | null | typeof BAD {
  const type = s(m?.type, 40);
  // notices with nothing to show (unsupported content, number changes, first-open pings),
  // and reactions, which would replace the real last message in the conversation list
  if (SKIP_TYPES.has(type)) return null;
  const id = s(m?.id, 200);
  const seconds = Number(m?.timestamp);
  // e.g. a user known only by a WhatsApp username, with no number to file the chat under
  if (!id || (!phone && !followUp) || !Number.isFinite(seconds) || seconds <= 0) return BAD;
  const media = MEDIA_KIND[type] ? m[type] : null;
  const body = bodyOf(m);
  // history lists a media message without its file first; the file may follow
  const placeholder = type === 'media_placeholder';
  // a type the inbox cannot show (e.g. an order): counted and logged, not silently lost
  if (!media && !body && !placeholder) return BAD;
  return {
    id,
    phone,
    contact_name: name,
    from_me: fromMe,
    sent_at: new Date(seconds * 1000).toISOString(),
    // location, contact cards and button replies are shown as their text
    kind: MEDIA_KIND[type] || (placeholder ? 'other' : 'text'),
    body,
    media_id: s(media?.id, 200) || null,
    media_mime: s(media?.mime_type, 100) || null,
    media_name: s(media?.filename, 200) || null,
    history,
  };
}

/** Everything the inbox keeps from one webhook call. */
export function parseWebhook(payload: any): ParsedWebhook {
  const messages: ParsedMessage[] = [];
  const contacts: ParsedContact[] = [];
  let dropped = 0;
  const add = (msg: ParsedMessage | null | typeof BAD) => {
    if (msg === BAD) dropped++;
    else if (msg) messages.push(msg);
  };
  for (const { field, value } of changesOf(payload)) {
    if (field === 'messages') {
      // customer → business; names come from the "contacts" list next to the messages
      const names = new Map<string, string>();
      for (const c of Array.isArray(value.contacts) ? value.contacts : []) {
        const wa = s(c?.wa_id, 40);
        const n = s(c?.profile?.name, 120);
        if (wa && n) names.set(wa, n);
      }
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        const from = s(m?.from, 40);
        add(toMessage(m, from, false, names.get(from) ?? null, false));
      }
    } else if (field === 'smb_message_echoes') {
      // sent by staff from the WhatsApp Business app: the customer is the recipient
      for (const m of Array.isArray(value.message_echoes) ? value.message_echoes : []) {
        add(toMessage(m, s(m?.to, 40), true, null, false));
      }
    } else if (field === 'history') {
      // files of placeholder messages arrive on their own, as messages or echoes
      const business = s(value.metadata?.display_phone_number, 40).replace(/\D/g, '');
      for (const m of Array.isArray(value.message_echoes) ? value.message_echoes : []) {
        add(toMessage(m, s(m?.to, 40), true, null, true, true));
      }
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        const from = s(m?.from, 40);
        const fromMe = !!business && from.replace(/\D/g, '') === business;
        // without our own number the direction is unknown: only complete an existing row
        add(toMessage(m, !business ? '' : fromMe ? s(m?.to, 40) : from, fromMe, null, true, true));
      }
      for (const chunk of Array.isArray(value.history) ? value.history : []) {
        for (const thread of Array.isArray(chunk?.threads) ? chunk.threads : []) {
          const customer = s(thread?.id, 40);
          for (const m of Array.isArray(thread?.messages) ? thread.messages : []) {
            // the customer's own messages have from = the customer; everything else is the business
            const fromMe = s(m?.from, 40) !== customer;
            add(toMessage(m, customer, fromMe, null, true));
          }
        }
      }
    } else if (field === 'smb_app_state_sync') {
      for (const item of Array.isArray(value.state_sync) ? value.state_sync : []) {
        if (item?.type !== 'contact' || s(item?.action, 20) === 'remove') continue;
        const phone = s(item?.contact?.phone_number, 40);
        const name = s(item?.contact?.full_name, 120) || s(item?.contact?.first_name, 120);
        if (phone && name) contacts.push({ phone, name });
      }
    }
  }
  return { messages, contacts, dropped };
}

/**
 * The download address for a Meta media URL: 360dialog proxies Meta's CDN, so the
 * host is swapped for waba-v2.360dialog.io and the path and query are kept. Only
 * Meta's own CDN host is accepted, so the API key is never sent anywhere else.
 */
export function dialog360MediaUrl(metaUrl: string): string | null {
  let u: URL;
  try {
    u = new URL(metaUrl.replace(/\\\//g, '/'));
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'lookaside.fbsbx.com') return null;
  return `https://waba-v2.360dialog.io${u.pathname}${u.search}`;
}

/** File name for a downloaded media file, so uploadPathFor picks a safe extension. */
export function mediaFileName(msg: Pick<ParsedMessage, 'media_name' | 'media_mime' | 'kind'>): string {
  if (msg.media_name && /\.[A-Za-z0-9]{1,8}$/.test(msg.media_name)) return msg.media_name;
  const mime = (msg.media_mime || '').split(';')[0].trim().toLowerCase();
  const ext: Record<string, string> = {
    'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
    'video/mp4': 'mp4', 'video/3gpp': '3gp',
    'application/pdf': 'pdf',
  };
  return `${msg.kind}.${ext[mime] || 'bin'}`;
}
