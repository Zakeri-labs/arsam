import {z} from 'zod';
import {requireSuperadmin,verifyAdminAuth} from '@/lib/auth-check';
import {supabase} from '@/lib/supabase';
import {candidate,prepare,deliver,sendingEnabled} from '@/lib/case-replies';
import {stages} from '@/lib/reply-policy';
import {rateLimit,tooManyRequests} from '@/lib/rate-limit';

export const maxDuration=35;
const status=(status:number)=>new Response(null,{status});
const json=(data:unknown)=>Response.json(data,{headers:{'Cache-Control':'no-store'}});
async function settings() {
  const {data,error}=await supabase.from('whatsapp_sync')
    .select('reply_mode,reply_version,analysis_since').eq('id',1).single();
  if (error || !data) throw Error('reply settings');
  return {mode:data.reply_mode,version:data.reply_version,analysis:!!data.analysis_since,
    ai:!!process.env.OPENAI_API_KEY?.trim(),canSend:sendingEnabled()};
}

export async function GET(req:Request) {
  const auth=await verifyAdminAuth(['requests']);
  if (!auth.authorized || !auth.user) return status(403);
  const id=new URL(req.url).searchParams.get('id');
  const config=await settings();
  if (!id || config.mode==='manual' || !config.analysis) return json(config);
  if (id.length>200) return status(400);
  const [context,reply]=await Promise.all([candidate(id),supabase.from('office_replies')
    .select('state,body,signature,created_at').eq('message_id',id).maybeSingle()]);
  if (reply.error) return status(503);
  const row=reply.data;
  const stale=row && row.signature!==context?.signature;
  const expired=row && Date.parse(row.created_at)<Date.now()-60000;
  let state=row?.state || (context ? 'ready':'operator');
  if ((state==='thinking' && expired) || (state==='draft' && stale)) state='operator';
  if (context?.mode==='suggest' && stale && ['draft','operator'].includes(row?.state||'')) state='ready';
  if (state==='sending' && expired) state='unknown';
  return json({...config,state,caseId:context?.request_id,
    ...(row && state==='draft' && !stale ? {draft:row.body,signature:row.signature}:{})});
}

const update=z.object({mode:z.enum(['manual','suggest','auto']),version:z.number().int().nonnegative()}).strict();
export async function PUT(req:Request) {
  const {denied}=await requireSuperadmin();
  if (denied) return denied;
  if (!req.headers.get('content-type')?.startsWith('application/json')) return status(415);
  const input=update.safeParse(await req.json().catch(()=>null));
  if (!input.success) return status(400);
  const {mode,version}=input.data;
  const config=await settings();
  if (mode!=='manual' && (!config.analysis || !config.ai || (mode==='auto' && !config.canSend))) return status(422);
  const {data,error}=await supabase.from('whatsapp_sync').update({
    reply_mode:mode,reply_version:version+1,reply_since:mode==='manual'?null:new Date().toISOString(),
  }).eq('id',1).eq('reply_version',version).select('id').maybeSingle();
  return status(error?503:data?204:409);
}

const id=z.string().min(1).max(200);
const command=z.discriminatedUnion('action',[
  z.object({action:z.literal('stage'),id,stage:z.string().refine(x=>Object.hasOwn(stages,x)),previous:z.string()}).strict(),
  z.object({action:z.literal('suggest'),id,caseId:id}).strict(),
  z.object({action:z.literal('approve'),id,caseId:id,signature:z.string().length(32),body:z.string().trim().min(1).max(1500)}).strict(),
]);
export async function POST(req:Request) {
  const auth=await verifyAdminAuth(['requests']);
  if (!auth.authorized || !auth.user) return status(403);
  if (!req.headers.get('content-type')?.startsWith('application/json')) return status(415);
  const input=command.safeParse(await req.json().catch(()=>null));
  if (!input.success) return status(400);
  const item=input.data;
  if (item.action==='stage') {
    const {data,error}=await supabase.from('requests').update({reply_stage:item.stage,reply_stage_at:new Date().toISOString()})
      .eq('id',item.id).eq('reply_stage',item.previous).select('id').maybeSingle();
    return status(error?503:data?204:409);
  }
  const actor=auth.user.email;
  if (!rateLimit('office-reply:'+actor,30,60000)) return tooManyRequests();
  const context=await candidate(item.id);
  if (!context || context.mode!=='suggest' || context.request_id!==item.caseId) return status(409);
  if (item.action==='suggest') {
    // Only replace an unsent draft or handoff when the case or settings changed.
    const prior=await supabase.from('office_replies').delete().eq('message_id',item.id)
      .in('state',['draft','operator']).neq('signature',context.signature);
    if (prior.error) return status(503);
    await prepare(context);
    return status(204);
  }
  if (context.signature!==item.signature) return status(409);
  const result=await deliver(context,item.body,actor);
  return status(result==='accepted'?202:result==='stale'?409:result==='blocked'?403:502);
}
