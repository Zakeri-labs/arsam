'use client';
import {useEffect,useState,useCallback} from 'react';
import {toast} from 'sonner';
import {modes,stages,type Mode,type Stage} from '@/lib/reply-policy';
import {confirmDialog} from './confirm-dialog';

const url='/api/office/replies';
const button='rounded-lg bg-gold px-3 py-2 font-bold text-[#101c30] disabled:opacity-50';
const select='rounded-lg border border-white/15 bg-[#07111f] px-2 py-2 text-white';
const headers={'Content-Type':'application/json'};
type Config={mode:Mode;version:number;analysis:boolean;ai:boolean;canSend:boolean};
const detail={
  manual:'پاسخ با اپراتور در واتساپ است. AI پاسخی تولید یا ارسال نمی‌کند.',
  suggest:'در چت، پیشنهاد بگیرید و آن را ویرایش کنید. ارسال از پنل فقط پس از تأیید شما انجام می‌شود.',
  auto:'فقط به سؤال روشن دربارهٔ وضعیت تنها پروندهٔ باز مشتری، بدون تأیید اپراتور پاسخ می‌فرستد. بررسی هر ۳ دقیقه است.',
};

export function ReplySettings() {
  const [config,setConfig]=useState<Config>();
  const [choice,setChoice]=useState<Mode>('manual');
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  async function load(){
    try {
      const r=await fetch(url,{cache:'no-store'});
      if(!r.ok) throw Error();
      const c=await r.json();
      setChoice(c.mode);setConfig(c);setFailed(false);
    } catch {setFailed(true);}
  }
  useEffect(()=>{void load();},[]);
  if(failed) return <button type="button" onClick={load}>تنظیمات پاسخ واتساپ دریافت نشد · تلاش مجدد</button>;
  if(!config)return null;
  const disabled=choice!=='manual' && (!config.analysis || !config.ai || (choice==='auto' && !config.canSend));
  async function save(){
    if(!config || busy) return;
    if(choice==='auto' && !await confirmDialog({title:'فعال‌سازی ارسال خودکار واتساپ',
      message:'برای پرسش‌های جدید دربارهٔ پیشرفت پرونده، پاسخ واقعی بدون تأیید جداگانه ارسال می‌شود. وضعیت قابل اعلام پرونده‌ها را بررسی کرده‌اید؟',
      confirmText:'فعال‌سازی پاسخ خودکار'})) return;
    setBusy(true);
    try {
      const r=await fetch(url,{method:'PUT',headers,body:JSON.stringify({mode:choice,version:config.version})});
      if(!r.ok)throw Error();
      toast.success('حالت پاسخ‌گویی ذخیره شد');
    }catch{toast.error('ذخیره نشد. وضعیت فعلی را بررسی کنید.');}
    finally{await load();setBusy(false);}
  }
  return <section className="space-y-3 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-3">
    <h4 className="font-bold text-emerald-200">پاسخ‌گویی واتساپ · حالت فعلی {modes[config.mode]}</h4>
    <div className="grid gap-2 md:grid-cols-3">
      {(Object.keys(modes) as Mode[]).map(mode=><label key={mode} className={'cursor-pointer rounded-xl border p-3 '+(choice===mode?'border-gold bg-gold/10':'border-white/10')}>
        <input name="replyMode" type="radio" checked={choice===mode} disabled={busy} onChange={()=>setChoice(mode)} /> <b>{modes[mode]}</b>
        <span className="block text-white/75">{detail[mode]}</span>
      </label>)}
    </div>
    <p className="text-white/75">در حالت‌های AI متن آخرین پیام یا متن ویس برای تشخیص موضوع و زبان به OpenAI ارسال می‌شود و هزینه دارد. امور مالی، زمان قطعی، ابهام و موضوع خارج از پرونده به اپراتور می‌رسد. وضعیت قابل اعلام و توقف AI را در هر پرونده تنظیم کنید.</p>
    {!config.analysis && <p className="text-amber-200">ابتدا تحلیل گفتگو را فعال و تنظیمات دفتر را ذخیره کنید.</p>}
    {!config.ai && <p className="text-amber-200">کلید سرویس AI تنظیم نشده است.</p>}
    {!config.canSend && <p className="text-amber-200">ارسال واقعی فقط در سایت اصلی با اتصال واتساپ فعال است.</p>}
    <button type="button" className={button} disabled={busy||disabled||choice===config.mode} onClick={save}>ذخیره حالت پاسخ‌گویی</button>
  </section>;
}

