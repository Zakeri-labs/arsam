import { after, NextResponse } from 'next/server';
import { fetchPendingMedia, handleWebhook, readBodyLimited, verifyWebhook } from '@/lib/dialog360-server';
import { processSaved, retryPending, saveRaw } from '@/lib/dialog360-inbox';
import { drainWhatsAppMedia } from '@/lib/whatsapp-media';
import { supabase } from '@/lib/supabase';
import { changesOf, worthSaving } from '@/lib/dialog360';

// 360dialog webhook for the business WhatsApp number: customer messages, messages
// staff send from the WhatsApp Business app, the one-off history sync and saved
// contacts all land in the same inbox the office agent fills (lib/dialog360*.ts).
//
// 360dialog counts an answer slower than 5 seconds as failed, and the history sync
// is sent once only. So each call is first saved as it came (lib/dialog360-inbox.ts)
// and answered 200; the messages are stored right after, in after().
//
// Registered with scripts/register-360dialog-webhook.mjs, which also sets the
// X-Webhook-Secret header 360dialog sends with every call.

export const dynamic = 'force-dynamic';
// storing, retries of earlier calls and media all run after the answer, in this invocation
export const maxDuration = 60;
// Seoul, next to the Supabase project (ap-northeast-2): saving a 3 MB call takes
// milliseconds there instead of seconds from the default US region
export const preferredRegion = 'icn1';

const ANSWER_BY_MS = 3_500; // from the start of the request: answer by then even if the save is still running
const RUN_MS = 55_000; // work after the answer stops claiming new tasks by then

const sleep = (ms: number) => new Promise<'slow'>(r => setTimeout(() => r('slow'), ms));

export async function POST(request: Request) {
  const start = Date.now();
  const until = start + RUN_MS;
  if (!verifyWebhook(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = await readBodyLimited(request);
  if (body === undefined) {
    console.error('360dialog webhook: payload over the size limit was refused');
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }
  const { raw, payload } = body;
  // malformed JSON can never succeed, so it is acknowledged rather than retried forever
  if (!payload || typeof payload !== 'object') {
    console.warn('360dialog webhook: a call that is not JSON was ignored (%d bytes)', raw.length);
    return NextResponse.json({ ok: true, ignored: true });
  }
  const statuses = changesOf(payload).flatMap(c => Array.isArray(c.value?.statuses) ? c.value.statuses : []);
  if (statuses.length) after(async () => {
    for (const event of statuses) {
      if (typeof event?.id !== 'string' || !['sent', 'delivered', 'read', 'failed'].includes(event.status)) continue;
      // Late delivery receipts must not overwrite a read receipt.
      const allowed = ['accepted', 'sent'];
      if (event.status === 'read') allowed.push('delivered');
      const code = event.errors?.[0]?.code;
      const { error } = await supabase.from('office_notices').update({
        status: event.status,
        error_code: event.status === 'failed' && Number.isInteger(code) ? 'WA ' + code : null,
      }).eq('provider_id', event.id).in('status', allowed);
      if (error) console.warn('Notice status update failed');
      const reply=await supabase.from('office_replies').update({state:event.status})
        .eq('provider_id',event.id).in('state',allowed);
      if (reply.error) console.warn('Reply status update failed');
    }
  });
  // delivery statuses and empty test calls: nothing to keep, but still a chance to
  // finish calls an earlier invocation left behind
  if (!worthSaving(payload)) {
    after(async () => {
      await retryPending(until);
      await drainWhatsAppMedia(until);
    });
    return NextResponse.json({ ok: true });
  }

  // messages stored without a saved copy: if a file is still missing, try to save the
  // call now (storage may be back), so it is retried like any other
  const fetchOrQueue = async (pending: Parameters<typeof fetchPendingMedia>[0], orphans = 0) => {
    const { missing } = await fetchPendingMedia(pending, until);
    if (!missing && !orphans) return;
    await saveRaw(raw).catch(err => console.error('360dialog webhook: %d files LOST, call could not be saved:', missing + orphans, err?.message || err));
  };

  const save = saveRaw(raw).then(
    path => ({ path }),
    error => ({ error }),
  );
  const first = await Promise.race([save, sleep(Math.max(500, start + ANSWER_BY_MS - Date.now()))]);

  if (first !== 'slow' && 'error' in first) {
    // storage refused it: store the messages before answering instead. Slower than
    // 5 seconds for a big history call, but then 360dialog retries it, which is
    // better than answering 200 for something that is not stored anywhere.
    console.error('360dialog inbox save failed, storing inline:', (first.error as any)?.message || first.error);
    try {
      const { pending, ...result } = await handleWebhook(payload);
      if (pending.length) after(async () => {
        await fetchOrQueue(pending);
        await drainWhatsAppMedia(until);
      });
      // nothing is saved to retry from, so 360dialog has to send it again
      if (result.orphans) return NextResponse.json({ error: 'files before messages' }, { status: 500 });
      return NextResponse.json({ ok: true, ...result });
    } catch (err: any) {
      // Only the code and message are logged: details can hold message text.
      console.error('360dialog webhook failed:', err?.code, err?.message || err);
      return NextResponse.json({ error: 'store failed' }, { status: 500 });
    }
  }

  after(async () => {
    // a save that hangs is given up on well before the invocation ends
    let saved = first === 'slow' ? await Promise.race([save, sleep(30_000)]) : first;
    if (saved === 'slow') saved = { error: new Error('save still hanging after 33s') };
    if ('error' in saved) {
      // the slow save failed after the answer: last chance is to store it directly
      console.error('360dialog inbox save failed after answering; storing directly (history may be lost if this fails too)');
      try {
        const stored = await handleWebhook(payload);
        await fetchOrQueue(stored.pending, stored.orphans);
      } catch (err: any) {
        console.error('360dialog webhook: CALL LOST, not saved and not stored:', err?.code, err?.message || err);
      }
    } else {
      try {
        await processSaved(saved.path, until, payload);
      } catch (err: any) {
        // the saved call stays in pending/ and a later call retries it
        console.error('360dialog webhook: storing failed, kept for retry:', saved.path, err?.code, err?.message || err);
      }
    }
    await retryPending(until);
    await drainWhatsAppMedia(until);
  });
  return NextResponse.json({ ok: true, saved: true });
}

// health check, so the address can be opened to see it is deployed
export async function GET() {
  return NextResponse.json({ ok: true, service: 'whatsapp-webhook' });
}
