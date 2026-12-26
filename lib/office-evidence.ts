import { documentSchema, type DocumentResult } from './document-fields';
import { receiptAmount, toBaisa } from './office';

export type Posting = {
  kind: 'charge' | 'payment';
  baisa: number;
  reference: string | null;
  source_id: string | null;
};
export type Proof = {
  id: string;
  at: string;
  doc: DocumentResult;
  checked?: 'confirmed' | 'rejected';
  dismissed: boolean;
  comparison: 'posted' | 'matched' | 'different' | 'missing' | 'unavailable';
  recorded?: number;
  localInvoice?: boolean;
  quotes?: Evidence['inventory'];
};
export type Evidence = {
  proofs: Proof[];
  inventory: { id: string; at: string; fromMe: boolean; text: string }[];
  unprocessed: number;
};
type Link = {
  message_id: string;
  dismissed: boolean;
  insight?: { documentCheck?: { caseId: string; decision: 'confirmed' | 'rejected' } };
};
type Message = {
  from_me: boolean;
  sent_at: string;
  document_result: unknown;
  body: string | null;
  voice_text: string | null;
  kind: string;
};

export function referenceKey(value: string) {
  return value
    .normalize('NFKC')
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .toUpperCase()
    .replace(/[\s-]/g, '');
}

export function caseEvidence(
  id: string,
  links: (Link & { whatsapp_messages: Message | Message[] })[],
  ledger: Posting[] | null,
  invoice?: { number: string; total: number },
): Evidence {
  const proofs: Proof[] = [],
    inventory: Evidence['inventory'] = [];
  const messages: Evidence['inventory'] = [];
  let unprocessed = 0;
  for (const link of links) {
    const m = Array.isArray(link.whatsapp_messages) ? link.whatsapp_messages[0] : link.whatsapp_messages;
    if (!m) continue;
    const text = m.voice_text || m.body || '';
    if (text) messages.push({ id: link.message_id, at: m.sent_at, fromMe: m.from_me, text });
    const statement = text.match(
      /[^.\n!?؟]{0,90}(?:موجودی|موجود است|موجود نیست|موجوده|ناموجود|انبار|in stock|out of stock)[^.\n!?؟]{0,110}/i,
    );
    if (statement && !/موجودی (حساب|کارت|بانک|کیف پول)/.test(statement[0]))
      inventory.push({ id: link.message_id, at: m.sent_at, fromMe: m.from_me, text: statement[0] });
    if (m.from_me || !['document', 'image'].includes(m.kind)) continue;
    const result = documentSchema.safeParse(m.document_result);
    if (!result.success) {
      unprocessed++;
      continue;
    }
    const doc = result.data;
    const receipt = doc.kind === 'receipt';
    const kind = receipt ? 'payment' : 'charge';
    const key = referenceKey((receipt ? doc.reference : doc.kind === 'invoice' ? doc.number : null) || '');
    const amount = receiptAmount(doc.amount, doc.currency);
    const posted = ledger?.find((e) => e.kind === kind && e.source_id === link.message_id);
    const localInvoice = doc.kind === 'invoice' && !!invoice && referenceKey(invoice.number) === key;
    const match =
      posted ||
      (localInvoice && invoice ? { baisa: invoice.total } : null) ||
      (key ? ledger?.find((e) => e.kind === kind && referenceKey(e.reference || '') === key) : undefined);
    const check = link.insight?.documentCheck;
    proofs.push({
      id: link.message_id,
      at: m.sent_at,
      doc,
      dismissed: link.dismissed,
      checked: check?.caseId === id ? check.decision : undefined,
      comparison: !ledger
        ? 'unavailable'
        : match && amount && Number(match.baisa) !== toBaisa(amount)
          ? 'different'
          : posted
            ? 'posted'
            : match && amount
              ? 'matched'
              : match
                ? 'unavailable'
                : 'missing',
      localInvoice,
      recorded: match ? Number(match.baisa) : undefined,
    });
  }
  messages.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const p of proofs) {
    const ref = referenceKey(
      (p.doc.kind === 'invoice' ? p.doc.number : p.doc.kind === 'receipt' ? p.doc.reference : null) || '',
    );
    if (ref.length < 4) continue;
    p.quotes = [];
    for (const m of messages) {
      const line = m.text.split(/[\n.!?؟]/).find((t) => referenceKey(t).includes(ref));
      if (!line) continue;
      p.quotes.push({ ...m, text: line.slice(0, 220) });
      if (p.quotes.length === 2) break;
    }
  }
  proofs.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  inventory.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { proofs, inventory: inventory.slice(0, 4), unprocessed };
}

// A message may confirm receipt of an attachment, never bank settlement,
// document authenticity or a physical stock count on its own.
export function needsHumanCheck(title: string) {
  return /موجود[یي]|انبار|اصالت|صحت|تطبیق|فاکتور|تسویه|وصول|پرداخت|واریز|تأیید|تایید|inventory|verify|invoice|stock|payment|settlement/i.test(
    title,
  );
}

// Offer a completion only for a single unambiguous documentary task.
// A combined invoice + inventory check must remain open.
export function proofForStep(title: string, proofs: Proof[]) {
  if (/موجود[یي]|انبار|اصالت|تحویل|صدور|ارسال|استعلام|تسویه کامل|stock|inventory|\sو\s/i.test(title)) return;
  const patterns: Partial<Record<DocumentResult['kind'], RegExp>> = {
    invoice: /فاکتور|صورتحساب|invoice/i,
    receipt: /فیش|رسید|وصول|واریز|receipt/i,
    passport: /پاسپورت|گذرنامه|passport/i,
    visa: /ویزا|visa/i,
    residence: /کارت اقامت/,
    contract: /قرارداد/,
  };
  if (!/دریافت|بررسی|تطبیق|ثبت|تأیید|تایید|check|review|confirm/i.test(title)) return;
  const matched = proofs.filter(
    (p) => patterns[p.doc.kind]?.test(title) && !p.dismissed && p.checked !== 'rejected',
  );
  if (matched.length !== 1) return;
  const proof = matched[0];
  if (proof.comparison === 'different') return;
  if (proof.doc.kind === 'receipt')
    return proof.comparison === 'posted' || proof.comparison === 'matched' ? proof : undefined;
  return proof.checked === 'confirmed' ? proof : undefined;
}
