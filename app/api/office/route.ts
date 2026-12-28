import {financialProposal,paymentHint,type BillingSource} from '@/lib/office-billing';
import { caseEvidence, referenceKey } from '@/lib/office-evidence';
import { documentSchema } from '@/lib/document-fields';
import { METHOD_LABELS } from '@/lib/reports';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { verifyAdminAuth } from '@/lib/auth-check';
import { supabase } from '@/lib/supabase';
import { getBlacklistKeys, isBlacklisted } from '@/lib/blacklist';
import { attachSeenAlerts, attachTracking, updateAlertSeen, updateTracking } from '@/lib/office-tracking';
import { officeData } from '@/lib/office-data';
import { invoiceAdvance, toBaisa, workSchema, type Work } from '@/lib/office';
import { phoneKey } from '@/lib/phone-key';
import { isOwnUploadUrl } from '@/lib/storage';
import { MEDIA_BUCKET } from '@/lib/whatsapp';

const status = (code: number) => new Response(null, { status: code });
export async function GET(req: Request) {
  const auth = await verifyAdminAuth(['requests']);
  if (!auth.authorized) return status(403);
  const id = new URL(req.url).searchParams.get('case');
  if (id) {
    const { data } = await supabase.from('requests').select('phone,files,created_at,service_title,description').eq('id', id).maybeSingle();
    if (!data || isBlacklisted(await getBlacklistKeys({ strict: true }), data.phone)) return status(404);
    if (new URL(req.url).searchParams.get('view') === 'billing') {
      const sources:BillingSource[]=[];
      const paths=new Map<string,string>();
      const chargeRef=(key:string)=>'SVC'+createHash('sha256').update(key).digest('hex').slice(0,16).toUpperCase();
      const fromCase=financialProposal({kind:'text',from_me:true,body:data.description});
      if(fromCase?.kind==='charge'){
        sources.push({id:null,at:data.created_at,label:'شرح پرونده',text:data.description,
          proposal:fromCase,chargeRef:chargeRef('case:'+id)});
      }
      for(let offset=0; ;offset+=250){
        const {data:links,error}=await supabase.from('office_links')
          .select('message_id,proposal,whatsapp_messages!inner(chat_key,sent_at,from_me,kind,body,voice_text,media_path,media_name,document_result)')
          .eq('request_id',id).eq('dismissed',false).eq('whatsapp_messages.chat_key',phoneKey(data.phone))
          .order('message_id').range(offset,offset+249);
        if(error)return status(503);
        for(const link of links){
          const m=Array.isArray(link.whatsapp_messages)?link.whatsapp_messages[0]:link.whatsapp_messages;
          if(!m)continue;
          const receipt=m.document_result?.kind==='receipt'&&!m.from_me;
          const proposal=link.proposal||(m.from_me?financialProposal(m):paymentHint(m));
          if(!proposal)continue;
          const media=m.media_path&&['voice','image','document'].includes(m.kind)?m.kind:undefined;
          if(media)paths.set(link.message_id,m.media_path);
          const label=receipt?'رسید خوانده‌شده از تصویر':(m.kind==='voice'?'ویس ':'پیام متنی ')+(m.from_me?'دفتر':'مشتری');
          sources.push({id:link.message_id,at:m.sent_at,proposal,label,media,
            text:receipt?m.document_result.summary:m.voice_text||m.body||'',
            chargeRef:proposal.kind==='charge'?chargeRef(link.message_id):undefined});
        }
        if(links.length<250)break;
      }
      if(paths.size){
        const {data:signed}=await supabase.storage.from(MEDIA_BUCKET).createSignedUrls([...paths.values()],300);
        const urls=new Map(signed?.map(item=>[item.path,item.signedUrl]));
        for(const source of sources){
          const path=source.id&&paths.get(source.id);
          if(path)source.url=urls.get(path)??undefined;
        }
      }
      return Response.json(sources.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)),{headers:{'Cache-Control':'no-store'}});
    }
    if (new URL(req.url).searchParams.get('view') === 'templates') {
      const previous = await supabase.from('requests')
        .select('phone,office_work(steps)').eq('service_title',data.service_title)
        .neq('id',id).eq('queue_status','completed').order('created_at',{ascending:false}).limit(30);
      if(previous.error)return status(503);
      const blocked=await getBlacklistKeys({strict:true});
      // Only reusable titles seen in multiple completed cases. Do not copy owners,
      // documents, notes, completion state, dates or phone numbers.
      const counts=new Map<string,number>();
      for(const row of previous.data){
        if(isBlacklisted(blocked,row.phone))continue;
        const work=Array.isArray(row.office_work)?row.office_work[0]:row.office_work;
        const titles=new Set<string>();
        for(const step of work?.steps||[]){
          const title=step.title?.trim();
          if(title && title.length<=100 && !/[0-9۰-۹٠-٩@:/]/.test(title))titles.add(title);
        }
        for(const title of titles) counts.set(title,(counts.get(title)||0)+1);
      }
      return Response.json([...counts].filter(([,n])=>n>=2).slice(0,20).map(([title])=>title),
        {headers:{'Cache-Control':'no-store'}});
    }
    if (new URL(req.url).searchParams.get('view') === 'work') {
      const [work, ledger, links, invoice] = await Promise.all([
        supabase.from('office_work').select('*').eq('request_id',id).maybeSingle(),
        supabase.from('office_ledger').select('kind,baisa,source_id,reference').eq('request_id',id),
        supabase.from('office_links')
          .select('message_id,dismissed,insight,whatsapp_messages!inner(chat_key,sent_at,kind,from_me,body,voice_text,document_result)')
          .eq('request_id',id).eq('whatsapp_messages.chat_key',phoneKey(data.phone)),
        supabase.from('office_invoice').select('number').eq('request_id',id).maybeSingle(),
      ]);
      if (work.error) return status(503);
      const finance = ledger.error ? null : ledger.data.reduce((sum, line) => {
        if (line.kind === 'charge') sum.total += Number(line.baisa);
        if (line.kind === 'payment') sum.paid += Number(line.baisa);
        return sum;
      }, {total:0, paid:0});
      const advanced = work.data ? !!work.data.workflow :
        !(await supabase.from('office_work').select('workflow').limit(0)).error;
      const evidence = links.error ? null : caseEvidence(id,links.data,ledger.error?null:ledger.data,
        invoice.data && finance ? {number:'AR-'+String(invoice.data.number).padStart(6,'0'),total:finance.total} : undefined);
      return Response.json({ work:work.data, finance, advanced, evidence }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const attached = (Array.isArray(data.files) ? data.files : []).flatMap((file, i) => {
      if (!isOwnUploadUrl(file?.url)) return [];
      return [{
        id: 'request-' + createHash('sha256').update(file.url).digest('hex'),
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
    const media=links.data.flatMap(l=>{
      const m=Array.isArray(l.whatsapp_messages)?l.whatsapp_messages[0]:l.whatsapp_messages;
      return m?.media_path?[{...m,id:l.message_id}]:[];
    });
    const uploads = await supabase
      .from('office_files')
      .select('id,path,name,created_at')
      .eq('request_id', id);
    if (uploads.error) return status(503);
    const paths=[...new Set<string>([...media.map(m=>m.media_path),...uploads.data.map(f=>f.path)])];
    const urls=new Map<string,string>();
    for(let i=0;i<paths.length;i+=100){
      const signed=await supabase.storage.from(MEDIA_BUCKET).createSignedUrls(paths.slice(i,i+100),300);
      if(signed.error)return status(503);
      for(const item of signed.data)if(item.path&&item.signedUrl)urls.set(item.path,item.signedUrl);
    }
    const files=media.map(m=>({
      id:m.id,kind:m.kind,at:m.sent_at,origin:'واتساپ',
      download:['image','document'].includes(m.kind)?'/api/office/files?'+new URLSearchParams({case:id,file:'wa-'+m.id}):undefined,
      name:m.media_name||m.kind,url:urls.get(m.media_path),detail:m.voice_text||m.document_result?.summary,
    }));
    const manual=uploads.data.map(f=>({
      id:f.id,name:f.name,origin:'بارگذاری دفتر',at:f.created_at,
      download:'/api/office/files?'+new URLSearchParams({case:id,file:'upload-'+f.id}),
      kind:f.path.endsWith('.pdf')?'document':'image',url:urls.get(f.path)
    }));
    const all=[...files,...manual,...attached];
    all.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return Response.json(all, { headers: { 'Cache-Control': 'no-store' } });
  }
  const params=new URL(req.url).searchParams;
  const page=Number(params.get('page')||1);
  const filter=params.get('review')||'all';
  if(!Number.isSafeInteger(page)||page<1||page>100000||!['all','linked','free','files','voice'].includes(filter))return status(400);
  const fetchReview=()=>supabase.rpc('office_review_page',{page_in:page,filter_in:filter});
  if(params.get('view')==='review'){
    const result=await fetchReview();
    return result.error?status(503):Response.json(result.data,{headers:{'Cache-Control':'private, no-store'}});
  }
  const [{rows,metrics,options},blocked,pending]=await Promise.all([
    officeData(),getBlacklistKeys({strict:true}),params.has('compact')?{error:null,data:null}:fetchReview()
  ]);
  const alerts = params.has('compact') && params.has('alerts') && auth.user?.role === 'superadmin';
  const alertTrackingAvailable = alerts ? await attachSeenAlerts(rows) : undefined;
  const trackingAvailable = params.has('compact') && !alerts ? await attachTracking(rows) : undefined;
  const review=pending.error?null:pending.data?.items??null;
  const calls = await supabase
    .from('office_calls')
    .select('id,phone,occurred_at,resolved_at')
    .is('resolved_at', null)
    .order('occurred_at', { ascending: false });
  if (calls.error) return status(503);
  return Response.json(
    {
      alertTrackingAvailable,
      trackingAvailable,
      rows:params.has('compact')?rows.map(r=>({
        ...r,linkCount:r.office_links.length,
        office_links:r.office_links.filter(l=>l.dismissed||l.proposal),
        office_work:r.office_work?{
          ...r.office_work,summary:'',workflow:{deadline:r.office_work.workflow?.deadline},
          steps:r.office_work.steps.map(({title,start,due,done})=>({title,start,due,done}))
        }:null
      })):rows,
      metrics,
      review,
      reviewTotal:pending.data?.total??0,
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
  if (body.action === 'alertSeen') {
    if (auth.user.role !== 'superadmin') return status(403);
    return status(await updateAlertSeen(body.id, body.key, body.seen));
  }
  if (body.action === 'tracking') return status(await updateTracking(body.id, body.field, body.value));
  if(body.action==='reviewDocument'){
    if(!['confirmed','rejected'].includes(body.decision)||typeof body.source!=='string')return status(400);
    const link=await supabase.from('office_links').select('insight,whatsapp_messages!inner(document_result)')
      .eq('message_id',body.source).eq('request_id',body.id)
      .eq('whatsapp_messages.chat_key',phoneKey(data.phone)).eq('whatsapp_messages.from_me',false).maybeSingle();
    if(link.error)return status(503);
    if(!link.data)return status(409);
    const m=Array.isArray(link.data.whatsapp_messages)?link.data.whatsapp_messages[0]:link.data.whatsapp_messages;
    const doc=documentSchema.safeParse(m?.document_result);
    if(!doc.success||doc.data.kind==='receipt'||(doc.data.kind==='unreadable'&&body.decision==='confirmed'))return status(400);
    if(!isDeepStrictEqual(body.document,doc.data))return status(409);
    const insight=link.data.insight;
    const previous=insight?.documentCheck;
    if((previous?.caseId===body.id?previous.decision:null)!==body.expected)return status(409);
    const documentCheck={caseId:body.id,decision:body.decision,actor,at:new Date().toISOString()};
    let q=supabase.from('office_links').update({insight:{...insight,documentCheck}})
      .eq('message_id',body.source).eq('request_id',body.id);
    q=insight==null?q.is('insight',null):q.eq('insight',JSON.stringify(insight));
    const saved=await q.select('message_id').maybeSingle();
    return status(saved.error?503:saved.data?204:409);
  }
  if (body.action === 'work') {
    const work = workSchema.safeParse(body.work);
    if (!work.success) return status(400);
    const current = await supabase.from('office_work').select('*').eq('request_id',body.id).maybeSingle();
    if (current.error) return status(503);
    const before = current.data as Work | null;
    if ((before?.updated_at ?? null) !== body.expected) return status(409);
    const now = new Date().toISOString();
    const plan = work.data;
    if (before?.workflow && !plan.workflow) return status(409);
    if (plan.workflow) {
      const changes:string[] = [];
      for (const [i, step] of plan.steps.entries()) {
        const previous = before?.steps[i];
        if (!previous || previous.title !== step.title) changes.push('افزودن یا جابه‌جایی · '+step.title);
        else if (previous.done !== step.done) changes.push((step.done ? 'انجام شد · ' : 'بازگشایی · ')+step.title);
        else if (previous.suggestion && !step.suggestion) changes.push('بررسی پیشنهاد · '+step.title);
        else if (!isDeepStrictEqual({...previous,manual:previous.manual??!!before?.edited,origin:step.origin},step))
          changes.push('ویرایش · '+step.title);
      }
      for (const step of before?.steps ?? []) {
        if (!plan.steps.some(s=>s.title===step.title)) changes.push('حذف یا تغییر نام · '+step.title);
      }
      if (before?.workflow?.deadline !== plan.workflow.deadline) changes.push('مهلت نهایی');
      if ((before?.next_action ?? '') !== plan.next_action) changes.push('اقدام بعدی');
      if ((before?.worth ?? 'unknown') !== plan.worth) changes.push('ارزش مالی');
      plan.workflow.history = [{at:now, actor, changes:changes.length ? changes : ['تنظیمات پیگیری']},
        ...(before?.workflow?.history ?? [])].slice(0,30);
    }
    const values = { ...plan, editor:actor, updated_at:now, edited:true };
    const table = supabase.from('office_work');
    const query = before
      ? table.update(values).eq('request_id',body.id).eq('updated_at',before.updated_at)
      : table.insert({request_id:body.id, ...values});
    const saved = await query.select('*').maybeSingle();
    if (saved.error) return status(saved.error.code === '23505' ? 409 : 503);
    if (!saved.data) return status(409);
    return Response.json(saved.data, {headers:{'Cache-Control':'no-store'}});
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
    if (!link.data || link.data.dismissed) return status(409);
    // Recompute historical suggestions from the linked message; never trust a client-supplied source.
    const {data:message,error:messageError}=await supabase.from('whatsapp_messages')
      .select('from_me,kind,body,voice_text,document_result,media_path')
      .eq('id',source).eq('chat_key',phoneKey(data.phone)).maybeSingle();
    if(messageError||!message)return status(409);
    if(!link.data.proposal && (body.action==='dismiss'||(body.action==='ledger'&&body.confirmed===true))){
      const proposal=financialProposal(message);
      if(!proposal)return status(409);
      const prepared=await supabase.from('office_links').update({proposal})
        .eq('message_id',source).eq('request_id',body.id).eq('dismissed',false)
        .is('proposal->>kind',null).select('message_id').maybeSingle();
      if(!prepared.data)return status(409);
      link.data.proposal=proposal;
    }
    if(!link.data.proposal)return status(409);
    if (body.action === 'dismiss') {
      const update = await supabase
        .from('office_links')
        .update({ dismissed: true })
        .eq('message_id', source)
        .eq('request_id', body.id);
      return status(update.error ? 503 : 204);
    }
    if (link.data.proposal.kind !== body.kind) return status(400);
    if(body.kind==='charge'&&!message.from_me)return status(409);
    if(body.kind==='payment'&&['text','voice'].includes(message.kind)){
      if(financialProposal(message)?.kind!=='payment')return status(409);
    }else if(body.kind==='payment'){
      if(message.from_me||!message.media_path||message.document_result?.kind!=='receipt')return status(409);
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
  const reference = referenceKey(body.reference);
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
