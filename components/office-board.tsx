'use client';
import { CaseStage } from './case-replies';

import { ReviewMessage } from './whatsapp-screen';
import { useState, useEffect, useCallback } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, CircleDollarSign, Phone, RotateCw, Clock } from 'lucide-react';
import { toast } from 'sonner';
import {
  deadlineState,
  workload,
  type MissedCall,
  labels,
  prioritize,
  type CaseRow,
  type Metrics,
} from '@/lib/office';
import { BillingCase, BillingDesk } from './office-billing';
import { OfficeAlerts } from './office-alerts';
import { Week } from './office-plan';
import { CaseWorkspace,allowCaseExit } from './case-workspace';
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
const priorityStyles = {
  urgent: 'border-r-[#ff8276] text-[#ff8276]',
  paid: 'border-r-emerald-400 text-emerald-400',
  high: 'border-r-gold text-gold',
  normal: 'border-r-slate-500 text-slate-400',
};
const badge = 'inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold leading-4';
const muted = 'border-slate-400/25 bg-slate-400/5 text-slate-300';
const digits = (n: number) => n.toLocaleString('fa-IR');
function timing(days: number | null) {
  if (days === null) return 'بدون مهلت';
  if (days < 0) return digits(-days) + ' روز گذشته';
  return days === 0 ? 'امروز آخرین روز' : digits(days) + ' روز مانده';
}

function PriorityRow({ task, rank, known, open, expanded }: {
  expanded?:boolean;
  task: Task; rank: number; known: boolean; open: () => void;
}) {
  const { row, days, paid } = task;
  const urgent = days !== null && days <= 3;
  const high = row.office_work?.worth === 'high';
  const color = urgent ? 'urgent' : paid > 0 ? 'paid' : high ? 'high' : 'normal';
  const phone = row.phone.replace(/[^0-9+]/g, '');
  const amount = (paid / 1000).toLocaleString('fa-IR', { maximumFractionDigits: 3 });
  return (
    <article data-deadline={urgent ? deadlineState(days,expanded):undefined} id={'case-' + row.id} dir="rtl"
      className={'@container flex items-center rounded-2xl border border-white/5 border-r-[5px] bg-[#0a172a] transition-colors hover:bg-[#10213a] focus-within:ring-2 focus-within:ring-gold/70 ' + priorityStyles[color]}>
      <button type="button" aria-haspopup="dialog" onClick={open}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-3 text-right focus-visible:outline-2 focus-visible:outline-gold @[670px]:min-h-[76px] @[670px]:gap-4 @[670px]:px-4">
        <span className="grid size-7 shrink-0 place-items-center rounded-full border border-current text-sm font-black tabular-nums @[670px]:size-9">
          <span className="sr-only">اولویت</span>{digits(rank)}
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5 @[670px]:grid @[670px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(120px,1fr)_minmax(125px,1fr)] @[670px]:gap-3">
          <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 @[670px]:block">
            <b className="block truncate text-sm font-black text-white" title={row.name}>{row.name || <bdi>{row.phone}</bdi>}</b>
            <small className="block text-[10.5px] text-slate-400">{known ? 'مشتری قدیمی' : 'مشتری تازه'}</small>
            {task.needsDecision && <small className="block font-bold text-red-300">نیازمند تصمیم</small>}
            {task.reply && <small className="block text-gold">بی‌پاسخ</small>}
          </span>
          <span title={row.service_title} className="w-full text-xs font-bold leading-5 text-blue-300 [overflow-wrap:anywhere] @[670px]:line-clamp-2">{row.service_title}</span>
          <span className={badge+' @[670px]:justify-self-center '+(urgent?'border-[#ff8276]/40 bg-[#ff8276]/10 text-[#ff9489]':high && days!==null?'border-gold/40 bg-gold/10 text-gold':muted)}>
            <Clock size={13} aria-hidden className="shrink-0"/>{timing(days)}
          </span>
          <span className={badge+' @[670px]:justify-self-center '+(paid>0?'border-emerald-400/35 bg-emerald-400/10 text-emerald-300':high?'border-gold/40 bg-gold/10 text-gold':muted)}>
            <CircleDollarSign size={13} aria-hidden className="shrink-0"/>
            {paid>0 ? amount+' ریال رسیده' : high ? 'ارزش بالا' : row.office_work?.worth==='free' ? 'مشاوره رایگان' : row.office_work?.worth==='paid_service' ? 'خدمت پولی' : 'کار معمولی'}
          </span>
        </span>
      </button>
      {phone && <a href={'tel:'+phone} aria-label={'تماس با '+row.name}
        className="ms-1 me-2 inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-gold/75 px-2.5 text-xs font-bold text-gold hover:bg-gold/10 focus-visible:outline-2 focus-visible:outline-gold @[670px]:me-4 @[670px]:min-w-24">
        <Phone size={15} aria-hidden/><span className="hidden @[400px]:inline">تماس</span>
      </a>}
    </article>
  );
}

