'use client';

import { CaseStage } from './case-replies';
import { ReviewMessage } from './whatsapp-screen';
import { useState, useEffect, useCallback } from 'react';
import { Phone, ChevronDown, RotateCw, Plus, X, Clock } from 'lucide-react';
import { toast } from 'sonner';
import {
  workload,
  type MissedCall,
  labels,
  money,
  prioritize,
  remaining,
  toBaisa,
  type CaseRow,
  type Work,
  type Metrics,
  type Proposal,
} from '@/lib/office';
import { METHOD_LABELS } from '@/lib/reports';
import { confirmDialog } from './confirm-dialog';
import { Invoice, Files, type Media } from './office-invoice';
import { Plan, Week, tone } from './office-plan';
import { day, urgency } from '@/lib/office';
import { CustomerThread } from './whatsapp-screen';
import { phoneKey } from '@/lib/phone-key';

type Dashboard = {
  casesPerDay: number;
  missed: MissedCall[];
  visitsPerHour: number;
  callsPerHour: number;
  rows: CaseRow[];
  review?: {id:string;linked:boolean;chat_key:string;chat_phone:string;contact_name:string;sent_at:string;kind:string;from_me:boolean}[] | null;
  metrics: Metrics;
  capacity: number;
  idleHours: number;
};
type Task = ReturnType<typeof prioritize>['tasks'][number];

const input = 'min-w-0 rounded-lg border border-white/15 bg-[#07111f] px-3 py-2 text-xs text-white';
const action = 'rounded-lg bg-gold px-3 py-2 font-bold text-[#07111f] disabled:opacity-40';
const timing = (n: number | null) =>
  n === null ? 'بدون مهلت' : n < 0 ? Math.abs(n) + ' روز گذشته' : n === 0 ? 'امروز' : n + ' روز مانده';

