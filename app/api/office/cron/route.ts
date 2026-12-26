import { replyNext } from '@/lib/case-replies';
import { summarizeNext } from '@/lib/voice-summary';
import { dailyPush } from '@/lib/office-push';
import { timingSafeEqual, createHash } from 'node:crypto';
import { supabase } from '@/lib/supabase';
import { digest } from '@/lib/office-data';
import { analyzeNext } from '@/lib/office-analysis';

export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const hash = (s: string) => createHash('sha256').update(s).digest();
  if (!secret || !timingSafeEqual(hash(req.headers.get('authorization') || ''), hash('Bearer ' + secret)))
    return new Response(null, { status: 401 });
  const until = Date.now() + 53000;
  try {
    if (process.env.VERCEL_ENV === 'production' && process.env.OPENAI_API_KEY?.trim()) {
      const { error } = await supabase.rpc('office_activate');
      if (error) throw error;
    }
    const tasks = await Promise.allSettled([
      process.env.VERCEL_ENV === 'production' ? summarizeNext() : undefined,
      replyNext(),
      digest(),
      dailyPush(),
      (async () => {
        for (let n = 0; n < 6 && until - Date.now() > 18000; n++) if (!(await analyzeNext(until))) break;
      })(),
    ]);
    return new Response(null, { status: tasks.some((t) => t.status === 'rejected') ? 503 : 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
