'use client';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import type { PaymentSignal } from '@/lib/office-billing';
import type { prioritize } from '@/lib/office';
import { phoneKey } from '@/lib/phone-key';
import { ReviewMessage } from './whatsapp-screen';

type Task = ReturnType<typeof prioritize>['tasks'][number];
const kinds = {
  receipt: 'رسید خوانده‌شده',
  text: 'پیام متنی',
  voice: 'پیام صوتی',
  attachment: 'پیوست',
  file: 'بدون نتیجهٔ OCR',
};
const tabs = {
  all: 'همه پیام‌ها',
  receipts: 'رسیدهای خوانده‌شده',
  pending: 'نیازمند بررسی',
  free: 'بدون پرونده',
  ready: 'دارای مبلغ و پرونده',
  unknown: 'مبلغ نامشخص',
  posted: 'ثبت‌شده',
  files: 'پیوست‌های بررسی‌نشده',
};
const fa = (n: number) => n.toLocaleString('fa-IR');
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/\s/g, '');
export function PaymentInbox({ tasks, openCase }: { tasks: Task[]; openCase: (id: string) => void }) {
  const [tab, setTab] = useState<keyof typeof tabs>('all');
  const [expanded, expand] = useState('');
  const [search, setSearch] = useState('');
  const [limit, more] = useState(25);
  const [list, setList] = useState<PaymentSignal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const files = tab === 'files';
  const [page,setPage]=useState(1);
  const [state,chooseState]=useState('all');
  const [counts,setCounts]=useState<Record<string,number>>({});
  const [total,setTotal]=useState(0);
  const query=files?search:'';
  const states: Record<string,string>={failed:'ناموفق',queue:'در صف یا در حال پردازش',archive:'پیش از شروع تحلیل',unsupported:'قالب پشتیبانی‌نشده'};
  useEffect(() => {
    let controller: AbortController | undefined;
    async function load() {
      controller?.abort();
      const { signal } = (controller = new AbortController());
      setLoading(true);
      try {
        const params=new URLSearchParams({unread:'1',page:String(page),state,q:query});
        const res = await fetch('/api/office/payments' + (files ? '?'+params : ''), {
          cache: 'no-store',
          signal,
        });
        if (!res.ok) throw Error();
        const items = await res.json();
        if (!signal.aborted) {
          if(files){
            if(page>1&&!items.items.length){setPage(Math.max(1,Math.ceil(items.total/25)));return}
            setCounts(items.counts||{});
            setTotal(items.total);
          }
          setList(files?items.items:items);
          setError(false);
        }
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    const start=window.setTimeout(load,query?280:0);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 120000);
    window.addEventListener('billing-refresh', load);
    window.addEventListener('office-changed', load);
    return () => {
      controller?.abort();
      clearTimeout(start);
      clearInterval(timer);
      window.removeEventListener('billing-refresh', load);
      window.removeEventListener('office-changed', load);
    };
  }, [files,page,state,query]);
  const cases = new Map(tasks.map((t) => [t.row.id, t.row]));
  const term = files?'':normalize(search);
  const likely=new Map<string,number>();
  for(const t of tasks)if(!t.closed){
    const key=phoneKey(t.row.phone);
    likely.set(key,(likely.get(key)||0)+1);
  }
  const rows = list
    .map((m) => {
      const target = m.caseId ? cases.get(m.caseId) : undefined;
      const row = target && phoneKey(target.phone) === m.chatKey ? target : null;
      const entry = row?.office_ledger.find((e) => e.kind === 'payment' && e.source_id === m.id);
      return {
        m,
        row,
        entry,
        receipts: m.kind === 'receipt',
        posted: !!entry,
        pending: !entry && !m.dismissed,
        free: !row && !m.dismissed,
        ready: !!row && !!m.amount && !entry && !m.dismissed,
        unknown: !m.amount && !entry && !m.dismissed,
        priority: (entry||m.dismissed)?0:(row?8:0)+(m.amount?4:0)+(m.reference?2:0)+(m.kind==='receipt'?1:0),
      };
    })
    .filter(
      ({ m, row }) =>
        !term ||
        normalize(
          [m.phone, m.name, m.reference, m.amount, m.summary, row?.name, row?.service_title].join(' '),
        ).includes(term),
    );
  const visible = rows.filter((r) => tab === 'files' || tab === 'all' || r[tab]);
  if(!files)visible.sort((a,b)=>b.priority-a.priority||Date.parse(b.m.at)-Date.parse(a.m.at));
  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0a172a] p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">واریزی‌های همهٔ گفتگوها</h3>
          <p className="text-white/60">
            {files
              ? 'آرشیو پیش از تاریخ شروع تحلیل جداست. فقط موارد ناموفق را در تنظیمات دفتر دوباره در صف بگذارید.'
              : 'ابتدا موارد دارای پرونده، مبلغ و کد پیگیری نمایش داده می‌شوند. فقط وصول تأییدشده در مانده حساب می‌شود.'}
          </p>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#07111f] px-3">
          <Search size={15} />
          <input
            aria-label="جستجوی واریزی‌ها"
            className="min-h-10 min-w-0 bg-transparent"
            placeholder="نام، شماره، مبلغ یا کد پیگیری"
            maxLength={150} value={search}
            onChange={(e) => {
              if(files){setPage(1);setList([]);setLoading(true)}
              setSearch(e.target.value);
              more(25);
            }}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={tab === k}
            className={
              'rounded-lg border px-3 py-1.5 ' +
              (tab === k ? 'border-gold bg-gold/10 text-gold' : 'border-white/10 text-white/70')
            }
            onClick={() => {
              if (files !== (k === 'files')) {
                setPage(1);chooseState('all');setSearch('');setList([]);
                setLoading(true);
                setError(false);
              }
              setTab(k);
              more(25);
              expand('');
            }}
          >
            {tabs[k]}{' '}
            {list.length > 0 && (k === 'files') === files
              ? fa(k === 'files'?total:k === 'all'?rows.length:rows.filter((r) => r[k]).length)
              : null}
          </button>
        ))}
      </div>
      {files&&<div className="flex flex-wrap items-center gap-2">
        <select aria-label="وضعیت پردازش فایل" className="max-w-full rounded-lg bg-slate-800 p-2" value={state}
          onChange={e=>{chooseState(e.target.value);setPage(1);setList([]);setLoading(true);expand('')}}>
          <option value="all">همه فایل‌ها</option>
          {Object.entries(states).map(([k,label])=><option key={k} value={k}>{label} · {fa(counts[k]||0)}</option>)}
        </select>
        {total>25&&<>
          <button className="p-2 text-gold disabled:opacity-40" disabled={loading||page===1} onClick={()=>{setList([]);setPage(page-1)}}>قبلی</button>
          <span>صفحه {fa(page)} از {fa(Math.ceil(total/25))}</span>
          <button className="p-2 text-gold disabled:opacity-40" disabled={loading||page*25>=total} onClick={()=>{setList([]);setPage(page+1)}}>بعدی</button>
        </>}
      </div>}
      {loading ? (
        <p role="status" className="text-sky-200">
          در حال بررسی گفتگوها…
        </p>
      ) : error ? (
        <p role="alert" className="text-rose-300">
          به‌روزرسانی ناموفق بود.{' '}
          <button
            type="button"
            className="underline"
            onClick={() => window.dispatchEvent(new Event('billing-refresh'))}
          >
            تلاش دوباره
          </button>
        </p>
      ) : !visible.length ? (
        <p>موردی پیدا نشد.</p>
      ) : null}
      {visible.slice(0, limit).map(({ m, row, entry }) => (
        <article
          key={m.id}
          className={
            'overflow-hidden rounded-xl border border-white/10 border-r-[3px] bg-[#07111f] ' +
            (entry
              ? 'border-r-emerald-400'
              : files || m.dismissed
                ? 'border-r-slate-500'
                : 'border-r-amber-400')
          }
        >
          <div className="flex flex-wrap items-center gap-2 p-3">
            <button
              type="button"
              aria-expanded={expanded === m.id}
              onClick={() => expand(expanded === m.id ? '' : m.id)}
              className="grid min-w-0 flex-1 grid-cols-1 items-center gap-x-4 text-right sm:grid-cols-[1fr_1.6fr_1fr]"
            >
              <span className="min-w-0">
                <b className="block truncate">{row?.name || m.name}</b>
                <bdi className="text-white/60">{m.phone}</bdi>
              </span>
              <span className="min-w-0">
                <span className="text-sky-200">
                  {m.state?states[m.state]:kinds[m.kind]} · {new Date(m.at).toLocaleDateString('fa-IR', { timeZone: 'Asia/Muscat' })}
                </span>
                <span className="block truncate text-white/70">{m.summary || 'مشاهده پیام اصلی'}</span>
              </span>
              <span>
                <b className={entry ? 'text-emerald-300' : 'text-gold'}>
                  {entry
                    ? fa(Number(entry.baisa) / 1000) + ' ریال'
                    : m.amount
                      ? fa(Number(m.amount)) + ' ریال'
                      : files
                        ? 'مشاهده فایل'
                        : 'مبلغ نامشخص'}
                </b>
                <span className="block text-white/70">
                  {entry
                    ? 'ثبت‌شده'
                    : m.dismissed
                      ? 'رد شده'
                      : !row
                        ? 'بدون پرونده'
                        : files
                          ? 'خوانده نشده'
                          : 'نیازمند بررسی'}
                </span>
              </span>
            </button>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <button
                type="button"
                className="rounded-lg border border-white/15 px-3 py-1"
                onClick={() => expand(expanded === m.id ? '' : m.id)}
              >
                {expanded === m.id ? 'بستن' : row ? 'اصل پیام' : 'بررسی پیام'}
              </button>
              {row && (
                <button
                  type="button"
                  title={row.service_title}
                  className="max-w-36 truncate rounded-lg border border-gold/40 px-3 py-1 text-gold"
                  onClick={() => openCase(row.id)}
                >
                  {row.service_title || 'صورتحساب'}
                </button>
              )}
            </div>
          </div>
          {expanded === m.id && (
            <div className="border-t border-white/10 p-2">
              {!row && <p className="text-gold">{fa(likely.get(m.chatKey)||0)} پرونده باز برای این شماره · برای تطبیق دستی، «تعیین پرونده» را باز کنید.</p>}
              <ReviewMessage chatKey={m.chatKey} id={m.id} />
            </div>
          )}
        </article>
      ))}
      {visible.length > limit && (
        <button type="button" className="w-full p-2 text-gold" onClick={() => more(limit + 25)}>
          نمایش بیشتر
        </button>
      )}
    </section>
  );
}
