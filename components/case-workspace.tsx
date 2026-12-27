'use client';
import { useEffect, useState } from 'react';
import { Check, ChevronDown, Plus, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { officeSearch, day, deadlineState, labels, money, remaining, workSchema, type Work } from '@/lib/office';
import { phoneKey } from '@/lib/phone-key';
import { CaseHistory } from './whatsapp-screen';
import { Deadline } from './office-message';
import { documentKinds } from '@/lib/document-fields';
import { CaseEvidence } from './case-evidence';
import { proofForStep, type Evidence } from '@/lib/office-evidence';
import { Files, type Media } from './office-invoice';

type Plan = Pick<Work, 'steps' | 'worth' | 'next_action' | 'workflow'>;
type Step = Plan['steps'][number];
type Data = {
  evidence?: Evidence | null;
  work: Work | null;
  advanced: boolean;
  finance: { total: number; paid: number } | null;
};
const field =
  'block w-full min-w-0 rounded-lg border border-white/15 bg-slate-950/60 px-2 py-2 text-white [color-scheme:dark]';
const panel = 'min-w-0 rounded-2xl border border-white/10 bg-slate-950/35';
const waiting = {
  none: 'بدون انتظار',
  office: 'در انتظار دفتر',
  customer: 'در انتظار مشتری',
  authority: 'در انتظار اداره',
};
const fa = (n: number) => n.toLocaleString('fa-IR');
const date = (d: string) => new Date(d).toLocaleDateString('fa-IR', { timeZone: 'Asia/Muscat' });

export function allowCaseExit() {
  return (
    !document.querySelector('[data-work-dirty="true"]') ||
    window.confirm('تغییرات مراحل ذخیره نشده‌اند. بدون ذخیره خارج شوید؟')
  );
}
function toPlan({ work, advanced }: Data): Plan {
  const old = !!work?.edited;
  return {
    steps: (work?.steps || []).map((s) => ({
      ...s,
      manual: s.manual ?? old,
      origin: s.origin ?? (old ? 'legacy' : 'ai'),
    })),
    next_action: work?.next_action || '',
    worth: work?.worth || 'unknown',
    workflow: advanced
      ? {
          deadline: work?.workflow?.deadline,
          lockNext: work?.workflow?.lockNext ?? old,
          lockWorth: work?.workflow?.lockWorth ?? old,
        }
      : undefined,
  };
}
function Overview({ work, finance }: Data) {
  const [full, expand] = useState(false);
  const steps = work?.steps || [],
    current = steps.find((s) => !s.done),
    done = steps.filter((s) => s.done).length;
  const balance = finance ? finance.total - finance.paid : 0;
  const deadline = work?.workflow?.deadline;
  return (
    <section className={panel + ' mb-3 space-y-2 p-3'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <b className="break-words text-sky-200">اقدام بعدی · {work?.next_action?.trim()||current?.title||'هنوز تعیین نشده'}</b>
        {current?.due&&<span>مهلت مرحله · <Deadline due={current.due}/></span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <span className="inline-flex items-center gap-2">
          <b>مهلت نهایی</b>
          {deadline ? <Deadline due={deadline} /> : 'تعیین نشده'}
        </span>
        {!!steps.length && (
          <span className="flex items-center gap-2">
            <progress
              aria-label="پیشرفت مراحل"
              className="h-1.5 w-16 accent-emerald-400"
              value={done}
              max={steps.length}
            />
            {fa(done)} از {fa(steps.length)} مرحله
          </span>
        )}
        {current && <span>مسئول مرحله · {current.owner || 'تعیین نشده'}</span>}
        {current?.waiting && current.waiting !== 'none' && (
          <b className="text-amber-200">{waiting[current.waiting]}</b>
        )}
        <span className="text-white/75">
          {!finance ? (
            'اطلاعات مالی در دسترس نیست'
          ) : !finance.total && !finance.paid ? (
            'بدون ثبت مالی'
          ) : (
            <>
              هزینه {money(finance.total)} · دریافتی {money(finance.paid)} ·{' '}
              <b className={balance > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                {balance === 0
                  ? 'تسویه شده'
                  : (balance > 0 ? 'مانده ' : 'بستانکاری ') + money(Math.abs(balance))}
              </b>{' '}
              ریال عمان
            </>
          )}
        </span>
      </div>
      {work?.summary && (
        <div className="border-t border-white/10 pt-2">
          <p className={full ? 'break-words' : 'line-clamp-2 break-words'}>
            <b className="text-sky-200">خلاصه هوشمند · </b>
            {work.summary}
          </p>
          {work.summary.length > 65 && (
            <button type="button" className="text-sky-200" aria-expanded={full} onClick={() => expand(!full)}>
              {full ? 'بستن' : 'متن کامل'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
function Timeline({ s }: { s: Step }) {
  if (!s.due || !s.start) return null;
  const duration = remaining(s.due, Date.parse(s.start));
  if (!(duration > 0)) return null;
  return (
    <div className="text-[11px] text-white/70">
      شروع {date(s.start)} · مدت {fa(duration)} روز
      <progress
        className="block h-1.5 w-full accent-amber-400"
        aria-label="زمان سپری شده"
        max={duration}
        value={Math.max(0, Math.min(duration, duration - remaining(s.due)))}
      />
    </div>
  );
}
function Documents({
  step,
  files,
  update,
}: {
  step: Step;
  files?: Media[];
  update: (docs: Step['documents']) => void;
}) {
  const docs = step.documents || [];
  return (
    <div className="space-y-2">
      {docs.map((doc, j) => (
        <div key={j} className="space-y-1 rounded-lg bg-white/5 p-2">
          <input
            aria-label="مدرک موردنیاز"
            placeholder="نام مدرک موردنیاز"
            value={doc.name}
            maxLength={120}
            className={field}
            onChange={(e) => update(docs.map((d, k) => (k === j ? { ...d, name: e.target.value } : d)))}
          />
          <select
            className={field}
            aria-label={'فایل ' + doc.name}
            value={doc.file || ''}
            disabled={!files}
            onChange={(e) =>
              update(docs.map((d, k) => (k === j ? { ...d, file: e.target.value || undefined } : d)))
            }
          >
            <option value="">هنوز دریافت نشده</option>
            {doc.file && !files?.some((f) => f.id === doc.file) && (
              <option value={doc.file}>فایل در دسترس نیست</option>
            )}
            {files?.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} · {date(f.at)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="text-rose-200"
            onClick={() => update(docs.filter((_, k) => j !== k))}
          >
            حذف از فهرست مدارک
          </button>
        </div>
      ))}
      <button
        type="button"
        className="text-gold"
        disabled={docs.length >= 20}
        onClick={() => update([...docs, { name: '' }])}
      >
        + مدرک موردنیاز
      </button>
    </div>
  );
}

const templates = {
  'خدمت عمومی': ['دریافت مدارک', 'بررسی مدارک', 'ثبت درخواست', 'پیگیری نتیجه', 'تحویل به مشتری'],
  'ویزا و اقامت': [
    'دریافت مدارک هویتی',
    'بررسی اعتبار مدارک',
    'ثبت درخواست ویزا',
    'پیگیری صدور',
    'تحویل ویزا',
  ],
  'ثبت شرکت': [
    'انتخاب نام شرکت',
    'دریافت مدارک شرکا',
    'ثبت درخواست شرکت',
    'پیگیری تأیید',
    'تحویل مدارک شرکت',
  ],
};
function Templates({ id, steps, append }: { id: string; steps: Step[]; append: (steps: Step[]) => void }) {
  const [past, setPast] = useState<string[]>();
  const [name, choose] = useState<string>('خدمت عمومی');
  const [busy, setBusy] = useState(false);
  const titles = (name === 'سوابق همین خدمت' ? past || [] : templates[name as keyof typeof templates]).filter(
    (t) => !steps.some((s) => officeSearch(s.title) === officeSearch(t)),
  );
  async function suggest() {
    setBusy(true);
    try {
      const r = await fetch('/api/office?view=templates&case=' + encodeURIComponent(id), {
        cache: 'no-store',
      });
      if (!r.ok) throw Error();
      setPast(await r.json());
      choose('سوابق همین خدمت');
    } catch {
      toast.error('دریافت الگو انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer text-sky-200">افزودن از الگو</summary>
      <select
        aria-label="الگوی مراحل"
        className={field}
        value={name}
        onChange={(e) => choose(e.target.value)}
      >
        {Object.keys(templates).map((n) => (
          <option key={n}>{n}</option>
        ))}
        {past && <option>سوابق همین خدمت</option>}
      </select>
      <button type="button" className="text-sky-200" onClick={suggest} disabled={busy}>
        {busy ? 'در حال بررسی…' : 'پیشنهاد از پرونده‌های تکمیل‌شده این خدمت'}
      </button>
      <p>{titles.length ? titles.join(' · ') : 'مرحله تازه‌ای پیدا نشد.'}</p>
      {steps.length + titles.length > 60 ? (
        <p>حداکثر ۶۰ مرحله مجاز است.</p>
      ) : (
        !!titles.length && (
          <button
            type="button"
            className="text-gold"
            onClick={() =>
              append(
                titles.map((title) => ({ title, done: false, due: null, manual: true, origin: 'human' })),
              )
            }
          >
            افزودن {fa(titles.length)} مرحله برای بازبینی
          </button>
        )
      )}
    </details>
  );
}

function Workflow({
  id,
  data,
  files,
  onSave,
}: {
  files?: Media[];
  id: string;
  data: Data;
  onSave: (w: Work | null) => void;
}) {
  const { work, advanced } = data;
  const [draft, setDraft] = useState<Plan | null>(null);
  const [revision, setRevision] = useState<string | null>(null);
  const [editing, edit] = useState<number | null>(null);
  const [bulk, setBulk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const plan = draft ?? toPlan(data);
  const { steps } = plan;
  const current = steps.findIndex((s) => !s.done);
  const dirty = !!draft;
  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
  function change(next: Partial<Plan>) {
    if (!draft) setRevision(work?.updated_at ?? null);
    setDraft({ ...plan, ...next });
  }
  function update(i: number, patch: Partial<Step>) {
    const modified = 'title' in patch || 'due' in patch || 'done' in patch || 'start' in patch;
    change({
      steps: steps.map((s, j) =>
        j !== i
          ? s
          : {
              ...s,
              ...(modified ? { manual: true, suggestion: undefined } : {}),
              ...patch,
              completedAt:
                patch.done === undefined ? s.completedAt : patch.done ? new Date().toISOString() : undefined,
            },
      ),
    });
  }
  function move(i: number, to: number) {
    const list = [...steps];
    list.splice(to, 0, ...list.splice(i, 1));
    change({ steps: list });
    edit(to);
  }
  function reset() {
    setDraft(null);
    edit(null);
    setBulk(false);
    setConflict(false);
  }
  async function save(next: Plan = plan, expected = revision) {
    const result = workSchema.safeParse(next);
    if (!result.success) return toast.error('عنوان مراحل، نام مدارک و ترتیب تاریخ‌ها را بررسی کنید.');
    setBusy(true);
    try {
      const res = await fetch('/api/office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'work', work: result.data, expected }),
      });
      if (res.status === 409) {
        setConflict(true);
        return;
      }
      if (!res.ok) throw Error();
      onSave(await res.json());
      reset();
      window.dispatchEvent(new Event('office-changed'));
      toast.success('مراحل کار ذخیره شد');
    } catch {
      toast.error('ذخیره انجام نشد. دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset data-work-dirty={dirty} disabled={busy} className="min-w-0 space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 className="font-bold">قدم‌های کار</h3>
        {steps.length > 1 && (
          <button
            type="button"
            className="text-sky-200"
            onClick={() => {
              setBulk(!bulk);
              edit(null);
            }}
          >
            {bulk ? 'بستن ویرایش گروهی' : 'ویرایش همه مراحل'}
          </button>
        )}
      </div>
      {!dirty && work && !work.edited && (steps.length>0 || !!plan.next_action.trim()) && (
        <button type="button" className="rounded-lg bg-gold px-3 py-2 font-bold text-slate-950"
          onClick={()=>{
            if(window.confirm('برنامه پیشنهادی بررسی شده است؟ مراحل و اقدام بعدی با تأیید شما ذخیره و در برابر تغییر خودکار محافظت می‌شوند.'))
              void save({...plan,steps:steps.map(s=>({...s,manual:true})),workflow:plan.workflow?{...plan.workflow,lockNext:true,lockWorth:true}:undefined},work.updated_at)
          }}>تأیید و محافظت از برنامه پیشنهادی</button>
      )}
      {plan.next_action && (
        <p className="break-words text-white/75">
          <b className="text-gold">اقدام بعدی · </b>
          {plan.next_action}
        </p>
      )}
      <CaseEvidence
        id={id}
        evidence={data.evidence}
        files={files}
        stock={/موجود[یي]|انبار|inventory|stock/i.test(
          [plan.next_action, ...steps.filter((s) => !s.done).map((s) => s.title)].join(' '),
        )}
      />
      {!advanced && (
        <p className="text-[11px] text-amber-200">
          تا به‌روزرسانی پایگاه داده، ذخیره دستی کل برنامه را از تغییر خودکار محافظت می‌کند.
        </p>
      )}
      {!steps.length && <p className="text-white/60">هنوز مرحله‌ای ثبت نشده است.</p>}
      <ol className="space-y-2">
        {steps.map((s, i) => {
          const proof = !s.done && proofForStep(s.title, data.evidence?.proofs || []);
          return (
            <li
              key={i}
              data-deadline={deadlineState(!s.done && s.due ? remaining(s.due) : null,bulk || editing === i)}
              className={
                'rounded-xl border p-2 ' +
                (current === i ? 'border-gold/50 bg-gold/10' : 'border-white/10 bg-white/[.025]')
              }
            >
              <div className="flex items-start gap-2">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={s.done}
                  aria-label={'انجام مرحله ' + s.title}
                  onClick={() => update(i, { done: !s.done })}
                  className={
                    'mt-1 grid size-6 shrink-0 place-items-center rounded-full font-bold ' +
                    (s.done
                      ? 'bg-emerald-400 text-slate-950'
                      : current === i
                        ? 'bg-gold text-slate-950'
                        : 'bg-white/10 text-white/70')
                  }
                >
                  {s.done ? <Check size={15} /> : fa(i + 1)}
                </button>
                <button
                  type="button"
                  aria-expanded={bulk || editing === i}
                  onClick={() => {
                    setBulk(false);
                    edit(editing === i ? null : i);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-1 text-right"
                >
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <strong className="block">{s.title || 'مرحله جدید'}</strong>
                    {s.done ? (
                      <span className="text-emerald-300">
                        انجام شد {s.completedAt && date(s.completedAt)}
                      </span>
                    ) : (
                      <>
                        {current === i && <span className="me-2 text-gold">مرحله فعلی</span>}
                        {s.due && <Deadline compact due={s.due} />}
                      </>
                    )}
                  </span>
                  <ChevronDown size={14} />
                </button>
              </div>
              {current === i && <Timeline s={s} />}
              <div className="flex flex-wrap gap-x-2 text-[10px] text-white/60">
                <span>
                  {s.origin === 'legacy' ? 'مرحله قبلی' : s.origin === 'human' ? 'ثبت دستی' : 'هوش مصنوعی'}
                  {advanced && s.manual ? ' · محافظت‌شده' : ''}
                </span>
                {s.owner && <span className="break-all">{s.owner}</span>}
                {!s.done && s.waiting && s.waiting !== 'none' && (
                  <span className="text-amber-200">{waiting[s.waiting]}</span>
                )}
              </div>
              {s.documents?.map((doc, j) => {
                const file = files?.find((f) => f.id === doc.file);
                return (
                  <div key={j} className={file ? 'text-emerald-200' : 'text-amber-200'}>
                    {file ? (
                      <a
                        className="underline"
                        href={file.url || file.download}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        ✓ {doc.name}
                      </a>
                    ) : (
                      doc.name + (doc.file && !files ? ' · در حال بررسی' : ' · ناقص')
                    )}
                  </div>
                );
              })}
              {proof && (
                <div className="mt-2 rounded-lg bg-emerald-400/10 p-2 text-emerald-200">
                  <p>
                    {documentKinds[proof.doc.kind]} · {proof.doc.summary}
                  </p>
                  <button
                    type="button"
                    className="font-bold underline"
                    onClick={() => {
                      const docs = s.documents || [];
                      const linked = docs.some((d) => d.file === proof.id);
                      const slot = docs.findIndex((d) => !d.file && d.name === documentKinds[proof.doc.kind]);
                      const documents = linked
                        ? docs
                        : slot >= 0
                          ? docs.map((d, j) => (j === slot ? { ...d, file: proof.id } : d))
                          : [...docs, { name: documentKinds[proof.doc.kind], file: proof.id }];
                      if (documents.length > 20)
                        return toast.error('حداکثر ۲۰ مدرک در هر مرحله قابل ثبت است.');
                      if (dirty) {
                        update(i, { done: true, documents });
                        return;
                      }
                      const completed = {
                        ...s,
                        done: true,
                        manual: true,
                        documents,
                        suggestion: undefined,
                        completedAt: new Date().toISOString(),
                      };
                      void save(
                        { ...plan, steps: steps.map((step, j) => (i === j ? completed : step)) },
                        work?.updated_at ?? null,
                      );
                    }}
                  >
                    {dirty ? 'افزودن تأیید و مدرک به تغییرات' : 'تأیید و ثبت مرحله با مدرک'}
                  </button>
                </div>
              )}
              {!proof && s.suggestion && (
                <div className="mt-2 rounded-lg border border-sky-300/30 bg-sky-400/10 p-2">
                  <b className="text-sky-200">پیشنهاد هوش مصنوعی</b>
                  {s.suggestion.done && <p>ثبت انجام مرحله</p>}
                  {s.suggestion.due && <p>مهلت پیشنهادی · {date(s.suggestion.due)}</p>}
                  <div className="flex gap-4">
                    <button
                      type="button"
                      className="text-emerald-300"
                      onClick={() =>
                        update(i, {
                          done: s.suggestion?.done ?? s.done,
                          due: s.suggestion?.due ?? s.due,
                          suggestion: undefined,
                        })
                      }
                    >
                      تأیید
                    </button>
                    <button
                      type="button"
                      className="text-rose-200"
                      onClick={() => update(i, { suggestion: undefined })}
                    >
                      رد پیشنهاد
                    </button>
                  </div>
                </div>
              )}
              {(bulk || editing === i) && (
                <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
                  <label className="block">
                    عنوان مرحله
                    <input
                      autoFocus={!bulk}
                      className={field}
                      maxLength={200}
                      value={s.title}
                      onChange={(e) => update(i, { title: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    شروع
                    <input
                      type="date"
                      className={field}
                      max={s.due || undefined}
                      value={s.start || ''}
                      onChange={(e) => update(i, { start: e.target.value || undefined })}
                    />
                  </label>
                  <label className="block">
                    مهلت
                    <input
                      type="date"
                      className={field}
                      min={s.start}
                      value={s.due || ''}
                      onChange={(e) => update(i, { due: e.target.value || null })}
                    />
                  </label>
                  <label className="block">
                    مسئول
                    <input
                      className={field}
                      placeholder="نام همکار"
                      maxLength={100}
                      value={s.owner || ''}
                      onChange={(e) => update(i, { owner: e.target.value })}
                    />
                  </label>
                  <label className="block">
                    وضعیت انتظار
                    <select
                      className={field}
                      value={s.waiting || 'none'}
                      onChange={(e) => update(i, { waiting: e.target.value as Step['waiting'] })}
                    >
                      {Object.entries(waiting).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    یادداشت داخلی
                    <textarea
                      className={field}
                      maxLength={500}
                      value={s.note || ''}
                      onChange={(e) => update(i, { note: e.target.value })}
                    />
                  </label>
                  <Documents step={s} files={files} update={(documents) => update(i, { documents })} />
                  {advanced && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={!s.manual}
                        onChange={(e) => update(i, { manual: !e.target.checked })}
                      />
                      به‌روزرسانی خودکار مرحله
                    </label>
                  )}
                  <div className="flex gap-3 text-sky-200">
                    <button
                      type="button"
                      disabled={!i}
                      className="disabled:opacity-30"
                      onClick={() => move(i, i - 1)}
                    >
                      ↑ بالاتر
                    </button>
                    <button
                      type="button"
                      disabled={i === steps.length - 1}
                      className="disabled:opacity-30"
                      onClick={() => move(i, i + 1)}
                    >
                      ↓ پایین‌تر
                    </button>
                    <button
                      type="button"
                      className="ms-auto text-rose-300"
                      onClick={() => {
                        change({ steps: steps.filter((_, j) => j !== i) });
                        edit(null);
                      }}
                    >
                      حذف مرحله
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <Templates id={id} steps={steps} append={(extra) => change({ steps: [...steps, ...extra] })} />
      <button
        type="button"
        disabled={steps.length >= 60}
        className="flex w-full items-center justify-center gap-1 rounded-lg border border-gold/40 py-2 text-gold disabled:opacity-40"
        onClick={() => {
          change({
            steps: [
              ...steps,
              { title: '', manual: true, origin: 'human', start: day(), due: null, done: false },
            ],
          });
          edit(steps.length);
        }}
      >
        <Plus size={15} />
        افزودن مرحله
      </button>
      {advanced && (
        <label className="flex flex-wrap items-center justify-between gap-1">
          مهلت نهایی پرونده
          <input
            type="date"
            className={field + ' max-w-40'}
            value={plan.workflow?.deadline || ''}
            onChange={(e) => change({ workflow: { ...plan.workflow, deadline: e.target.value || null } })}
          />
        </label>
      )}
      <details className="space-y-2 text-white/70">
        <summary className="cursor-pointer">تنظیمات پیگیری</summary>
        <label className="block">
          اقدام بعدی
          <textarea
            maxLength={500}
            className={field}
            value={plan.next_action}
            onChange={(e) =>
              change({
                workflow: advanced ? { ...plan.workflow, lockNext: true } : undefined,
                next_action: e.target.value,
              })
            }
          />
        </label>
        <label className="block">
          ارزش مالی
          <select
            className={field}
            value={plan.worth}
            onChange={(e) =>
              change({
                workflow: advanced ? { ...plan.workflow, lockWorth: true } : undefined,
                worth: e.target.value as Plan['worth'],
              })
            }
          >
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {advanced &&
          (['lockNext', 'lockWorth'] as const).map((key) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!plan.workflow?.[key]}
                onChange={(e) => change({ workflow: { ...plan.workflow, [key]: !e.target.checked } })}
              />
              {key === 'lockNext' ? 'اقدام بعدی خودکار' : 'ارزش مالی خودکار'}
            </label>
          ))}
      </details>
      {!!work?.workflow?.history?.length && (
        <details>
          <summary className="cursor-pointer text-white/70">تاریخچه تغییرات دستی</summary>
          {work.workflow.history.map((h) => (
            <div key={h.at} className="border-t border-white/10 py-2 break-words">
              <bdi>{h.actor}</bdi> · {new Date(h.at).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}
              <p>{h.changes.join('، ')}</p>
            </div>
          ))}
        </details>
      )}
      {conflict && (
        <div role="alert" className="text-amber-200">
          پرونده تغییر کرده است. برای جلوگیری از بازنویسی، ویرایش شما ذخیره نشد.
          <button
            type="button"
            className="underline"
            onClick={async () => {
              if (!window.confirm('ویرایش ذخیره‌نشده کنار گذاشته شود؟')) return;
              try {
                const r = await fetch('/api/office?view=work&case=' + encodeURIComponent(id), {
                  cache: 'no-store',
                });
                if (!r.ok) throw Error();
                onSave((await r.json()).work);
                reset();
              } catch {
                toast.error('دریافت انجام نشد');
              }
            }}
          >
            دریافت نسخه جدید
          </button>
        </div>
      )}
      {draft && (
        <div className="sticky bottom-0 flex gap-3 rounded-xl bg-slate-900 p-2">
          <button
            type="button"
            className="rounded-lg bg-gold px-3 py-2 font-bold text-slate-950"
            onClick={() => save()}
          >
            {busy ? 'ذخیره…' : 'ذخیره مراحل'}
          </button>
          <button type="button" onClick={reset}>
            انصراف
          </button>
        </div>
      )}
    </fieldset>
  );
}

export function CaseWorkspace({
  id,
  phone,
  links,
  stamp,
}: {
  id: string;
  phone: string;
  links?: number;
  stamp?: string;
}) {
  const [tab, setTab] = useState(0);
  const [,setToday]=useState(()=>day());
  useEffect(()=>{
    const update=()=>setToday(day());
    const timer=window.setInterval(update,60000);
    document.addEventListener('visibilitychange',update);
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',update)};
  },[]);
  const [loaded, setLoaded] = useState<Data>();
  const [files, setFiles] = useState<Media[]>();
  const [version, reload] = useState(0);
  const [error, setError] = useState({ work: false, files: false });
  useEffect(() => {
    const controller = new AbortController();
    const url = '/api/office?case=' + encodeURIComponent(id);
    async function read(kind: 'work' | 'files') {
      try {
        const response = await fetch(url + '&view=' + kind, { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (kind === 'work') setLoaded(data);
        else setFiles(data);
        setError((prev) => ({ ...prev, [kind]: false }));
      } catch {
        if (!controller.signal.aborted) setError((prev) => ({ ...prev, [kind]: true }));
      }
    }
    void read('work');
    void read('files');
    const refresh = () => reload((v) => v + 1);
    const poll = window.setInterval(() => {
      if (!document.hidden) void read('work');
    }, 60000);
    window.addEventListener('office-changed', refresh);
    return () => {
      clearInterval(poll);
      controller.abort();
      window.removeEventListener('office-changed', refresh);
    };
  }, [id, links, version, stamp]);
  const retry = (
    <button type="button" className="text-amber-200" onClick={() => reload((v) => v + 1)}>
      دریافت ناموفق · تلاش دوباره
    </button>
  );
  return (
    <div className="@container text-xs leading-6" dir="rtl">
      {loaded && <Overview {...loaded} />}
      <div className="mb-3 grid grid-cols-3 rounded-xl bg-black/20 p-1 @[900px]:hidden">
        {['قدم‌های کار', 'تاریخچه', 'فایل‌ها'].map((label, i) => (
          <button
            type="button"
            key={label}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
            className="rounded-lg py-2 text-white/70 aria-pressed:bg-white/10 aria-pressed:text-gold"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="grid min-w-0 gap-3 @[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)_minmax(0,0.94fr)]">
        <section
          className={
            panel +
            ' p-3 @[900px]:block @[900px]:max-h-[66dvh] @[900px]:overflow-y-auto ' +
            (tab !== 0 ? 'hidden' : '')
          }
        >
          {error.work && retry}
          {loaded ? (
            <Workflow id={id} files={files} data={loaded} onSave={(work) => setLoaded({ ...loaded, work })} />
          ) : (
            !error.work && 'دریافت مراحل…'
          )}
        </section>
        <section
          className={
            panel + ' h-[62dvh] flex-col @[900px]:flex @[900px]:h-[66dvh] ' + (tab === 1 ? 'flex' : 'hidden')
          }
        >
          <h3 className="flex items-center gap-2 border-b border-white/10 p-3 font-bold">
            <MessageCircle size={16} className="text-emerald-300" />
            تاریخچه واتس‌اپ
          </h3>
          <CaseHistory chatKey={phoneKey(phone)} caseId={id} />
        </section>
        <div
          className={
            'min-w-0 @[900px]:block @[900px]:max-h-[66dvh] @[900px]:overflow-y-auto ' +
            (tab !== 2 ? 'hidden' : '')
          }
        >
          {error.files ? (
            retry
          ) : !files ? (
            'دریافت فایل‌ها…'
          ) : (
            <Files id={id} files={files} reload={() => reload((v) => v + 1)} />
          )}
        </div>
      </div>
    </div>
  );
}
