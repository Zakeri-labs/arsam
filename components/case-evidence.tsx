'use client';

import { useState } from 'react';
import { CheckCircle2, FileSearch } from 'lucide-react';
import { toast } from 'sonner';
import { documentKinds, documentLabels } from '@/lib/document-fields';
import { money, receiptAmount, toBaisa } from '@/lib/office';
import { METHOD_LABELS } from '@/lib/reports';
import { type Evidence, type Proof, referenceKey } from '@/lib/office-evidence';
import type { Media } from './office-invoice';
import { confirmDialog } from './confirm-dialog';

const field = 'w-full min-w-0 rounded-lg border border-white/15 bg-slate-950 px-2 py-1.5 text-white';
const action = 'rounded-lg bg-emerald-400/15 px-2 py-1.5 font-bold text-emerald-200 disabled:opacity-40';
const date = (d: string) =>
  new Date(d).toLocaleString('fa-IR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Muscat',
  });

function result(p: Proof) {
  if (p.comparison === 'different') return 'مغایرت مبلغ با ثبت مالی';
  if (p.checked === 'rejected') return 'اطلاعات رد شده';
  if (p.comparison === 'posted') return 'وصول در حسابداری ثبت شد';
  if (p.comparison === 'matched')
    return p.doc.kind === 'invoice' && !p.checked
      ? 'تطبیق مالی انجام شد · منتظر تأیید اطلاعات'
      : 'مبلغ و مرجع مطابق ثبت مالی';
  if (p.checked === 'confirmed') return 'اطلاعات تأیید شد';
  if (p.dismissed) return 'رد شده';
  if (p.doc.kind === 'unreadable') return 'تصویر ناخواناست';
  if (p.doc.kind === 'receipt') return 'در انتظار تأیید وصول';
  return 'در انتظار تأیید اطلاعات';
}

function ProofRow({
  proof: p,
  id,
  file,
  initial,
}: {
  proof: Proof;
  id: string;
  file?: Media;
  initial: boolean;
}) {
  const { doc } = p;
  const receipt = doc.kind === 'receipt';
  const extracted = receiptAmount(doc.amount, doc.currency);
  const [amount, setAmount] = useState(extracted || '');
  const [ref, setRef] = useState(doc.reference || '');
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(initial);
  const posted = p.comparison === 'posted' || p.comparison === 'matched';
  const conflict = p.comparison === 'different';
  const completed = receipt ? posted : p.checked === 'confirmed';
  async function submit(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch('/api/office', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, id, source: p.id }),
      });
      if (!res.ok) {
        toast.error(
          res.status === 409
            ? 'اطلاعات تغییر کرده یا قبلاً ثبت شده است. پرونده را تازه کنید.'
            : 'ثبت انجام نشد. اطلاعات را بررسی کنید.',
        );
        return;
      }
      setExpanded(false);
      window.dispatchEvent(new Event('office-changed'));
      toast.success(receipt ? 'وصول در پرونده و حسابداری ثبت شد' : 'نتیجه بررسی مدرک ثبت شد');
    } catch {
      toast.error('ارتباط با سرور برقرار نشد.');
    } finally {
      setBusy(false);
    }
  }
  async function confirmPayment() {
    if (!toBaisa(amount) || !referenceKey(ref) || !account || busy) return;
    const label = METHOD_LABELS[account as keyof typeof METHOD_LABELS];
    if (
      !(await confirmDialog({
        title: 'تأیید وصول وجه',
        message:
          money(toBaisa(amount)) +
          ' ریال عمان · ' +
          label +
          ' · مرجع ' +
          ref +
          ' — واریز را در حساب مقصد بررسی کرده‌اید و ثبت شود؟',
        confirmText: 'تأیید و ثبت در حسابداری',
      }))
    )
      return;
    await submit({
      action: 'ledger',
      confirmed: true,
      kind: 'payment',
      amount,
      reference: ref,
      paymentMethod: account,
    });
  }
  function decide(decision: 'confirmed' | 'rejected') {
    return submit({ action: 'reviewDocument', decision, expected: p.checked ?? null, document: doc });
  }
  const link = file?.download || file?.url;
  return (
    <div className="rounded-lg border border-white/10 bg-slate-950/40 p-2 [overflow-wrap:anywhere]">
      <button
        type="button"
        className="w-full text-right"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="flex items-center justify-between gap-2">
          <b>
            {documentKinds[doc.kind]}{' '}
            {doc.amount && (
              <bdi>
                {doc.amount} {doc.currency}
              </bdi>
            )}
          </b>
          <span className="shrink-0 text-[10px] text-white/60">{date(p.at)}</span>
        </span>
        <span
          className={
            'flex items-center gap-1 text-[11px] ' +
            (conflict ? 'text-rose-300' : completed ? 'text-emerald-300' : 'text-amber-200')
          }
        >
          {completed && <CheckCircle2 size={13} />}
          {result(p)}
          <span className="ms-auto">{expanded ? '−' : '+'}</span>
        </span>
      </button>
      {expanded && (
        <fieldset disabled={busy} className="mt-1 min-w-0 space-y-2 border-t border-white/10 pt-2">
          {file?.kind === 'image' && file.url && (
            <a href={file.url} target="_blank" rel="noopener noreferrer">
              <img
                src={file.url}
                loading="lazy"
                alt={file.name}
                className="mx-auto max-h-44 rounded-lg object-contain"
              />
            </a>
          )}
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-sky-200 underline"
            >
              اصل مدرک
            </a>
          )}
          <p className="text-white/85">{doc.summary}</p>
          {!p.checked && <p className="text-xs text-amber-200">
            {doc.kind==='unreadable'?'خواندن قابل اتکا نیست. اصل فایل را بررسی کنید.':
              doc.notes?'تحلیل دارای ابهام است. نکات مدرک را پیش از تأیید بخوانید.':
              'اطلاعات استخراج‌شده هنوز توسط کارمند تأیید نشده است.'}
          </p>}
          <dl className="text-xs">
            {(Object.keys(documentLabels) as (keyof typeof documentLabels)[]).map(
              (k) =>
                doc[k] && (
                  <div key={k} className="flex flex-wrap justify-between gap-x-2">
                    <dt className="text-white/60">{documentLabels[k]}</dt>
                    <dd dir="auto">{doc[k]}</dd>
                  </div>
                ),
            )}
          </dl>
          {p.quotes?.map((m) => (
            <p key={m.id} className="text-white/75">
              {m.fromMe ? 'دفتر' : 'مشتری'} · {date(m.at)} · «{m.text}»
            </p>
          ))}
          {p.recorded !== undefined && (
            <p>
              {p.localInvoice ? 'صورتحساب دفتر' : 'ثبت مالی پرونده'} · {money(p.recorded)} ریال عمان
            </p>
          )}
          {p.comparison === 'unavailable' && (receipt || doc.kind === 'invoice') && (
            <p className="text-amber-200">تطبیق مالی ممکن نیست.</p>
          )}
          {doc.kind === 'invoice' && (
            <p className="text-white/70">
              {!doc.number
                ? 'شماره فاکتور خوانده نشد. '
                : p.comparison === 'missing'
                  ? 'ثبت مالی با همین شماره پیدا نشد. '
                  : ''}
              تأیید اطلاعات فاکتور، هزینه یا پرداخت جدید ثبت نمی‌کند.
            </p>
          )}
          {receipt ? (
            !posted &&
            !p.dismissed &&
            (conflict ? (
              <p className="text-rose-300">پیش از ثبت، مغایرت را در حساب پرونده بررسی کنید.</p>
            ) : !extracted ? (
              <p className="text-amber-200">مبلغ یا ارز خوانا و به ریال عمان نیست. اصل رسید را بررسی کنید.</p>
            ) : (
              p.comparison !== 'unavailable' && (
                <>
                  <label className="block">
                    مبلغ واریز به ریال عمان
                    <input
                      className={field}
                      inputMode="decimal"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                    />
                  </label>
                  <label className="block">
                    شماره پیگیری
                    <input
                      className={field}
                      value={ref}
                      maxLength={120}
                      onChange={(e) => setRef(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="حساب مقصد"
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                    className={field}
                  >
                    <option value="">انتخاب حساب مقصد</option>
                    {Object.entries(METHOD_LABELS).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={action}
                    onClick={confirmPayment}
                    disabled={!account || !toBaisa(amount) || !referenceKey(ref)}
                  >
                    تأیید وصول و ثبت
                  </button>
                </>
              )
            ))
          ) : (
            <div className="flex flex-wrap gap-3">
              {doc.kind !== 'unreadable' && p.checked !== 'confirmed' && (
                <button type="button" className={action} onClick={() => decide('confirmed')}>
                  تأیید اطلاعات خوانده‌شده
                </button>
              )}
              {p.checked !== 'rejected' && (
                <button type="button" className="text-rose-200" onClick={() => decide('rejected')}>
                  رد اطلاعات
                </button>
              )}
            </div>
          )}
        </fieldset>
      )}
    </div>
  );
}

