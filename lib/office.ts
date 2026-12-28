import { z } from 'zod';
import { phoneKey } from './phone-key';

export function officeSearch(value:string) {
  return value.normalize('NFKC').toLowerCase().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776))
    .replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/ي/g,'ی').replace(/ك/g,'ک')
    .replace(/[\s\u200c]+/g,'');
}

export const optionsSchema = z
  .object({
    manager: z
      .string()
      .regex(/^(?:[1-9]\d{7,14})?$/)
      .default(''),
    template: z
      .string()
      .regex(/^[a-z0-9_]{0,100}$/)
      .default(''),
    language: z
      .string()
      .regex(/^[a-z]{2}(_[A-Z]{2})?$/)
      .default('fa'),
    dailyAlerts: z.boolean().default(true),
    stageAlerts: z.boolean().default(false),
    paymentAlerts: z.boolean().default(false),
    nearAlerts: z.boolean().default(false),
    leadDays: z.number().int().min(1).max(30).default(3),
    casesPerDay: z.number().int().min(1).max(500).default(8),
    overdueAlerts: z.boolean().default(false),
    pendingAlerts: z.boolean().default(false),
    alerts: z.boolean().default(false),
    hour: z.number().int().min(0).max(23).default(8),
    idleHours: z.number().int().min(1).max(720).default(48),
    visitsPerHour: z.number().int().min(1).max(100).default(3),
    callsPerHour: z.number().int().min(1).max(100).default(6),
    capacity: z.number().int().min(1).max(500).default(15),
  })
  .strict();
export type Options = z.infer<typeof optionsSchema>;
export const stepSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    due: z.string().date().nullable(),
    done: z.boolean(),
    start: z.string().date().optional(),
  })
  .strict();
export const worthSchema = z.enum(['high', 'paid_service', 'free', 'unknown']);
export const managedStep = stepSchema.extend({
  manual: z.boolean().optional(),
  origin: z.enum(['human','ai','legacy']).optional(),
  owner: z.string().trim().max(100).optional(),
  waiting: z.enum(['office','customer','authority','none']).optional(),
  documents: z.array(z.object({name:z.string().trim().min(1).max(120),file:z.string().max(512).optional()})).max(20).optional(),
  note: z.string().max(500).optional(),
  completedAt: z.string().datetime({offset:true}).optional(),
  suggestion: z.object({message:z.string(),done:z.literal(true).optional(),due:z.string().date().optional()}).optional(),
});
export const workSchema = z.object({
  workflow: z.object({
    history:z.array(z.object({at:z.string(), actor:z.string(), changes:z.array(z.string())})).optional(),
    deadline:z.string().date().nullable().optional(),
    lockNext:z.boolean().optional(),
    lockWorth:z.boolean().optional(),
  }).optional(),
  next_action: z.string().max(500),
  steps: z
    .array(managedStep)
    .max(60)
    .refine((steps) => steps.every((s) => !s.start || !s.due || s.start <= s.due)),
  worth: worthSchema,
});
export const labels = {
  high: 'ارزش بالا',
  paid_service: 'خدمت پولی',
  free: 'مشاوره رایگان',
  unknown: 'مبلغ نامشخص',
};
export const day = (now = Date.now()) => new Date(now + 4 * 3600000).toISOString().slice(0, 10);
export function toBaisa(input: string) {
  const value = input
    .trim()
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace('٫', '.');
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(value)) return 0;
  const [whole, fraction = ''] = value.split('.');
  const amount = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
  return amount <= 100000000000 ? amount : 0;
}
export function invoiceAdvance(input: string) {
  if (!input.trim() || /^[0۰٠]+([.٫][0۰٠]{1,3})?$/.test(input.trim())) return 0;
  return toBaisa(input) || null;
}
// Match complete numeric expressions. Never infer an exchange rate or convert
// a different currency to OMR. Spoken numbers must be followed by a rial unit.
const spoken: Record<string, number> = {
  یک:1, یه:1, دو:2, سه:3, چهار:4, پنج:5, شش:6, هفت:7, هشت:8, نه:9,
  ده:10, یازده:11, دوازده:12, سیزده:13, چهارده:14, پانزده:15, شانزده:16,
  هفده:17, هجده:18, نوزده:19, بیست:20, سی:30, چهل:40, پنجاه:50, شصت:60,
  هفتاد:70, هشتاد:80, نود:90, صد:100, یکصد:100, دویست:200, سیصد:300,
  چهارصد:400, پانصد:500, ششصد:600, هفتصد:700, هشتصد:800, نهصد:900,
};
export function rialWords(text: string) {
  const tokens = text.replace(/ي/g,'ی').replace(/ك/g,'ک').match(/\p{L}+|[0-9۰-۹٠-٩]+|[^\s]/gu) || [];
  const values: number[] = [];
  for (let i=1; i<tokens.length; i++) {
    if (!['ریال','ریالی'].includes(tokens[i]) || ['ایران','ایرانی','قطر','قطری','سعودی','یمن'].includes(tokens[i+1])) continue;
    let start=i;
    while (start && (Object.hasOwn(spoken,tokens[start-1]) || ['هزار','و'].includes(tokens[start-1]))) start--;
    const words=tokens.slice(start,i);
    if (words[0]==='و') words.shift();
    if (!words.length || /^(منفی|-|نیم|ممیز|میلیون|میلیارد|[0-9۰-۹٠-٩]+)$/.test(tokens[start-1] || '')) continue;
    let total=0, block=0, last=1000, needNumber=true, valid=true;
    for (const word of words) {
      if (word==='و' && !needNumber) { needNumber=true; continue; }
      if (word==='هزار' && !total && (!needNumber || !block)) {
        total=(block || 1)*1000; block=0; last=1000; needNumber=false; continue;
      }
      const n=spoken[word];
      if (!needNumber || !n || n>=last) { valid=false; break; }
      block+=n;
      last=n>=100 ? 100 : n>=20 ? 10 : 1;
      needNumber=false;
    }
    if(valid && !needNumber && total+block>0) values.push(total+block);
  }
  return values;
}
export function verifiedCharge(transcript: string, suggested: string | null) {
  if (!suggested || !toBaisa(suggested) || /منفی|[-−]\s*[0-9۰-۹٠-٩]|تومان|دلار|درهم|ریال (ایران|قطر|سعود|یمن)|USD|IRR|AED|QAR|SAR/i.test(transcript.replace(/ي/g,'ی'))) return null;
  const expected=toBaisa(suggested);
  const values: string[] = transcript.match(/[0-9۰-۹٠-٩]+(?:[.,٫٬][0-9۰-۹٠-٩]+)*/g) || [];
  const matched = values.some(value => receiptAmount(value,'OMR') === String(expected / 1000)) ||
    rialWords(transcript).some(value => value * 1000 === expected);
  return matched ? String(expected / 1000) : null;
}