export function CaseStage({id,stage,refresh}:{id:string;stage:Stage;refresh:()=>void}){
  const [choice,setChoice]=useState(stage);
  const [busy,setBusy]=useState(false);
  async function save(){
    if(!await confirmDialog({title:'وضعیت قابل اعلام به مشتری',message:'این وضعیت مبنای پاسخ همین پرونده خواهد بود. '+stages[choice],confirmText:'ثبت وضعیت'}))return;
    setBusy(true);
    try{
      const r=await fetch(url,{method:'POST',headers,body:JSON.stringify({action:'stage',id,stage:choice,previous:stage})});
      if(!r.ok) throw Error();
      toast.success('وضعیت پاسخ‌گویی پرونده ذخیره شد');
    }catch{toast.error('ذخیره نشد. پرونده را دوباره بررسی کنید.');}
    finally{setBusy(false);refresh();}
  }
  return <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/5 p-2">
    <label htmlFor={'stage-'+id}>وضعیت قابل اعلام به مشتری در پاسخ AI</label>
    <select id={'stage-'+id} value={choice} disabled={busy} onChange={e=>setChoice(e.target.value as Stage)} className={select+' min-w-0 max-w-full'}>
      {(Object.keys(stages) as Stage[]).map(key=><option key={key} value={key}>{stages[key]}</option>)}
    </select>
    <button type="button" className={button} disabled={busy||stage===choice} onClick={save}>ذخیره وضعیت پاسخ</button>
  </div>;
}

export const replyLabels:Record<string,string>={
  thinking:'در حال بررسی سؤال…',operator:'پاسخ با اپراتور · سؤال یا پرونده شرایط پاسخ AI را ندارد.',
  sending:'در حال ارسال…',accepted:'پذیرفته‌شده توسط واتساپ',sent:'ارسال شد',delivered:'تحویل شد',read:'خوانده شد',
  failed:'ارسال ناموفق بود. اپراتور بررسی کند.',unknown:'وضعیت ارسال نامشخص است. قبل از تکرار واتساپ را بررسی کنید.',
};
type ResponseInfo=Config & {state:string;caseId?:string;draft?:string;signature?:string};
export function ChatReply({id,caseId,title,phone,reload}:{id:string;caseId?:string|null;title?:string|null;phone:string;reload:()=>void}){
  const [info,setInfo]=useState<ResponseInfo>();
  const [edit,setEdit]=useState<string>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const load=useCallback(async()=>{
    try{
      const r=await fetch(url+'?'+new URLSearchParams({id}),{cache:'no-store'});
      if(r.status===403){setInfo(undefined);return;}
      if(!r.ok)throw Error();
      setInfo(await r.json());setFailed(false);
    }catch{setFailed(true);}
  },[id]);
  useEffect(()=>{
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load();},15000);
    return ()=>clearInterval(timer);
  },[load]);
  useEffect(()=>{setEdit(undefined);},[info?.signature]);
  if(failed)return <button className="text-xs text-amber-200" onClick={load}>وضعیت پاسخ نامشخص · بررسی دوباره</button>;
  if(!info||!info.mode)return null;
  if(info.mode==='manual'||!info.analysis)return <p className="px-3 pb-1 text-[11px] text-white/60">پاسخ با اپراتور در واتساپ</p>;
  const text=edit??info.draft??'';
  const valid=caseId && info.caseId===caseId;
  async function act(approve:boolean){
    if(!info || !valid || busy)return;
    if(approve && !await confirmDialog({title:'ارسال پاسخ به مشتری',message:'ارسال به '+phone+' برای پروندهٔ «'+title+'»؟ '+text,confirmText:'تأیید و ارسال'}))return;
    setBusy(true);
    try{
      const r=await fetch(url,{method:'POST',headers,body:JSON.stringify(approve?
        {action:'approve',id,caseId,signature:info.signature,body:text}:{action:'suggest',id,caseId})});
      if(!r.ok)throw Error();
      if(approve){toast.success('واتساپ پیام را پذیرفت');reload();}
    }catch{toast.error('وضعیت گفتگو یا ارسال را بررسی کنید. پیش از تکرار، واتساپ را ببینید.');}
    finally{await load();setBusy(false);}
  }
  return <div className="mx-3 mb-1 max-h-[32dvh] space-y-1 overflow-auto rounded-xl border border-emerald-300/20 bg-emerald-400/5 p-2 text-xs text-white">
    <div className="flex flex-wrap items-center gap-2">
      <b className="text-emerald-200">{modes[info.mode]}</b>
      {valid && <span className="truncate">{title}</span>}
      {info.state==='ready' && info.mode==='suggest' && valid ?
        <button type="button" disabled={busy} className={button} onClick={()=>act(false)}>{busy?'در حال بررسی…':'دریافت پیشنهاد AI'}</button>
        : <span aria-live="polite">{replyLabels[info.state] || (info.state==='ready'?'در صف بررسی خودکار':'')}</span>}
    </div>
    {valid && info.state==='draft' && info.mode==='suggest' && <>
      <textarea dir="auto" rows={3} aria-label="ویرایش پیشنهاد AI" className={select+' w-full'} maxLength={1500} value={text} onChange={e=>setEdit(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} disabled={busy||!text.trim()||!info.canSend} onClick={()=>act(true)}>بررسی و ارسال</button>
        <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(text);toast.success('کپی شد');}catch{toast.error('کپی نشد');}}}>کپی پاسخ</button>
        <button type="button" onClick={()=>setEdit(undefined)}>بازگرداندن پیشنهاد</button>
        {!info.canSend && <span>ارسال فقط در سایت اصلی</span>}
      </div>
    </>}
  </div>;
}
