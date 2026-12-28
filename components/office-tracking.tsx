import { useEffect, useState } from 'react';
import { Eye, Timer, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CaseRow } from '@/lib/office';
import { muscatMinute, remaining, timerInstant } from '@/lib/office-timer';

function Countdown({ at }: { at: string }) {
  const end = Date.parse(at);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= end) clearInterval(interval);
    };
    const interval = setInterval(tick, 1000);
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [end]);
  return <span className="flex flex-wrap items-center gap-2">
    <strong role="timer" className={end <= now ? 'text-red-300' : 'text-gold'}>
      <bdi className="tabular-nums">{remaining(end - now)}</bdi>
    </strong>
    <time dateTime={at} className="text-slate-300">{new Date(end).toLocaleString('fa-IR', {
      timeZone: 'Asia/Muscat', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    })} مسقط</time>
  </span>;
}

const control = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-2 hover:bg-white/10 disabled:opacity-50';

export function Tracking({ row, refresh }: { row: CaseRow; refresh: () => Promise<void> }) {
  const seen = !!row.tracking?.seen_at;
  const at = row.tracking?.timer_at;
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(field: 'timer' | 'seen', value: string | boolean | null) {
    if (busy) return;
    if (field === 'timer' && typeof value === 'string' && (timerInstant(value) ?? 0) <= Date.now()) {
      toast.error('تاریخ و ساعتی در آینده انتخاب کنید.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/office', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'tracking', id: row.id, field, value}),
      });
      if (!res.ok) throw new Error();
      setDraft(null);
      toast.success(field === 'timer' ? value ? 'تایمر تنظیم شد' : 'تایمر حذف شد'
        : value ? 'به مشاهده‌شده‌ها منتقل شد' : 'به مشاهده‌نشده‌ها برگشت');
      await refresh();
    } catch {
      toast.error('ذخیره نشد. صفحه را تازه کنید و دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }

  return <div dir="rtl" className="border-t border-white/10 px-2 py-1 text-xs text-slate-200">
    <div className="flex flex-wrap items-center gap-x-2">
      <button type="button" className={control} disabled={busy || draft !== null} onClick={() => save('seen', !seen)}>
        {seen ? <Undo2 size={15}/> : <Eye size={15}/>}
        {seen ? 'بازگرداندن به مشاهده‌نشده‌ها' : 'مشاهده شد'}
      </button>
      <button type="button" className={control + ' text-gold'} disabled={busy}
        aria-expanded={draft !== null}
        onClick={() => setDraft(draft !== null ? null : muscatMinute(at ? Date.parse(at) : Date.now() + 86400000))}>
        <Timer size={15}/>{at ? 'ویرایش تایمر' : 'تنظیم تایمر'}
      </button>
      {at && <Countdown at={at}/>}
    </div>
    {draft !== null && <form className="flex flex-wrap items-end gap-2 p-2"
      onSubmit={e => { e.preventDefault(); void save('timer', draft); }}>
      <label className="grid min-w-0 gap-2">پایان تایمر به وقت مسقط
        <input type="datetime-local" dir="ltr" required value={draft} disabled={busy}
          onChange={e => setDraft(e.target.value)}
          className="min-w-0 max-w-full rounded-lg border border-white/20 bg-slate-950 p-2 [color-scheme:dark]"/>
      </label>
      <button type="button" disabled={busy} className={control} onClick={() => setDraft(muscatMinute(Date.now() + 86400000))}>فردا همین ساعت</button>
      <button disabled={busy} className={control + ' bg-gold font-bold text-slate-950 hover:bg-amber-300'}>ذخیره تایمر</button>
      <button type="button" disabled={busy} className={control} onClick={() => setDraft(null)}>انصراف</button>
      {at && <button type="button" disabled={busy} className={control + ' text-red-300'} onClick={() => save('timer', null)}>حذف تایمر</button>}
    </form>}
  </div>;
}