export function receiptAmount(amount?: string | null, currency?: string | null) {
  const unit = currency?.trim().replace(/ي/g,'ی').replace(/\s+/g,' ');
  if (!unit || !/^(OMR|ریال عمانی?|ر\.\s?ع\.?|Omani rials?)$/i.test(unit)) return null;
  let value = amount?.trim() || '';
  if (/^[0-9۰-۹٠-٩]{1,3}([,٬][0-9۰-۹٠-٩]{3})+([.٫][0-9۰-۹٠-٩]{1,3})?$/.test(value))
    value = value.replace(/[,٬]/g,'');
  const baisa = toBaisa(value);
  return baisa ? String(baisa/1000) : null;
}
export const money = (amount: number) =>
  (amount / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
export function remaining(due: string, now = Date.now()) {
  return Math.round((Date.parse(due) - Date.parse(day(now))) / 86400000);
}
export function deadlineState(days:number|null,expanded=false){
  if(expanded||days===null||!Number.isFinite(days))return undefined;
  if(days<0)return days<=-3?'critical':'late';
  return days===0?'today':days<=3?'urgent':days<=10?'near':undefined;
}
export type Entry = {
  kind: 'charge' | 'payment';
  baisa: number;
  reference: string | null;
  created_at: string;
  actor: string;
  source_id: string | null;
};
export type Proposal = {
  medium?: 'voice'|'text';
  advance?: string | null;
  terms?: string | null;
  kind: 'charge' | 'payment';
  amount: string;
  reference: string | null;
};
export type Work = z.infer<typeof workSchema> & {
  summary: string;
  updated_at: string;
  editor: string | null;
  edited?: boolean;
};
export type MissedCall = { id: string; phone: string; occurred_at: string; resolved_at: string | null };
export type CaseRow = {
  seenAlerts?: string[];
  tracking?: { seen_at: string | null; timer_at: string | null };
  reply_stage?: import('./reply-policy').Stage;
  source?: string;
  id: string;
  name: string;
  phone: string;
  service_title: string;
  created_at: string;
  queue_status: string | null;
  office_invoice?: {
    number: number;
    title: string;
    terms: string;
    advance: number;
    updated_at: string;
  } | null;
  office_work: Work | null;
  // Set server-side only for an incoming message linked to this case in the current turn.
  waitingSince?: string;
  linkCount?: number;
  office_ledger: Entry[];
  office_links: { message_id: string; proposal: Proposal | null; dismissed: boolean }[];
};
export type Waiting = { key: string; name: string | null; phone: string; since: string };
export type Metrics = {
  waiting: Waiting[];
  hours: { weekday: number; hour: number; volume: number }[];
  minutes: number | null;
  answered: number;
};
export function urgency(days: number | null) {
  return days === null || days > 10 ? 'normal' : days < 0 ? 'late' : days <= 3 ? 'urgent' : 'soon';
}
export function dueWeek(rows: CaseRow[], capacity: number, now = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = day(now + i * 86400000);
    const cases = rows.filter(
      (r) =>
        !['completed', 'absent'].includes(r.queue_status || '') &&
        (r.office_work?.workflow?.deadline === date || r.office_work?.steps.some((s) => !s.done && s.due === date)),
    );
    return { date, cases, staff: Math.ceil(cases.length / capacity) };
  });
}
export function prioritize(rows: CaseRow[], waiting: Waiting[], idleHours: number, now = Date.now()) {
  const unanswered = new Map(waiting.map((w) => [w.key, w]));
  const matched = new Set<string>();
  const tasks = rows
    .map((row) => {
      const w = row.office_work;
      const closed = ['completed', 'absent'].includes(row.queue_status || '');
      const key = phoneKey(row.phone);
      const pending = unanswered.get(key);
      const reply = !closed && !!pending && row.waitingSince === pending.since;
      if (reply) matched.add(key);
      // AI can refresh updated_at and propose a plan. Only a saved staff plan counts.
      const needsDecision = !closed && !(w?.edited && (w.next_action.trim() || w.steps.length));
      const due = closed
        ? undefined
        : [w?.workflow?.deadline, ...(w?.steps || []).filter(s => !s.done).map(s => s.due)]
            .filter((date): date is string => !!date).sort()[0];
      const days = due ? remaining(due, now) : null;
      const total = row.office_ledger.reduce((sum, e) => sum + (e.kind === 'charge' ? e.baisa : 0), 0);
      const paid = row.office_ledger.reduce((sum, e) => sum + (e.kind === 'payment' ? e.baisa : 0), 0);
      const balance = total - paid;
      const idle = !closed && now - Date.parse(w?.updated_at || row.created_at) >= idleHours * 3600000;
      const score =
        (days === null ? 0 : days < 0 ? 30000-days : days === 0 ? 20000 :
          days<=3 ? 10000-days*1000 : Math.max(0,11-days)*100) +
        (needsDecision ? 1200 : 0) +
        (reply ? 500 : 0) +
        (idle ? 100 : 0) +
        (w?.worth === 'high' ? 80 : 0) +
        (balance > 0 ? 40 : 0);
      return { row, days, total, paid, balance, idle, closed, reply, needsDecision, score };
    })
    .sort((a, b) => b.score - a.score);
  return { tasks, unassigned: waiting.filter((w) => !matched.has(w.key)) };
}

