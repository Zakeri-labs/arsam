import { phoneKey } from './phone-key';

export interface CustomerChat {
  chatKey: string;
  phone: string;
  name: string | null;
  lastAt: string;
  count: number;
}

export interface CaseSummary {
  id: string;
  phone: string;
  name: string;
  serviceTitle: string;
  createdAt: string;
  queueStatus?: string;
}

export type Contact = { name: string; phone: string };

// One customer per inbox key. Never merge malformed numbers under an empty key.
export function customerDirectory<T extends CaseSummary>(requests: T[], chats: CustomerChat[]) {
  const groups = new Map<string, { cases: T[]; chat?: CustomerChat }>();
  for (const r of requests) {
    const digits = phoneKey(r.phone);
    const key = digits.length >= 8 && digits.length <= 15 ? digits : 'request:' + r.id;
    if (!groups.has(key)) groups.set(key, { cases: [] });
    groups.get(key)!.cases.push(r);
  }
  for (const chat of chats) {
    if (!chat.chatKey || phoneKey(chat.phone) !== chat.chatKey) continue;
    const group = groups.get(chat.chatKey);
    if (!group?.chat || Date.parse(group.chat.lastAt) < Date.parse(chat.lastAt)) {
      groups.set(chat.chatKey, { cases: group?.cases ?? [], chat });
    }
  }
  return Array.from(groups, ([key, { cases, chat }]) => {
    cases.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const phone = chat?.phone || cases[0].phone;
    const named = cases.find(r => r.name?.trim() && phoneKey(r.name) !== key && r.name !== r.phone);
    const name = named?.name.trim() || chat?.name?.trim() || phone;
    const lastCase = cases[0]?.createdAt;
    const lastSeen = chat && (!lastCase || Date.parse(chat.lastAt) > Date.parse(lastCase)) ? chat.lastAt : lastCase;
    return { key, name, phone, chat, requests: cases, lastSeen, firstSeen: cases.length ? cases[cases.length - 1].createdAt : null };
  });
}
