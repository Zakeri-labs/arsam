'use client';
import { useState } from 'react';
import { toast } from 'sonner';
import { caseDeadlines } from '@/lib/office-deadlines';
import { OfficeSeenFilter, type SeenFilter } from './office-seen-filter';
import { Bell, Eye, Undo2, Phone, RefreshCw } from 'lucide-react';
import { deadlineState, remaining, type prioritize } from '@/lib/office';
import OfficeSettings from './office-settings';
import { Deadline } from './office-message';

type Task = ReturnType<typeof prioritize>['tasks'][number];
const filters = { all: 'همه مهلت‌ها', late: 'عقب‌افتاده', today: 'امروز', soon: 'تا سه روز آینده' };
export function OfficeAlerts({
  tracking,
  tasks,
  opened,
  open,
  failed,
  refresh,
}: {
  tracking: boolean;
  tasks: Task[];
  opened: string;
  open: (id: string) => void;
  failed: boolean;
  refresh: () => Promise<void>;
}) {
  const [filter, choose] = useState<keyof typeof filters>('all');
  const [limit, setLimit] = useState(20);
  const [focus, setFocus] = useState('');
  const [seenFilter, setSeenFilter] = useState<SeenFilter>('unseen');
  const [saving, setSaving] = useState('');
  const entries = tasks
    .flatMap(({row, closed}) => {
      if (closed) return [];
      const seen = new Set(row.seenAlerts);
      return caseDeadlines(row.office_work).map(({title, due, key}) => {
        const days = remaining(due);
        return {
          row, title, due, days, alertKey: key, key: JSON.stringify([row.id, key]),
          seen: seen.has(key), late: days < 0, today: days === 0, soon: days > 0 && days <= 3,
        };
      });
    })
    .sort((a, b) => a.days - b.days);
  const period = entries.filter(e => filter === 'all' || e[filter]);
  const visible = tracking && seenFilter ? period.filter(e => e.seen === (seenFilter === 'seen')) : period;

  async function toggle(entry: typeof entries[number]) {
    if (saving) return;
    setSaving(entry.key);
    try {
      const res = await fetch('/api/office', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action:'alertSeen', id:entry.row.id, key:entry.alertKey, seen:!entry.seen}),
      });
      if (res.status === 409) {
        toast.error('مهلت تغییر کرده است. فهرست را دوباره بررسی کنید.');
      } else if (!res.ok) throw new Error();
      else toast.success(entry.seen ? 'هشدار به مشاهده‌نشده‌ها برگشت' : 'هشدار مشاهده شد');
      await refresh();
    } catch {
      toast.error('وضعیت هشدار ذخیره نشد. دوباره تلاش کنید.');
    } finally {
      setSaving('');
    }
  }
  return (
    <div dir="rtl" className="grid items-start gap-4 text-xs leading-6 xl:grid-cols-[1.25fr_1fr]">
      <section className="min-w-0 space-y-3 rounded-2xl border border-white/10 bg-[#0b172a] p-4">
        <div className="flex items-center gap-2">
          <Bell className="text-gold" size={17} />
          <h2 className="me-auto text-sm font-black">پیگیری به ترتیب مهلت</h2>
          <button aria-label="به‌روزرسانی مهلت‌ها" type="button" className="p-2" onClick={refresh}>
            <RefreshCw size={15} />
          </button>
        </div>
        {failed && (
          <p role="alert" className="text-amber-200">
            اطلاعات قبلی نمایش داده می‌شود. دوباره تلاش کنید.
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          {(Object.keys(filters) as (keyof typeof filters)[]).map((k) => (
            <button
              type="button"
              key={k}
              className={
                'rounded-lg border px-2 py-1 ' +
                (filter === k ? 'border-gold/50 bg-gold/10 text-gold' : 'border-white/10 text-white/70')
              }
              aria-pressed={filter === k}
              onClick={() => {
                choose(k);
                setLimit(20);
              }}
            >
              {filters[k]} · {entries.filter((e) => k === 'all' || e[k]).length.toLocaleString('fa-IR')}
            </button>
          ))}
        </div>
        {tracking ? (
          <OfficeSeenFilter seenFilter={seenFilter} total={period.length} seenCount={period.filter(e => e.seen).length}
            onChange={value => { setSeenFilter(value); setLimit(20); }}/>
        ) : <p role="alert" className="text-amber-200">وضعیت مشاهده در دسترس نیست. همهٔ مهلت‌ها نمایش داده می‌شوند.</p>}
        <p className="text-sm text-white/75" aria-live="polite">{visible.length.toLocaleString('fa-IR')} مهلت در {new Set(visible.map(e=>e.row.id)).size.toLocaleString('fa-IR')} پرونده</p>
        {!visible.length && (
          <p className="text-white/60">{!period.length ? 'در این بازه مهلت بازی ندارید.'
            : seenFilter === 'seen' ? 'هنوز هشداری در این بازه مشاهده نشده است.' : 'همهٔ هشدارهای این بازه مشاهده شده‌اند.'}</p>
        )}
        {visible.slice(0, limit).map(entry => {
          const {row, key, title, days, due, seen} = entry;
          return (
            <article
              key={key}
              id={focus === key ? 'case-' + row.id : undefined}
              data-deadline={deadlineState(days, !!opened)}
              className="@container flex flex-wrap items-center gap-x-2 rounded-xl border border-white/10 border-r-4 bg-[#07111f] px-3"
            >
              <button
                className="min-w-0 flex-1 py-3 text-right"
                type="button"
                aria-haspopup="dialog"
                onClick={() => {
                  setFocus(key);
                  open(row.id);
                }}
              >
                <b className="block break-words">
                  {row.name || row.phone} · {title}
                </b>
                <span className="block truncate text-white/70">{row.service_title}</span>
                <Deadline compact due={due} />
              </button>
              <div className="flex w-full items-center gap-2 pb-2 @[420px]:w-auto @[420px]:py-2">
                {tracking && <button type="button" disabled={!!saving} onClick={() => toggle(entry)}
                  aria-busy={saving === key}
                  className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-3 font-bold hover:bg-white/10 disabled:opacity-60">
                  {seen ? <Undo2 size={15} aria-hidden/> : <Eye size={15} aria-hidden/>}
                  {seen ? 'بازگرداندن' : 'مشاهده شد'}
                </button>}
                {row.phone && (
                  <a
                    href={'tel:' + row.phone.replace(/[^0-9+]/g, '')}
                    className="inline-flex min-h-10 items-center gap-1 rounded-full border border-gold/50 bg-gold/10 px-3 font-bold text-gold"
                    aria-label={'تماس با ' + row.name}
                  >
                    <Phone size={13} />
                    تماس
                  </a>
                )}
              </div>
            </article>
          );
        })}
        {visible.length > limit && (
          <button type="button" className="text-gold" onClick={() => setLimit(limit + 20)}>
            نمایش بیشتر
          </button>
        )}
      </section>
      <OfficeSettings alertsOnly />
    </div>
  );
}
