'use client';
import { useState } from 'react';
import { dueWeek, remaining, urgency, type Work, type CaseRow } from '@/lib/office';
export const tone = {
  normal: 'text-slate-300',
  soon: 'text-amber-300',
  urgent: 'text-amber-300',
  late: 'text-orange-300',
};
export function Plan({ steps }: { steps: Work['steps'] }) {
  const current = steps.findIndex((s) => !s.done);
  if (!steps.length) return null;
  const s = steps[current],
    left = s?.due ? remaining(s.due) : null;
  const duration = s?.start && s.due ? remaining(s.due, Date.parse(s.start)) : null;
  return (
    <section className="space-y-3 rounded-xl border border-white/10 p-3">
      <ol className="flex flex-wrap gap-2">
        {steps.map((step, i) => (
          <li
            key={i}
            className={
              'rounded-xl px-3 py-2 ' +
              (step.done
                ? 'bg-emerald-500/10 text-emerald-300'
                : current === i
                  ? 'bg-gold/10 text-gold ring-1 ring-gold'
                  : 'bg-white/5 text-white/60')
            }
          >
            {step.done ? '✓' : i + 1} {step.title}
            {current === i ? ' · جاری' : ''}
          </li>
        ))}
      </ol>
      {s && (
        <div className={tone[urgency(left)]}>
          <b className="text-lg">
            {left === null
              ? 'بدون مهلت'
              : left < 0
                ? Math.abs(left) + ' روز گذشته'
                : left === 0
                  ? 'امروز'
                  : left + ' روز مانده'}
          </b>
          <p>
            شروع <bdi>{s.start || 'نامشخص'}</bdi> · مهلت <bdi>{s.due || 'نامشخص'}</bdi>
            {duration !== null && duration >= 0 ? ' · مدت ' + duration + ' روز' : ''}
          </p>
          {duration !== null && duration > 0 && left !== null && (
            <progress
              aria-label="زمان سپری شده"
              className="w-full accent-current"
              value={Math.max(0, Math.min(duration, duration - left))}
              max={duration}
            />
          )}
        </div>
      )}
    </section>
  );
}
export function Week({
  rows,
  capacity,
  open,
}: {
  rows: CaseRow[];
  capacity: number;
  open: (id: string) => void;
}) {
  const week = dueWeek(rows, capacity);
  const peak = Math.max(...week.map((d) => d.cases.length));
  const [chosen, select] = useState('');
  const active = week.find((d) => d.date === chosen) || week.find((d) => d.cases.length === peak)!;
  const format = (date: string) =>
    new Date(date).toLocaleDateString('fa-IR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Muscat',
    });
  return (
    <section className="space-y-4 rounded-xl bg-black/20 p-3 text-xs">
      <b>سررسید هفت روز آینده · به وقت مسقط</b>
      <p>
        {peak
          ? 'شلوغ‌ترین روزها · ' +
            week
              .filter((d) => d.cases.length === peak)
              .map((d) => format(d.date))
              .join('، ')
          : 'سررسیدی ثبت نشده است'}
      </p>
      <div className="grid grid-cols-7 gap-1">
        {week.map((d) => (
          <button
            key={d.date}
            onClick={() => select(d.date)}
            aria-pressed={d === active}
            className="flex flex-col items-center gap-1 rounded-lg py-2 aria-pressed:bg-white/10"
          >
            <span className="flex h-28 w-full flex-col justify-end">
              {d.cases.length}
              <span
                className={
                  'mx-auto block w-3/4 rounded-t ' +
                  (d.cases.length === peak && peak ? 'bg-gold' : 'bg-sky-700')
                }
                style={{ height: Math.max(2, (84 * d.cases.length) / (peak || 1)) }}
              />
            </span>
            <span>{format(d.date)}</span>
            <span className="text-emerald-300">{d.staff} نفر</span>
          </button>
        ))}
      </div>
      <p>هر پرونده در یک روز یک بار شمرده می‌شود. ظرفیت روزانه هر نفر {capacity} پرونده است.</p>
      <b>
        {format(active.date)} · {active.cases.length} پرونده
      </b>
      {active.cases.map((r) => (
        <button className="block text-right text-gold" key={r.id} onClick={() => open(r.id)}>
          {r.name} · {r.service_title}
        </button>
      ))}
    </section>
  );
}