function Details({ task, refresh, invoices }: { invoices: boolean; task: Task; refresh: () => void }) {
  const { row, total, paid, balance } = task;
  const original = row.office_work;
  const [steps, setSteps] = useState(original?.steps || []);
  const [workFailed, setWorkFailed] = useState(false);
  const [next, setNext] = useState(original?.next_action || '');
  const [worth, setWorth] = useState<Work['worth']>(original?.worth || 'unknown');
  const [entry, setEntry] = useState<Proposal & { source?: string; paymentMethod?: string }>({
    kind: 'charge',
    amount: '',
    reference: '',
  });
  const [files, setFiles] = useState<Media[] | null>(null);
  const [version, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState(false);
  useEffect(() => {
    setFileError(false);
    const cancel = new AbortController();
    fetch('/api/office?case=' + encodeURIComponent(row.id), { signal: cancel.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setFiles(await res.json());
      })
      .catch(() => {
        if (!cancel.signal.aborted) setFileError(true);
      });
    return () => cancel.abort();
  }, [row.id, row.office_links.length, version]);
  async function submit(data: Record<string, unknown>) {
    setBusy(true);
    if (data.action === 'work') setWorkFailed(false);
    try {
      const response = await fetch('/api/office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, id: row.id }),
      });
      if (!response.ok) {
        if (data.action === 'work') setWorkFailed(true);
        toast.error(
          response.status === 422
            ? 'جمع هزینه‌های تأییدشده و پیش‌پرداخت را بررسی کنید.'
            : response.status === 409
            ? 'قبلاً ثبت شده یا مرجع تکراری است'
            : 'اطلاعات ثبت نشد. مقادیر را بررسی کنید.',
        );
        return;
      }
      if (data.action === 'ledger' || data.action === 'dismiss')
        setEntry({ kind: 'charge', amount: '', reference: '' });
      refresh();
      toast.success(data.action==='ledger' && data.kind==='payment' ? 'وصول وجه در پرونده و حسابداری ثبت شد' : 'ثبت شد');
    } catch {
      if (data.action === 'work') setWorkFailed(true);
      toast.error('خطای ارتباط با سرور');
    } finally {
      setBusy(false);
    }
  }
  async function postEntry() {
    const value = toBaisa(entry.amount);
    if (!value || !entry.reference?.trim()) return toast.error('مبلغ مثبت و شماره مرجع لازم است.');
    const payment = entry.kind === 'payment';
    if (payment && !entry.paymentMethod) return toast.error('حساب یا صندوق دریافت‌کننده را انتخاب کنید.');
    if (
      await confirmDialog({
        title: payment ? 'تأیید وصول وجه' : 'تأیید هزینه خدمت',
        message:
          row.name +
          ' · ' +
          money(value) +
          ' ریال عمان · ' +
          entry.reference +
          (payment ? ' · '+METHOD_LABELS[entry.paymentMethod as keyof typeof METHOD_LABELS]+' · وصول وجه بررسی شده و در حسابداری ثبت شود؟' : ''),
        confirmText: 'تأیید و ثبت',
      })
    )
      await submit({ ...entry, action: 'ledger', confirmed: true });
  }
  return (
    <div className="space-y-4 border-t border-white/10 p-4 text-xs leading-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b>{row.service_title}</b>
        <a
          className="flex items-center gap-2 text-emerald-300"
          href={'tel:' + row.phone.replace(/[^0-9+]/g, '')}
        >
          <Phone size={15} /> <bdi>{row.phone}</bdi>
        </a>
      </div>
      {invoices && (
        <Invoice
          key={row.office_invoice?.updated_at || 'draft'}
          row={row}
          total={total}
          paid={paid}
          balance={balance}
          busy={busy}
          submit={submit}
        />
      )}
      {!invoices && row.reply_stage && <CaseStage key={row.id+row.reply_stage} id={row.id} stage={row.reply_stage} refresh={refresh} />}
      <details open={!invoices || task.needsDecision}>
        <summary className="cursor-pointer text-gold">گردش کار و پیگیری</summary>
        {task.needsDecision && <p className="text-sm text-white/85">برای تعیین تکلیف، اقدام بعدی یا مراحل کار را تأیید و ذخیره کنید.</p>}
        <Plan steps={steps} />
        {original?.summary && <p className="break-words text-white/80">خلاصه خودکار · {original.summary}</p>}
        <div className="flex flex-wrap gap-2">
          <input
            className={input + ' flex-1'}
            value={next}
            aria-label="اقدام بعدی"
            placeholder="اقدام بعدی"
            onChange={(e) => setNext(e.target.value)}
          />
          <select
            className={input}
            aria-label="ارزش مالی"
            value={worth}
            onChange={(e) => setWorth(e.target.value as Work['worth'])}
          >
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {steps.map((step, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <input
              type="checkbox"
              checked={step.done}
              aria-label="انجام شد"
              onChange={() => setSteps(steps.map((s, j) => (j === i ? { ...s, done: !s.done } : s)))}
            />
            <input
              className={input + ' flex-1'}
              value={step.title}
              placeholder="مرحله"
              aria-label="عنوان مرحله"
              onChange={(e) => setSteps(steps.map((s, j) => (j === i ? { ...s, title: e.target.value } : s)))}
            />
            <label>
              شروع{' '}
              <input
                className={input + ' [color-scheme:dark]'}
                type="date"
                value={step.start || ''}
                max={step.due || undefined}
                onChange={(e) =>
                  setSteps(steps.map((s, j) => (j === i ? { ...s, start: e.target.value || undefined } : s)))
                }
              />
            </label>
            <span>مهلت</span>
            <input
              min={step.start}
              className={input + ' [color-scheme:dark]'}
              type="date"
              aria-label="مهلت"
              value={step.due || ''}
              onChange={(e) =>
                setSteps(steps.map((s, j) => (j === i ? { ...s, due: e.target.value || null } : s)))
              }
            />
            {step.due && !step.done && (
              <span className={tone[urgency(remaining(step.due))]}>{timing(remaining(step.due))}</span>
            )}
            <button aria-label="حذف مرحله" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>
              <X size={16} />
            </button>
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          <button
            className="flex items-center gap-1 text-gold"
            disabled={steps.length >= 20}
            onClick={() => setSteps([...steps, { title: '', done: false, due: null, start: day() }])}
          >
            <Plus size={15} />
            مرحله جدید
          </button>
          <button
            disabled={busy || steps.some((s) => !s.title.trim())}
            className={action}
            onClick={() => submit({ action: 'work', work: { steps, worth, next_action: next } })}
          >
            {workFailed ? 'تلاش دوباره' : next.trim() || steps.length ? 'تأیید و ذخیره برنامه' : 'ذخیره بدون برنامه'}
          </button>
          {workFailed && <p role="alert">ذخیره تأیید نشد. اطلاعات را بررسی و دوباره تلاش کنید.</p>}
        </div>
      </details>
      <CustomerThread caseId={row.id} chatKey={phoneKey(row.phone)} />
      {fileError && <p>دریافت مدارک ناموفق بود</p>}
      <Files id={row.id} files={files || []} reload={() => reload((v) => v + 1)} />
      <div className="rounded-xl bg-black/20 p-3">
        <h4 className="font-bold">حساب پرونده · ریال عمان</h4>
        <div className="flex flex-wrap gap-4 py-2">
          <span>صورت‌حساب {money(total)}</span>
          <span className="text-emerald-300">دریافتی {money(paid)}</span>
          <b className="text-gold">
            {balance < 0 ? 'بستانکاری' : 'مانده'} {money(Math.abs(balance))}
          </b>
        </div>
        {row.office_ledger.map((e) => (
          <div
            className="flex flex-wrap justify-between gap-2 border-t border-white/10 py-1"
            key={e.kind + e.reference}
          >
            <span>
              {e.kind === 'payment' ? 'پرداخت' : 'هزینه'} {money(e.baisa)}
            </span>
            {e.kind==='payment' && <span className="text-emerald-300">ثبت‌شده در حسابداری</span>}
            <bdi>{e.reference}</bdi>
            <span>{new Date(e.created_at).toLocaleDateString('fa-IR')}</span>
          </div>
        ))}
        {row.office_links.map((link) => {
          const p = link.proposal;
          if (!p || link.dismissed || row.office_ledger.some((e) => e.source_id === link.message_id))
            return null;
          return (
            <div
              key={link.message_id}
              className="my-2 flex flex-wrap gap-3 rounded-lg bg-gold/10 p-2 text-gold"
            >
              <span>
                {p.kind === 'charge' ? 'پیشنهاد ویس مدیر' : 'پیشنهاد رسید'} · {p.amount} {p.reference}
              </span>
              {p.advance && <span>پیش‌پرداخت توافقی {p.advance}</span>}
              {p.terms && <span>{p.terms}</span>}
              <button onClick={() => setEntry({ ...p, source: link.message_id })}>بررسی و ثبت</button>
              <button disabled={busy} onClick={() => submit({ action: 'dismiss', source: link.message_id })}>
                رد پیشنهاد
              </button>
            </div>
          );
        })}
        <div className="flex flex-wrap gap-2 pt-2">
          <select
            className={input}
            aria-label="نوع ثبت"
            disabled={!!entry.source}
            value={entry.kind}
            onChange={(e) => setEntry({ ...entry, kind: e.target.value as Proposal['kind'] })}
          >
            <option value="charge">هزینه خدمت</option>
            <option value="payment">پرداخت مشتری</option>
          </select>
          <input
            className={input + ' w-28'}
            inputMode="decimal"
            placeholder="مبلغ"
            value={entry.amount}
            onChange={(e) => setEntry({ ...entry, amount: e.target.value })}
          />
          <input
            className={input + ' flex-1'}
            placeholder="شماره فاکتور یا پیگیری"
            value={entry.reference || ''}
            onChange={(e) => setEntry({ ...entry, reference: e.target.value })}
          />
          {entry.kind==='payment' && <select className={input+' max-w-full'} aria-label="حساب دریافت‌کننده"
            value={entry.paymentMethod||''} onChange={e=>setEntry({...entry,paymentMethod:e.target.value})}>
            <option value="">حساب دریافت‌کننده را انتخاب کنید</option>
            {Object.entries(METHOD_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>}
          <button className={action} disabled={busy} onClick={postEntry}>
            تأیید و ثبت
          </button>
          {entry.source && (
            <button onClick={() => setEntry({ kind: 'charge', amount: '', reference: '' })}>انصراف</button>
          )}
        </div>
      </div>
    </div>
  );
}

function Report({ data }: { data: Dashboard }) {
  const { metrics, capacity, rows } = data;
  const counts = new Map<string, number>();
  const staff = new Map<string, number>();
  for (const row of rows) {
    const editor = row.office_work?.editor;
    if (editor) staff.set(editor, (staff.get(editor) || 0) + 1);
    for (const entry of row.office_ledger) counts.set(entry.actor, (counts.get(entry.actor) || 0) + 1);
  }
  const slots = workload(metrics.hours, rows, data);
  const max = slots[0]?.load || 1;
  const days = ['', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه'];
  return (
    <div className="space-y-3 text-xs leading-6">
      <p>
        ۳۰ روز اخیر به وقت مسقط · واتساپ · {metrics.answered} نوبت پاسخ · میانگین انتظار{' '}
        {metrics.minutes === null ? '—' : metrics.minutes + ' دقیقه'}
      </p>
      <p>
        جمع ورودی‌ها · {slots.reduce((n, s) => n + s.messages, 0)} پیام ·{' '}
        {slots.reduce((n, s) => n + s.visits, 0)} مراجعه حضوری · {slots.reduce((n, s) => n + s.calls, 0)}{' '}
        درخواست تلفنی
      </p>
      {slots.length === 0 && <p>داده‌ای برای گزارش موجود نیست.</p>}
      {slots.slice(0, 10).map((s) => (
        <div key={s.weekday + '-' + s.hour}>
          <div className="flex justify-between gap-2">
            <span>
              {days[s.weekday]} ساعت {s.hour}
            </span>
            <span>
              {s.messages} پیام · {s.visits} حضوری · {s.calls} تلفنی
            </span>
          </div>
          <div className="h-1.5 rounded bg-white/10">
            <div className="h-full rounded bg-gold" style={{ width: (100 * s.load) / max + '%' }} />
          </div>
        </div>
      ))}
      {!!slots.length && (
        <p>
          متوسط نیاز در شلوغ‌ترین ساعت هفته حدود {Math.ceil(max)} نفر است. ظرفیت ساعتی یک نفر برای هر نوع کار
          به‌تنهایی {capacity} پیام، {data.visitsPerHour} مراجعه حضوری یا {data.callsPerHour} درخواست تلفنی
          فرض شده است. تماس‌های بی‌پاسخ و درخواست‌های وب در این برآورد نیستند.
        </p>
      )}
      <h4 className="font-bold text-gold">فعالیت ثبت‌شده همکاران · کل دوره</h4>
      {[...new Set([...counts.keys(), ...staff.keys()])].map((k) => (
        <p key={k}>
          <bdi>{k}</bdi> · آخرین ویرایش {staff.get(k) || 0} پرونده · {counts.get(k) || 0} ثبت مالی
        </p>
      ))}
    </div>
  );
}

function Callbacks({ data, refresh }: { data: Dashboard; refresh: () => void }) {
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(id?: string) {
    setBusy(true);
    try {
      const r = await fetch('/api/office/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          id ? { action: 'resolve', id } : { action: 'missed', phone, id: crypto.randomUUID() },
        ),
      });
      if (!r.ok) throw Error();
      if (!id) setPhone('');
      refresh();
    } catch {
      toast.error('ثبت تماس انجام نشد. شماره را بررسی و فهرست را تازه کنید.');
    } finally {
      setBusy(false);
    }
  }
  const map = new Map<string, CaseRow>();
  for (const row of data.rows) {
    const key = phoneKey(row.phone);
    if (!map.has(key) || row.office_work?.worth === 'high') map.set(key, row);
  }
  const calls = (data.missed || [])
    .map((c) => ({ ...c, row: map.get(phoneKey(c.phone)) }))
    .sort(
      (a, b) =>
        Number(b.row?.office_work?.worth === 'high') - Number(a.row?.office_work?.worth === 'high') ||
        a.occurred_at.localeCompare(b.occurred_at),
    );
  return (
    <details className="rounded-xl bg-white/5 p-3 text-xs" open={calls.length > 0}>
      <summary className="cursor-pointer font-bold">تماس‌های بی‌پاسخ ({calls.length}) · ثبت دستی</summary>
      <form
        className="my-2 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className={input + ' max-w-56'}
          type="tel"
          dir="ltr"
          aria-label="شماره تماس بی‌پاسخ"
          placeholder="شماره تماس"
          required
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <button disabled={busy} className={action}>
          ثبت تماس بی‌پاسخ
        </button>
      </form>
      <div className="max-h-60 overflow-auto">
        {calls.map((c) => (
          <div
            key={c.id}
            className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 py-2"
          >
            <a
              className={c.row?.office_work?.worth === 'high' ? 'text-gold' : 'text-white'}
              href={'tel:' + c.phone}
            >
              {c.row?.name || 'شماره جدید'} · <bdi>{c.phone}</bdi>{' '}
              {c.row?.office_work?.worth === 'high' && '· ارزش بالا'}
            </a>
            <span>{new Date(c.occurred_at).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}</span>
            <button disabled={busy} className={action} onClick={() => save(c.id)}>
              پیگیری شد
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}

export default function OfficeBoard({
  onChat,
  refreshRequests,
  invoices = false,
}: {
  onChat: (contact: {name:string;phone:string}) => void;
  invoices?: boolean;
  refreshRequests: () => void;
}) {
  const [data, setData] = useState<Dashboard>();
  const [failed, setFailed] = useState(false);
  const [reviewId,setReviewId] = useState('');
  const [tab, setTab] = useState(invoices ? 'issued' : 'today');
  const [opened, setOpened] = useState('');
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState('');
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/office', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      setData(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (!document.hidden) void load();
    }, 60000);
    window.addEventListener('office-changed', load);
    return () => {
      clearInterval(id);
      window.removeEventListener('office-changed', load);
    };
  }, [load]);
  if (failed && !data)
    return (
      <button className="text-xs text-gold" onClick={load}>
        خطای دریافت کارهای دفتر · تلاش مجدد
      </button>
    );
  if (!data) return <p className="text-xs">در حال دریافت کارهای دفتر…</p>;
  const { tasks, unassigned } = prioritize(data.rows, data.metrics.waiting, data.idleHours);
  const earliest = new Map<string, number>();
  for (const r of data.rows) {
    const k = phoneKey(r.phone);
    earliest.set(k, Math.min(earliest.get(k) ?? Infinity, Date.parse(r.created_at)));
  }
  const visible = tasks
    .filter(
      (t) =>
        tab === 'all' ||
        (tab === 'issued'
          ? !!t.row.office_invoice ||
            !!t.row.office_ledger.length ||
            t.row.office_links.some((l) => !!l.proposal && !l.dismissed)
          : tab === 'debt'
            ? t.balance > 0
            : !t.closed),
    )
    .filter((t) =>
      [
        t.row.name,
        t.row.phone,
        t.row.service_title,
        t.row.office_invoice?.title,
        t.row.office_invoice ? 'AR-' + String(t.row.office_invoice.number).padStart(6, '0') : '',
      ]
        .join(' ')
        .includes(search),
    );
  const pending = visible.filter(t => t.needsDecision).length;
  const unanswered = new Set(visible.filter(t => t.reply).map(t => phoneKey(t.row.phone))).size;
  const unmatched = unassigned.filter(w => [w.name, w.phone].join(' ').includes(search));
  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0b172a] p-4 text-white">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-black">{invoices ? 'صورتحساب‌های دفتر' : 'وضعیت پیگیری‌ها'}</h2>
        <button
          onClick={() => {
            void load();
            refreshRequests();
          }}
          aria-label="به‌روزرسانی"
        >
          <RotateCw size={15} />
        </button>
        {failed && <button className="text-sm text-amber-200" onClick={load}>
          اطلاعات به‌روز نیست · تلاش مجدد
        </button>}
        {tab !== 'report' && <>
          <span className={pending ? 'text-sm text-red-300' : 'text-sm text-white/70'}>{pending.toLocaleString('fa-IR')} نیازمند تصمیم</span>
          <span className="text-sm text-amber-300">
            {visible.filter(t => t.days !== null && t.days <= 3).length.toLocaleString('fa-IR')} فوری
          </span>
          <span className="text-sm text-gold">{unanswered.toLocaleString('fa-IR')} مخاطب بی‌پاسخ</span>
        </>}
      </div>
      {!invoices && data.review === null && <p className="text-xs text-amber-200">دریافت پیام‌های نیازمند بررسی انجام نشد.</p>}
      {!invoices && !!data.review?.length && <details className="rounded-xl border border-amber-200/20 p-3 text-xs">
        <summary className="cursor-pointer text-red-300">تعیین پرونده · {data.review.length} پیام نیازمند بررسی</summary>
        {data.review.map(m=><div key={m.id} className="mt-2 border-t border-white/10">
          <div className="flex flex-wrap items-center gap-3">
            <button className="py-3 text-right" aria-expanded={reviewId===m.id} onClick={()=>setReviewId(reviewId===m.id?'':m.id)}>
              {m.contact_name || m.chat_phone || m.chat_key} · {m.from_me?'دفتر':'مشتری'} · {new Date(m.sent_at).toLocaleString('fa-IR',{timeZone:'Asia/Muscat'})} · {m.linked?'بررسی زمان اتصال':m.kind==='image'||m.kind==='document'?'مدرک بدون پرونده':'بدون پرونده'} · {reviewId===m.id?'بستن':'بررسی پیام'}
            </button>
            <button className="text-emerald-200" onClick={()=>onChat({name:m.contact_name||'',phone:m.chat_phone||m.chat_key})}>گفتگوی کامل</button>
          </div>
          {reviewId===m.id && <ReviewMessage chatKey={m.chat_key} id={m.id} />}
        </div>)}
      </details>}
      {!invoices && <Callbacks data={data} refresh={load} />}
      {invoices ? (
        <p className="text-xs">برای صدور صورتحساب جدید از «همه پرونده‌ها» پرونده را انتخاب کنید.</p>
      ) : (
        <div className="flex flex-wrap gap-3 text-xs">
          <span className="text-white/75">قرمز · نیازمند تصمیم</span>
          <span className="text-amber-300">موعد نزدیک یا گذشته</span>
          <span className="text-gold">طلایی · ارزش بالا</span>
          <span className="text-emerald-300">سبز · وجه دریافت شده</span>
        </div>
      )}
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries(
          invoices
            ? { issued: 'صورتحساب و پیشنهاد', debt: 'مطالبات', all: 'همه پرونده‌ها' }
            : {
                today: 'کارهای باز',
                debt: 'مطالبات',
                all: 'همه پرونده‌ها',
                report: 'گزارش دفتر',
              },
        ).map(([id, title]) => (
          <button
            key={id}
            className={tab === id ? action : 'rounded-lg bg-white/5 px-3 py-2'}
            onClick={() => {
              setTab(id);
              setLimit(25);
            }}
          >
            {title}
          </button>
        ))}
        {tab !== 'report' && (
          <input
            className={input + ' flex-1'}
            placeholder="جستجوی پرونده"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>
      {tab === 'report' ? (
        <>
          <Week
            rows={data.rows}
            capacity={data.casesPerDay}
            open={(id) => {
              setSearch('');
              setTab('all');
              setLimit(data.rows.length);
              setOpened(id);
              setTimeout(() => document.getElementById('case-' + id)?.scrollIntoView({ block: 'start' }), 70);
            }}
          />
          <Report data={data} />
        </>
      ) : (
        <>
          {tab === 'today' && unmatched.length > 0 && (
            <details className="text-xs text-amber-200">
              <summary className="cursor-pointer py-2">بی‌پاسخ بدون اتصال مشخص به پرونده ({unmatched.length})</summary>
              {unmatched.map((w) => (
                <a className="flex gap-2 py-2" href={'tel:' + w.phone.replace(/[^0-9+]/g, '')} key={w.key}>
                  <Phone size={14} />
                  {w.name || w.phone} ·{' '}
                  {new Date(w.since).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}
                </a>
              ))}
            </details>
          )}
          {visible.length === 0 && <p className="text-xs text-white/60">پرونده‌ای یافت نشد.</p>}
          {visible.slice(0, limit).map((task) => {
            const { row, days, balance, total, paid, reply, idle } = task;
            const known = (earliest.get(phoneKey(row.phone)) ?? Infinity) < Date.parse(row.created_at);
            const color = paid > 0 ? '#34d399' : row.office_work?.worth === 'high' ? '#dfb752' : '#64748b';
            return (
              <article id={'case-' + row.id} key={row.id} className="rounded-xl border bg-[#0f1e37]" style={{ borderColor: color }}>
                <div className="flex items-center gap-2 p-3">
                  <button
                    aria-expanded={opened === row.id}
                    onClick={() => setOpened(opened === row.id ? '' : row.id)}
                    className="grid min-w-0 flex-1 grid-cols-2 items-center gap-2 text-right text-xs md:grid-cols-4"
                  >
                    <b className="truncate">
                      {row.name}
                      <small className="block font-normal text-white/60">
                        {known ? 'مشتری قدیمی' : 'مشتری تازه'}
                      </small>
                    </b>
                    <span className="break-words">
                      {invoices && row.office_invoice ? (
                        <bdi>
                          AR-{String(row.office_invoice.number).padStart(6, '0')} · {row.office_invoice.title}
                        </bdi>
                      ) : (
                        row.service_title
                      )}
                      {!invoices && (
                        <small className="block text-white/70">{row.office_work?.next_action}</small>
                      )}
                    </span>
                    <span className="flex flex-wrap items-center gap-1">
                      {task.needsDecision && (
                        <span className="flex w-full items-center gap-1 text-sm font-bold text-red-300">
                          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-red-400" />
                          نیازمند تصمیم
                        </span>
                      )}
                      <span className={'inline-flex items-center gap-1 ' + tone[urgency(days)]}>
                        <Clock size={14} />
                        {timing(days)}
                      </span>
                      {reply ? ' · بی‌پاسخ' : ''}
                      {idle ? ' · متوقف' : ''}
                    </span>
                    <span className="break-words">
                      <b className={row.office_work?.worth === 'high' ? 'text-gold' : ''}>
                        {labels[row.office_work?.worth || 'unknown']}
                      </b>
                      {paid > 0 && (
                        <small className="block text-emerald-300">
                          {money(paid)} ریال رسیده ·{' '}
                          {balance < 0 ? 'بستانکار' : balance === 0 ? 'تسویه شده' : 'پرداخت جزئی'}
                        </small>
                      )}
                      {balance > 0 && (
                        <small className="block text-amber-200">{money(balance)} ریال مانده</small>
                      )}
                      <ChevronDown size={14} className="inline" />
                    </span>
                  </button>
                  {phoneKey(row.phone) && <button type="button" aria-label={'چت با ' + row.name}
                    onClick={() => onChat(row)}
                    className="shrink-0 rounded-xl border border-emerald-400/25 px-3 py-2 text-xs font-bold text-emerald-200">چت</button>}
                  <a
                    aria-label={'تماس با ' + row.name}
                    className="rounded-xl bg-emerald-400/10 p-3 text-emerald-300"
                    href={'tel:' + row.phone.replace(/[^0-9+]/g, '')}
                  >
                    <Phone size={16} />
                  </a>
                </div>
                {opened === row.id && (
                  <Details
                    invoices={invoices}
                    task={task}
                    refresh={() => {
                      void load();
                      refreshRequests();
                    }}
                  />
                )}
              </article>
            );
          })}
          {visible.length > limit && (
            <button className="text-xs text-gold" onClick={() => setLimit(limit + 25)}>
              نمایش بیشتر
            </button>
          )}
        </>
      )}
    </section>
  );
}
