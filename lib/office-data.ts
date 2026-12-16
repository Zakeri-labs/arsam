import { supabase } from './supabase';
import { getBlacklistKeys, isBlacklisted } from './blacklist';
import { officeConfig } from './office-analysis';
import { prioritize, type CaseRow, type Metrics } from './office';

export async function officeData() {
  const [blocked, config, stats] = await Promise.all([
    getBlacklistKeys({ strict: true }),
    officeConfig(),
    supabase.rpc('office_metrics'),
  ]);
  if (stats.error) throw new Error('metrics');
  const rows: CaseRow[] = [];
  for (let offset = 0; ; offset += 250) {
    const { data, error } = await supabase
      .from('requests')
      .select(
        'id,name,phone,service_title,created_at,queue_status,office_work(steps,summary,worth,next_action,editor,updated_at),office_ledger(kind,baisa,reference,source_id,actor,created_at),office_links(message_id,proposal,dismissed)',
      )
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + 249);
    if (error) throw new Error('case list');
    for (const r of data) {
      if (isBlacklisted(blocked, r.phone)) continue;
      const work = Array.isArray(r.office_work) ? r.office_work[0] : r.office_work;
      rows.push({ ...r, office_work: work ?? null } as CaseRow);
    }
    if (data.length < 250) break;
  }
  const metrics = stats.data as Metrics;
  return { rows, metrics, options: config.options };
}

export async function digest() {
  const { options } = await officeConfig();
  const now = new Date(Date.now() + 14400000);
  const hour = now.getUTCHours();
  if (!options.alerts || !options.manager || !options.template || hour < options.hour || hour > 20) return;
  const { rows, metrics } = await officeData();
  const { tasks, unassigned } = prioritize(rows, metrics.waiting, options.idleHours);
  const open = tasks.filter((t) => !t.closed);
  const urgent = open.filter((t) => t.days !== null && t.days <= 1).length;
  const debts = tasks.filter((t) => t.balance > 0).length;
  const stalled = open.filter((t) => t.idle).length;
  const count = metrics.waiting.length;
  if (
    hour !== options.hour &&
    ((!urgent && !debts && !stalled && !count) || hour !== Math.min(options.hour + 6, 20))
  )
    return;
  const key = process.env.D360_API_KEY?.trim() || process.env['360_DIALOG']?.trim();
  if (!key) throw new Error('manager connector missing');
  const slot = now.toISOString().slice(0, 13);
  const claim = await supabase.from('office_notices').insert({ slot });
  if (claim.error?.code === '23505') return;
  if (claim.error) throw new Error('notification lock');
  // Never put customer names, amounts, phone numbers or chat content in a template.
  const summary =
    'کار باز ' +
    open.length +
    '، فوری ' +
    urgent +
    '، بی‌پاسخ ' +
    count +
    '، بدون پرونده ' +
    unassigned.length +
    '، متوقف ' +
    stalled +
    '، مطالبات ' +
    debts;
  const sent = await fetch('https://waba-v2.360dialog.io/messages', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { 'D360-API-KEY': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: options.manager,
      type: 'template',
      template: {
        name: options.template,
        language: { code: options.language },
        components: [{ type: 'body', parameters: [{ type: 'text', text: summary }] }],
      },
    }),
  });
  await supabase
    .from('office_notices')
    .update({ status: sent.ok ? 'accepted' : 'failed' })
    .eq('slot', slot);
  if (!sent.ok) throw new Error('notification failed');
}
