import { supabase } from './supabase';
import { getBlacklistKeys, isBlacklisted } from './blacklist';
import { officeConfig } from './office-analysis';
import { day, prioritize, type Options, type CaseRow, type Metrics } from './office';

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
        'id,name,phone,service_title,created_at,source,queue_status,office_invoice(number,title,terms,advance,updated_at),office_work(steps,summary,worth,next_action,editor,updated_at),office_ledger(kind,baisa,reference,source_id,actor,created_at),office_links(message_id,proposal,dismissed)',
      )
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + 249);
    if (error) throw new Error('case list');
    for (const r of data) {
      if (isBlacklisted(blocked, r.phone)) continue;
      const work = Array.isArray(r.office_work) ? r.office_work[0] : r.office_work;
      rows.push({
        ...r,
        office_invoice: Array.isArray(r.office_invoice) ? r.office_invoice[0] : r.office_invoice,
        office_work: work ?? null,
      } as CaseRow);
    }
    if (data.length < 250) break;
  }
  const metrics = stats.data as Metrics;
  return { rows, metrics, options: config.options };
}

type NoticeKind = 'payment' | 'stage' | 'near' | 'daily' | 'overdue' | 'test';

export async function notifyManager(
  options: Options,
  kind: NoticeKind,
  summary: string,
  batch?: { id: string; due: string }[],
  events?: string[],
) {
  const slot =
    kind === 'overdue' || events
      ? crypto.randomUUID()
      : kind === 'test'
        ? 'test-' + new Date().toISOString().slice(0, 16)
        : new Date(Date.now() + 14400000).toISOString().slice(0, 13);
  if (events) {
    const { data, error } = await supabase.rpc('office_event_claim', {
      event_kind: kind,
      event_keys: events,
      notice_slot: slot,
    });
    if (error) throw new Error('event lock');
    if (!data) return false;
    summary += ' · ' + data + ' مورد جدید. جزئیات در پنل دفتر.';
  } else if (batch) {
    const { data, error } = await supabase.rpc('office_reserve_alert', { batch, notice_slot: slot });
    if (error) throw new Error('alert lock');
    if (!data) return false;
    summary = 'هشدار مهلت گذشته · ' + data + ' پرونده نیاز به پیگیری فوری دارد.';
  } else {
    const claim = await supabase.from('office_notices').insert({ slot, kind });
    if (claim.error?.code === '23505') return false;
    if (claim.error) throw new Error('notification lock');
  }
  const key = process.env.D360_API_KEY?.trim() || process.env['360_DIALOG']?.trim();
  let errorCode: string | null = 'connector';
  let id: string | null = null;
  if (key) {
    try {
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
      const body = await sent.json().catch(() => null);
      const code = body?.error?.code;
      if (sent.ok && typeof body?.messages?.[0]?.id === 'string') {
        id = body.messages[0].id;
        errorCode = null;
      } else errorCode = Number.isInteger(code) ? 'WA ' + code : 'HTTP ' + sent.status;
    } catch {
      errorCode = 'network';
    }
  }
  const { error } = await supabase
    .from('office_notices')
    .update({ status: errorCode ? 'failed' : 'accepted', error_code: errorCode, provider_id: id })
    .eq('slot', slot);
  if (error || errorCode) throw new Error('notification failed');
  return true;
}

export async function digest() {
  const { options } = await officeConfig();
  if (!options.alerts || !options.manager || !options.template) return;
  const hour = new Date(Date.now() + 14400000).getUTCHours();
  const scheduled = options.dailyAlerts && (hour === options.hour || hour === Math.min(20, options.hour + 6));
  if (
    !scheduled &&
    !options.overdueAlerts &&
    !options.paymentAlerts &&
    !options.nearAlerts &&
    !options.stageAlerts
  )
    return;
  const { rows, metrics } = await officeData();
  const { tasks, unassigned } = prioritize(rows, metrics.waiting, options.idleHours);
  const open = tasks.filter((t) => !t.closed);
  const urgent = open.filter((t) => t.days !== null && t.days <= 3).length;
  const debts = tasks.filter((t) => t.balance > 0).length;
  const stalled = open.filter((t) => t.idle).length;
  const count = metrics.waiting.length;
  const jobs: Promise<boolean>[] = [];
  // Only private counts go into the approved one-parameter manager template.
  const todayKey = day();
  const events: { payment: string[]; stage: string[]; near: string[] } = { payment: [], stage: [], near: [] };
  for (const { row, closed } of tasks) {
    if (options.paymentAlerts)
      for (const e of row.office_ledger) {
        if (e.kind === 'payment' && day(Date.parse(e.created_at)) === todayKey)
          events.payment.push(JSON.stringify([row.id, e.created_at, e.reference]));
      }
    if (closed) continue;
    const steps = row.office_work?.steps || [];
    const current = steps.find((s) => !s.done);
    if (
      options.stageAlerts &&
      current &&
      current.start &&
      current.start <= todayKey &&
      (current.start === todayKey || day(Date.parse(row.office_work!.updated_at)) === todayKey)
    )
      events.stage.push(JSON.stringify([row.id, current.title, current.start]));
    if (options.nearAlerts)
      for (const s of steps) {
        if (!s.done && s.due && s.due >= todayKey && s.due <= day(Date.now() + options.leadDays * 86400000))
          events.near.push(JSON.stringify([row.id, s.title, s.due]));
      }
  }
  const titles = { stage: 'شروع مرحله', near: 'نزدیک شدن مهلت', payment: 'وصول تأییدشده' };
  for (const kind of ['stage', 'near', 'payment'] as const)
    if (events[kind].length) jobs.push(notifyManager(options, kind, titles[kind], undefined, events[kind]));
  if (options.overdueAlerts) {
    const today = day();
    const batch = open.flatMap(({ row }) =>
      (row.office_work?.steps || []).flatMap((s) =>
        !s.done && s.due && s.due < today ? [{ id: row.id, due: s.due }] : [],
      ),
    );
    if (batch.length) jobs.push(notifyManager(options, 'overdue', '', batch));
  }
  if (scheduled && (hour === options.hour || urgent || debts || stalled || count)) {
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
    jobs.push(notifyManager(options, 'daily', summary));
  }
  const results = await Promise.allSettled(jobs);
  if (results.some((r) => r.status === 'rejected')) throw new Error('notification failed');
}
