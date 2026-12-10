import { after, NextResponse } from 'next/server';
import { fetchPendingMedia, handleWebhook, readJsonLimited, verifyWebhook } from '@/lib/dialog360-server';

// 360dialog webhook for the business WhatsApp number: customer messages, messages
// staff send from the WhatsApp Business app, the one-off history sync and saved
// contacts all land in the same inbox the office agent fills (lib/dialog360*.ts).
//
// Registered with scripts/register-360dialog-webhook.mjs, which also sets the
// X-Webhook-Secret header 360dialog sends with every call.

export const dynamic = 'force-dynamic';
// media is downloaded after the answer, within the same invocation
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!verifyWebhook(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const payload = await readJsonLimited(request);
  if (payload === undefined) {
    console.error('360dialog webhook: payload over the size limit was refused');
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }
  // malformed JSON can never succeed, so it is acknowledged rather than retried forever
  if (!payload || typeof payload !== 'object') return NextResponse.json({ ok: true, ignored: true });
  try {
    const { pending, ...result } = await handleWebhook(payload);
    // files are fetched once the messages are safely stored and 360dialog has its 200
    if (pending.length) after(() => fetchPendingMedia(pending));
    return NextResponse.json({ ok: true, ...result });
  } catch (error: any) {
    // 360dialog retries on a non-2xx answer; storing is idempotent on the message id.
    // Only the code and message are logged: details can hold message text.
    console.error('360dialog webhook failed:', error?.code, error?.message || error);
    return NextResponse.json({ error: 'store failed' }, { status: 500 });
  }
}

// health check, so the address can be opened to see it is deployed
export async function GET() {
  return NextResponse.json({ ok: true, service: 'whatsapp-webhook' });
}
