import { supabase } from './supabase';
import { getBlacklistKeys, isBlacklisted } from './blacklist';
import { paymentHint, type PaymentSignal } from './office-billing';

const words =
  'واریز|واريز|پرداخت|کارت به کارت|انتقال|ریختم|ریختیم|زدم|فرستادم|فرستادیم|ارسال کردم|دادم|رسید|رسيد|فیش|فيش|حواله|دریافت|paid|transfer|deposit|sent|payment|receipt|تحويل|تحویل|حولت|دفعت|تم الدفع|سداد|إيداع|ايداع';
const candidates = [
  'document_result->>kind.eq.receipt',
  'payment.not.is.null',
  'body.imatch.' + words,
  'voice_text.imatch.' + words,
  'media_name.imatch.receipt|رسید|رسيد|فیش|فيش|payment',
].join(',');
const fields =
  'id,chat_key,chat_phone,contact_name,sent_at,kind,from_me,media_name,office_links(request_id,dismissed,proposal)';
export async function paymentInbox(unread: boolean) {
  const blocked = await getBlacklistKeys({ strict: true });
  const items: PaymentSignal[] = [];
  let before = '';
  // Scan all dates, including messages predating case assignment and the analysis queue.
  for (;;) {
    let query = supabase
      .from('whatsapp_messages')
      .select(unread ? fields : fields + ',body,voice_text,document_result,payment:office_links()')
      .eq('from_me', false);
    query = unread
      ? query.in('kind', ['image', 'document']).not('media_path', 'is', null).is('document_result', null)
      : query.eq('payment.proposal->>kind', 'payment').or(candidates);
    if (before) query = query.or(before);
    const { data, error } = await query
      .order('sent_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(500);
    if (error || !data) throw Error('Payment query failed');
    for (const m of data as unknown as Message[]) {
      if (blocked.has(m.chat_key) || isBlacklisted(blocked, m.chat_phone)) continue;
      const link = Array.isArray(m.office_links) ? m.office_links[0] : m.office_links;
      const proposal = unread ? null : link?.proposal?.kind === 'payment' ? link.proposal : paymentHint(m);
      if (!unread && !proposal) continue;
      const receipt = m.document_result?.kind === 'receipt';
      items.push({
        id: m.id,
        chatKey: m.chat_key,
        phone: m.chat_phone,
        name: m.contact_name || m.chat_phone,
        at: m.sent_at,
        caseId: link?.request_id || null,
        dismissed: !!link?.dismissed,
        kind: unread
          ? 'file'
          : receipt
            ? 'receipt'
            : m.kind === 'voice'
              ? 'voice'
              : m.kind === 'text'
                ? 'text'
                : 'attachment',
        amount: proposal?.amount || null,
        reference: proposal?.reference || null,
        summary: (
          (receipt && m.document_result?.summary) ||
          m.voice_text ||
          m.body ||
          m.media_name ||
          ''
        ).slice(0, 180),
      });
    }
    if (data.length < 500) break;
    const last = data[data.length - 1] as unknown as Message;
    if (!/^[\dT:+.Z-]+$/.test(last.sent_at) || !/^[^"\\,()]{1,200}$/.test(last.id))
      throw Error('Invalid cursor');
    const time = '"' + last.sent_at + '"';
    before = 'sent_at.lt.' + time + ',and(sent_at.eq.' + time + ',id.lt."' + last.id + '")';
  }
  return items;
}
type Link = { request_id: string | null; dismissed: boolean; proposal: import('./office').Proposal | null };
type Message = Parameters<typeof paymentHint>[0] & {
  id: string;
  chat_key: string;
  chat_phone: string;
  contact_name: string | null;
  sent_at: string;
  office_links: Link | Link[] | null;
};
