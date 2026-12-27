'use client';
import { CheckCircle2, Clock3, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { labels, remaining, urgency, type Work } from '@/lib/office';
import { Plan, tone } from './office-plan';
import { toast } from 'sonner';
import { confirmDialog } from './confirm-dialog';
export type Destination = { id: string; title: string; created: string };
const fields = { summary: 'خلاصه', steps: 'مراحل', next_action: 'اقدام بعدی', worth: 'ارزش' };
type Value = string | Work['steps'] | null;
function describe(field: string, value: Value) {
  if (Array.isArray(value))
    return value.map(s => [s.done ? '✓' : '○', s.title, s.start, s.due].filter(Boolean).join(' ')).join('، ') || 'بدون مرحله';
  if (!value) return 'ثبت نشده';
  return field === 'worth' ? labels[value as Work['worth']] : value;
}
export type Insight = {
  deadline?: string | null;
  transfers?: {at: string; from: string | null; to: string; created: boolean}[] | null;
  id: string | null;
  title: string | null;
  previous: boolean;
  contact: boolean;
  locked: boolean;
  manual?: string;
  status: 'archive' | 'unsupported' | 'pending' | 'failed' | 'done';
  steps: Work['steps'] | null;
  worth: Work['worth'] | null;
  insight?: {
    action: string;
    mode?: string;
    changes?: Partial<Record<keyof typeof fields, {before: Value; after: Value}>>;
    title?: string;
    steps?: Work['steps'];
    named: boolean;
    next?: string;
    review?: string;
    reviewedAt?: string;
    resolution?: 'unrelated' | 'confirmed';
    at?: string;
    worth?: Work['worth'];
  };
};
export function messageSubject(info?: Insight) {
  const snapshot = info?.insight;
  if (info?.manual || snapshot?.resolution === 'unrelated' || (snapshot?.action === 'ignore' && !snapshot.review)) return info?.title;
  return snapshot?.title?.trim() || info?.title;
}

export function closest(info?: Insight) {
  const steps = info?.id ? info.steps : messageSubject(info) ? info?.insight?.steps : null;
  const dates=steps?.filter(s=>!s.done&&s.due).map(s=>s.due!)||[];
  if(info?.id&&info.deadline)dates.push(info.deadline);
  return dates.sort()[0];
}

const dateFormat = new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'long', timeZone: 'Asia/Muscat' });
const priorityLabel = { late: 'معوق', urgent: 'فوری', soon: 'نزدیک', normal: 'عادی' };

export function Deadline({ due, compact = false }: { due?: string | null; compact?: boolean }) {
  const days = due ? remaining(due) : NaN;
  if (!due || !Number.isFinite(days)) return compact ? null : <span className="text-white/60">بدون مهلت مشخص</span>;
  const priority = urgency(days);
  const count = Math.abs(days).toLocaleString('fa-IR');
  const left = days === 0 ? 'امروز' : days < 0 ? count + ' روز گذشته' : count + ' روز مانده';
  return (
    <span className={'inline-flex flex-wrap items-center gap-1 ' + tone[priority]}>
      <time dateTime={due} className="inline-flex items-center gap-1 whitespace-nowrap">
        <Clock3 size={12} aria-hidden />{dateFormat.format(Date.parse(due))} · {left}
      </time>
      {!compact && <span className="rounded border border-current/30 px-1.5 font-bold">{priorityLabel[priority]}</span>}
    </span>
  );
}

