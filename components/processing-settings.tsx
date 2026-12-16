'use client';

import { useEffect, useState } from 'react';
import { FileSearch, Mic, Settings } from 'lucide-react';
import { toast } from 'sonner';
import { confirmDialog } from './confirm-dialog';

const endpoint = '/api/settings/whatsapp-processing';
const queues = [
  { key: 'voice', title: 'تبدیل ویس به متن', detail: 'پیام‌های صوتی مشتری و دفتر', Icon: Mic },
  { key: 'documents', title: 'تحلیل مدارک', detail: 'عکس‌ها و PDFهای دریافتی از مشتری', Icon: FileSearch },
] as const;
type Queue = typeof queues[number]['key'];
type Cutoffs = Record<Queue, string | null>;
type Saved = Cutoffs & { revision: number; configured: boolean };

// Use the office clock (UTC+4), independent of the device's time zone.
function officeTime(iso: string) {
  return new Date(Date.parse(iso) + 4 * 3600000).toISOString().slice(0, 16);
}

export default function ProcessingSettings() {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [draft, setDraft] = useState<Cutoffs>({ voice: null, documents: null });
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch(endpoint, { signal: controller.signal, cache: 'no-store' })
      .then(async res => {
        if (!res.ok) throw new Error();
        const value: Saved = await res.json();
        setSaved(value);
        setDraft({ voice: value.voice, documents: value.documents });
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [reload]);

  function change(key: Queue, value: string | null) {
    setDraft(current => ({ ...current, [key]: value }));
  }
  async function save() {
    if (!saved || saving) return;
    const historical = queues.some(({ key }) => {
      const value = draft[key];
      return value && value !== 'now' && value !== saved[key] && Date.parse(value) < Date.now();
    });
    if (historical && !(await confirmDialog({
      title: 'پردازش پیام‌های قبلی',
      message: 'با این تاریخ، فایل‌های پردازش‌نشده از گذشته هم برای OpenAI ارسال می‌شوند و هزینه دارند. ادامه می‌دهید؟',
      confirmText: 'تأیید و ذخیره',
    }))) return;
    setSaving(true);
    try {
      const res = await fetch(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, revision: saved.revision }),
      });
      if (res.status === 409) {
        toast.error('تنظیمات در پنجره دیگری تغییر کرد. آخرین مقادیر دوباره بارگذاری می‌شوند.');
        setSaved(null);
        setReload(n => n + 1);
        return;
      }
      if (!res.ok) throw new Error();
      const value: Saved = await res.json();
      setSaved(value);
      setDraft({ voice: value.voice, documents: value.documents });
      toast.success('تنظیمات پردازش واتساپ ذخیره شد');
    } catch {
      toast.error('ذخیره تنظیمات انجام نشد. دوباره تلاش کنید.');
    } finally {
      setSaving(false);
    }
  }

  return <section dir="rtl" className="space-y-4 rounded-2xl border border-white/10 bg-[#0b172a] p-4 shadow-lg sm:p-5">
    <h3 className="flex items-center gap-2 text-[13px] font-black">
      <Settings size={17} className="text-gold" /> پردازش هوشمند واتساپ
    </h3>
    {failed ? <button type="button" className="text-xs text-gold" onClick={() => setReload(n => n + 1)}>
      دریافت تنظیمات ناموفق بود · تلاش مجدد
    </button> : !saved ? <p className="text-xs text-white/60">در حال دریافت تنظیمات…</p> : <>
      <p className="text-xs leading-6 text-white/70">
        فایل‌های انتخاب‌شده از زمان شروع به OpenAI ارسال می‌شوند و هزینه دارند. زمان‌ها به وقت مسقط هستند.
        با خاموش کردن هر بخش، نتایج قبلی باقی می‌مانند و درخواست‌های در حال اجرا ممکن است تکمیل شوند.
      </p>
      {!saved.configured && <p role="status" className="text-xs text-amber-200">
        کلید OpenAI روی سرور تنظیم نشده است. پردازش تا زمان تنظیم کلید انجام نمی‌شود.
      </p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {queues.map(({ key, title, detail, Icon }) => {
          const value = draft[key];
          return <fieldset key={key} disabled={saving} className="min-w-0 space-y-3 rounded-xl border border-white/10 bg-[#07111f] p-3 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-bold">
              <Icon size={16} className="text-emerald-300" /> {title}
              <input className="mr-auto h-5 w-5 accent-emerald-400" type="checkbox" checked={value !== null}
                onChange={e => change(key, e.target.checked ? saved[key] ?? 'now' : null)} />
            </label>
            <p className="text-[11px] text-white/60">{detail}</p>
            {value !== null && <div className="space-y-2">
              <label className="flex items-center gap-2">
                <input type="radio" name={key} checked={value === 'now'} onChange={() => change(key, 'now')} />
                از لحظه ذخیره
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name={key} checked={value !== 'now'}
                  onChange={() => change(key, saved[key] ?? '')} />
                از تاریخ و ساعت مشخص
              </label>
              {value !== 'now' && <input type="datetime-local" dir="ltr" aria-label={'زمان شروع ' + title}
                className="w-full min-w-0 rounded-lg border border-white/15 bg-[#142442] p-2 text-white [color-scheme:dark]"
                value={value ? officeTime(value) : ''} onChange={e => {
                  const time = Date.parse(e.target.value + '+04:00');
                  change(key, Number.isFinite(time) ? new Date(time).toISOString() : '');
                }} />}
            </div>}
          </fieldset>;
        })}
      </div>
      <button type="button" onClick={save}
        disabled={saving || queues.some(({ key }) => draft[key] === '') || queues.every(({ key }) => draft[key] === saved[key])}
        className="rounded-xl bg-gold px-4 py-3 text-xs font-black text-[#07111f] disabled:opacity-40">
        {saving ? 'در حال ذخیره…' : 'ذخیره تنظیمات پردازش'}
      </button>
    </>}
  </section>;
}
