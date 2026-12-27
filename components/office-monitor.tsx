'use client';

import { useState, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { confirmDialog } from './confirm-dialog';
import type { Options } from '@/lib/office';

const labels: Record<string, string> = {
  no_speech: 'گفتار قابل تشخیص نبود. فایل را دستی بررسی کنید.',
  size: 'حجم فایل بیشتر از حد مجاز است',
  download: 'دریافت فایل انجام نشد',
  format: 'فرمت فایل پشتیبانی نمی‌شود',
  schema: 'ساختار پاسخ تحلیل نامعتبر است',
  output: 'پاسخ تحلیل کامل نشده',
  timeout: 'زمان پردازش تمام شد',
  voice: 'تبدیل ویس',
  document: 'تحلیل مدرک',
  analysis: 'تحلیل گفتگو',
  daily: 'گزارش دفتر',
  reminder: 'یادآوری تجمیعی دفتر',
  stage: 'شروع مرحله',
  near: 'نزدیک شدن مهلت',
  payment: 'دریافت وجه',
  overdue: 'هشدار مهلت',
  test: 'آزمایشی',
  sending: 'در حال ارسال',
  accepted: 'پذیرفته‌شده توسط سرویس',
  sent: 'ارسال شد',
  delivered: 'تحویل شد',
  read: 'خوانده شد',
  failed: 'ناموفق',
  'WA 100': 'واتساپ پارامتر ارسال را نپذیرفت (۱۰۰)',
  connector: 'کلید سرویس تنظیم نشده',
  network: 'خطای ارتباط، وضعیت تحویل نامشخص',
};
type Failure = {
  id: string;
  stage: string;
  suffix: string;
  reason?: string;
  expired: string;
  sent_at: string;
};
const templateLabels: Record<string, string> = {
  approved: 'تأییدشده',
  category: 'قالب یادآوری باید در دسته خدماتی تأیید شود',
  pending: 'در انتظار تأیید واتساپ',
  rejected: 'رد شده',
  disabled: 'غیرفعال',
  paused: 'متوقف',
  parameters: 'متن قالب باید یک متغیر شماره ۱ داشته باشد',
  missing: 'قالب ذخیره‌شده در فهرست سرویس پیدا نشد',
  language: 'زبان انتخابی با زبان قالب مطابقت ندارد',
  unset: 'قالب انتخاب نشده',
  unknown: 'وضعیت نامشخص',
  connector: 'کلید سرویس تنظیم نشده',
  network: 'ارتباط با سرویس برقرار نشد',
};
type Report = {
  templateStatus: string;
  health?: {status:string;phone:boolean;business:boolean}|null;
  lastCall: string | null;
  usage?:
    | {
        stage: string;
        model: string;
        calls: number;
        seconds: number;
        tokens: number;
        usd: number;
        unpriced: number;
      }[]
    | null;
  history: { slot: string; kind: string; status: string; error_code: string | null; created_at: string }[];
  failed: Failure[];
  count: number;
};
const date = (s: string) =>
  new Date(s).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat', dateStyle: 'short', timeStyle: 'short' });
const url = '/api/office/monitor';
const button = 'rounded-lg border border-gold/50 text-gold px-3 py-2 disabled:opacity-50';
export default function OfficeMonitor({
  config,
  dirty,
  alertsOnly=false,
}: {
  alertsOnly?:boolean;
  config: { options: Options; revision: number };
  dirty: boolean;
}) {
  const [data, setData] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const o = config.options;
  const lastTest=data?.history.find(h=>h.kind==='test' && (h.slot==='activation-'+config.revision || h.slot.startsWith('activation-'+config.revision+'-')));
  const waiting=lastTest && !['failed','delivered','read'].includes(lastTest.status);
  const uncertain=lastTest?.error_code==='network' || lastTest?.error_code?.startsWith('HTTP 5');
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw Error();
      setData(await res.json());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load,config.revision]);
  useEffect(()=>{
    if(!o.pendingAlerts || !waiting)return;
    const timer=setInterval(()=>{if(!document.hidden)void load()},30000);
    return ()=>clearInterval(timer);
  },[o.pendingAlerts,waiting,load]);
  async function act(f?: Failure) {
    if (
      !(await confirmDialog({
        title: f ? 'تلاش مجدد برای پردازش' : 'ارسال واقعی پیام آزمایشی',
        message: f
          ? labels[f.stage] + ' دوباره در صف قرار می‌گیرد و ممکن است هزینه OpenAI داشته باشد.'
          : 'یک پیام با قالب ' +
            o.template +
            ' فقط به شماره +' +
            o.manager +
            ' ارسال می‌شود. مالکیت شماره و تأیید قالب را بررسی کرده‌اید؟ ارسال ممکن است هزینه داشته باشد.',
        confirmText: f ? 'ثبت در صف' : 'ارسال آزمایشی',
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          f
            ? { action: 'retry', id: f.id, stage: f.stage, expired: f.expired }
            : { action: 'test', revision: config.revision },
        ),
      });
      if (res.ok)
        toast.success(
          f ? 'در صف پردازش قرار گرفت' : 'سرویس واتساپ پیام را پذیرفت. وضعیت تحویل را در سوابق بررسی کنید.',
        );
      else
        toast.error(
          res.status === 422
            ? 'تأیید قالب، زبان و متغیر پیام را در وضعیت سرویس بررسی کنید.'
            : res.status === 429
            ? 'در هر دقیقه یک آزمایش مجاز است'
            : res.status === 409
              ? 'وضعیت تغییر کرده یا آزمایش قبلاً ثبت شده است. سوابق تحویل را بررسی کنید.'
              : 'عملیات انجام نشد. سوابق و تنظیمات را بررسی کنید.',
        );
    } catch {
      toast.error('خطای ارتباط. پیش از تکرار، وضعیت را بررسی کنید.');
    } finally {
      await load();
    }
  }
  return (
    <div className="space-y-3 border-t border-white/10 pt-4">
      {o.pendingAlerts && lastTest && <div role="status" className="rounded-xl bg-white/5 p-3 text-sm">
        <p>آخرین آزمایش همین تنظیمات · {date(lastTest.created_at)}</p>
        <p className={lastTest.status==='failed'?'text-rose-300':'text-amber-200'}>
          {uncertain?'تحویل نامشخص است. پیش از تلاش دوباره سوابق سرویس را بررسی کنید.':
            lastTest.status==='failed' ? 'ارسال ناموفق · '+(labels[lastTest.error_code||'']||lastTest.error_code||'خطای سرویس'):
            waiting?'پیام هنوز تحویل نشده است. ارسال تکراری متوقف است.':'تحویل تأیید شد. برای بررسی فعال‌سازی، تنظیمات را تازه کنید.'}
        </p>
        {lastTest.error_code?.startsWith('WA 100') && <p>واتساپ درخواست ارسال را رد کرد. مشخصات فرستنده، گیرنده و متغیر قالب را بررسی کنید.</p>}
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={button}
          disabled={busy || dirty || !!(o.pendingAlerts && (waiting || uncertain)) || !o.manager || !o.template || data?.templateStatus !== 'approved'}
          onClick={() => act()}
        >
          ارسال پیام آزمایشی به مدیر
        </button>
        <button type="button" className={button} disabled={busy} onClick={load}>
          به‌روزرسانی سوابق
        </button>
      </div>
      <p className="text-white/70">
        ابتدا شماره و قالب تأییدشده را ذخیره کنید. پیام آزمایشی حتی با گزارش خودکار خاموش قابل ارسال است.
      </p>
      {error && (
        <p role="alert" className="text-red-300">
          دریافت سوابق ناموفق بود. دوباره به‌روزرسانی کنید.
        </p>
      )}
      {data && (
        <>
          {data.health?.status==='LIMITED'&&<p className="text-amber-200">سرویس ارسال محدود است. {data.health.business&&'وضعیت تأیید کسب‌وکار را بررسی کنید. '}{data.health.phone&&'وضعیت شماره و نام نمایشی را بررسی کنید.'}</p>}
          {data.health?.status==='BLOCKED'&&<p role="alert">ارسال از سوی سرویس مسدود شده است.</p>}
          <p>قالب ذخیره‌شده مدیر · {templateLabels[data.templateStatus] || data.templateStatus}</p>
          {!alertsOnly&&<>
          <p>آخرین تماس بی‌پاسخ خودکار · {data.lastCall ? date(data.lastCall) : 'هنوز تماسی دریافت نشده است'}</p>
          <h4 className="font-bold text-gold">مصرف OpenAI در ۳۰ روز اخیر</h4>
          {data.usage ? (
            <div className="space-y-1">
              <p>
                هزینه تخمینی ثبت‌شده · {data.usage.reduce((n, r) => n + Number(r.usd), 0).toFixed(5)} دلار
              </p>
              {data.usage.map((r) => (
                <p key={r.model + r.stage}>
                  {labels[r.stage]} · <bdi>{r.model}</bdi> · {r.calls} درخواست ·{' '}
                  {r.stage === 'voice' ? r.seconds + ' ثانیه' : r.tokens + ' توکن'} ·{' '}
                  {Number(r.usd).toFixed(5)} دلار {r.unpriced > 0 && ' · بدون نرخ یا آمار مصرف ' + r.unpriced}
                </p>
              ))}
              <p className="text-white/70">
                از زمان انتشار، بر اساس پاسخ‌های ثبت‌شده و نرخ استاندارد. تلاش‌های مجدد هم شمرده می‌شوند.
                هزینه نهایی را در صورتحساب OpenAI بررسی کنید.
              </p>
            </div>
          ) : (
            <p>آمار مصرف در دسترس نیست.</p>
          )}
          <h4 className="font-bold">پردازش‌های ناموفق ({data.count})</h4>
          <p className="text-white/70">
            حداکثر ۵۰ مورد پس از سه تلاش، فقط از زمان فعال‌سازی هر سرویس. زمان‌ها به وقت مسقط هستند.
          </p>
          <div className="max-h-64 overflow-auto">
            {!data.failed.length && !error && 'پردازش ناموفقی وجود ندارد.'}
            {data.failed.map((f) => (
              <div
                key={f.stage + f.id}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 py-2"
              >
                <span>
                  {labels[f.stage]} · شماره منتهی به {f.suffix} · {date(f.sent_at)}{' '}
                  {f.reason && <bdi> · {labels[f.reason]||f.reason}</bdi>}
                </span>
                <button type="button" className={button} disabled={busy || error} onClick={() => act(f)}>
                  تلاش مجدد
                </button>
              </div>
            ))}
          </div>
          </>}
          <h4 className="font-bold">سوابق ارسال واتساپ مدیر · ۵۰ مورد آخر</h4>
          <div className="max-h-64 overflow-auto">
            {!data.history.length && !error && 'هنوز پیامی ثبت نشده است.'}
            {data.history.map((h) => (
              <div
                key={h.slot}
                className="flex flex-wrap justify-between gap-2 border-b border-white/10 py-2"
              >
                <span>
                  {labels[h.kind]} · {date(h.created_at)}
                </span>
                <span className={h.status === 'failed' ? 'text-red-300' : 'text-white/80'}>
                  {labels[h.status] || h.status} {h.error_code && (labels[h.error_code] || h.error_code)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
