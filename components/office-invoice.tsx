'use client';
import { FileText, ImageIcon, Mic, Video, RefreshCw, Plus, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { officeSearch, type CaseRow, money, invoiceAdvance } from '@/lib/office';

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
  const [query,search]=useState('');
  const [kind,choose]=useState('');
  const [day,setDay]=useState('');
  const [limit,more]=useState(20);
  const visible=files.filter(f=>(!kind||kind===f.kind)&&
    (!day||new Date(Date.parse(f.at)+14400000).toISOString().slice(0,10)===day)&&
    officeSearch([f.name,f.detail,f.origin].join(' ')).includes(officeSearch(query)));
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
    <section className="space-y-3 rounded-2xl border border-white/10 bg-slate-950/35 p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">فایل‌های پرونده ({files.length.toLocaleString('fa-IR')})</h3>
        <button type="button" aria-label="تازه‌سازی لینک‌ها" title="تازه‌سازی لینک‌ها" className="p-1 text-white/60 hover:text-gold" onClick={reload}>
          <RefreshCw size={14}/>
        </button>
      </div>
      {!files.length && <p className="text-white/60">فایلی ثبت نشده است.</p>}
      {!!files.length&&<div className="grid gap-2">
        <input aria-label="جستجوی فایل" placeholder="نام، شرح یا منبع فایل" className="min-w-0 rounded-lg bg-slate-800 p-2" value={query} onChange={e=>{search(e.target.value);more(20)}}/>
        <select aria-label="نوع فایل" className="min-w-0 rounded-lg bg-slate-800 p-2" value={kind} onChange={e=>{choose(e.target.value);more(20)}}>
          <option value="">همه نوع‌ها</option><option value="image">تصویر</option><option value="document">سند</option><option value="voice">صدا</option><option value="video">ویدیو</option>
        </select>
        <input aria-label="تاریخ فایل" type="date" className="min-w-0 rounded-lg bg-slate-800 p-2" value={day} onChange={e=>{setDay(e.target.value);more(20)}}/>
        <span>{visible.length.toLocaleString('fa-IR')} نتیجه</span>
      </div>}
      {visible.slice(0,limit).map((f) => {
        const Icon = f.kind === 'voice' ? Mic : f.kind === 'video' ? Video : f.kind === 'image' ? ImageIcon : FileText;
        const title = f.name === f.kind ? ({voice:'پیام صوتی', image:'تصویر', document:'سند', video:'ویدیو'}[f.kind] || 'پیوست') : f.name;
        return <details key={f.id} className="break-words rounded-xl border border-white/5 bg-slate-950/50 px-2 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-2">
            <span className="rounded-lg bg-gold/10 p-2 text-gold"><Icon size={15}/></span>
            <span className="min-w-0 flex-1">
              <b dir="auto" className="block truncate" title={title}>{title}</b>
              <span className="block text-[10px] leading-4 text-white/60">{f.origin} · {new Date(f.at).toLocaleDateString('fa-IR', { day:'numeric', month:'short', timeZone:'Asia/Muscat' })}</span>
            </span>
            {f.origin === 'واتساپ' && <MessageCircle size={14} className="shrink-0 text-emerald-300"/>}
          </summary>
          <p className="mt-2 break-all text-white/70">{title} · {new Date(f.at).toLocaleString('fa-IR',{timeZone:'Asia/Muscat'})}</p>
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
        </details>;
      })}
      {visible.length>limit&&<button type="button" className="w-full p-3 text-gold" onClick={()=>more(n=>n+20)}>نمایش فایل‌های بیشتر</button>}
      <label className="flex cursor-pointer items-center justify-center gap-1 rounded-lg border border-gold/40 py-2 text-gold focus-within:ring-2">
        <Plus size={15}/>{busy ? 'در حال ارسال…' : 'افزودن تصویر یا PDF'}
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
  const [advanceEdit, setAdvance] = useState<string>();
  const advance=advanceEdit??(invoice?String(invoice.advance/1000):proposal?.advance||'');
  const [termsEdit, setTerms] = useState<string>();
  const terms=termsEdit??invoice?.terms??proposal?.terms??'';
  const [editing,setEditing]=useState(!invoice);
  const [printing, setPrinting] = useState(false);
  const input = 'min-w-0 rounded-lg bg-[#101f34] p-3 text-white';
  const number = invoice ? 'AR-' + String(invoice.number).padStart(6, '0') : 'پیش‌نویس';
  const amount = invoiceAdvance(advance);
  const warning = !total ? 'برای صدور، ابتدا مبلغ خدمت را تأیید کنید.'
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
      <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-slate-950/50 p-3">
        <strong className="break-words">{invoice?.title||row.service_title}</strong>
        <b className="text-gold">جمع کل {money(total)} ریال عمان</b>
      </div>
      {amount!==null && amount>0 && amount<=total && <div className="space-y-1 text-white/75">
        <b>برنامه پرداخت</b>
        <p className="flex justify-between">پیش‌پرداخت <span>{money(amount)} ریال</span></p>
        <p className="flex justify-between">باقی‌مانده توافق <span>{money(total-amount)} ریال</span></p>
      </div>}
      {!editing && terms && <p className="whitespace-pre-wrap break-words text-white/75">{terms}</p>}
      {editing && <>
      {quotes.map(q => (
        <button type="button" key={q.id} className="block text-right text-gold" onClick={() => {
          setAdvance(q.proposal.advance || '');
          setTerms(q.proposal.terms || '');
        }}>
          استفاده از شرایط اعلام‌شده · {q.charge.reference} · {money(q.charge.baisa)} ریال
        </button>
      ))}
      <div className="grid gap-2 @[550px]:grid-cols-2">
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
          className={input + ' @[550px]:col-span-2'}
          maxLength={800}
          value={terms}
          aria-label="شرایط پرداخت"
          placeholder="قسط بعدی و شرایط پرداخت"
          onChange={(e) => setTerms(e.target.value)}
        />
      </div>
      {warning && <p role="status" className="text-amber-200">{warning}</p>}
      <p>پیش‌پرداخت توافقی به مبلغ وصولی اضافه نمی‌شود. فقط ثبت‌های تأییدشده وارد جمع می‌شوند.</p>
      </>}
      <div className="flex flex-wrap gap-4">
        {editing ? <button
          className="text-gold disabled:opacity-40"
          disabled={busy || !title.trim() || !dirty || !!warning}
          onClick={() => submit({ action: 'invoice', title, advance, terms, version: invoice?.updated_at })}
        >
          {invoice ? 'ذخیره ویرایش' : 'صدور شماره و ذخیره'}
        </button> : <button className="text-gold" onClick={()=>setEditing(true)}>ویرایش</button>}
        {invoice&&editing&&<button onClick={()=>{setEditing(false);setTitle(invoice.title);setAdvance(undefined);setTerms(undefined)}}>انصراف</button>}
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
