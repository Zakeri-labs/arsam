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
  useEffect(() => {
    let controller: AbortController | undefined;
    async function load() {
      controller?.abort();
      const { signal } = (controller = new AbortController());
      setLoading(true);
      try {
        const res = await fetch('/api/office/payments' + (files ? '?unread=1' : ''), {
          cache: 'no-store',
          signal,
        });
        if (!res.ok) throw Error();
        const items = await res.json();
        if (!signal.aborted) {
          setList(items);
          setError(false);
        }
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 120000);
    window.addEventListener('billing-refresh', load);
    window.addEventListener('office-changed', load);
    return () => {
      controller?.abort();
      clearInterval(timer);
      window.removeEventListener('billing-refresh', load);
      window.removeEventListener('office-changed', load);
    };
  }, [files]);
  const cases = new Map(tasks.map((t) => [t.row.id, t.row]));
  const term = normalize(search);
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
        free: !m.caseId && !m.dismissed,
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
  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0a172a] p-3 md:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">واریزی‌های همهٔ گفتگوها</h3>
          <p className="text-white/60">
            {files
              ? 'این فایل‌ها نتیجهٔ OCR ندارند. برای پردازش فایل‌های قدیمی، تاریخ شروع بررسی اسناد را در تنظیمات ببینید.'
              : 'هر ردیف یک پیام است. فقط وصول تأییدشده در مانده حساب می‌شود.'}
          </p>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-white/15 bg-[#07111f] px-3">
          <Search size={15} />
          <input
            aria-label="جستجوی واریزی‌ها"
            className="min-h-10 min-w-0 bg-transparent"
            placeholder="نام، شماره، مبلغ یا کد پیگیری"
            value={search}
            onChange={(e) => {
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
                setList([]);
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
              ? fa(k === 'all' || k === 'files' ? rows.length : rows.filter((r) => r[k]).length)
              : null}
          </button>
        ))}
      </div>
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
                  {kinds[m.kind]} · {new Date(m.at).toLocaleDateString('fa-IR', { timeZone: 'Asia/Muscat' })}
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
                      : !m.caseId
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
              {!row && <p className="text-gold">برای اتصال پیام به پرونده، «تغییرات پرونده» را باز کنید.</p>}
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
