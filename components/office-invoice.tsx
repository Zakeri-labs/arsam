'use client';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { type CaseRow, money, invoiceAdvance } from '@/lib/office';

export type Media = {
  id: string;
  name: string;
  kind: string;
  origin: string;
  at: string;
  url?: string;
  download?: string;
  detail?: string;
};
export function Files({ id, files, reload }: { id: string; files: Media[]; reload: () => void }) {
  const [busy, setBusy] = useState(false);
  async function upload(file: File) {
    if (file.size > 4194304) return toast.error('حداکثر حجم ۴ مگابایت است');
    const form = new FormData();
    form.set('id', id);
    form.set('file', file);
    setBusy(true);
    try {
      const r = await fetch('/api/office/files', { method: 'POST', body: form });
      if (!r.ok) throw Error();
      reload();
      toast.success('مدرک ذخیره شد');
    } catch {
      toast.error('بارگذاری انجام نشد. نوع و حجم فایل را بررسی کنید.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-2 rounded-xl border border-white/10 p-3">
      <div className="flex flex-wrap justify-between gap-3">
        <b>فایل‌های پرونده ({files.length})</b>
        <button type="button" onClick={reload}>
          تازه‌سازی لینک‌ها
        </button>
        <label className="cursor-pointer text-gold">
          {busy ? 'در حال ارسال…' : '+ افزودن تصویر یا PDF'}
          <input
            type="file"
            className="sr-only"
            accept=".png,.jpg,.jpeg,.pdf"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {files.map((f) => (
        <details key={f.id} className="break-words rounded-lg bg-white/5 px-3 py-2">
          <summary className="cursor-pointer">
            {f.name} · {f.kind === 'voice' ? 'صوت' : f.kind === 'image' ? 'تصویر' : f.kind === 'document' ? 'سند' : f.kind === 'video' ? 'ویدیو' : f.kind} · {f.origin} · {new Date(f.at).toLocaleString('fa-IR', { timeZone: 'Asia/Muscat' })}
          </summary>
          {f.kind === 'video' && f.url && (
            <video controls preload="none" className="max-h-64 max-w-full" src={f.url} />
          )}
          {f.kind === 'voice' && f.url && (
            <audio controls preload="none" className="max-w-full" src={f.url} />
          )}
          {f.kind === 'image' && f.url && (
            <img alt={f.name} className="max-h-56" loading="lazy" src={f.url} />
          )}
          <p>{f.detail}</p>
          {f.download && <a className="ms-1 me-4 inline-block py-2 text-emerald-200" href={f.download} download>دانلود فایل</a>}
          {f.url ? (
            <a className="text-gold" target="_blank" rel="noopener noreferrer" href={f.url}>
              مشاهده اصل فایل
            </a>
          ) : (
            'لینک در دسترس نیست'
          )}
        </details>
      ))}
    </section>
  );
}
type Props = {
  row: CaseRow;
  total: number;
  paid: number;
  balance: number;
  busy: boolean;
  submit: (data: Record<string, unknown>) => Promise<void>;
};
export function Invoice({ row, total, paid, balance, busy, submit }: Props) {
  const invoice = row.office_invoice;
  const quotes = row.office_links.flatMap(link => {
    const charge = row.office_ledger.find(e => e.kind === 'charge' && e.source_id === link.message_id);
    const p = link.proposal;
    return charge && !link.dismissed && p?.kind === 'charge' && (p.advance || p.terms)
      ? [{ id: link.message_id, charge, proposal: p }] : [];
  });
  const proposal = quotes.length === 1 ? quotes[0].proposal : undefined;
  const [title, setTitle] = useState(invoice?.title || row.service_title);
  const [advance, setAdvance] = useState(invoice ? String(invoice.advance / 1000) : proposal?.advance || '');
  const [terms, setTerms] = useState(invoice?.terms ?? proposal?.terms ?? '');
  const [printing, setPrinting] = useState(false);
  const input = 'min-w-0 rounded-lg bg-[#101f34] p-3 text-white';
  const number = invoice ? 'AR-' + String(invoice.number).padStart(6, '0') : 'پیش‌نویس';
  const amount = invoiceAdvance(advance);
  const warning = !total ? 'ابتدا هزینه خدمت را در حساب پرونده تأیید و ثبت کنید.'
    : amount === null ? 'پیش‌پرداخت را با حداکثر سه رقم اعشار وارد کنید.'
    : amount > total ? 'پیش‌پرداخت بیشتر از جمع هزینه‌هاست.' : '';
  const dirty =
    !invoice ||
    invoice.title !== title ||
    invoice.advance !== amount ||
    invoice.terms !== terms;
  function print() {
    setPrinting(true);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          window.print();
        } finally {
          setPrinting(false);
        }
      }),
    );
  }
  return (
    <section className="space-y-3 rounded-xl bg-black/20 p-3">
      <div className="flex flex-wrap justify-between gap-3">
        <b className="text-gold">
          صورتحساب · <bdi>{number}</bdi>
        </b>
        <span>
          وصول {money(paid)} از {money(total)} ریال
        </span>
      </div>
      <progress
        aria-label="درصد پرداخت"
        className="w-full accent-emerald-400"
        max={total || 1}
        value={Math.min(paid, total)}
      />
      <p>
        {balance < 0 ? 'بستانکاری' : balance === 0 && total ? 'تسویه شد' : 'مانده'} ·{' '}
        {money(Math.abs(balance))} ریال عمان
      </p>
      {quotes.map(q => (
        <button type="button" key={q.id} className="block text-right text-gold" onClick={() => {
          setAdvance(q.proposal.advance || '');
          setTerms(q.proposal.terms || '');
        }}>
          استفاده از شرایط ویس · {q.charge.reference} · {money(q.charge.baisa)} ریال
        </button>
      ))}
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          className={input}
          aria-label="عنوان صورتحساب"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          className={input}
          aria-label="پیش‌پرداخت توافقی"
          inputMode="decimal"
          value={advance}
          placeholder="پیش‌پرداخت توافقی (ریال)"
          onChange={(e) => setAdvance(e.target.value)}
        />
        <textarea
          className={input + ' sm:col-span-2'}
          maxLength={800}
          value={terms}
          aria-label="شرایط پرداخت"
          placeholder="قسط بعدی و شرایط پرداخت"
          onChange={(e) => setTerms(e.target.value)}
        />
      </div>
      {warning && <p role="status" className="text-amber-200">{warning}</p>}
      <p>پیش‌پرداخت توافقی به مبلغ وصولی اضافه نمی‌شود. فقط ثبت‌های تأییدشده وارد جمع می‌شوند.</p>
      <div className="flex flex-wrap gap-4">
        <button
          className="text-gold disabled:opacity-40"
          disabled={busy || !title.trim() || !dirty || !!warning}
          onClick={() => submit({ action: 'invoice', title, advance, terms, version: invoice?.updated_at })}
        >
          {invoice ? 'ذخیره ویرایش' : 'صدور شماره و ذخیره'}
        </button>
        <button disabled={dirty || !total} className="disabled:opacity-40" onClick={print}>
          چاپ / ذخیره PDF
        </button>
      </div>
      {printing &&
        invoice &&
        createPortal(
          <div id="office-print" dir="rtl" className="bg-white p-10 text-black">
            <style>
              {
                '@media print{body > :not(#office-print){display:none!important}body,html{overflow:visible!important;height:auto!important;background:white!important} #office-print{display:block!important; font:14pt/2 Tahoma,sans-serif}} @media screen{#office-print{display:none}}'
              }
            </style>
            <h1>ابوآرسام · صورتحساب {number}</h1>
            <p>
              {row.name} · {invoice.title}
            </p>
            <p>
              آخرین ویرایش{' '}
              {new Date(invoice.updated_at).toLocaleDateString('fa-IR', { timeZone: 'Asia/Muscat' })}
            </p>
            <table className="w-full text-right">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>نوع</th>
                  <th>مرجع</th>
                  <th>ریال عمان</th>
                </tr>
              </thead>
              <tbody>
                {row.office_ledger.map((e) => (
                  <tr key={e.kind + e.reference}>
                    <td>{new Date(e.created_at).toLocaleDateString('fa-IR', { timeZone: 'Asia/Muscat' })}</td>
                    <td>{e.kind === 'payment' ? 'دریافت' : 'خدمت'}</td>
                    <td>{e.reference}</td>
                    <td>{money(e.baisa)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              جمع کل {money(total)} · وصول {money(paid)} · {balance < 0 ? 'بستانکاری' : 'مانده'}{' '}
              {money(Math.abs(balance))} ریال عمان
            </p>
            <p>پیش‌پرداخت توافقی {money(invoice.advance)}</p>
            <p className="whitespace-pre-wrap">{invoice.terms}</p>
          </div>,
          document.body,
        )}
    </section>
  );
}
