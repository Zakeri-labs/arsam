'use client';
import { Tracking } from './office-tracking';
import { CaseStage } from './case-replies';

import { ReviewMessage } from './whatsapp-screen';
import { useState, useEffect, useCallback, useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowRight, CircleDollarSign, Phone, RotateCw, Clock } from 'lucide-react';
import { toast } from 'sonner';
import {
  officeSearch,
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
  trackingAvailable?: boolean;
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
const badge = 'inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold leading-4';
const muted = 'border-slate-400/25 bg-slate-400/5 text-slate-300';
const digits = (n: number) => n.toLocaleString('fa-IR');
function timing(days: number | null) {
  if (days === null) return 'بدون مهلت';
  if (days < 0) return digits(-days) + ' روز گذشته';
  return days === 0 ? 'امروز آخرین روز' : digits(days) + ' روز مانده';
}

function PriorityRow({ task, rank, known, open, expanded, refresh }: {
  refresh?: () => Promise<void>;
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
      className={'@container flex flex-wrap items-center rounded-2xl border border-white/10 border-r-[5px] bg-[#0a172a] transition-colors hover:bg-[#10213a] focus-within:ring-2 focus-within:ring-gold/70 ' + priorityStyles[color]}>
      <button type="button" aria-haspopup="dialog" onClick={open}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-3 text-right focus-visible:outline-2 focus-visible:outline-gold @[670px]:min-h-[76px] @[670px]:gap-4 @[670px]:px-4">
        <span className="grid size-7 shrink-0 place-items-center rounded-full border border-current text-sm font-black tabular-nums @[670px]:size-9">
          <span className="sr-only">اولویت</span>{digits(rank)}
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5 @[940px]:grid @[940px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(120px,1fr)_minmax(125px,1fr)] @[940px]:gap-3">
          <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 @[940px]:block">
            <b className="block truncate text-sm font-black text-white" title={row.name}>{row.name || <bdi>{row.phone}</bdi>}</b>
            <small className="block text-xs text-slate-300">{known ? 'مشتری قدیمی' : 'مشتری تازه'}</small>
            {task.needsDecision && <small className="block font-semibold text-slate-300">نیازمند تصمیم</small>}
            {task.reply && <small className="block text-gold">بی‌پاسخ</small>}
          </span>
          <span title={row.service_title} className="w-full text-xs font-bold leading-5 text-blue-300 [overflow-wrap:anywhere] @[940px]:line-clamp-2">{row.service_title}</span>
          <span className={badge+' @[940px]:justify-self-center '+(urgent?'border-[#ff8276]/40 bg-[#ff8276]/10 text-[#ff9489]':high && days!==null?'border-gold/40 bg-gold/10 text-gold':muted)}>
            <Clock size={13} aria-hidden className="shrink-0"/>{timing(days)}
          </span>
          <span className={badge+' @[940px]:justify-self-center '+(paid>0?'border-emerald-400/35 bg-emerald-400/10 text-emerald-300':high?'border-gold/40 bg-gold/10 text-gold':muted)}>
            <CircleDollarSign size={13} aria-hidden className="shrink-0"/>
            {paid>0 ? amount+' ریال رسیده' : high ? 'ارزش بالا' : row.office_work?.worth==='free' ? 'مشاوره رایگان' : row.office_work?.worth==='paid_service' ? 'خدمت پولی' : 'کار معمولی'}
          </span>
        </span>
      </button>
      <div role="group" aria-label={'اقدام‌های ' + row.name}
        className={refresh
          ? 'flex w-full items-center gap-1.5 px-2 pb-2 text-xs font-bold @[640px]:w-auto @[640px]:gap-2 @[640px]:py-2 @[640px]:pe-4'
          : 'me-2 flex text-xs font-bold @[670px]:me-4'}>
        {refresh && <Tracking row={row} refresh={refresh}/>}
        {phone && <a href={'tel:'+phone} aria-label={'تماس با '+row.name}
          className="inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-gold/60 bg-gold/10 px-2 text-gold transition-colors hover:bg-gold hover:text-[#07111f] focus-visible:outline-2 focus-visible:outline-gold @[640px]:min-h-10 @[640px]:min-w-20">
          <Phone size={16} aria-hidden/><span className="hidden @[284px]:inline">تماس</span>
        </a>}
      </div>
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
        <CaseWorkspace id={row.id} phone={row.phone} stamp={row.office_work?.updated_at} links={(row.linkCount??row.office_links.length)} />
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

function ReviewQueue({onChat,revision}:{onChat:(contact:{name:string;phone:string})=>void;revision:Dashboard}){
  const [page,setPage]=useState(1);
  const [filter,choose]=useState('all');
  const [reviewId,setReviewId]=useState('');
  const [result,setResult]=useState<{total:number;items:NonNullable<Dashboard['review']>}>();
  const [failed,setFailed]=useState(false);
  const [retry,again]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    setFailed(false);
    void fetch('/api/office?view=review&page='+page+'&review='+filter,{signal,cache:'no-store'})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>{
        if(signal.aborted)return;
        if(page>1&&!data.items.length){setPage(Math.max(1,Math.ceil(data.total/25)));return}
        setResult(data)
      }).catch(()=>{if(!signal.aborted)setFailed(true)});
    return ()=>controller.abort();
  },[filter,page,revision,retry]);
  const change=(p:number)=>{setResult(undefined);setReviewId('');setPage(p)};
  return <details className="rounded-xl border border-amber-200/20 p-3 text-sm">
    <summary className="cursor-pointer text-amber-200">تعیین پرونده · {result?digits(result.total)+' پیام نیازمند بررسی':failed?'خطای دریافت':'در حال دریافت…'}</summary>
    <div className="my-3 flex flex-wrap items-center gap-3">
      <select aria-label="فیلتر پیام‌های نیازمند بررسی" className={input+' py-2'} value={filter} onChange={e=>{choose(e.target.value);change(1)}}>
        <option value="all">همه پیام‌ها</option><option value="linked">بررسی اتصال</option>
        <option value="free">بدون پرونده</option><option value="files">مدارک و تصاویر</option><option value="voice">صوتی</option>
      </select>
      {result&&result.total>25&&<>
        <button className={action} disabled={page===1} onClick={()=>change(page-1)}>قبلی</button>
        <span>صفحه {digits(page)} از {digits(Math.ceil(result.total/25))}</span>
        <button className={action} disabled={page*25>=result.total} onClick={()=>change(page+1)}>بعدی</button>
      </>}
    </div>
    {failed&&<button className="p-2 text-rose-300" onClick={()=>again(n=>n+1)}>خطای دریافت · تلاش دوباره</button>}
        {result?.items.map(m=><div key={m.id} className="mt-2 border-t border-white/10">
          <div className="flex flex-wrap items-center gap-3">
            <button className="py-3 text-right" aria-expanded={reviewId===m.id} onClick={()=>setReviewId(reviewId===m.id?'':m.id)}>
              {m.contact_name || m.chat_phone || m.chat_key} · {m.from_me?'دفتر':'مشتری'} · {new Date(m.sent_at).toLocaleString('fa-IR',{timeZone:'Asia/Muscat'})} · {m.linked?'بررسی زمان اتصال':m.kind==='image'||m.kind==='document'?'مدرک بدون پرونده':'بدون پرونده'} · {reviewId===m.id?'بستن':'بررسی پیام'}
            </button>
            <button className="text-emerald-200" onClick={()=>onChat({name:m.contact_name||'',phone:m.chat_phone||m.chat_key})}>گفتگوی کامل</button>
          </div>
          {reviewId===m.id && <ReviewMessage chatKey={m.chat_key} id={m.id} />}
        </div>)}
  </details>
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
  const [focus,setFocus]=useState('');
  const [unlinkedLimit,setUnlinkedLimit]=useState(15);
  const [tab, setTab] = useState('today');
  const [opened, setOpened] = useState('');
  const [seenFilter, setSeenFilter] = useState<'seen' | 'unseen' | null>('unseen');
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState('');
  const request=useRef<AbortController|null>(null);
  const load = useCallback(async () => {
    request.current?.abort();
    const {signal}=request.current=new AbortController();
    try {
      const res = await fetch('/api/office?compact=1', { cache: 'no-store',signal });
      if (!res.ok) throw new Error();
      const next=await res.json();
      if(signal.aborted)return;
      setData(next);
      setFailed(false);
    } catch {
      if(!signal.aborted)setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (!document.hidden) void load();
    }, 120000);
    const resume = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('office-changed', load);
    return () => {
      request.current?.abort();
      clearInterval(id);
      document.removeEventListener('visibilitychange', resume);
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
  const matching = tasks
    .filter(
      (t) =>
        t.row.id === opened || tab === 'all' ||
        (tab === 'debt' ? t.balance > 0 : !t.closed),
    )
    .filter((t) =>
      officeSearch([
        t.row.name,
        t.row.phone,
        t.row.service_title,
        t.row.office_invoice?.title,
        t.row.office_invoice ? 'AR-' + String(t.row.office_invoice.number).padStart(6, '0') : '',
      ]
        .join(' ')).includes(officeSearch(search)),
    );
  const unmatched=unassigned.filter(w=>officeSearch([w.name,w.phone].join(' ')).includes(officeSearch(search)));
  const filters=[
    ...(tab === 'today' && data.trackingAvailable ? [{id:'timer',label:'تایمردار',match:(t:Task)=>!!t.row.tracking?.timer_at}] : []),
    {id:'late',label:'عقب‌افتاده',match:(t:Task)=>t.days!==null&&t.days<0},
    {id:'today',label:'امروز',match:(t:Task)=>t.days===0},
    {id:'decision',label:'نیازمند تصمیم',match:(t:Task)=>t.needsDecision},
    {id:'reply',label:'پرونده بی‌پاسخ',match:(t:Task)=>t.reply},
  ];
  const active=filters.find(f=>f.id===focus);
  const filtered = active ? matching.filter(active.match) : matching;
  const tracking = tab === 'today' && data.trackingAvailable;
  const seenCount = tracking ? filtered.filter(t => t.row.tracking?.seen_at).length : 0;
  const visible = tracking && seenFilter
    ? filtered.filter(t => !!t.row.tracking?.seen_at === (seenFilter === 'seen'))
    : filtered;
  // A colleague marking this case as seen must not dismiss an open editor.
  const selected = tasks.find(t => t.row.id === opened);
  const shown = visible.slice(0, limit);
  if (selected && visible.includes(selected) && !shown.includes(selected)) shown.push(selected);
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
        {tab !== 'report' && <div className="grid w-full grid-cols-2 gap-2 sm:grid-cols-4 sm:has-[button:nth-child(5)]:grid-cols-5">
          {filters.map(f=><button type="button" key={f.id} aria-pressed={focus===f.id}
            className="rounded-xl border border-white/15 p-3 text-sm text-white/85 aria-pressed:border-gold aria-pressed:text-gold"
            onClick={()=>{setFocus(focus===f.id?'':f.id);setLimit(25)}}>
            <b>{digits(matching.filter(f.match).length)}</b> {f.label}
          </button>)}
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
      </div>
      <ReviewQueue onChat={onChat} revision={data}/>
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
              setFocus('');setTab(id);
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
              setFocus('');setTab('all');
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
              <summary className="cursor-pointer py-2">بی‌پاسخ بدون اتصال مشخص به پرونده ({digits(unmatched.length)})</summary>
              {unmatched.slice(0,unlinkedLimit).map((w) => (
                <div key={w.key} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 py-2">
                <a className="flex gap-2 py-2" href={'tel:' + w.phone.replace(/[^0-9+]/g, '')} key={w.key}>
                  <Phone size={14} />
                  {w.name || w.phone} ·{' '}
                  {new Date(w.since).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}
                </a>
                <button className="rounded-lg border border-gold/50 p-2 text-gold" onClick={()=>onChat({name:w.name||w.phone,phone:w.phone})}>گفتگو و تعیین پرونده</button>
                </div>
              ))}
              {unmatched.length>unlinkedLimit && <button className="p-3 text-gold" onClick={()=>setUnlinkedLimit(n=>n+25)}>نمایش بیشتر</button>}
            </details>
          )}
          {tracking && (
            <div role="group" aria-label="وضعیت مشاهده" className="flex flex-wrap items-center gap-2 text-xs">
              {([
                ['unseen', 'مشاهده‌نشده‌ها', filtered.length - seenCount],
                ['seen', 'مشاهده‌شده‌ها', seenCount],
              ] as const).map(([id, label, count]) => (
                <button key={id} type="button" aria-pressed={seenFilter === id}
                  title={seenFilter === id ? 'نمایش هر دو گروه' : label}
                  onClick={() => {
                    setSeenFilter(seenFilter === id ? null : id);
                    setLimit(25);
                  }}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1.5 font-bold text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-gold aria-pressed:bg-gold aria-pressed:text-[#07111f] sm:px-3">
                  {label}
                  <span className={ 'min-w-5 rounded-full px-1.5 py-0.5 text-center tabular-nums ' +
                    (seenFilter === id ? 'bg-black/10' : 'bg-gold/10 text-gold')}>{digits(count)}</span>
                </button>
              ))}
            </div>
          )}
          {!visible.length && <p className="py-3 text-xs text-white/60">
            {tracking && seenFilter && filtered.length
              ? (seenFilter === 'seen' ? 'پروندهٔ مشاهده‌شده‌ای در این فهرست نیست.' : 'همهٔ پرونده‌های این فهرست مشاهده شده‌اند.')
              : 'پرونده‌ای یافت نشد.'}
          </p>}
          {tab === 'today' && data.trackingAvailable === false &&
            <p role="alert" className="text-sm text-amber-300">وضعیت مشاهده و تایمرها در دسترس نیست. فهرست کامل کارهای باز نمایش داده می‌شود.</p>}
          {!!visible.length && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 py-1 text-xs">
              <span className="text-white/60">رنگ هر کار</span>
              <span className="flex items-center gap-1.5 text-[#ff9489]"><i className="size-2 rounded-sm bg-current"/>قرمز، وقت کم است</span>
              <span className="flex items-center gap-1.5 text-gold"><i className="size-2 rounded-sm bg-current"/>طلایی، ارزش بالا</span>
              <span className="flex items-center gap-1.5 text-emerald-300"><i className="size-2 rounded-sm bg-current"/>سبز، وجه رسیده</span>
            </div>
          )}
          {shown.map((task, index) => {
            const { row } = task;
            const known = (earliest.get(phoneKey(row.phone)) ?? Infinity) < Date.parse(row.created_at);
            return <PriorityRow key={row.id} expanded={!!selected} task={task} known={known}
              refresh={tracking ? load : undefined}
              rank={index < limit ? index + 1 : visible.indexOf(task) + 1} open={() => setOpened(row.id)}/>;
          })}
          {visible.length > limit && <button className="p-3 text-xs text-gold" onClick={() => setLimit(limit + 25)}>نمایش بیشتر</button>}
        </>
      )}
      </>}
    </section>
  );
}
