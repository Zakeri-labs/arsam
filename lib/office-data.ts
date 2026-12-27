import { supabase } from './supabase';
import { getBlacklistKeys, isBlacklisted } from './blacklist';
import { phoneKey } from './phone-key';
import { officeConfig } from './office-analysis';
import { day, prioritize, type Options, type CaseRow, type Metrics } from './office';

function withDeadline(row: CaseRow) {
  const steps = row.office_work?.steps || [];
  const due = row.office_work?.workflow?.deadline;
  return due ? [...steps, {title:'مهلت نهایی پرونده',due,done:false,start:undefined}] : steps;
}

export async function officeData() {
  const [blocked, config, stats] = await Promise.all([
    getBlacklistKeys({ strict: true }),
    officeConfig(),
    supabase.rpc('office_metrics'),
  ]);
  if (stats.error) throw new Error('metrics');
  const metrics = stats.data as Metrics;
  const waiting = new Map(metrics.waiting.map(w => [w.key, w.since]));
  const rows: CaseRow[] = [];
  for (let offset = 0; ; offset += 250) {
    const { data, error } = await supabase
      .from('requests')
      .select(
        'id,name,phone,service_title,created_at,source,queue_status,reply_stage,office_invoice(number,title,terms,advance,updated_at),office_work(*),office_ledger(kind,baisa,reference,source_id,actor,created_at),office_links(message_id,proposal,dismissed,whatsapp_messages(chat_key,from_me,sent_at))',
      )
      .order('created_at', { ascending: false })
      .order('id')
      .range(offset, offset + 249);
    if (error) throw new Error('case list');
    for (const r of data) {
      if (isBlacklisted(blocked, r.phone)) continue;
      const work = Array.isArray(r.office_work) ? r.office_work[0] : r.office_work;
      const key = phoneKey(r.phone);
      const since = waiting.get(key);
      let waitingSince: string | undefined;
      const links = r.office_links.map(({ whatsapp_messages, ...link }) => {
        const m = Array.isArray(whatsapp_messages) ? whatsapp_messages[0] : whatsapp_messages;
        if (since && m?.chat_key === key && m.from_me === false && Date.parse(m.sent_at) >= Date.parse(since))
          waitingSince = since;
        return link;
      });
      rows.push({
        ...r,
        office_links: links,
        waitingSince,
        office_invoice: Array.isArray(r.office_invoice) ? r.office_invoice[0] : r.office_invoice,
        office_work: work ?? null,
      } as CaseRow);
    }
    if (data.length < 250) break;
  }
  return { rows, metrics, options: config.options };
}

export async function senderHealth() {
  const key=process.env.D360_API_KEY?.trim()||process.env['360_DIALOG']?.trim();
  if(!key)return null;
  try {
    const r=await fetch('https://waba-v2.360dialog.io/health_status',{
      headers:{'D360-API-KEY':key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)
    });
    if(!r.ok)return null;
    const h=(await r.json()).health_status;
    return {
      status:['AVAILABLE','LIMITED','BLOCKED'].includes(h?.can_send_message)?h.can_send_message:'UNKNOWN',
      business:h?.entities?.some((e:{entity_type:string;can_send_message:string})=>e.entity_type==='BUSINESS'&&e.can_send_message==='LIMITED'),
      phone:h?.entities?.some((e:{entity_type:string;can_send_message:string})=>e.entity_type==='PHONE_NUMBER'&&e.can_send_message==='LIMITED'),
    };
  } catch {return null}
}

export async function templateStatus(options: Options) {
  const key = process.env.D360_API_KEY?.trim() || process.env['360_DIALOG']?.trim();
  if (!key) return 'connector';
  try {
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
    const variables = String(content?.text || '').match(/{{[^{}]+}}/g) || [];
    const plain=options.template==='office_manager_notification_fa';
    if(plain && String(match.category).toUpperCase()!=='UTILITY')return 'category';
    if (!content || (plain ? variables.length!==0 : variables.length!==1 || variables[0]!=='{{1}}')) return 'parameters';
    for (const part of match.components) {
      if (part===content) continue;
      if (part.type?.toUpperCase()==='HEADER' && part.format?.toUpperCase()!=='TEXT') return 'parameters';
      if (String(part.text || '').includes('{{') || part.buttons?.some((b:{url?:string})=>b.url?.includes('{{'))) return 'parameters';
    }
    return 'approved';
  } catch {
    return 'network';
  }
}

type NoticeKind = 'reminder' | 'payment' | 'stage' | 'near' | 'daily' | 'overdue' | 'test';

