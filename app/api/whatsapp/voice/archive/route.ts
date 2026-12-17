import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth-check';
import { getBlacklistKeys } from '@/lib/blacklist';
import { activeStarts } from '@/lib/processing-settings';

const range = z.object({ chat: z.string().min(1).max(200), from: z.string().date(), to: z.string().date() });

export async function GET(request: Request) {
  const denied = await requireAdmin(['requests', 'customers']);
  if (denied) return denied;
  const input = range.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!input.success || input.data.from > input.data.to) return new Response(null, {status: 400});
  const {chat, from, to} = input.data;
  const since = (await activeStarts())?.voice;
  if (!since) return new Response(null, {status: 503});
  if ((await getBlacklistKeys({strict:true})).has(chat)) return new Response(null,{status:404});
  const end = Date.parse(to + 'T00:00:00+04:00') + 86400000;
  const {data,error} = await supabase.from('whatsapp_messages')
    .select('id,sent_at,from_me').eq('chat_key',chat).eq('kind','voice')
    .is('voice_text',null).not('media_path','is',null)
    .gte('sent_at',from+'T00:00:00+04:00').lt('sent_at',new Date(Math.min(end,Date.parse(since))).toISOString())
    .order('sent_at',{ascending:false}).order('id').limit(101);
  if (error) return new Response(null,{status:503});
  return Response.json({rows:data.slice(0,100),more:data.length>100},{headers:{'Cache-Control':'no-store'}});
}
