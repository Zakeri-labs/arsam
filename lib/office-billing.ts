import { receiptAmount, rialWords, toBaisa, type Proposal } from './office';
import type { DocumentResult } from './document-fields';

export type FinancialMessage = {
  kind: string;
  from_me: boolean;
  body?: string | null;
  voice_text?: string | null;
  document_result?: DocumentResult | null;
};
export type BillingSource = {
  id: string | null;
  at: string;
  label: string;
  text: string;
  proposal: Proposal;
  url?: string;
  media?: 'voice' | 'image' | 'document';
  chargeRef?: string;
};
const negative =
  /[?؟]|منفی|(?:^|\s)[-−]\s*\d|نکرد|نشده|نشد|نگرفتم|نریختم|نرسید|اشتباه|برگشت|عودت|لغو|ناموفق|تومان|دلار|درهم|ریال\s*(ایران|قطر|سعود|یمن)|USD|IRR|AED|QAR|SAR|not paid|refund|failed/i;
const paid =
  /(?:واریز|پرداخت|کارت به کارت|انتقال)\s*(?:کردم|کردیم|کرده ام|شده|شد|کردید)|(?:پول|وجه|مبلغ|ریال(?: عمان)?)\s*(?:را\s*)?(?:رسید|دریافت شد|دریافت کردم|گرفتم)|\b(?:i paid|we paid|transferred|payment received)\b/i;
const pricing =
  /هزینه|مبلغ کل|جمع کل|قیمت|حق الزحمه|دستمزد|تعرفه|مبلغ کار|کل کار|مبلغ خدمت|ثبت شرکت|تمدید ویزا|فاکتور|صورتحساب|برای شما|می[ ‌]?شه|می[ ‌]?شود|تمام می|total|price|fee|cost/i;
const advanceWords = /پیش\s*پرداخت|بیعانه|علی\s*الحساب|قسط اول|deposit|advance/i;

function amounts(text: string) {
  const found: Array<{ amount: string; at: number; end: number }> = [];
  for (const m of text.matchAll(
    /(?<![\d.,])(?:OMR\s*)?(\d+(?:[.,]\d+)*)\s*(?:ریال(?:ی)?(?:\s*عمان(?:ی)?)?|OMR\b|ر\.ع\.?)/gi,
  )) {
    const amount = receiptAmount(m[1], 'OMR');
    if (amount) found.push({ amount, at: m.index!, end: m.index! + m[0].length });
  }
  for (const m of text.matchAll(/\bOMR\s*(\d+(?:[.,]\d+)*)/gi)) {
    const amount = receiptAmount(m[1], 'OMR');
    if (amount && !found.some((f) => f.at === m.index))
      found.push({ amount, at: m.index!, end: m.index! + m[0].length });
  }
  // Keep spoken amounts in their original order, including mixed digits and words.
  let offset = 0;
  for (const m of text.matchAll(/ریال(?:ی)?/g)) {
    const end = m.index! + m[0].length;
    const words = rialWords(text.slice(offset, end));
    if (words.length === 1) found.push({ amount: String(words[0]), at: m.index!, end });
    offset = end;
  }
  return found.sort((a, b) => a.at - b.at);
}