export async function notifyManager(
  options: Options,
  kind: NoticeKind,
  summary: string,
  batch?: { id: string; due: string }[],
  events?: string[],
  testRevision?: number | string,
) {
  const slot =
    kind === 'overdue' || events
      ? crypto.randomUUID()
      : kind === 'test'
        ? testRevision === undefined ? 'test-' + new Date().toISOString().slice(0, 16) : 'activation-' + testRevision
        : new Date(Date.now() + 14400000).toISOString().slice(0, 13);
  if (events) {
    const { data, error } = kind==='reminder'
      ? await supabase.rpc('office_reminder_claim',{event_keys:events,notice_slot:slot})
      : await supabase.rpc('office_event_claim', {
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
          recipient_type: 'individual',
          to: options.manager,
          type: 'template',
          template: {
            name: options.template,
            language: { code: options.language },
            components: options.template==='office_manager_notification_fa'?undefined:[{ type: 'body', parameters: [{ type: 'text', text: summary.replace(/\s+/g,' ').trim() }] }],
          },
        }),
      });
      const body = await sent.json().catch(() => null);
      const code = body?.error?.code;
      if(!sent.ok && /^[A-Za-z0-9_-]{8,80}$/.test(body?.error?.fbtrace_id||'')){
        console.warn('Manager notice rejected',code,body.error.fbtrace_id);
      }
      if (sent.ok && typeof body?.messages?.[0]?.id === 'string') {
        id = body.messages[0].id;
        errorCode = null;
      } else if (code === 100) {
        // Retain only an allowlisted category. Provider diagnostics can contain personal data.
        const detail = String(body.error.error_data?.details || '') + ' ' + String(body.error.message || '');
        const field = ['language','recipient','parameter','template','permission','phone','component'].find(k=>detail.toLowerCase().includes(k));
        errorCode = 'WA 100' + (field ? ' · ' + field : '');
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

export async function activateAlerts(options: Options, revision: number, manual=false) {
  if (!options.pendingAlerts || options.alerts || !options.manager || !options.template) return;
  const lookup = async (key:string) => {
    const {data,error} = await supabase.from('office_notices')
      .select('status,error_code,provider_id,created_at').eq('slot','activation-' + key).maybeSingle();
    if (error) throw new Error('activation status');
    return data;
  };
  let slot = String(revision);
  let data = await lookup(slot);
  // Follow legacy activation slots. Never automatically resend a failed test.
  if (data?.status === 'failed' && data.error_code === 'WA 100' && !data.provider_id) {
    slot += '-v2';
    data = await lookup(slot);
    if (!data && !manual) return;
  }
  // A successful test requested in Settings must also unlock the same revision.
  // Never resend an accepted test, even if a delivery webhook is delayed.
  if (data?.status==='failed' && !data.provider_id && /^(WA [0-9]+|HTTP 4[0-9]{2}|connector)/.test(data.error_code || '')) {
    slot += '-manual';
    data = await lookup(slot);
    if (!data && !manual) return;
  }
  // Only retry a definitive rejection on explicit request. A timeout may already have delivered.
  const base = slot;
  for (let attempt=1; data?.status==='failed' && attempt<=8; attempt++) {
    if (data.provider_id || !/^(WA [0-9]+|HTTP 4[0-9]{2}|connector)/.test(data.error_code || '')) return;
    if (data.created_at && Date.now()-Date.parse(data.created_at)<60000) return;
    slot=base+'-r'+attempt;
    data=await lookup(slot);
    if(!data && !manual) return;
  }
  if (!data) {
    if (await templateStatus(options) !== 'approved') return;
    const current = await officeConfig();
    if (current.revision !== revision || !current.options.pendingAlerts) return;
    return notifyManager(options, 'test', 'پیام آزمایشی دفتر ابوآرسام برای بررسی تحویل هشدارهای مدیر.', undefined, undefined, slot);
  }
  if (!['delivered', 'read'].includes(data.status)) return;
  const saved = await supabase.from('whatsapp_sync').update({
    office_options: { ...options, pendingAlerts: false, alerts: true },
    office_revision: revision + 1,
  }).eq('id', 1).eq('office_revision', revision);
  if (saved.error) throw new Error('activation update');
}

export async function digest() {
  const { options, revision } = await officeConfig();
  if (options.pendingAlerts && process.env.VERCEL_ENV === 'production')
    return activateAlerts(options, revision);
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
    const steps = withDeadline(row);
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
  if(options.template==='office_manager_notification_fa'){
    // All causes share one static message. Reserve the entire batch once, including concurrent cron runs.
    const keys=Object.entries(events).flatMap(([kind,items])=>items.map(item=>kind+':'+item));
    if(options.overdueAlerts)for(const {row} of open){
      for(const step of withDeadline(row)){
        if(!step.done&&step.due&&step.due<todayKey)keys.push(JSON.stringify(['overdue',row.id,step.due]));
      }
    }
    if(scheduled&&(hour===options.hour||urgent||debts||stalled||count))keys.push('daily:'+todayKey+':'+hour);
    if(keys.length)await notifyManager(options,'reminder','',undefined,keys);
    return;
  }
  const titles = { stage: 'شروع مرحله', near: 'نزدیک شدن مهلت', payment: 'وصول تأییدشده' };
  for (const kind of ['stage', 'near', 'payment'] as const)
    if (events[kind].length) jobs.push(notifyManager(options, kind, titles[kind], undefined, events[kind]));
  if (options.overdueAlerts) {
    const today = day();
    const batch = open.flatMap(({ row }) =>
      withDeadline(row).flatMap((s) =>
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
      '، بدون اتصال مشخص به پرونده ' +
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
