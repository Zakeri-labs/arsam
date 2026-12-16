'use client';

import { useEffect, useState } from 'react';
import OfficeMonitor from './office-monitor';
import { toast } from 'sonner';
import { confirmDialog } from './confirm-dialog';
import type { Options } from '@/lib/office';

type Config = { since: string | null; options: Options; revision: number };
const style = 'mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-[#07111f] p-2 text-white';

export default function OfficeSettings() {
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
      o.alerts &&
      !(await confirmDialog({
        title: 'تأیید شماره خصوصی مدیر',
        message:
          'گزارش آماری دفتر با قالب واتساپ به شماره +' +
          o.manager +
          ' ارسال خواهد شد. مالکیت این شماره و تأیید قالب را بررسی کرده‌اید؟',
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
      </div>
      <label className="flex items-center gap-2 font-bold">
        <input type="checkbox" checked={o.alerts} onChange={(e) => update({ alerts: e.target.checked })} />
        ارسال گزارش خصوصی واتساپ مدیر
      </label>
      <p className="text-white/70">
        گزارش روزانه فقط شامل تعداد کارهاست. در صورت نیاز، یادآوری دوم شش ساعت بعد، حداکثر تا ساعت ۲۰ ارسال
        می‌شود. قالب تأییدشده باید یک متغیر متنی در بدنه داشته باشد.
      </p>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={o.overdueAlerts}
          disabled={!o.alerts}
          onChange={(e) => update({ overdueAlerts: e.target.checked })}
        />
        هشدار جداگانه برای مهلت‌های گذشته، حتی نیمه‌شب
      </label>
      <p className="text-white/70">
        با فعال شدن گزارش و هشدار، هر سه دقیقه مهلت‌ها بررسی می‌شوند. بار اول موارد عقب‌افتاده قبلی هم در یک
        پیام شمارش می‌شوند. برای هر پرونده و تاریخ فقط یک بار تلاش می‌شود.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          شماره مدیر با کد کشور
          <input
            dir="ltr"
            type="tel"
            className={style}
            value={o.manager}
            onChange={(e) => update({ manager: e.target.value.replace(/[^0-9]/g, '') })}
          />
        </label>
        <label>
          نام قالب تأییدشده
          <input
            dir="ltr"
            className={style}
            value={o.template}
            onChange={(e) => update({ template: e.target.value })}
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
      <button className="rounded-lg bg-gold px-4 py-2 font-bold text-[#07111f]" onClick={save}>
        ذخیره تنظیمات دفتر
      </button>
      <OfficeMonitor config={config} dirty={dirty} />
    </fieldset>
  );
}
