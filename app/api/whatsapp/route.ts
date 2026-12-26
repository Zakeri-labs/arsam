import { supabase } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import { verifyAdminAuth } from '@/lib/auth-check';
import { getThread, listConversations } from '@/lib/whatsapp';
import { getBlacklistKeys } from '@/lib/blacklist';

// GET (requests / customers staff)
//   ?q=&page=                        one page of conversations
//   ?chat=<key>[&before_at=&before_id=]  one customer's thread (newest page, or older than the cursor)
export async function GET(request: Request) {
  const auth=await verifyAdminAuth(['requests','customers']);
  if (!auth.authorized || !auth.user) return new Response(null,{status:auth.authenticated?403:401});
  try {
    const params = new URL(request.url).searchParams;
    const chat = (params.get('chat') || '').replace(/\D/g, '');
    if (!chat) {
      const page = Math.max(1, Math.min(10000, Number.parseInt(params.get('page') || '1', 10) || 1));
      if (params.get('directory') === '1') {
        // The existing RPC excludes blocked numbers. Never send message bodies to the directory.
        const limit = 100;
        const { data, error } = await supabase.rpc('whatsapp_conversations', {
          q: '', qdigits: '', lim: limit, off: (page - 1) * limit,
        }).select('chat_key,chat_phone,contact_name,last_at,msg_count,total');
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error('Invalid WhatsApp directory response');
        const items = data.map(row => ({
          chatKey: row.chat_key, phone: row.chat_phone, name: row.contact_name,
          lastAt: row.last_at, count: Number(row.msg_count),
        }));
        return NextResponse.json({ items, hasMore: items.length > 0 && page < 10000 && page * limit < Number(data[0]?.total ?? 0) });
      }
      const list=await listConversations(params.get('q')||'',page);
      if(list.items.length && (auth.user.role === 'superadmin' || auth.user.allowedScreens.includes('requests'))){
        const {data}=await supabase.rpc('office_inbox',{keys_in:list.items.map(i=>i.chatKey)});
        if(data)return NextResponse.json({...list,items:list.items.map(i=>({...i,badge:data[i.chatKey]}))},{headers:{'Cache-Control':'no-store'}});
      }
      return NextResponse.json(list);
    }
    // strict: if the blacklist cannot be read, fail rather than show a possibly blocked number
    if ((await getBlacklistKeys({ strict: true })).has(chat)) return NextResponse.json({ hasMore: false, messages: [] });
    const beforeAt = params.get('before_at');
    const beforeId = params.get('before_id') || '';
    let before = null;
    if (beforeAt) {
      const at = new Date(beforeAt);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(beforeAt) || Number.isNaN(at.getTime()) || !/^[^"\\,()]{1,200}$/.test(beforeId)) {
        return NextResponse.json({ error: 'bad cursor' }, { status: 400 });
      }
      // Keep Postgres microseconds so adjacent messages are never skipped.
      before = { sentAt: beforeAt, id: beforeId };
    }
    const focus=params.get('focus');
    if (focus && (focus.length>200 || before)) return new Response(null,{status:400});
    const page=await getThread(chat,before,focus);
    if(page.messages.length && (auth.user.role==='superadmin'||auth.user.allowedScreens.includes('requests'))){
      const {data,error}=await supabase.rpc('office_thread',{chat,mids:page.messages.map(m=>m.id)});
      if (!error && data) {
        const outgoing=page.messages.filter(m=>data.items[m.id]?.insight?.action==='reply').map(m=>m.id);
        const receipts=outgoing.length ? await supabase.from('office_replies').select('provider_id,state').in('provider_id',outgoing) : null;
        const states=new Map(receipts?.data?.map(r=>[r.provider_id,r.state]));
        return NextResponse.json({...page,messages:page.messages.map(m=>({
          ...m,office:data.items[m.id],replyState:states.get(m.id),
        })),cases:data.cases},{headers:{'Cache-Control':'no-store'}});
      }
    }
    return NextResponse.json(page);
  } catch (error: any) {
    console.error('WhatsApp inbox read failed:', error);
    // code deployed before supabase_migration_whatsapp_blacklist_guard.sql was run
    if (error?.code === 'PGRST202' || error?.code === '42883' || error?.code === '42P01') {
      return NextResponse.json({ error: 'صندوق واتس‌اپ هنوز کامل راه‌اندازی نشده است (مایگریشن دیتابیس اجرا نشده).' }, { status: 503 });
    }
    return NextResponse.json({ error: 'خطا در بارگذاری پیام‌های واتس‌اپ' }, { status: 500 });
  }
}