export function OfficeMessage({
  id,
  info,
  cases,
  reload,
  receipt,
  openCase,
  inHistory,
}: {
  receipt?: boolean;
  inHistory?: boolean;
  openCase?: (id: string) => void;
  id: string;
  info: Insight;
  cases: Destination[];
  reload: () => void;
}) {
  const [choice, setChoice] = useState(''),
    [title, setTitle] = useState(''),
    [busy, setBusy] = useState(false);
  const snapshot = info.insight;
  const due = closest(info);
  const review = !info.manual && snapshot?.review;
  const service = messageSubject(info);
  const worth = info.worth || (!info.manual && snapshot?.worth);
  const status = snapshot?.action==='reply' && !info.manual
    ? snapshot.mode==='auto' ? 'پاسخ خودکار AI' : 'پاسخ تأییدشدهٔ اپراتور'
    : info.id
    ? info.manual ? 'ثبت دستی در پرونده'
      : snapshot?.action === 'new' ? 'پرونده خودکار ایجاد شد'
      : snapshot?.action === 'continue' ? 'ثبت خودکار در پرونده'
      : 'ثبت‌شده در پرونده'
    : review ? 'ثبت نشده · تعیین پرونده'
    : snapshot?.resolution === 'unrelated' ? 'غیرکاری · ثبت نشد'
    : { archive: 'آرشیو · تحلیل نشده', unsupported: 'خارج از تحلیل', pending: 'در انتظار تحلیل',
        failed: 'تحلیل ناموفق · ثبت نشد', done: 'در پرونده ثبت نشد' }[info.status];
  async function resolveReview() {
    if (busy || !await confirmDialog({
      title: info.id ? 'تأیید ارتباط با این پرونده' : 'بستن بررسی بدون اتصال',
      message: info.id ? 'ارتباط پیام با همین پرونده تأیید شود؟' : 'این پیام به درخواست کاری مربوط نیست و بدون پرونده باقی بماند؟',
      confirmText: 'تأیید بررسی',
    })) return;
    setBusy(true);
    try {
      const response=await fetch('/api/office',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'resolveReview',id,expected:info.id})});
      if (!response.ok) throw Error();
      reload();
      window.dispatchEvent(new Event('office-changed'));
      toast.success('نتیجهٔ بررسی ثبت شد');
    } catch {
      toast.error('وضعیت پیام تغییر کرده یا پیشنهاد مالی نیاز به تعیین پرونده دارد.');
    } finally { setBusy(false); }
  }
  async function assign() {
    if (!choice || busy) return;
    if (
      !(await confirmDialog({
        title: 'تأیید پرونده پیام',
        message: 'فقط این پیام و مدرک پیوست آن منتقل می‌شوند. مراحل و خلاصه قبلی را جداگانه بررسی کنید.',
        confirmText: 'ثبت',
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch('/api/office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assign',
          id,
          expected: info.id,
          target: choice === ':new' ? null : choice,
          title: title.trim(),
        }),
      });
      if (!res.ok) throw Error();
      setChoice('');
      setTitle('');
      reload();
      window.dispatchEvent(new Event('office-changed'));
      toast.success('پرونده پیام ثبت شد');
    } catch {
      toast.error('اتصال انجام نشد. وضعیت پردازش و پرونده را دوباره بررسی کنید.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="وضعیت پیام" className="mt-2 rounded-xl border border-sky-300/20 bg-slate-950/60 px-2.5 py-2 text-xs leading-5 [overflow-wrap:anywhere]">
      {!inHistory && service && (
        <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex min-w-0 items-center gap-1 font-bold text-sky-200">
            <Sparkles size={13} className="shrink-0" aria-hidden />
            <span><span className="font-normal text-sky-200/75">{info.manual || !snapshot?.title ? 'پرونده' : 'برداشت هوشمند'} · </span>{service}</span>
          </span>
          <Deadline due={due} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={'inline-flex items-center gap-1 ' + (review || info.status === 'failed' ? 'text-amber-200' : info.id ? 'text-emerald-300' : 'text-slate-300')}>
          {info.id && <CheckCircle2 size={13} aria-hidden />}
          {status}{info.id && review && ' · نیازمند بررسی'}
        </span>
        {openCase && info.id && <button type="button" className="mr-auto text-emerald-200 underline underline-offset-4" onClick={() => openCase(info.id!)}>
          مشاهده پرونده
        </button>}
      </div>
      <details className="mt-1 border-t border-white/10 pt-1">
        <summary className="cursor-pointer font-bold text-gold">{info.id?'تغییرات پرونده':'تعیین پرونده · اتصال یا ایجاد'}</summary>
        {!info.manual && snapshot?.review && <div className="rounded-lg bg-amber-400/10 p-2 text-amber-100">
          {snapshot.review === 'chronology' && <p>این پیام قبل از ایجاد پرونده ارسال شده است. ارتباط آن را بررسی کنید.</p>}
          {!info.id && receipt ? <p>برای بررسی مالی، پروندهٔ رسید را تعیین کنید.</p> :
          <button type="button" disabled={busy} className="py-1 font-bold underline" onClick={resolveReview}>
            {info.id ? 'تأیید همین پرونده' : 'پیام غیرکاری است'}
          </button>}
        </div>}
        {info.locked ? (
          <p>اتصال به دلیل ثبت مالی قفل است.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <select
              className="w-full rounded-lg bg-[#152642] p-2"
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              aria-label="تعیین پرونده پیام"
            >
              <option value="">انتخاب پرونده یا ثبت جداگانه</option>
              <option value=":new">ثبت درخواست جداگانه</option>
              {cases
                .filter((c) => c.id !== info.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} · {new Date(c.created).toLocaleDateString('fa-IR')}
                  </option>
                ))}
            </select>
            {choice === ':new' && (
              <input
                value={title}
                maxLength={200}
                className="w-full rounded-lg bg-black/20 p-2"
                placeholder="عنوان خدمت"
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
            {choice && (
              <button
                type="button"
                className="rounded-lg bg-gold px-3 py-2 text-black"
                disabled={busy || (choice === ':new' && !title.trim())}
                onClick={assign}
              >
                {choice === ':new' ? 'ایجاد پرونده جدید' : 'افزودن به پرونده انتخابی'}
              </button>
            )}
          </div>
        )}
        {info.title && (inHistory || info.title !== service) && <p>پرونده · {info.title}</p>}
        {worth && <p className="text-amber-200">{labels[worth]}</p>}
        <p>
          {info.previous ? 'دارای سابقه قبل از پیام' : 'بدون سابقه قبلی'} ·{' '}
          {snapshot?.named
            ? 'نام در گفتگو تشخیص داده شد'
            : info.contact
              ? 'نام مخاطب واتساپ موجود است'
              : 'شماره تماس'}
        </p>
        {snapshot?.reviewedAt && <p>بررسی شد · {snapshot.resolution==='confirmed'?'ارتباط تأیید شد':'غیرکاری'} · {new Date(snapshot.reviewedAt).toLocaleString('fa-IR',{timeZone:'Asia/Muscat'})}</p>}
        {info.status==='done' && !info.manual && !snapshot?.action && <p>جزئیات تصمیم اولیه برای این پیام قدیمی ثبت نشده است.</p>}
        {snapshot?.action && snapshot.action !== 'reply' && (
          <div className="rounded-lg bg-black/20 p-2">
            <b>برداشت هنگام تحلیل</b>
            <p>
              {snapshot.title} {snapshot.next}
            </p>
            {snapshot.steps?.map((s, i) => (
              <p key={i}>
                {s.done ? '✓' : '○'} {s.title} {s.due}
              </p>
            ))}
            {snapshot.at && (
              <time>{new Date(snapshot.at).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}</time>
            )}
          </div>
        )}
        {snapshot?.changes && snapshot.action !== 'ignore' && (
          <div className="my-2 space-y-1 rounded-lg bg-white/5 p-2">
            <b>اثر پیام هنگام ثبت در پرونده</b>
            {!Object.keys(snapshot.changes).length && <p>اطلاعات پیگیری تغییری نکرد.</p>}
            {Object.entries(snapshot.changes).map(([field, change]) => (
              <div key={field}>
                <span className="text-gold">{fields[field as keyof typeof fields]}</span>
                {change.before !== null && <p className="text-white/65">قبلی · {describe(field, change.before)}</p>}
                <p>ثبت‌شده · {describe(field, change.after)}</p>
              </div>
            ))}
          </div>
        )}
        {info.transfers?.map((move, i) => (
          <p key={i}>
            {move.created ? 'ثبت جداگانه' : 'اتصال دستی'} · {move.from && 'از «' + move.from + '» '}
            به «{move.to}» · {new Date(move.at).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}
          </p>
        ))}
        {info.steps?.length ? <details><summary className="cursor-pointer text-gold">مراحل فعلی پرونده</summary><Plan steps={info.steps} /></details> : null}
        {info.manual && !info.transfers?.length && (
          <p>اصلاح دستی · {new Date(info.manual).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}</p>
        )}
      </details>
    </section>
  );
}