// Preserve unambiguous Gregorian deadlines even if the model omits a step.
// Do not silently interpret dates in other calendars as Gregorian.
export function statedDeadline(text: string) {
  const normalized = text
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
  const match = normalized.match(
    /(?:تا|مهلت|قبل از|by|deadline|حتى|إلى)\s*(?:تاریخ\s*)?(\d{1,2})\s+([^\s\d]+)\s+(20\d{2})/i,
  );
  if (!match) return null;
  const months = [
    'ژانویه يناير january',
    'فوریه فبراير february',
    'مارس march',
    'آوریل أبريل april',
    'مه می مايو may',
    'ژوئن يونيو june',
    'ژوئیه جولای يوليو july',
    'اوت آگوست أغسطس august',
    'سپتامبر سبتمبر september',
    'اکتبر أكتوبر october',
    'نوامبر نوفمبر november',
    'دسامبر ديسمبر december',
  ];
  const month = months.findIndex((m) => m.split(' ').includes(match[2].toLowerCase())) + 1;
  const value = match[3] + '-' + String(month).padStart(2, '0') + '-' + match[1].padStart(2, '0');
  return z.string().date().safeParse(value).success ? value : null;
}

export function workload(
  hours: Metrics['hours'],
  rows: CaseRow[],
  rates: { capacity: number; visitsPerHour: number; callsPerHour: number },
  now = Date.now(),
) {
  const slots = new Map<
    string,
    { weekday: number; hour: number; messages: number; visits: number; calls: number }
  >();
  const slot = (weekday: number, hour: number) => {
    const key = weekday + '-' + hour;
    if (!slots.has(key)) slots.set(key, { weekday, hour, messages: 0, visits: 0, calls: 0 });
    return slots.get(key)!;
  };
  for (const h of hours) slot(h.weekday, h.hour).messages += h.volume;
  for (const r of rows) {
    if (r.source !== 'phone' && r.source !== 'qms') continue;
    const time = Date.parse(r.created_at);
    if (!Number.isFinite(time) || time < now - 30 * 86400000 || time > now) continue;
    const local = new Date(time + 14400000);
    const s = slot(local.getUTCDay() || 7, local.getUTCHours());
    if (r.source === 'phone') s.calls++;
    else s.visits++;
  }
  const occurrences = Array<number>(8).fill(0);
  for (let i = 0; i < 30; i++) occurrences[new Date(now + 14400000 - i * 86400000).getUTCDay() || 7]++;
  return [...slots.values()]
    .map((s) => ({
      ...s,
      load:
        (s.messages / rates.capacity + s.visits / rates.visitsPerHour + s.calls / rates.callsPerHour) /
        occurrences[s.weekday],
    }))
    .sort((a, b) => b.load - a.load);
}
