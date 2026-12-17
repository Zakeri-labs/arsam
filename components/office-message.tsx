'use client';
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
export function closest(info?: Insight) {
  return info?.steps
    ?.filter((s) => !s.done && s.due)
    .map((s) => s.due!)
    .sort()[0];
}
export function OfficeMessage({
  id,
  info,
  cases,
  reload,
  receipt,
}: {
  receipt?: boolean;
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
  const days = due ? remaining(due) : null;
  const worth = info.worth || (!info.manual && snapshot?.worth);
  const status = snapshot?.action==='reply' && !info.manual
    ? snapshot.mode==='auto' ? 'پاسخ خودکار AI' : 'پاسخ تأییدشدهٔ اپراتور'
    : info.id
    ? info.manual
      ? 'به‌صورت دستی در پرونده ثبت شد'
      : snapshot?.action === 'new'
        ? 'پرونده جدید به‌صورت خودکار ایجاد شد'
        : snapshot?.action === 'continue'
          ? 'به‌صورت خودکار در پرونده ثبت شد'
          : 'در پرونده ثبت شد'
    : snapshot?.review
      ? 'نیازمند تعیین پرونده'
      : {
          archive: 'آرشیو',
          unsupported: 'خارج از تحلیل',
          pending: 'در انتظار تحلیل',
          failed: 'تحلیل ناموفق',
          done: 'بدون اتصال',
        }[info.status];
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
    <details className="mt-2 border-t border-white/10 pt-1 text-[11px] leading-6">
      <summary className="cursor-pointer break-words text-emerald-200">
        {info.id && <span aria-hidden="true">✅ </span>}
        {status} {info.title && ' · ' + info.title}
        {days !== null && (
          <span className={tone[urgency(days)]}>
            {' '}
            · {due} {days < 0 ? 'گذشته' : days <= 3 ? 'فوری' : days <= 10 ? 'نزدیک' : 'عادی'}
          </span>
        )}
        {worth && <span className="text-amber-200"> · {labels[worth]}</span>}
      </summary>
      <p>
        {info.previous ? 'دارای سابقه قبل از پیام' : 'بدون سابقه قبلی'} ·{' '}
        {snapshot?.named
          ? 'نام در گفتگو تشخیص داده شد'
          : info.contact
            ? 'نام مخاطب واتساپ موجود است'
            : 'شماره تماس'}
      </p>
      {!info.manual && snapshot?.review && <div className="rounded-lg bg-amber-400/10 p-2 text-amber-100">
        {snapshot.review === 'chronology' && <p>این پیام قبل از ایجاد پرونده ارسال شده است. ارتباط آن را بررسی کنید.</p>}
        {!info.id && receipt ? <p>برای بررسی مالی، پروندهٔ رسید را تعیین کنید.</p> :
        <button type="button" disabled={busy} className="py-1 font-bold underline" onClick={resolveReview}>
          {info.id ? 'تأیید همین پرونده' : 'پیام غیرکاری است'}
        </button>}
      </div>}
      {snapshot?.reviewedAt && <p>بررسی شد · {snapshot.resolution==='confirmed'?'ارتباط تأیید شد':'غیرکاری'} · {new Date(snapshot.reviewedAt).toLocaleString('fa-IR',{timeZone:'Asia/Muscat'})}</p>}
      {info.status==='done' && !info.manual && !snapshot?.action && <p>جزئیات تصمیم اولیه برای این پیام قدیمی ثبت نشده است.</p>}
      {snapshot?.action && snapshot.action!=='reply' && (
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
    </details>
  );
}
