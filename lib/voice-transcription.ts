import { trackUsage } from './office-usage';
import { supabase } from './supabase';
import { activeStarts } from './processing-settings';
import { MEDIA_BUCKET } from './whatsapp';

interface Claim {
  claim_id: string;
  object_path: string;
  requested_language: string | null;
}

const formats: Record<string, string> = {
  ogg: 'audio/ogg', mp3: 'audio/mpeg', mp4: 'audio/mp4', m4a: 'audio/mp4',
  wav: 'audio/wav', webm: 'audio/webm', flac: 'audio/flac', mpeg: 'audio/mpeg', mpga: 'audio/mpeg',
};

async function convert(job: Claim, key: string, until: number, since: string) {
  const match = /^wa\/\d{4}-\d{2}\/[\w-]+\.([a-z0-9]{1,8})$/.exec(job.object_path);
  if (!match) return false;
  const { data: audio, error } = await supabase.storage.from(MEDIA_BUCKET).download(job.object_path);
  if (error || !audio?.size || audio.size > 25_000_000) return false;
  const header = await audio.slice(0, 4).text();
  const extension = header === 'OggS' ? 'ogg' : match[1];
  if (!Object.hasOwn(formats, extension)) return false;

  // A blacklist change removes the row. Check again after downloading the media.
  const current = await supabase.from('whatsapp_messages').select('id')
    .eq('voice_claim', job.claim_id).eq('media_path', job.object_path).maybeSingle();
  if (current.error) return false;
  if (!current.data) return true;
  if ((await activeStarts())?.voice !== since) return false;

  const form = new FormData();
  form.set('model', 'gpt-transcribe');
  form.set('file', audio.slice(0, audio.size, formats[extension]), 'voice.' + extension);
  const lang = job.requested_language;
  const fixed = lang && ['fa', 'ar', 'en'].includes(lang) ? lang : null;
  for (const hint of fixed ? [fixed] : ['ar', 'fa', 'en']) form.append('languages[]', hint);
  if (!fixed || fixed === 'ar') {
    const arabic = 'رسالة صوتية لمكتب خدمات في سلطنة عمان، باللهجة الخليجية أو العربية الفصحى.';
    form.set('prompt', fixed ? arabic : 'پیام صوتی فارسی، عربی یا انگلیسی برای دفتر خدمات در عمان. ' + arabic);
    const terms = ['تأشيرة', 'الإقامة', 'جواز السفر', 'ريال عماني', 'مسقط', 'رضا'];
    for (const term of terms.concat(fixed ? ['تجديد التأشيرة'] : ['ویزا', 'تمدید'])) form.append('keywords[]', term);
  }
  const timeout = until - Date.now() - 4000;
  if (timeout < 1000) return false;
  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form,
    redirect: 'error', signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    console.error('Voice transcription HTTP status', response.status);
    return false;
  }
  const result = await response.json();
  await trackUsage('voice', result.usage);
  const text = typeof result?.text === 'string' ? result.text.trim() : '';
  if (!text || text.length > 100000) return false;
  const saved = await supabase.from('whatsapp_messages')
    .update({ voice_text: text, voice_claim: null, voice_retry_at: null, voice_requested_language: null })
    .eq('kind', 'voice').eq('voice_claim', job.claim_id);
  return !saved.error;
}

// Do not fail a webhook after the message has been stored. Failed claims expire
// in Postgres and become eligible for the next pass, up to three attempts.
export async function drainVoices(until: number, firstStart?: string | null): Promise<boolean> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) return true;
  try {
    for (let n = 0; n < 3 && until - Date.now() > 20_000; n++) {
      const since = n === 0 && firstStart !== undefined ? firstStart : (await activeStarts())?.voice;
      if (!since) return true;
      const { data, error } = await supabase.rpc('claim_whatsapp_voice', { since_at: since }).maybeSingle();
      if (error) throw new Error();
      if (!data) return true;
      if (!await convert(data as Claim, key, until, since)) return false;
    }
    return true;
  } catch {
    console.error('Voice processing failed; check queue and server configuration');
    return false;
  }
}