export function CaseEvidence({
  id,
  evidence,
  files,
  stock,
}: {
  id: string;
  evidence?: Evidence | null;
  files?: Media[];
  stock: boolean;
}) {
  if (evidence === null) return <p className="text-amber-200">دریافت نتیجه بررسی مدارک ناموفق بود.</p>;
  if (!evidence) return null;
  const { proofs, inventory, unprocessed } = evidence;
  if (!proofs.length && !unprocessed && !stock && !inventory.length) return null;
  const pending = proofs.filter(
    (p) =>
      !p.checked &&
      !p.dismissed &&
      !(p.doc.kind === 'receipt' && ['posted', 'matched'].includes(p.comparison)),
  );
  const reviewed = proofs.filter((p) => !pending.includes(p));
  const row = (p: Proof, initial = false) => (
    <ProofRow key={p.id} id={id} proof={p} initial={initial} file={files?.find((f) => f.id === p.id)} />
  );
  return (
    <section className="space-y-2 rounded-xl border border-sky-300/20 bg-sky-400/5 p-2">
      <h4 className="flex items-center gap-1 font-bold text-sky-200">
        <FileSearch size={15} />
        بررسی خودکار مدارک
      </h4>
      {pending.map((p, i) => row(p, i === 0))}
      {unprocessed > 0 && (
        <p className="text-white/65">{unprocessed.toLocaleString('fa-IR')} پیوست بدون نتیجهٔ خواندن</p>
      )}
      {!!reviewed.length && (
        <details>
          <summary className="cursor-pointer text-white/75">
            بررسی‌شده ({reviewed.length.toLocaleString('fa-IR')})
          </summary>
          {reviewed.map((p) => row(p))}
        </details>
      )}
      {(stock || inventory.length > 0) && (
        <div className="space-y-1 border-t border-white/10 pt-2">
          <b className="text-amber-200">موجودی انبار تأیید نشده</b>
          {inventory.map((m) => (
            <p key={m.id} className="break-words">
              <span className="text-white/55">
                {m.fromMe ? 'دفتر' : 'مشتری'} · {date(m.at)}
              </span>{' '}
              «{m.text}»
            </p>
          ))}
          <p className="text-[11px] text-white/65">تعداد فاکتور، موجودی فعلی انبار را نشان نمی‌دهد.</p>
        </div>
      )}
    </section>
  );
}
