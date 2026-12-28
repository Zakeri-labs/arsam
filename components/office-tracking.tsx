import { useEffect, useState } from 'react';
import { Eye, Timer, Undo2 } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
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
  return <span className="flex flex-col items-center text-[11px] leading-4">
    <strong role="timer" className={end <= now ? 'text-red-300' : 'text-gold'}>
      <bdi className="tabular-nums">{remaining(end - now)}</bdi>
    </strong>
    <time dateTime={at} className="hidden text-[10px] font-normal text-slate-300 @[420px]:inline">{new Date(end).toLocaleString('fa-IR', {
      timeZone: 'Asia/Muscat', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    })} مسقط</time>
  </span>;
}

const pill = 'inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border px-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-50 @[640px]:min-h-10 @[640px]:flex-none @[640px]:px-3';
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

  const timerLabel = at ? 'ویرایش تایمر' : 'تنظیم تایمر';
  return <>
    <button type="button" disabled={busy || draft !== null} onClick={() => save('seen', !seen)}
      aria-label={seen ? 'بازگرداندن به مشاهده‌نشده‌ها' : 'مشاهده شد'}
      className={pill + ' border-white/10 bg-white/5 text-slate-100 hover:border-emerald-400/40 hover:bg-emerald-400/10 hover:text-emerald-200'}>
      {seen ? <Undo2 size={16} aria-hidden/> : <Eye size={16} aria-hidden/>}
      <span className="whitespace-nowrap">{seen ? 'بازگرداندن' : 'مشاهده شد'}</span>
    </button>
    <Popover open={draft !== null} onOpenChange={open => {
      if (!busy) setDraft(open ? muscatMinute(at ? Date.parse(at) : Date.now() + 86400000) : null);
    }}>
      <PopoverTrigger asChild>
        <button type="button" disabled={busy} aria-label={timerLabel} title={timerLabel}
          className={pill + ' border-sky-300/20 bg-sky-400/5 text-sky-200 hover:bg-sky-400/15 data-[state=open]:border-sky-300'}>
          <Timer size={16} aria-hidden className="shrink-0"/>
          {at ? <Countdown at={at}/> : <span className="whitespace-nowrap">{timerLabel}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent dir="rtl" aria-label={timerLabel} collisionPadding={10} sideOffset={8}
        className="w-80 max-w-[calc(100vw-20px)] rounded-2xl border-white/15 bg-[#101e33] text-sm text-white shadow-xl">
        <form className="grid min-w-0 gap-3 text-xs"
          onSubmit={e => { e.preventDefault(); if (draft !== null) void save('timer', draft); }}>
          <label className="grid min-w-0 gap-2 font-bold">پایان تایمر به وقت مسقط
            <input type="datetime-local" dir="ltr" required value={draft ?? ''} disabled={busy}
              onChange={e => setDraft(e.target.value)}
              className="min-w-0 w-full rounded-lg border border-white/20 bg-slate-950 p-2 text-base [color-scheme:dark]"/>
          </label>
          <div className="flex items-center justify-between">
            <button type="button" disabled={busy} className={control + ' text-sky-200'} onClick={() => setDraft(muscatMinute(Date.now() + 86400000))}>فردا همین ساعت</button>
            {at && <button type="button" disabled={busy} className={control + ' text-red-300'} onClick={() => save('timer', null)}>حذف تایمر</button>}
          </div>
          <div className="flex gap-2">
            <button disabled={busy} className="min-h-10 flex-1 rounded-lg bg-gold font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50">ذخیره تایمر</button>
            <button type="button" disabled={busy} className={control} onClick={() => setDraft(null)}>انصراف</button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  </>;
}
