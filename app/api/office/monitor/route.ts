import { requireSuperadmin } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { officeConfig } from '@/lib/office-analysis';
import { notifyManager } from '@/lib/office-data';
import { z } from 'zod';

async function templateStatus() {
  const key = process.env.D360_API_KEY?.trim() || process.env['360_DIALOG']?.trim();
  if (!key) return 'connector';
  try {
    const { options } = await officeConfig();
    if (!options.template) return 'unset';
    const response = await fetch('https://waba-v2.360dialog.io/v1/configs/templates', {
      headers: { 'D360-API-KEY': key },
      signal: AbortSignal.timeout(7000),
      redirect: 'error',
      cache: 'no-store',
    });
    if (!response.ok) return 'HTTP ' + response.status;
    const body = await response.json();
    const templates = body.waba_templates ?? body.data ?? body.templates;
    if (!Array.isArray(templates)) return 'unknown';
    const named = templates.filter(t => t?.name === options.template);
    if (!named.length) return 'missing';
    const match = named.find(t => t.language === options.language);
    if (!match) return 'language';
    const status = String(match.status).toLowerCase();
    if (status !== 'approved') return ['pending','rejected','paused','disabled'].includes(status) ? status : 'unknown';
    const content = match.components?.find((c: {type: string}) => c.type.toUpperCase() === 'BODY');
    return content?.text?.includes('{{1}}') && !content.text.includes('{{2}}') ? 'approved' : 'parameters';
  } catch {
    return 'network';
  }
}

export async function GET() {
  const { denied } = await requireSuperadmin();
  if (denied) return denied;
  const [usage, history, failed, template, calls] = await Promise.all([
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
    templateStatus(),
    supabase.from('office_calls').select('occurred_at').not('external_id', 'is', null)
      .order('occurred_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (history.error || failed.error) return new Response(null, { status: 503 });
  const ids = (failed.data || []).filter((x) => x.stage === 'analysis').map((x) => x.id);
  const reasons = ids.length
    ? await supabase.from('whatsapp_messages').select('id,office_error').in('id', ids)
    : null;
  return Response.json(
    {
      templateStatus: template,
      lastCall: calls.data?.occurred_at ?? null,
      usage: usage.data,
      history: history.data,
      failed: failed.data?.map((f) => ({
        ...f,
        reason: reasons?.data?.find((r) => r.id === f.id)?.office_error,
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
