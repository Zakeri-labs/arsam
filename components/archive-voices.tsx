'use client';

import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

type Row = { id:string; sent_at:string; from_me:boolean };
type Props = {
  chat:string;
  convert:(id:string, language:string)=>Promise<void>;
  results:Map<string,{busy?:boolean; transcript?:string; error?:string}>;
};

export default function ArchiveVoices({chat, convert, results}:Props) {
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const [page,setPage] = useState<{rows:Row[];more:boolean}>();
  const [ids,setIds] = useState<string[]>([]);
  const [error,setError] = useState(false);
  const [busy,setBusy] = useState(false);
  const active = useRef(false);
  function clear() {
    setIds([]);
    setPage(undefined);
    setError(false);
  }
  function stop() {
    active.current=false;
  }
  useEffect(()=>stop,[]);
  async function search() {
    clear();
    setBusy(true);
    try {
      const response = await fetch('/api/whatsapp/voice/archive?' + new URLSearchParams({chat,from,to}));
      if (!response.ok) throw Error();
      setPage(await response.json());
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  async function start() {
    if (active.current || busy || !ids.length) return;
    active.current=true;
    setBusy(true);
    for (const id of ids) {
      if (!active.current) break;
      if (!results.get(id)?.transcript && !results.get(id)?.busy) await convert(id,'auto');
      setIds(old=>old.filter(x=>x!==id));
    }
    stop();
    setBusy(false);
  }
  const button='rounded-lg bg-[#152642] p-2 text-xs text-white disabled:opacity-50';
  return <Dialog onOpenChange={open=>{if(!open) stop();}}>
    <DialogTrigger className={button}>ویس‌های آرشیوی</DialogTrigger>
    <DialogContent dir="rtl" className="max-h-[90dvh] overflow-auto border-white/10 bg-[#0b172a] text-sm text-white">
      <DialogTitle>ویس‌های بدون متن همین گفتگو</DialogTitle>
      <p>تاریخ میلادی به وقت عمان، شامل روز اول و آخر</p>
      <div className="flex flex-wrap items-end gap-2">
        <label>از <input type="date" className={button} disabled={busy} value={from} onChange={e=>{clear();setFrom(e.target.value);}} /></label>
        <label>تا <input type="date" className={button} disabled={busy} value={to} onChange={e=>{clear();setTo(e.target.value);}} /></label>
        <button className={button} disabled={busy||!from||!to||from>to} onClick={search}>نمایش ویس‌ها</button>
      </div>
      {error && <p role="alert">دریافت فهرست انجام نشد. دوباره تلاش کنید.</p>}
      {page && !page.rows.length && <p>در این بازه ویس آرشیوی بدون متن با فایل موجود نیست.</p>}
      {page?.more && <p>۱۰۰ ویس آخر نمایش داده شده است. برای موارد قدیمی‌تر بازه را کوتاه کنید یا پس از تبدیل، فهرست را تازه کنید.</p>}
      {!!page?.rows.length && <>
        <div className="max-h-[34dvh] overflow-auto divide-y divide-white/10">
          {page.rows.map(r=>{
            const state=results.get(r.id);
            return <label key={r.id} className="block py-3">
              <input type="checkbox" disabled={busy||!!state?.transcript||state?.busy}
                checked={ids.includes(r.id)} onChange={e=>setIds(e.target.checked?[...ids,r.id]:ids.filter(x=>x!==r.id))} />
              {' '}{r.from_me?'دفتر':'مشتری'} · <bdi>{new Date(r.sent_at).toLocaleString('en-GB',{timeZone:'Asia/Muscat'})}</bdi>
              {state && <span className="block text-xs text-emerald-200">{state.error || state.transcript || 'در حال تبدیل…'}</span>}
            </label>;
          })}
        </div>
        <p className="text-xs leading-6 text-amber-200">با زدن دکمهٔ تبدیل، فقط فایل‌های انتخابی برای پردازش ارسال می‌شوند و هزینه دارند. بستن پنجره، ارسال موارد بعدی را متوقف می‌کند.</p>
        <button className="rounded-xl bg-gold p-3 font-bold text-black disabled:opacity-50" disabled={busy||!ids.length} onClick={start}>تبدیل انتخاب‌شده‌ها ({ids.length})</button>
      </>}
      {busy && <p role="status">در حال پردازش…</p>}
    </DialogContent>
  </Dialog>;
}