// Only explicit OMR statements are candidates. A quote or promised advance is not a deposit.
export function financialProposal(m: FinancialMessage): Proposal | null {
  const doc = m.document_result;
  if (!m.from_me && doc?.kind === 'receipt') {
    const amount = receiptAmount(doc.amount, doc.currency);
    return amount ? { kind: 'payment', amount, reference: doc.reference } : null;
  }
  if (!['text', 'voice'].includes(m.kind)) return null;
  const original = (m.kind === 'voice' ? m.voice_text : m.body)?.trim() || '';
  const text = original
    .normalize('NFKC')
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/٫/g, '.')
    .replace(/[٬،](?=\d{3}(?!\d))/g, ',')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ');
  if (!text || text.length > 6000 || negative.test(text)) return null;
  const values = amounts(text);
  if (!values.length) return null;
  if (paid.test(text)) {
    if (m.from_me && /\bi paid|we paid|transferred/i.test(text)) return null;
    if (!m.from_me && /دریافت کردم|گرفتم|پول رسید|payment received/i.test(text)) return null;
    if (values.length !== 1 || /خواهم|فردا|اگر|باید|منتظر|لطفا|قراره|به زودی|will pay|please pay/i.test(text))
      return null;
    if (m.from_me && /(?:واریز|پرداخت|انتقال)\s*کرد(?:م|یم)/.test(text)) return null;
    const reference =
      text.match(
        /(?:کد پیگیری|شماره پیگیری|شماره مرجع|کد رهگیری|ref(?:erence)?|transaction id)\s*[:#-]?\s*([a-z0-9-]{3,80})/i,
      )?.[1] || null;
    return {
      kind: 'payment',
      amount: values[0].amount,
      reference,
      medium: m.kind === 'voice' ? 'voice' : 'text',
    };
  }
  if (!m.from_me || !pricing.test(text)) return null;
  const first = values[0];
  if (
    advanceWords.test(text.slice(0, first.at)) ||
    (values.length === 1 && advanceWords.test(text.slice(first.end)))
  )
    return null;
  const second = values[1];
  if (values.length > 2) return null;
  if (
    second &&
    (!advanceWords.test(text.slice(first.end, values[2]?.at)) ||
      toBaisa(second.amount) > toBaisa(first.amount))
  )
    return null;
  return {
    kind: 'charge',
    amount: first.amount,
    reference: null,
    advance: second?.amount || null,
    terms: second ? original.slice(0, 300) : null,
    medium: m.kind === 'voice' ? 'voice' : 'text',
  };
}

export type PaymentSignal = {
  state?: 'queue'|'failed'|'unsupported'|'archive';
  id: string;
  chatKey: string;
  phone: string;
  name: string;
  at: string;
  caseId: string | null;
  kind: 'receipt' | 'voice' | 'text' | 'attachment' | 'file';
  amount: string | null;
  reference: string | null;
  summary: string;
  dismissed: boolean;
};

// Wider than financialProposal: these matches are for human review only.
export function paymentHint(m: FinancialMessage & { media_name?: string | null }): Proposal | null {
  if (m.from_me) return null;
  const doc = m.document_result;
  if (doc?.kind === 'receipt')
    return financialProposal(m) ?? { kind: 'payment', amount: '', reference: doc.reference ?? null };
  const text = (m.voice_text || m.body || '')
    .normalize('NFKC')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\s\u200c]+/g, ' ')
    .trim();
  const file =
    ['image', 'document'].includes(m.kind) && /receipt|رسید|رسيد|فیش|فيش|payment/i.test(m.media_name || '');
  const statement = text.split(
    /(?<=کردم|کردیم|ریختم|زدم|فرستادم|پرداخت شد|واریز شد)[,،.\s]+(?=لطفا|ممنون|رسید[؟?]|چک کن)/,
  )[0];
  const review: Proposal = { kind: 'payment', amount: '', reference: null };
  if (
    /[?؟]|نکرد|نشده|نشد|نریخت|نمی|نبود|نزدم|نفرستاد|نرسید|ناموفق|برگشت|لغو|اشتباه|خواهم|فردا|اگر|باید|منتظر|لطفا|قراره|به زودی|می (?:کنم|ریزم|فرستم)|\b(?:not|never|unpaid|failed|refund|will|please|didn't|haven't)\b|لم (?:یتم|ادفع|أدفع)/i.test(
      statement,
    )
  )
    return file ? review : null;
  const strict = financialProposal(m);
  if (strict?.kind === 'payment') return strict;
  return file ||
    /(?:واریز|پرداخت|کارت به کارت|انتقال|حواله)\s*(?:رو |را )?(?:کردم|کردیم|کرده|شده|شد|انجام شد)|(?:پول|وجه|مبلغ|ریال|تومان|قسط|بیعانه|پیش پرداخت|به حسابت)(?:.{0,35})(?:ریختم|ریختیم|زدم|فرستادم|فرستادیم|ارسال کردم|دادم)|(?:رسید|فیش)\s*(?:بانکی|واریز|پرداخت|حواله|کارت)|(?:به حساب|بحساب).{0,26}(?:واریز|زدم|ریختم)|^(?:واریز شد|فیش|رسید پرداخت)$|\b(?:paid|transferred|deposited|payment sent|payment receipt|transfer completed|sent (?:you )?(?:money|OMR|\d))\b|تم (?:الدفع|التحویل|السداد|الإیداع)|حولت|دفعت/i.test(
      statement,
    )
    ? review
    : null;
}
