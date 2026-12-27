'use client';
import { useEffect, useState } from 'react';
import { FilePlus2, MessageCircle, ReceiptText, RefreshCw, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { officeSearch, toBaisa, type Proposal, type prioritize } from '@/lib/office';
import { METHOD_LABELS } from '@/lib/reports';
import { referenceKey } from '@/lib/office-evidence';
import type { BillingSource } from '@/lib/office-billing';
import { PaymentInbox } from './payment-inbox';
import { Invoice } from './office-invoice';
import { confirmDialog } from './confirm-dialog';

type Task = ReturnType<typeof prioritize>['tasks'][number];
type Draft = Proposal & { source?: string; paymentMethod?: string; label?: string };
const field = 'min-w-0 rounded-lg border border-white/15 bg-[#101f34] px-3 py-2 text-xs text-white';
const action =
  'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-gold/50 px-3 py-2 text-xs font-bold text-gold hover:bg-gold/10 disabled:opacity-40';
const panel = 'min-w-0 space-y-3 rounded-2xl border border-white/10 bg-[#0a172a] p-3 md:p-4';
const fa = (n: number) => (n / 1000).toLocaleString('fa-IR', { maximumFractionDigits: 3 });
const date = (at: string) => new Date(at).toLocaleDateString('fa-IR', { timeZone: 'Asia/Muscat' });
const status = ({ total, paid, balance }: Task) =>
  !total
    ? paid
      ? 'واریزی بدون هزینه ثبت‌شده'
      : 'بدون مبلغ قطعی'
    : balance < 0
      ? 'بستانکار'
      : balance === 0
        ? 'تسویه شده'
        : paid
          ? 'پرداخت جزئی'
          : 'پرداخت نشده';
const pending = (t: Task) =>
  t.row.office_links.some(
    (l) => l.proposal && !l.dismissed && !t.row.office_ledger.some((e) => e.source_id === l.message_id),
  );

export function BillingDesk({
  tasks,
  refresh,
  onChat,
  failed,
}: {
  tasks: Task[];
  refresh: () => void;
  onChat: (r: Task['row']) => void;
  failed: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [pick, setPick] = useState(false);
  const [limit,more]=useState(25);
  useEffect(()=>more(25),[filter,search,pick]);
  const totals=tasks.reduce((a,t)=>[a[0]+t.total,a[1]+t.paid,a[2]+Math.max(0,t.balance),a[3]+Math.max(0,-t.balance)],[0,0,0,0]);
  const sorted = [...tasks].sort(
    (a, b) =>
      Number(pending(b)) - Number(pending(a)) ||
      Number(!!b.row.office_invoice) - Number(!!a.row.office_invoice) ||
      Date.parse(b.row.created_at) - Date.parse(a.row.created_at),
  );
  const [selection, select] = useState('');
  const selected = sorted.find((t) => t.row.id === selection);
  const matches = sorted.filter(
    (t) =>
      (filter === 'debt'
        ? t.balance > 0
        : filter === 'issued'
          ? !!t.row.office_invoice
          : filter === 'new'
            ? !t.row.office_invoice
            : true) &&
      officeSearch([
        t.row.name,
        t.row.phone,
        t.row.service_title,
        t.row.office_invoice?.title,
        t.row.office_invoice ? 'AR-' + String(t.row.office_invoice.number).padStart(6, '0') : '',
      ]
        .join(' ')).includes(officeSearch(search)),
  );

  return (
    <section dir="rtl" className="space-y-3 text-xs leading-6 text-white">
      <div className={panel}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="me-auto text-base font-black">صورتحساب‌ها</h2>
          {selected && (
            <button
              type="button"
              className={action}
              onClick={() => {
                select('');
                setPick(false);
              }}
            >
              همه واریزی‌ها
            </button>
          )}
          <button
            type="button"
            title="به‌روزرسانی"
            aria-label="به‌روزرسانی"
            onClick={() => {
              refresh();
              window.dispatchEvent(new Event('billing-refresh'));
            }}
            className="p-2 text-white/65"
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            className={field + ' flex max-w-full items-center gap-2'}
            aria-expanded={pick}
            onClick={() => {
              setFilter('all');
              setSearch('');
              setPick(!pick);
            }}
          >
            <span className="truncate">
              {selected ? selected.row.name + ' · ' + selected.row.service_title : 'انتخاب پرونده'}
            </span>{' '}
            ▾
          </button>
          <button
            type="button"
            className={action}
            onClick={() => {
              setFilter('new');
              setSearch('');
              setPick(true);
            }}
          >
            <FilePlus2 size={16} />
            صورتحساب جدید
          </button>
        </div>
        <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {['خدمات تأییدشده','دریافتی','مطالبات','بستانکاری مشتریان'].map((label,i)=>
            <div key={label} className="rounded-xl bg-white/5 p-3">
              <dt className="text-white/75">{label}</dt>
              <dd className="break-words text-sm font-bold">{fa(totals[i])} ریال عمان</dd>
            </div>)}
        </dl>
        <p className="text-white/60">جمع همه پرونده‌ها بر اساس ثبت‌های قطعی دفتر</p>
        {failed && (
          <p className="text-amber-200">به‌روزرسانی ناموفق بود. داده‌های قبلی نمایش داده می‌شوند.</p>
        )}
        {pick && (
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                autoFocus
                className={field + ' flex-1'}
                aria-label="جستجوی پرونده"
                placeholder="نام مشتری، تلفن، خدمت یا شماره صورتحساب"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className={field}
                aria-label="فیلتر مالی"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">همه پرونده‌ها</option>
                <option value="new">بدون صورتحساب</option>
                <option value="issued">صادرشده</option>
                <option value="debt">مطالبات</option>
              </select>
              <button type="button" onClick={() => setPick(false)}>
                بستن
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto">
              {!matches.length && <p>پرونده‌ای پیدا نشد.</p>}
              {matches.slice(0,limit).map((t) => (
                <button
                  key={t.row.id}
                  type="button"
                  className="flex w-full flex-wrap items-center gap-x-3 border-b border-white/5 p-2 text-right hover:bg-white/5"
                  onClick={() => {
                    select(t.row.id);
                    setPick(false);
                  }}
                >
                  <b>{t.row.name}</b>
                  <span className="text-sky-200">{t.row.service_title}</span>
                  <span className="text-white/60">{date(t.row.created_at)}</span>
                  {t.row.office_invoice && (
                    <bdi>AR-{String(t.row.office_invoice.number).padStart(6, '0')}</bdi>
                  )}
                  {pending(t) && <span className="text-gold">پیشنهاد جدید</span>}
                  <span className="ms-auto">
                    {status(t)} {t.balance > 0 && ' · مانده ' + fa(t.balance)}
                  </span>
                </button>
              ))}
              {limit<matches.length&&<button type="button" className={action} onClick={()=>more(n=>n+25)}>نمایش بیشتر · {matches.length.toLocaleString('fa-IR')} پرونده</button>}
            </div>
          </div>
        )}
      </div>
      <div hidden={!!selected}>
        <PaymentInbox
          tasks={tasks}
          openCase={(id) => {
            select(id);
            setPick(false);
          }}
        />
      </div>
      {selected && <BillingCase key={selected.row.id} task={selected} onChat={() => onChat(selected.row)} />}
    </section>
  );
}

export function BillingCase({ task, onChat }: { task: Task; onChat?: () => void }) {
  const { row, total, paid, balance } = task;
  const [sources, setSources] = useState<BillingSource[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [version, reload] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetch('/api/office?view=billing&case=' + encodeURIComponent(row.id), {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        if (!controller.signal.aborted) {
          setSources(data);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    const refreshSources = () => reload((v) => v + 1);
    window.addEventListener('billing-refresh', refreshSources);
    return () => {
      controller.abort();
      window.removeEventListener('billing-refresh', refreshSources);
    };
  }, [row.id, (row.linkCount??row.office_links.length), row.office_ledger.length, version]);
  const linked = (s: BillingSource) =>
    row.office_ledger.find((e) =>
      s.id ? e.source_id === s.id : e.kind === 'charge' && e.reference === s.chargeRef,
    );
  const available = (failed ? [] : sources).filter(
    (s) => !linked(s) && !row.office_links.some((l) => l.message_id === s.id && l.dismissed),
  );
  async function submit(data: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, id: row.id }),
      });
      if (!res.ok) {
        toast.error(
          res.status === 409
            ? 'مورد تکراری است یا اطلاعات تغییر کرده. فهرست را تازه کنید.'
            : res.status === 422
              ? 'پیش‌پرداخت و جمع هزینه‌های تأییدشده را بررسی کنید.'
              : 'ثبت انجام نشد. مبلغ، مرجع و منبع را بررسی کنید.',
        );
        return;
      }
      if (data.action === 'ledger' || (draft?.source && data.source === draft.source)) setDraft(null);
      reload((n) => n + 1);
      window.dispatchEvent(new Event('office-changed'));
      toast.success(
        data.kind === 'payment'
          ? 'وصول در حسابداری ثبت شد'
          : data.action === 'dismiss'
            ? 'پیشنهاد رد شد'
            : 'ثبت شد',
      );
    } catch {
      toast.error('ارتباط با سرور برقرار نشد.');
    } finally {
      setBusy(false);
    }
  }
  async function post() {
    if (!draft) return;
    const payment = draft.kind === 'payment',
      value = toBaisa(draft.amount);
    if (!value || !draft.reference || !referenceKey(draft.reference))
      return toast.error('مبلغ مثبت و شناسه معتبر لازم است.');
    if (payment && !draft.paymentMethod) return toast.error('حساب مقصد را انتخاب کنید.');
    const same = row.office_ledger.some((e) => e.kind === draft.kind && Number(e.baisa) === value);
    const account = payment ? METHOD_LABELS[draft.paymentMethod as keyof typeof METHOD_LABELS] : '';
    if (
      await confirmDialog({
        title: payment ? 'تأیید وصول وجه' : 'تأیید هزینه خدمت',
        message: [
          row.name,
          row.service_title,
          fa(value) + ' ریال عمان',
          account,
          draft.reference,
          same ? 'مبلغ مشابه قبلاً ثبت شده است. این ثبت جداگانه است؟' : '',
          payment ? 'وصول را در حساب مقصد بررسی کرده‌اید؟' : 'این مبلغ به هزینه‌های فعلی اضافه شود؟',
        ]
          .filter(Boolean)
          .join(' · '),
        confirmText: 'تأیید و ثبت',
      })
    )
      await submit({ ...draft, action: 'ledger', confirmed: true });
  }
  function form(kind: Proposal['kind']) {
    if (draft?.kind !== kind) return null;
    return (
      <fieldset
        disabled={busy}
        className="grid min-w-0 gap-2 rounded-xl border border-gold/25 bg-slate-950/40 p-3"
      >
        <legend className="px-1 text-gold">{draft.label || 'ثبت دستی'}</legend>
        <label>
          مبلغ به ریال عمان
          <input
            className={field + ' block w-full'}
            inputMode="decimal"
            value={draft.amount}
            onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
          />
        </label>
        <label>
          {kind === 'payment' ? 'شماره پیگیری واقعی' : 'شناسه هزینه'}
          <input
            className={field + ' block w-full'}
            maxLength={120}
            value={draft.reference || ''}
            onChange={(e) => setDraft({ ...draft, reference: e.target.value })}
          />
        </label>
        {kind === 'payment' && (
          <select
            className={field}
            aria-label="حساب مقصد"
            value={draft.paymentMethod || ''}
            onChange={(e) => setDraft({ ...draft, paymentMethod: e.target.value })}
          >
            <option value="">حساب مقصد</option>
            {Object.entries(METHOD_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" className={action} onClick={post}>
            {kind === 'payment' ? 'تأیید وصول' : 'تأیید هزینه'}
          </button>
          <button type="button" onClick={() => setDraft(null)}>
            انصراف
          </button>
        </div>
      </fieldset>
    );
  }
  function sourceCard(s: BillingSource) {
    const p = s.proposal;
    const duplicate =
      p.kind === 'payment' &&
      p.reference &&
      row.office_ledger.find(
        (e) => e.kind === 'payment' && referenceKey(e.reference || '') === referenceKey(p.reference!),
      );
    const repeated =
      !!p.amount &&
      available.some(
        (other) =>
          other !== s &&
          !!other.proposal.amount &&
          other.proposal.kind === p.kind &&
          toBaisa(other.proposal.amount) === toBaisa(p.amount),
      );
    return (
      <article
        key={s.id || 'description'}
        className="space-y-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3"
      >
        <div className="flex flex-wrap justify-between gap-1">
          <b className="text-sky-200">{s.label}</b>
          <span className="text-white/60">{date(s.at)}</span>
        </div>
        {s.url && s.media === 'voice' && (
          <audio className="h-10 w-full" controls preload="none" src={s.url} />
        )}
        {s.url && s.media === 'image' && (
          <a href={s.url} target="_blank" rel="noopener noreferrer">
            <img loading="lazy" className="max-h-32 rounded-md" alt="اصل رسید" src={s.url} />
          </a>
        )}
        {s.url && s.media === 'document' && (
          <a className="text-gold underline" target="_blank" rel="noopener noreferrer" href={s.url}>
            اصل رسید
          </a>
        )}
        <p className="whitespace-pre-wrap text-white/80 [overflow-wrap:anywhere]">{s.text}</p>
        <p className="font-bold text-gold">
          {p.amount
            ? fa(toBaisa(p.amount)) +
              ' ریال · ' +
              (p.kind === 'payment' ? 'وصول تأیید نشده' : 'هزینه پیشنهادی')
            : 'مبلغ یا واحد پول مشخص نیست. اصل پیام را بررسی کنید.'}
        </p>
        {p.reference && (
          <p>
            پیگیری <bdi>{p.reference}</bdi>
          </p>
        )}
        {p.advance && <p>پیش‌پرداخت توافقی {fa(toBaisa(p.advance))} ریال</p>}
        {p.amount && duplicate ? (
          <p className="text-amber-200">
            {Number(duplicate.baisa) === toBaisa(p.amount)
              ? 'این شماره پیگیری قبلاً ثبت شده است.'
              : 'شماره پیگیری تکراری است و مبلغ مغایرت دارد.'}
          </p>
        ) : (
          repeated && <p className="text-amber-200">مبلغ مشابه در منبع دیگری هم آمده است.</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {p.amount && !duplicate && (
            <button
              type="button"
              disabled={busy}
              className="font-bold text-emerald-300"
              onClick={() =>
                setDraft({
                  ...p,
                  source: s.id || undefined,
                  reference: p.reference || s.chargeRef || '',
                  label: s.label,
                })
              }
            >
              بررسی و ثبت
            </button>
          )}
          {s.id && p.amount && (
            <button
              type="button"
              disabled={busy}
              className="text-white/65"
              onClick={() => submit({ action: 'dismiss', source: s.id })}
            >
              رد پیشنهاد
            </button>
          )}
        </div>
      </article>
    );
  }
  function history(kind: Proposal['kind']) {
    return row.office_ledger
      .filter((e) => e.kind === kind)
      .map((e) => {
        const s = sources.find((src) => linked(src) === e);
        return (
          <div key={e.reference} className="rounded-xl border border-white/10 bg-slate-950/40 p-3">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-bold">{kind === 'charge' ? row.service_title : 'وصول تأییدشده'}</span>
              <b className={kind === 'payment' ? 'text-emerald-300' : 'text-white'}>
                {fa(Number(e.baisa))} ریال
              </b>
            </div>
            <div className="flex flex-wrap justify-between gap-1 text-[11px] text-white/60">
              <span>
                {date(e.created_at)} · {s?.label || (e.source_id ? 'واتس‌اپ' : 'ثبت دستی')}
              </span>
              <bdi className="break-all">{e.reference}</bdi>
            </div>
            {s && (
              <details>
                <summary className="cursor-pointer text-sky-200">مشاهده منبع</summary>
                <p className="break-words">{s.text}</p>
                {s.url &&
                  (s.media === 'voice' ? (
                    <audio controls preload="none" className="w-full" src={s.url} />
                  ) : (
                    <a className="text-gold" target="_blank" rel="noopener noreferrer" href={s.url}>
                      اصل مدرک
                    </a>
                  ))}
              </details>
            )}
          </div>
        );
      });
  }
  const charges = available.filter((s) => s.proposal.kind === 'charge');
  const receipts = available.filter((s) => s.proposal.kind === 'payment');
  const invoice = row.office_invoice;
  const advance = invoice?.advance || 0;
  return (
    <div dir="rtl" className="@container space-y-3 text-xs leading-6 text-white">
      <header className={panel}>
        <div className="flex flex-wrap items-center gap-3">
          <b className="text-sm">{row.name}</b>
          <span className="text-sky-200">{row.service_title}</span>
          <span className="text-white/60">
            <bdi>{row.phone}</bdi> · {date(row.created_at)}
          </span>
          <b
            className={
              'ms-auto rounded-full border border-current px-3 ' +
              (balance > 0 ? 'text-amber-300' : paid ? 'text-emerald-300' : 'text-white/60')
            }
          >
            {status(task)}
          </b>
          {onChat && (
            <button
              type="button"
              className="inline-flex items-center gap-1 text-emerald-300"
              onClick={onChat}
            >
              <MessageCircle size={15} />
              چت
            </button>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3">
          {[
            ['هزینه قطعی', total, 'text-white'],
            ['دریافت شده', paid, 'text-emerald-300'],
            [balance < 0 ? 'بستانکاری' : 'مانده', Math.abs(balance), 'text-gold'],
          ].map(([title, value, color]) => (
            <div key={title} className="min-w-0">
              <span className="text-white/65">{title}</span>
              <strong className={'block break-words text-base tabular-nums @[600px]:text-xl ' + color}>
                {!total && !paid ? '—' : fa(Number(value))} <small className="text-[10px]">ریال عمان</small>
              </strong>
            </div>
          ))}
        </div>
        {!!total && (
          <progress
            aria-label="درصد پرداخت"
            className="block h-2 w-full accent-emerald-400"
            max={total}
            value={Math.min(total, paid)}
          />
        )}
        {!!available.length && (
          <div className="flex flex-wrap gap-x-4 text-amber-200">
            <span>{available.length.toLocaleString('fa-IR')} مورد در انتظار بررسی</span>
            {charges.length === 1 && (
              <span>هزینه پیشنهادی {fa(toBaisa(charges[0].proposal.amount))} ریال</span>
            )}
            {!!receipts.length && <span>{receipts.length.toLocaleString('fa-IR')} گزارش واریز</span>}
          </div>
        )}
        {failed && (
          <button className="text-rose-300" onClick={() => reload((n) => n + 1)}>
            دریافت منابع ناموفق بود · تلاش دوباره
          </button>
        )}
        {loading && <p role="status">در حال بررسی منابع پرونده…</p>}
      </header>
      <div className="grid items-start gap-3 @[760px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <section className={panel}>
            <h3 className="flex items-center gap-2 font-bold">
              <ReceiptText size={16} className="text-gold" />
              مبلغ خدمت و گفته‌های دفتر
            </h3>
            {charges.map(sourceCard)}
            {history('charge')}
            {!total && !charges.length && !loading && (
              <p className="text-white/60">مبلغ مشخصی برای خدمت پیدا نشد.</p>
            )}
            {form('charge')}
            <button
              type="button"
              className="text-gold"
              onClick={() => setDraft({ kind: 'charge', amount: '', reference: '' })}
            >
              ＋ افزودن هزینه دستی
            </button>
          </section>
          <Invoice
            key={invoice?.updated_at || 'draft'}
            row={row}
            total={total}
            paid={paid}
            balance={balance}
            busy={busy}
            submit={submit}
          />
        </div>
        <section className={panel + ' border-emerald-400/25'}>
          <h3 className="flex items-center gap-2 font-bold">
            <Wallet size={16} className="text-emerald-300" />
            پرداخت‌ها و رسیدها
          </h3>
          {advance > 0 && (
            <div className="rounded-lg bg-white/5 p-2">
              <p>پیش‌پرداخت توافقی · {fa(advance)} ریال</p>
              <p className="text-gold">
                {paid < advance ? 'مانده پیش‌پرداخت ' + fa(advance - paid) + ' ریال' : 'پیش‌پرداخت تأمین شد'}
              </p>
              {invoice?.terms && <p className="break-words">{invoice.terms}</p>}
            </div>
          )}
          {receipts.map(sourceCard)}
          {form('payment')}
          {history('payment')}
          {!paid && !receipts.length && !loading && (
            <p className="text-white/60">پرداختی برای این پرونده ثبت نشده است.</p>
          )}
          <button
            type="button"
            className="text-emerald-300"
            onClick={() => setDraft({ kind: 'payment', amount: '', reference: '' })}
          >
            ＋ ثبت دستی واریز
          </button>
        </section>
      </div>
    </div>
  );
}
