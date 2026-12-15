import { timingSafeEqual, createHash } from 'node:crypto';
import { after } from 'next/server';
import { supabase } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth-check';
import { drainWhatsAppMedia } from '@/lib/whatsapp-media';
import { documentStart, voiceStart } from '@/lib/whatsapp';
import { drainVoices } from '@/lib/voice-transcription';

export const maxDuration = 60;
const empty = (status: number) => new Response(null, { status });

// Optional scheduled recovery for recordings and documents left pending when no new webhook arrives.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const hash = (s: string) => createHash('sha256').update(s).digest();
  if (!secret || !timingSafeEqual(hash(request.headers.get('authorization') || ''), hash('Bearer ' + secret))) {
    return empty(401);
  }
  if (!voiceStart() && !documentStart()) return empty(503);
  return empty(await drainWhatsAppMedia(Date.now() + 53000) ? 204 : 503);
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
  if (!data) return empty(409);
  after(async () => { await drainVoices(Date.now() + 50_000); });
  return empty(204);
}
