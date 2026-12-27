'use client';
import { useState } from 'react';
import { Bell, Phone, RefreshCw } from 'lucide-react';
import { deadlineState, remaining, type prioritize } from '@/lib/office';
import OfficeSettings from './office-settings';
import { Deadline } from './office-message';

type Task = ReturnType<typeof prioritize>['tasks'][number];
const filters = { all: 'همه مهلت‌ها', late: 'عقب‌افتاده', today: 'امروز', soon: 'تا سه روز آینده' };
export function OfficeAlerts({
  tasks,
  opened,
  open,
  failed,
  refresh,
}: {
  tasks: Task[];
  opened: string;
  open: (id: string) => void;
  failed: boolean;
  refresh: () => void;
}) {
  const [filter, choose] = useState<keyof typeof filters>('all');
  const [limit, setLimit] = useState(20);
  const [focus, setFocus] = useState('');
  const entries = tasks
    .flatMap(({ row, closed }) => {
      if (closed) return [];
      const work = row.office_work;
      const steps = [...(work?.steps || [])];
      const end = work?.workflow?.deadline;
      if (end) steps.push({ title: 'مهلت نهایی پرونده', done: false, due: end } as (typeof steps)[number]);
      return steps.flatMap((step, i) => {
        if (step.done || !step.due) return [];
        const days = remaining(step.due);
        return [
          {
            row,
            key: row.id + '-' + i,
            title: step.title,
            due: step.due,
            days,
            late: days < 0,
            today: days === 0,
            soon: days > 0 && days <= 3,
          },
        ];
      });
    })
    .sort((a, b) => a.days - b.days);
  const visible = entries.filter((e) => filter === 'all' || e[filter]);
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
        <p className="text-sm text-white/75">{visible.length.toLocaleString('fa-IR')} مهلت در {new Set(visible.map(e=>e.row.id)).size.toLocaleString('fa-IR')} پرونده</p>
        {!visible.length && (
          <p className="text-white/60">در این بازه مرحله یا پروندهٔ باز با مهلت مشخص ندارید.</p>
        )}
        {visible.slice(0, limit).map(({ row, key, title, days, due }) => (
          <article
            key={key}
            id={focus === key ? 'case-' + row.id : undefined}
            data-deadline={deadlineState(days, !!opened)}
            className="flex items-center gap-2 rounded-xl border border-white/10 border-r-4 bg-[#07111f] px-3"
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
            {row.phone && (
              <a
                href={'tel:' + row.phone.replace(/[^0-9+]/g, '')}
                className="inline-flex items-center gap-1 rounded-lg border border-gold/50 px-2 py-1 text-gold"
                aria-label={'تماس با ' + row.name}
              >
                <Phone size={13} />
                تماس
              </a>
            )}
          </article>
        ))}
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
