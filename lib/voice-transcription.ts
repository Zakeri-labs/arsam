import { trackUsage } from './office-usage';
import { supabase } from './supabase';
import { activeStarts } from './processing-settings';
import { getBlacklistKeys } from './blacklist';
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

// Some short WhatsApp recordings end at a complete packet without the Ogg end flag.
// Only modify a verified final page in the upload copy. Never alter storage or audio packets.
export async function finalizeShortOgg(audio:Blob) {
  if(audio.size>16000)return audio;
  const bytes=Buffer.from(await audio.arrayBuffer());
  let offset=0, last=-1;
  while(offset<bytes.length){
    if(offset+27>bytes.length||bytes.toString('ascii',offset,offset+4)!=='OggS'||bytes[offset+4]!==0)return audio;
    const count=bytes[offset+26];
    if(!count||offset+27+count>bytes.length)return audio;
    last=offset;
    offset+=27+count;
    for(let i=0;i<count;i++)offset+=bytes[last+27+i];
  }
  if(last<=0||offset!==bytes.length||bytes[last+5]&4||bytes[last+26+bytes[last+26]]===255)return audio;
  const checksum=()=>{
    let crc=0;
    for(let i=last;i<bytes.length;i++){
      crc^=bytes[i]<<24;
      for(let j=0;j<8;j++)crc=(crc<<1)^((crc&0x80000000)?0x04c11db7:0);
    }
    return crc>>>0;
  };
  const expected=bytes.readUInt32LE(last+22);
  bytes.writeUInt32LE(0,last+22);
  if(checksum()!==expected)return audio;
  bytes[last+5]|=4;
  bytes.writeUInt32LE(checksum(),last+22);
  return new Blob([new Uint8Array(bytes)],{type:'audio/ogg'});
}

async function convert(job: Claim, key: string, until: number, since: string) {
  const match = /^wa\/\d{4}-\d{2}\/[\w-]+\.([a-z0-9]{1,8})$/.exec(job.object_path);
  if (!match) return false;
  const { data: audio, error } = await supabase.storage.from(MEDIA_BUCKET).download(job.object_path);
  const fail=async (reason:string)=>{
    await supabase.from('whatsapp_messages').update({voice_error:reason}).eq('voice_claim',job.claim_id);
    return false;
  };
  if(error||!audio?.size)return fail('download');
  if(audio.size>25_000_000)return fail('size');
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
  const upload=extension==='ogg'?await finalizeShortOgg(audio):audio;
  form.set('file',upload.slice(0,upload.size,formats[extension]),'voice.'+extension);
  const lang = job.requested_language;
  const fixed = lang && ['fa', 'ar', 'en'].includes(lang) ? lang : null;
  for (const hint of fixed ? [fixed] : ['ar', 'fa', 'en']) form.append('languages[]', hint);
  if (audio.size>=8000 && (!fixed || fixed === 'ar')) {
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
    return fail('HTTP '+response.status);
  }
  const result = await response.json();
  await trackUsage('voice', result.usage);
  const text = typeof result?.text === 'string' ? result.text.trim() : '';
  if(!text||text.length>100000)return fail(!text?'no_speech':'output');
  const saved = await supabase.from('whatsapp_messages')
    .update({ voice_text: text, voice_error:null, voice_claim: null, voice_retry_at: null, voice_requested_language: null })
    .eq('kind', 'voice').eq('voice_claim', job.claim_id);
  return !saved.error;
}

// A manual archive request is scoped to one message. Keep the automatic
// queue cutoff and all other archived messages unchanged.
export async function transcribeArchive(id: string, language: string) {
  const since = (await activeStarts())?.voice;
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!since || !key) return new Response(null, { status: 503 });
  const { data: row, error } = await supabase.from('whatsapp_messages')
    .select('chat_key,media_path,voice_text')
    .eq('id', id).eq('kind', 'voice').lt('sent_at', since).maybeSingle();
  if (error) return new Response(null, { status: 503 });
  if (!row?.media_path || (await getBlacklistKeys({ strict: true })).has(row.chat_key))
    return new Response(null, { status: 404 });
  const reply = (transcript: string) =>
    Response.json({ transcript }, { headers: { 'Cache-Control': 'no-store' } });
  if (row.voice_text) return reply(row.voice_text);

  const claim = crypto.randomUUID();
  const until = Date.now() + 48_000;
  const locked = await supabase.from('whatsapp_messages')
    .update({ voice_claim: claim, voice_retry_at: new Date(until + 15000).toISOString() })
    .eq('id', id).eq('kind', 'voice').eq('media_path', row.media_path)
    .lt('sent_at', since).is('voice_text', null)
    .or('voice_claim.is.null,voice_retry_at.lte.' + new Date().toISOString())
    .select('id').maybeSingle();
  if (locked.error || !locked.data) return new Response(null, { status: locked.error ? 503 : 409 });
  try {
    const ok = await convert({ claim_id: claim, object_path: row.media_path, requested_language: language },
      key, until, since);
    if (ok) {
      const saved = await supabase.from('whatsapp_messages').select('voice_text')
        .eq('id', id).eq('chat_key', row.chat_key).maybeSingle();
      if (saved.data?.voice_text) return reply(saved.data.voice_text);
    }
    return new Response(null, { status: 502 });
  } catch {
    return new Response(null, { status: 502 });
  } finally {
    await supabase.from('whatsapp_messages').update({ voice_claim: null, voice_retry_at: null })
      .eq('id', id).eq('voice_claim', claim);
  }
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
