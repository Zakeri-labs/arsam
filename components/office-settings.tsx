'use client';

import { useEffect, useState } from 'react';
import { ReplySettings } from './case-replies';
import OfficePush from './office-push';
import OfficeMonitor from './office-monitor';
import { toast } from 'sonner';
import { confirmDialog } from './confirm-dialog';
import { officeSearch, type Options } from '@/lib/office';

type Config = { since: string | null; options: Options; revision: number };
const style = 'mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-[#07111f] p-2 text-white';

export default function OfficeSettings({alertsOnly=false}:{alertsOnly?:boolean}={}) {
  const [dirty, setDirty] = useState(false);
  const [config, setConfig] = useState<Config>();
  const [error, setError] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      const res = await fetch('/api/office/config', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const value: Config = await res.json();
      setDirty(false);
      setConfig(value);
      setEnabled(!!value.since);
      setError(false);
    } catch {
      setError(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (error)
    return (
      <button onClick={load} className="text-xs text-amber-200">
        دریافت تنظیمات دفتر ناموفق بود · تلاش مجدد
      </button>
    );
  if (!config) return null;
  const o = config.options;
  function update(patch: Partial<Options>) {
    setDirty(true);
    setConfig((prev) => (prev ? { ...prev, options: { ...prev.options, ...patch } } : prev));
  }
  async function save() {
    if (!config) return;
    if (
      (o.alerts || o.pendingAlerts) &&
      !(await confirmDialog({
        title: 'تأیید شماره خصوصی مدیر',
        message:
          (o.pendingAlerts ? 'پس از تأیید قالب، یک پیام آزمایشی ارسال می‌شود. پس از تحویل، هشدارهای انتخابی فعال می‌شوند. شماره +' : 'گزارش آماری دفتر با قالب واتساپ به شماره +') +
          o.manager +
          ' · شماره را تأیید می‌کنید؟',
        confirmText: 'تأیید شماره و ذخیره',
      }))
    )
      return;
    setBusy(true);
    try {
      const res = await fetch('/api/office/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          options: o,
          revision: config.revision,
          mode: enabled === !!config.since ? 'keep' : enabled ? 'now' : 'off',
        }),
      });
      if (res.status === 409) {
        await load();
        toast.error('تنظیمات تغییر کرده بود. دوباره بررسی کنید.');
        return;
      }
      if (!res.ok) throw new Error();
      setConfig(await res.json());
      setDirty(false);
      toast.success('تنظیمات دفتر ذخیره شد');
    } catch {
      toast.error('ذخیره نشد. شماره، نام قالب و زمان را بررسی کنید.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-[#0b172a] p-4 text-xs leading-6"
    >
      <datalist id="office-templates">
        <option value="office_daily_summary">گزارش آماری</option>
        <option value="office_manager_notification_fa">یادآوری ثابت</option>
      </datalist>
      {alertsOnly ? <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-black text-gold">واتساپ خصوصی مدیر</h3>
          <span className={'rounded-full border border-current/30 px-3 '+(o.alerts?'text-emerald-300':'text-amber-200')}>
            {dirty?'ذخیره نشده':o.alerts?'ارسال فعال':o.pendingAlerts?'ارسال غیرفعال تا تحویل آزمایش':'ارسال خاموش'}
          </span>
        </div>
        <p className="text-white/70">{o.template==='office_manager_notification_fa'?'اعلان ثابت با لینک پنل فقط به مدیر ارسال می‌شود.':'فقط تعداد و نوع هشدار به مدیر ارسال می‌شود.'} مشتری پیامی دریافت نمی‌کند.</p>
        <p className="text-white/60">برای دسترسی سریع در برنامه واتساپ، گفتگوی دفتر را روی گوشی خود سنجاق کنید.</p>
      </div> : <>
      <h3 className="font-black text-gold">پیگیری و گزارش دفتر</h3>
      <label className="flex items-center gap-2 font-bold">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        تحلیل گفتگو و ثبت خودکار پرونده
      </label>
      <p className="text-white/70">
        متن گفتگو، متن ویس و خلاصه مدارک از زمان فعال‌سازی برای OpenAI ارسال می‌شوند و هزینه دارند. ثبت مالی
        نیاز به تأیید دارد.
        {config.since &&
          ' شروع پردازش به وقت مسقط · ' +
            new Date(config.since).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          توقف پیگیری پس از چند ساعت؟
          <input
            className={style}
            type="number"
            min={1}
            max={720}
            value={o.idleHours}
            onChange={(e) => update({ idleHours: Number(e.target.value) })}
          />
        </label>
        <label>
          ظرفیت هر همکار در ساعت (پیام)
          <input
            className={style}
            type="number"
            min={1}
            value={o.capacity}
            onChange={(e) => update({ capacity: Number(e.target.value) })}
          />
        </label>
        <label>
          ظرفیت هر همکار در ساعت (مراجعه حضوری)
          <input
            className={style}
            type="number"
            min={1}
            max={100}
            value={o.visitsPerHour}
            onChange={(e) => update({ visitsPerHour: Number(e.target.value) })}
          />
        </label>
        <label>
          ظرفیت هر همکار در ساعت (درخواست تلفنی)
          <input
            className={style}
            type="number"
            min={1}
            max={100}
            value={o.callsPerHour}
            onChange={(e) => update({ callsPerHour: Number(e.target.value) })}
          />
        </label>
      </div>
      </>}
      <label className="flex items-center gap-2 font-bold">
        <input type="checkbox" checked={o.alerts} onChange={(e) => update({ alerts: e.target.checked, pendingAlerts: false })} />
        فعال‌سازی فوری واتساپ خصوصی مدیر
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={o.pendingAlerts} onChange={e => update({ pendingAlerts: e.target.checked, alerts: false })} />
        آزمایش خودکار پس از تأیید قالب و فعال‌سازی پس از تحویل پیام
      </label>
      {o.pendingAlerts && <p className="text-amber-200">تا تحویل پیام آزمایشی، گزارش‌ها خاموش می‌مانند. ذخیره دوباره تنظیمات، یک آزمایش تازه برنامه‌ریزی می‌کند.</p>}
      <p className="text-white/70">
        گزارش روزانه فقط شامل تعداد کارهاست. در صورت نیاز، یادآوری دوم شش ساعت بعد، حداکثر تا ساعت ۲۰ ارسال
        می‌شود. قالب گزارش یک متغیر دارد. قالب یادآوری ثابت فقط لینک پنل را ارسال می‌کند.
      </p>
      <fieldset disabled={!o.alerts && !o.pendingAlerts} className="grid gap-2 rounded-xl disabled:opacity-60">
        {(
          [

            ['stageAlerts', 'شروع مرحله جاری'],
            ['nearAlerts', 'نزدیک شدن مهلت'],
            ['overdueAlerts','گذشتن از مهلت'],
            ['paymentAlerts', 'دریافت وجه تأییدشده امروز'],
            ['dailyAlerts', 'خلاصه روزانه کارها'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#07111f] p-3">
            <span className="flex items-center gap-2 font-bold">
              <i className={'size-2 rounded-full '+({stageAlerts:'bg-sky-400',nearAlerts:'bg-amber-400',overdueAlerts:'bg-rose-400',paymentAlerts:'bg-emerald-400',dailyAlerts:'bg-slate-400'})[key]}/>
              {label}
            </span>
            <input type="checkbox" role="switch" className="office-toggle" checked={o[key]} onChange={(e) => update({ [key]: e.target.checked })} />
          </label>
        ))}
        <label>
          چند روز قبل از مهلت؟
          <input
            className={style}
            type="number"
            min={1}
            max={30}
            value={o.leadDays}
            onChange={(e) => update({ leadDays: Number(e.target.value) })}
          />
        </label>
        <p>
          هشدارهای رویداد در تمام ساعات فقط با نوع و تعداد موارد ارسال می‌شوند. فعال‌سازی می‌تواند رویدادهای
          امروز و مهلت‌های نزدیک قبلی را هم شامل شود.
        </p>
      </fieldset>
      {!alertsOnly&&<label className="block">
        ظرفیت روزانه هر نفر برای پرونده‌های سررسیددار
        <input
          className={style}
          type="number"
          min={1}
          max={500}
          value={o.casesPerDay}
          onChange={(e) => update({ casesPerDay: Number(e.target.value) })}
        />
      </label>}
      <p className="text-white/70">
        با فعال شدن گزارش و هشدار، هر سه دقیقه مهلت‌ها بررسی می‌شوند. بار اول موارد عقب‌افتاده قبلی هم در یک
        پیام شمارش می‌شوند. برای هر پرونده و تاریخ فقط یک بار تلاش می‌شود.
      </p>
      <details open={!alertsOnly} className="rounded-lg border border-white/10 p-2">
        <summary className="cursor-pointer text-gold">شماره مدیر، قالب و ساعت گزارش · {o.hour.toLocaleString('fa-IR')} به وقت مسقط</summary>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          شماره مدیر با کد کشور
          <input
            dir="ltr"
            type="tel"
            className={style}
            value={o.manager}
            onChange={(e) => update({ manager: officeSearch(e.target.value).replace(/[^0-9]/g, '') })}
          />
        </label>
        <label>
          نام قالب تأییدشده
          <input
            dir="ltr"
            className={style}
            list="office-templates"
            value={o.template}
            onChange={(e) => update({ template: e.target.value.trim() })}
          />
        </label>
        <label>
          کد زبان قالب
          <input
            dir="ltr"
            className={style}
            value={o.language}
            onChange={(e) => update({ language: e.target.value })}
          />
        </label>
        <label>
          ساعت گزارش به وقت مسقط
          <input
            className={style}
            type="number"
            min={0}
            max={20}
            value={o.hour}
            onChange={(e) => update({ hour: Number(e.target.value) })}
          />
        </label>
      </div>
      </details>
      <button className="rounded-lg bg-gold px-4 py-2 font-bold text-[#07111f]" onClick={save}>
        {alertsOnly?'ذخیره هشدارها':'ذخیره تنظیمات دفتر'}
      </button>
      {!alertsOnly&&<><PhoneConnection /><OfficePush /><ReplySettings /></>}
      <OfficeMonitor alertsOnly={alertsOnly} config={config} dirty={dirty} />
    </fieldset>
  );
}

function PhoneConnection() {
  const url = '/api/office/calls/config';
  const [active, setActive] = useState<boolean>();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void fetch(url, { cache: 'no-store' })
      .then(async (r) => {
        if (r.ok) setActive((await r.json()).active);
      })
      .catch(() => {});
  }, []);
  async function change(disable: boolean) {
    if (
      !(await confirmDialog({
        title: 'اتصال تلفن دفتر',
        message:
          'کلید قبلی بلافاصله از کار می‌افتد. برای دریافت تماس‌ها، سرویس تلفنی باید رویداد سازگار ارسال کند.',
        confirmText: disable ? 'قطع اتصال' : 'ساخت کلید',
      }))
    )
      return;
    setBusy(true);
    try {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: disable ? 'disable' : 'rotate' }),
      });
      if (!r.ok) throw Error();
      const result = await r.json();
      setActive(result.active);
      setToken(result.token || '');
    } catch {
      toast.error('تغییر اتصال تلفن انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="space-y-2 border-t border-white/10 pt-4">
      <summary className="cursor-pointer font-bold text-gold">
        اتصال سیستم تلفنی · {active === undefined ? 'وضعیت نامشخص' : active ? 'کلید ساخته شده' : 'غیرفعال'}
      </summary>
      <p>
        برای ثبت خودکار، سرویس تلفن باید تماس‌های بی‌پاسخ را با قالب زیر به این آدرس بفرستد. ثبت دستی در
        اولویت تماس امروز در دسترس است.
      </p>
      <div dir="ltr" className="break-all rounded bg-black/20 p-2">
        POST https://www.abuarsam.com/api/office/calls
        <br />
        Authorization: Bearer TOKEN
        <br />
        Content-Type: application/json
        <br />
        {JSON.stringify({
          event: 'missed',
          id: 'unique-call-id',
          phone: '968XXXXXXXX',
          occurredAt: 'YYYY-MM-DDTHH:mm:ssZ',
        })}
      </div>
      <button
        type="button"
        className="me-4 text-gold"
        disabled={busy || active === undefined}
        onClick={() => change(false)}
      >
        {active ? 'تعویض کلید' : 'ساخت کلید اتصال'}
      </button>
      {active && (
        <button type="button" className="text-red-300" disabled={busy} onClick={() => change(true)}>
          قطع اتصال
        </button>
      )}
      {token && (
        <label className="block">
          این کلید تنها یک بار نمایش داده می‌شود. آن را فقط در سرویس تلفنی وارد کنید.
          <input className={style} readOnly dir="ltr" value={token} onFocus={(e) => e.target.select()} />
          <button type="button" onClick={() => setToken('')}>
            پنهان کردن کلید
          </button>
        </label>
      )}
    </details>
  );
}
