export type SeenFilter = 'seen' | 'unseen' | null;

export function OfficeSeenFilter({ seenFilter, onChange, total, seenCount }: {
  seenFilter: SeenFilter;
  onChange: (value: SeenFilter) => void;
  total: number;
  seenCount: number;
}) {
  return (
    <div role="group" aria-label="وضعیت مشاهده" className="flex flex-wrap items-center gap-2 text-xs">
      {([
        ['unseen', 'مشاهده‌نشده‌ها', total - seenCount],
        ['seen', 'مشاهده‌شده‌ها', seenCount],
      ] as const).map(([id, label, count]) => (
        <button key={id} type="button" aria-pressed={seenFilter === id}
          title={seenFilter === id ? 'نمایش هر دو گروه' : label}
          onClick={() => {
            onChange(seenFilter === id ? null : id);
          }}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white/5 px-2.5 py-1.5 font-bold text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-gold aria-pressed:bg-gold aria-pressed:text-[#07111f] sm:px-3">
          {label}
          <span className={ 'min-w-5 rounded-full px-1.5 py-0.5 text-center tabular-nums ' +
            (seenFilter === id ? 'bg-black/10' : 'bg-gold/10 text-gold')}>{count.toLocaleString('fa-IR')}</span>
        </button>
      ))}
    </div>
  );
}
