import { createHash, timingSafeEqual } from 'node:crypto';
import { supabase } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth-check';
import { MEDIA_BUCKET, voiceStart } from '@/lib/whatsapp';

// Dedicated worker credential. The desktop upload token must never grant read access.
function authorized(request: Request) {
  const secret = process.env.WHATSAPP_VOICE_TOKEN?.trim();
  if (!secret || secret.length < 32) return false;
  const hash = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(request.headers.get('authorization') || ''), hash('Bearer ' + secret));
}

const empty = (status: number) => new Response(null, { status });

export async function POST(request: Request) {
  if (!authorized(request)) return empty(401);
  const since = voiceStart();
  if (!since) return empty(503);
  try {
    const { data, error } = await supabase.rpc('claim_whatsapp_voice', {
      since_at: since,
    }).maybeSingle();
    if (error) return empty(503);
    if (!data) return empty(204);
    const job = data as { claim_id: string; object_path: string; requested_language: string | null };
    if (!/^wa\/[0-9]{4}-[0-9]{2}\/[\w-]+\.[a-z0-9]{1,8}$/.test(job.object_path)) return empty(422);
    const signed = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(job.object_path, 120);
    if (!signed.data?.signedUrl) return empty(503);
    return Response.json({ claim: job.claim_id, language: job.requested_language, url: signed.data.signedUrl }, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return empty(503);
  }
}

export async function PATCH(request: Request) {
  if (!authorized(request)) return empty(401);
  const body = await request.json().catch(() => null);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text || text.length > 100000 || typeof body?.claim !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.claim)) return empty(400);
  try {
    const { data, error } = await supabase.from('whatsapp_messages')
      .update({ voice_text: text, voice_requested_language: null, voice_claim: null, voice_retry_at: null })
      .eq('kind', 'voice').eq('voice_claim', body.claim)
      .select('id').maybeSingle();
    if (error) return empty(503);
    return empty(data ? 204 : 409);
  } catch {
    return empty(503);
  }
}

// Keep any prior transcript visible during reprocessing. A delayed worker cannot save
// after this update because the old claim is cleared atomically.
export async function PUT(request: Request) {
  const denied = await requireAdmin(['requests', 'customers']);
  if (denied) return denied;
  const since = voiceStart();
  if (!since) return empty(503);
  const body = await request.json().catch(() => null);
  if (typeof body?.id !== 'string' || !body.id || body.id.length > 200) return empty(400);
  if (!['auto', 'fa', 'ar', 'en'].includes(body.language)) return empty(400);
  const query = supabase.from('whatsapp_messages')
    .update({ voice_attempts: 0, voice_retry_at: null, voice_claim: null, voice_requested_language: body.language })
    .eq('id', body.id).eq('kind', 'voice')
    .not('media_path', 'is', null).gte('sent_at', since);
  if (body.retry === true) {
    query.gte('voice_attempts', 3).lte('voice_retry_at', new Date().toISOString());
  } else {
    query.not('voice_text', 'is', null).is('voice_requested_language', null).is('voice_claim', null);
  }
  const { data, error } = await query.select('id').maybeSingle();
  if (error) return empty(503);
  return empty(data ? 204 : 409);
}
