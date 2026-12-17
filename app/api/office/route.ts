import { METHOD_LABELS } from '@/lib/reports';
import { createHash } from 'node:crypto';
import { verifyAdminAuth } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { getBlacklistKeys, isBlacklisted } from '@/lib/blacklist';
import { officeData } from '@/lib/office-data';
import { invoiceAdvance, toBaisa, workSchema } from '@/lib/office';
import { phoneKey } from '@/lib/phone-key';
import { isOwnUploadUrl } from '@/lib/storage';
import { MEDIA_BUCKET } from '@/lib/whatsapp';

const status = (code: number) => new Response(null, { status: code });
export async function GET(req: Request) {
  const auth = await verifyAdminAuth(['requests']);
  if (!auth.authorized) return status(403);
  const id = new URL(req.url).searchParams.get('case');
  if (id) {
    const { data } = await supabase.from('requests').select('phone,files,created_at').eq('id', id).maybeSingle();
    if (!data || isBlacklisted(await getBlacklistKeys({ strict: true }), data.phone)) return status(404);
    const attached = (Array.isArray(data.files) ? data.files : []).flatMap((file, i) => {
      if (!isOwnUploadUrl(file?.url)) return [];
      return [{
        id: 'request-' + i,
        name: typeof file.name === 'string' ? file.name : 'پیوست',
        origin: 'پیوست درخواست · زمان ثبت درخواست',
        at: data.created_at,
        kind: /[.](png|webp|jpe?g|gif)$/i.test(new URL(file.url).pathname) ? 'image' : 'document',
        url: file.url,
      }];
    });
    const links = await supabase
      .from('office_links')
      .select(
        'message_id,whatsapp_messages!inner(chat_key,sent_at,media_path,media_name,kind,voice_text,document_result)',
      )
      .eq('request_id', id)
      .eq('whatsapp_messages.chat_key', phoneKey(data.phone));
    if (links.error) return status(503);
    const files = await Promise.all(
      links.data.map(async (l) => {
        const m = Array.isArray(l.whatsapp_messages) ? l.whatsapp_messages[0] : l.whatsapp_messages;
        if (!m?.media_path) return null;
        const signed = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(m.media_path, 300);
        return {
          id: l.message_id,
          kind: m.kind,
          at: m.sent_at,
          origin: 'واتساپ',
          download:['image','document'].includes(m.kind) ? '/api/office/files?'+new URLSearchParams({case:id,file:'wa-'+l.message_id}) : undefined,
          name: m.media_name || m.kind,
          url: signed.data?.signedUrl,
          detail: m.voice_text || m.document_result?.summary,
        };
      }),
    );
    const uploads = await supabase
      .from('office_files')
      .select('id,path,name,created_at')
      .eq('request_id', id);
    if (uploads.error) return status(503);
    const manual = await Promise.all(
      uploads.data.map(async (f) => ({
        id: f.id,
        name: f.name,
        origin: 'بارگذاری دفتر',
        download:'/api/office/files?'+new URLSearchParams({case:id,file:'upload-'+f.id}),
        at: f.created_at,
        kind: f.path.endsWith('.pdf') ? 'document' : 'image',
        url: (await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(f.path, 300)).data?.signedUrl,
      })),
    );
    const all = [...files.filter(f => f !== null), ...manual, ...attached];
    all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return Response.json(all, { headers: { 'Cache-Control': 'no-store' } });
  }
  const { rows, metrics, options } = await officeData();
  const blocked = await getBlacklistKeys({ strict: true });
  const pending = await supabase.from('office_links')
    .select('message_id,request_id,whatsapp_messages!inner(chat_key,chat_phone,contact_name,sent_at,kind,from_me)')
    .is('assigned_at',null).not('insight->>review','is',null)
    .order('message_id').limit(100);
  const review = pending.data?.flatMap(link=>{
    const m = Array.isArray(link.whatsapp_messages) ? link.whatsapp_messages[0] : link.whatsapp_messages;
    return !m || blocked.has(m.chat_key) ? [] : [{id:link.message_id,linked:!!link.request_id,...m}];
  }).sort((a,b)=>Date.parse(b.sent_at)-Date.parse(a.sent_at)) ?? null;
  const calls = await supabase
    .from('office_calls')
    .select('id,phone,occurred_at,resolved_at')
    .is('resolved_at', null)
    .order('occurred_at', { ascending: false });
  if (calls.error) return status(503);
  return Response.json(
    {
      rows,
      metrics,
      review,
      missed: calls.data.filter((c) => !isBlacklisted(blocked, c.phone)),
      idleHours: options.idleHours,
      capacity: options.capacity,
      casesPerDay: options.casesPerDay,
      visitsPerHour: options.visitsPerHour,
      callsPerHour: options.callsPerHour,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: Request) {
  const auth = await verifyAdminAuth(['requests']);
  if (!auth.authorized || !auth.user) return status(403);
  const actor = auth.user.email;
  const body = await req.json().catch(() => null);
  if (typeof body?.id !== 'string') return status(400);
  if (body.action === 'resolveReview') {
    if (body.expected !== null && typeof body.expected !== 'string') return status(400);
    const {data,error} = await supabase.rpc('office_resolve_review', {
      mid:body.id, expected:body.expected, staff:actor,
    });
    return status(error ? 503 : data ? 204 : 409);
  }
  if (body.action === 'assign') {
    if (
      !(body.target === null || typeof body.target === 'string') ||
      !(body.expected === null || typeof body.expected === 'string') ||
      typeof body.title !== 'string' ||
      body.title.length > 200
    )
      return status(400);
    const { data: id, error } = await supabase.rpc('office_assign', {
      mid: body.id,
      expected: body.expected,
      target: body.target,
      new_title: body.title,
      staff: actor,
    });
    return status(error ? 503 : id ? 204 : 409);
  }
  const { data } = await supabase.from('requests').select('phone').eq('id', body.id).maybeSingle();
  if (!data || isBlacklisted(await getBlacklistKeys({ strict: true }), data.phone)) return status(404);
  if (body.action === 'work') {
    const work = workSchema.safeParse(body.work);
    if (!work.success) return status(400);
    const saved = await supabase.from('office_work').upsert(
      {
        request_id: body.id,
        ...work.data,
        editor: actor,
        updated_at: new Date().toISOString(),
        edited: true,
      },
      { onConflict: 'request_id' },
    );
    return status(saved.error ? 503 : 204);
  }
  if (body.action === 'invoice') {
    if (
      typeof body.title !== 'string' ||
      !body.title.trim() ||
      body.title.length > 200 ||
      typeof body.terms !== 'string' ||
      body.terms.length > 800 ||
      typeof body.advance !== 'string'
    )
      return status(400);
    const advance = invoiceAdvance(body.advance);
    if (advance === null) return status(400);
    const row = {
      request_id: body.id,
      title: body.title.trim(),
      terms: body.terms.trim(),
      advance,
      actor,
      updated_at: new Date().toISOString(),
    };
    const result = body.version
      ? await supabase
          .from('office_invoice')
          .update(row)
          .eq('request_id', body.id)
          .eq('updated_at', body.version)
          .select('number')
          .maybeSingle()
      : await supabase.from('office_invoice').insert(row).select('number').single();
    if (result.error?.code === '23514') return status(422);
    return status(result.error && result.error.code !== '23505' ? 503 : result.data ? 204 : 409);
  }
  if (body.action==='ledger' && body.kind==='payment' &&
      (typeof body.paymentMethod!=='string' || !Object.hasOwn(METHOD_LABELS,body.paymentMethod))) return status(400);
  const source = body.source || null;
  let receipt_digest: string | null = null;
  if (source) {
    if (typeof source !== 'string') return status(400);
    const link = await supabase
      .from('office_links')
      .select('proposal,dismissed')
      .eq('message_id', source)
      .eq('request_id', body.id)
      .maybeSingle();
    if (!link.data?.proposal || link.data.dismissed) return status(409);
    if (body.action === 'dismiss') {
      const update = await supabase
        .from('office_links')
        .update({ dismissed: true })
        .eq('message_id', source)
        .eq('request_id', body.id);
      return status(update.error ? 503 : 204);
    }
    if (link.data.proposal.kind !== body.kind) return status(400);
    if (body.kind === 'payment') {
      const { data: message } = await supabase
        .from('whatsapp_messages')
        .select('media_path')
        .eq('id', source)
        .eq('chat_key', phoneKey(data.phone))
        .eq('from_me', false)
        .maybeSingle();
      if (!message?.media_path) return status(409);
      const file = await supabase.storage.from(MEDIA_BUCKET).download(message.media_path);
      if (!file.data) return status(503);
      receipt_digest = createHash('sha256')
        .update(Buffer.from(await file.data.arrayBuffer()))
        .digest('hex');
    }
  }
  if (
    body.action !== 'ledger' ||
    body.confirmed !== true ||
    !['charge', 'payment'].includes(body.kind) ||
    typeof body.amount !== 'string' ||
    typeof body.reference !== 'string'
  )
    return status(400);
  const baisa = toBaisa(body.amount);
  const reference = String(body.reference)
    .normalize('NFKC')
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .toUpperCase()
    .replace(/[\s-]/g, '');
  if (!baisa || !reference || reference.length > 120) return status(400);
  const entry = await supabase.from('office_ledger').insert({
    request_id: body.id,
    baisa,
    kind: body.kind,
    reference,
    actor,
    source_id: source,
    receipt_digest,
    payment_method:body.kind==='payment'?body.paymentMethod:null,
  });
  return status(entry.error ? (entry.error.code === '23505' ? 409 : 503) : 204);
}