function Details({task,refresh}:{task:Task;refresh:()=>void}){
  const {row}=task;
  const [finance,setFinance]=useState(false);
  return (
    <div className="space-y-4 border-t border-white/10 p-4 text-xs leading-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <b className="text-sky-200">{row.service_title}</b>
          <p className="text-white/70">{[timing(task.days), task.reply && 'بی‌پاسخ', task.idle && 'متوقف', labels[row.office_work?.worth || 'unknown']].filter(Boolean).join(' · ')}</p>
        </div>
        <a
          className="flex items-center gap-2 text-emerald-300"
          href={'tel:' + row.phone.replace(/[^0-9+]/g, '')}
        >
          <Phone size={15} /> <bdi>{row.phone}</bdi>
        </a>
      </div>
      <div className="flex gap-2">
        {['پرونده و مراحل کار', 'صورتحساب و پرداخت‌ها'].map((title, i) =>
          <button key={title} type="button" aria-pressed={finance === !!i} onClick={() => setFinance(!!i)}
            className={finance === !!i ? action : 'rounded-lg px-3 py-2 text-white/70 hover:bg-white/5'}>{title}</button>)}
      </div>
      <div hidden={finance}>
        {row.reply_stage && <CaseStage key={row.id+row.reply_stage} id={row.id} stage={row.reply_stage} refresh={refresh} />}
        {task.needsDecision && <p className="text-sm text-red-300">برای تعیین تکلیف، اقدام بعدی یا مراحل کار را تأیید و ذخیره کنید.</p>}
        <CaseWorkspace id={row.id} phone={row.phone} stamp={row.office_work?.updated_at} links={row.office_links.length} />
      </div>
      {finance && <BillingCase task={task}/>}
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
  invoiceCaseId,
  invoices = false,
  alerts=false,
}: {
  onChat: (contact: {name:string;phone:string}) => void;
  invoices?: boolean;
  alerts?:boolean;
  invoiceCaseId?: string;
  refreshRequests: () => void;
}) {
  const [data, setData] = useState<Dashboard>();
  const [failed, setFailed] = useState(false);
  const [reviewId,setReviewId] = useState('');
  const [tab, setTab] = useState('today');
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
  if(invoiceCaseId){
    const task=tasks.find(t=>t.row.id===invoiceCaseId);
    return task ? <BillingCase key={invoiceCaseId} task={task}/> : <p>پرونده در فهرست مالی پیدا نشد.</p>;
  }
  if(invoices)return <BillingDesk tasks={tasks} onChat={onChat} failed={failed} refresh={()=>{void load();refreshRequests()}}/>;
  const earliest = new Map<string, number>();
  for (const r of data.rows) {
    const k = phoneKey(r.phone);
    earliest.set(k, Math.min(earliest.get(k) ?? Infinity, Date.parse(r.created_at)));
  }
  const visible = tasks
    .filter(
      (t) =>
        t.row.id === opened || tab === 'all' ||
        (tab === 'debt' ? t.balance > 0 : !t.closed),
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
  const unmatched = unassigned.filter(w => [w.name,w.phone].join(' ').includes(search));
  const pending = visible.filter(t => t.needsDecision).length;
  const unanswered = new Set(visible.filter(t => t.reply).map(t => phoneKey(t.row.phone))).size;
  const shown = visible.slice(0,limit);
  const selected = visible.find(t=>t.row.id===opened);
  if(selected && !shown.includes(selected))shown.push(selected);
  return (
    <section className="space-y-3 text-white">
      {selected && (
        <Dialog.Root open onOpenChange={next=>{if(!next && allowCaseExit())setOpened('')}}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm"/>
            <Dialog.Content dir="rtl" aria-describedby={undefined}
              onCloseAutoFocus={event=>{
                event.preventDefault();
                document.getElementById('case-'+selected.row.id)?.querySelector('button')?.focus();
              }}
              className="fixed inset-x-0 top-1/2 z-50 mx-auto max-h-[94dvh] w-[96vw] max-w-7xl -translate-y-1/2 overflow-y-auto rounded-2xl border border-white/10 bg-[#0b172a] text-white shadow-2xl">
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Dialog.Title className="min-w-0 flex-1 break-words text-base font-black">پروندهٔ {selected.row.name || selected.row.phone}</Dialog.Title>
                {phoneKey(selected.row.phone) && <button type="button" className="rounded-lg border border-emerald-400/30 px-3 py-2 text-xs text-emerald-200"
                  onClick={()=>onChat(selected.row)}>چت مشتری</button>}
                <Dialog.Close className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-3 py-2 text-xs text-white/80 hover:bg-white/5">
                  <ArrowRight size={14}/>بازگشت به فهرست
                </Dialog.Close>
              </div>
              <Details key={selected.row.id} task={selected} refresh={load}/>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {alerts ? <OfficeAlerts tasks={tasks} opened={opened} open={setOpened} failed={failed} refresh={load}/> : <>
      <div className="flex flex-wrap items-center gap-3">
        {failed && <span role="alert" className="text-xs text-amber-200">به‌روزرسانی ناموفق بود. اطلاعات قبلی نمایش داده می‌شود.</span>}
        <h2 className="font-black">{('درخواست‌ها به ترتیب اولویت (' + digits(visible.length) + ')')}</h2>
        {tab !== 'report' && <div className="flex flex-wrap gap-3 text-xs">
          <span className="text-red-300">{digits(pending)} نیازمند تصمیم</span>
          <span className="text-amber-300">{digits(visible.filter(t => t.days !== null && t.days <= 3).length)} فوری</span>
          <span className="text-gold">{digits(unanswered)} مخاطب بی‌پاسخ</span>
        </div>}
        <button
          onClick={() => {
            void load();
            refreshRequests();
          }}
          aria-label="به‌روزرسانی"
        >
          <RotateCw size={15} />
        </button>
        <span className="text-xs text-red-200">
          {digits(tasks.filter((t) => t.days !== null && t.days <= 3).length)} فوری
        </span>
        <span className="text-xs text-gold">{digits(data.metrics.waiting.length)} بی‌پاسخ</span>
      </div>
      {data.review === null && <p className="text-xs text-amber-200">دریافت پیام‌های نیازمند بررسی انجام نشد.</p>}
      {!!data.review?.length && <details className="rounded-xl border border-amber-200/20 p-3 text-xs">
        <summary className="cursor-pointer text-amber-200">تعیین پرونده · {data.review.length} پیام نیازمند بررسی</summary>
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
      {<Callbacks data={data} refresh={load} />}
      <div className="flex flex-wrap gap-2 text-xs">
        {Object.entries({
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
              if(!allowCaseExit())return;
              setOpened('');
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
            onChange={(e) => {if(allowCaseExit()){setOpened('');setSearch(e.target.value)}}}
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
          {!!shown.length && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-1 text-[11px]">
              <span className="text-white/60">رنگ هر کار</span>
              <span className="flex items-center gap-1.5 text-[#ff9489]"><i className="size-2 rounded-sm bg-current"/>قرمز، وقت کم است</span>
              <span className="flex items-center gap-1.5 text-gold"><i className="size-2 rounded-sm bg-current"/>طلایی، ارزش بالا</span>
              <span className="flex items-center gap-1.5 text-emerald-300"><i className="size-2 rounded-sm bg-current"/>سبز، وجه رسیده</span>
            </div>
          )}
          {shown.map((task,index) => {
            const { row } = task;
            const known = (earliest.get(phoneKey(row.phone)) ?? Infinity) < Date.parse(row.created_at);
            return <PriorityRow expanded={!!selected} key={row.id} task={task} known={known}
              rank={index<limit ? index+1 : visible.indexOf(task)+1} open={()=>setOpened(row.id)}/>;
          })}
          {visible.length > limit && (
            <button className="text-xs text-gold" onClick={() => setLimit(limit + 25)}>
              نمایش بیشتر
            </button>
          )}
        </>
      )}
      </>}
    </section>
  );
}
