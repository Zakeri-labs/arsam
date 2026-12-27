import { requireSuperadmin } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { officeConfig } from '@/lib/office-analysis';
import { activateAlerts, notifyManager, templateStatus, senderHealth } from '@/lib/office-data';
import { z } from 'zod';

export async function GET() {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  const [usage, history, failed, template, calls, health] = await Promise.all([
    supabase.rpc('office_usage_report'),
    supabase
      .from('office_notices')
      .select('slot,kind,status,error_code,created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('office_failures')
      .select('id,stage,suffix,sent_at,expired', { count: 'exact' })
      .order('expired')
      .limit(50),
    officeConfig().then(config => templateStatus(config.options)),
    supabase.from('office_calls').select('occurred_at').not('external_id', 'is', null)
      .order('occurred_at', { ascending: false }).limit(1).maybeSingle(),
    senderHealth(),
  ]);
  if (history.error || failed.error) return new Response(null, { status: 503 });
  const ids = (failed.data || []).map((x) => x.id);
  const reasons = ids.length
    ? await supabase.from('whatsapp_messages').select('id,office_error,document_error,voice_error').in('id', ids)
    : null;
  return Response.json(
    {
      templateStatus: template,
      health,
      lastCall: calls.data?.occurred_at ?? null,
      usage: usage.data,
      history: history.data,
      failed: failed.data?.map((f) => ({
        ...f,
        reason: reasons?.data?.find((r) => r.id === f.id)?.[f.stage==='voice'?'voice_error':f.stage==='document'?'document_error':'office_error'],
      })),
      count: failed.count,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('test'), revision: z.number().int() }).strict(),
  z
    .object({
      action: z.literal('retry'),
      id: z.string().min(1).max(1024),
      stage: z.enum(['voice', 'document', 'analysis']),
      expired: z.string().datetime({ offset: true }),
    })
    .strict(),
]);
export async function POST(req: Request) {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  const input = schema.safeParse(await req.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  const item = input.data;
  if (item.action === 'retry') {
    const { data, error } = await supabase.rpc('office_retry_failed', {
      mid: item.id,
      job: item.stage,
      expired_at: item.expired,
    });
    return new Response(null, { status: error ? 503 : data ? 202 : 409 });
  }
  const { options, revision } = await officeConfig();
  if (revision !== item.revision || !options.manager || !options.template)
    return new Response(null, { status: 409 });
  try {
    if (options.pendingAlerts && !options.alerts) {
      const sent=await activateAlerts(options,revision,true);
      return new Response(null,{status:sent ? 202 : 409});
    }
    if (await templateStatus(options) !== 'approved') return new Response(null, {status:422});
    const current = await officeConfig();
    if (current.revision !== revision) return new Response(null, {status:409});
    const sent = await notifyManager(
      options,
      'test',
      'این پیام آزمایشی برای بررسی اتصال واتساپ مدیر ارسال شده است.',
    );
    return new Response(null, { status: sent ? 202 : 429 });
  } catch {
    return new Response(null, { status: 502 });
  }
}
