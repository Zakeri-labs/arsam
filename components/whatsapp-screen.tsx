'use client';
import { Bell, Pin } from 'lucide-react';

import { useCallback, useEffect, useRef, useState } from 'react';
import {OfficeMessage,Deadline,messageSubject,closest,type Insight,type Destination} from './office-message';
import {remaining, urgency, receiptAmount} from '@/lib/office';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { ArrowRight, ArrowDown, FileText, Loader2, Phone, RefreshCw, Search, Sparkles } from 'lucide-react';
import { documentKinds, documentLabels, type DocumentResult } from '@/lib/document-fields';
import { phoneKey } from '@/lib/phone-key';
import { customerDirectory, type CaseSummary, type Contact } from '@/lib/customer-cases';
import {ChatReply,replyLabels} from './case-replies';
import ArchiveVoices from './archive-voices';
import VoiceTranscript from './voice-transcript';
import BlacklistButton from '@/components/blacklist-button';

// Office WhatsApp inbox: one continuing file per customer, filled by the agent on
// the office PC and live webhooks. AI replies require explicit office settings.

interface Conversation {
  badge?:{title:string;due:string|null;latestInbound?:boolean};
  chatKey: string;
  phone: string;
  name: string | null;
  lastAt: string;
  lastBody: string | null;
  lastKind: string;
  lastFromMe: boolean;
  count: number;
}

interface Message {
  office?:Insight;
  id: string;
  fromMe: boolean;
  sentAt: string;
  kind: string;
  body: string | null;
  transcript?: string | null;
  voiceSummary?: string;
  replyState?: string;
  documentResult?: DocumentResult;
  documentState?: 'queued' | 'processing' | 'failed';
  voiceState?: 'archive' | 'queued' | 'processing' | 'failed' | 'ready';
  mediaUrl: string | null;
  mediaMime: string | null;
  mediaName: string | null;
}

const KIND_LABEL: Record<string, string> = {
  voice: 'ویس', image: 'عکس', video: 'ویدیو', document: 'فایل', sticker: 'استیکر', other: 'پیام رسانه‌ای',
};

const time = (iso: string) =>
  new Date(iso).toLocaleString('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const preview = (c: Conversation) =>
  `${c.lastFromMe ? 'شما: ' : ''}${c.lastBody || KIND_LABEL[c.lastKind] || 'پیام'}`;

type ArchiveResult = { busy?: boolean; transcript?: string; error?: string };
type ArchiveAction = (id: string, language: string) => void;
function VoiceProgress({ message, result, transcribe }: {
  message: Message; result?: ArchiveResult; transcribe: ArchiveAction;
}) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const archive = message.voiceState === 'archive';
  const [language, setLanguage] = useState(archive ? 'auto' : 'fa');
  useEffect(() => {
    if (state !== 'saved') return;
    const timer = setTimeout(() => setState('idle'), POLL_MS + 2000);
    return () => clearTimeout(timer);
  }, [state]);
  async function retry() {
    if (archive) return transcribe(message.id, language);
    setState('saving');
    try {
      const res = await fetch('/api/whatsapp/voice', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: message.id, language, retry: message.voiceState === 'failed' }),
      });
      setState(res.ok ? 'saved' : 'error');
    } catch {
      setState('error');
    }
  }
  return <div role="status" className="text-[11px] leading-5 text-white/70">
    {result?.error && <p className="text-amber-200">{result.error}</p>}
    {result?.busy ? 'در حال تبدیل ویس به متن…' : message.voiceState === 'queued' || state === 'saved' ? 'در صف تبدیل به متن'
      : message.voiceState === 'processing' ? 'در حال تبدیل یا انتظار برای تلاش مجدد'
      : <>
        {state === 'error' ? 'ثبت درخواست مجدد ناموفق بود' : message.voiceState === 'failed' && 'تبدیل ویس ناموفق بود'}
        <div className="flex flex-wrap items-center gap-1">
        <select aria-label="زبان تبدیل ویس" value={language} onChange={e => setLanguage(e.target.value)}
          className="rounded-lg bg-[#162944] p-2 text-white">
          <option value="fa">فارسی</option>
          <option value="ar">العربية</option>
          <option value="en">English</option>
          <option value="auto">تشخیص خودکار</option>
        </select>
        <button type="button" className="rounded-lg bg-gold/10 px-3 py-2 font-bold text-gold" onClick={retry} disabled={state === 'saving'}>
          {archive ? 'تبدیل به متن (Transcribe)' : state === 'saving' ? 'در حال ثبت…' : message.voiceState === 'ready' ? 'تبدیل دوباره' : 'تلاش مجدد'}
        </button>
        </div>
      </>}
  </div>;
}

function DocumentReview({ message }: { message: Message }) {
  const [retry, setRetry] = useState<'idle' | 'pending' | 'saved' | 'error'>('idle');
  const doc = message.documentResult;
  async function resubmit() {
    setRetry('pending');
    try {
      const res = await fetch('/api/whatsapp/documents', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: message.id }),
      });
      setRetry(res.ok ? 'saved' : 'error');
    } catch { setRetry('error'); }
  }
  if (!doc) return <div role="status" className="text-[11px] leading-6 text-white/70">
    {message.documentState === 'queued' || retry === 'saved' ? 'در صف بررسی مدرک'
      : message.documentState === 'processing' ? 'در حال بررسی یا انتظار برای تلاش مجدد'
      : <>
        {retry === 'error' ? 'ثبت درخواست ناموفق بود' : 'بررسی مدرک ناموفق بود'}
        <button type="button" disabled={retry === 'pending'} className="mr-2 py-2 font-bold text-gold" onClick={resubmit}>
          {retry === 'pending' ? 'در حال ثبت…' : 'تلاش مجدد'}
        </button>
      </>}
  </div>;
  return <div dir="rtl" className="max-w-sm space-y-1 border-t border-white/10 pt-2 text-xs leading-6">
    {doc.kind === 'receipt' && !receiptAmount(doc.amount,doc.currency) &&
      <p className="text-amber-200">مبلغ یا واحد ریال عمان قطعی نیست. پیش از ثبت مالی، اصل رسید را بررسی کنید.</p>}
    <div className="font-bold text-emerald-300">{documentKinds[doc.kind]} · استخراج خودکار</div>
    <p className="break-words">{doc.summary}</p>
    <dl>
      {(Object.keys(documentLabels) as (keyof typeof documentLabels)[]).map(key => doc[key] && (
        <div key={key} className="flex flex-wrap justify-between gap-x-3 border-t border-white/5 py-1">
          <dt className="text-white/65">{documentLabels[key]}</dt>
          <dd dir="auto" className="min-w-0 break-words">{doc[key]}</dd>
        </div>
      ))}
    </dl>
    <p className="text-[11px] text-amber-200">{doc.kind === 'receipt'
      ? 'وضعیت ثبت واریز را در پرونده ببینید.'
      : 'اطلاعات را با اصل مدرک تطبیق دهید.'}</p>
  </div>;
}

// Signed URLs rotate on every poll. Updating an audio element's src resets
// playback, even when the recording itself hasn't changed.
function VoicePlayer({ url }: { url: string }) {
  const [source, setSource] = useState(url);
  const [failure, setFailure] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const position = useRef(0);
  const loaded = useRef(Date.now());
  useEffect(() => {
    const el = player.current;
    if (el && el.paused && !el.currentTime && Date.now() - loaded.current > 45 * 60_000) {
      setSource(url);
      loaded.current = Date.now();
    }
  }, [url]);
  return <>
    <audio ref={player} controls preload="metadata" src={source} className="h-9 w-60 max-w-full"
      onTimeUpdate={e => { if (!e.currentTarget.error) position.current = e.currentTarget.currentTime; }}
      onLoadedMetadata={e => {
        setFailure(false);
        if (position.current > 0) e.currentTarget.currentTime = position.current;
      }}
      onError={() => setFailure(true)} />
    {failure && <button type="button" className="text-xs text-gold" onClick={() => {
      if (source === url) player.current?.load();
      else setSource(url);
    }}>بارگذاری دوباره ویس</button>}
  </>;
}

function MessageBody({ m, result, transcribe }: {
  m: Message; result?: ArchiveResult; transcribe: ArchiveAction;
}) {
  const transcript = m.transcript || result?.transcript;
  const media = m.mediaUrl;
  return (
    <div className="space-y-1.5">
      {media && m.kind === 'voice' && <VoicePlayer key={m.id} url={media} />}
      {m.voiceState && !(m.voiceState === 'archive' && transcript) &&
        <VoiceProgress key={m.id + m.voiceState} message={m} result={result} transcribe={transcribe} />}
      {m.kind === 'voice' && transcript && (
        <VoiceTranscript key={m.id} id={m.id} text={transcript} cached={m.voiceSummary} />
      )}
      {media && (m.kind === 'image' || m.kind === 'sticker') && (
        // eslint-disable-next-line @next/next/no-img-element
        <a href={media} target="_blank" rel="noopener noreferrer"><img src={media} alt="" loading="lazy" className="max-h-60 rounded-xl" /></a>
      )}
      {media && m.kind === 'video' && <video controls preload="none" src={media} className="max-h-60 rounded-xl" />}
      {media && (m.kind === 'document' || m.kind === 'other') && (
        <a href={media} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[11.5px] font-bold text-gold underline">
          <FileText size={14} /> {m.mediaName || 'دانلود فایل'}
        </a>
      )}
      {media && /\.psd$/i.test(m.mediaName || '') && !m.documentResult &&
        <p className="text-xs leading-6 text-amber-200">فایل فتوشاپ قابل استخراج خودکار نیست. فایل را دانلود و بررسی کنید یا نسخهٔ PDF یا تصویر بگیرید.</p>}
      {!media && m.kind !== 'text' && !(m.kind === 'other' && m.body) && (
        <span className="block text-[11px] leading-5 text-white/55">
          {m.kind === 'other'
            ? 'پیام رسانه‌ای؛ فایلش دریافت نشده است. در واتس‌اپ گوشی ببینید.'
            : `(${KIND_LABEL[m.kind] || 'پیام'} بدون فایل)`}
        </span>
      )}
      {(m.documentResult || m.documentState) && <DocumentReview key={m.id + m.documentState} message={m} />}
      {m.body && <p className="whitespace-pre-wrap break-words text-[12.5px] leading-6" dir="auto">{m.body}</p>}
    </div>
  );
}

// Virtuoso keeps the same message anchored when firstItemIndex drops by the prepend count.
const FIRST_INDEX = 1_000_000;
const POLL_MS = 15_000;

function usePoll(refresh: () => void) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  useEffect(() => {
    const tick = () => { if (!document.hidden) latest.current(); };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
}

function Retry({ onClick }: { onClick: () => void }) {
  return <button type="button" className="min-h-11 w-full text-xs text-rose-300" onClick={onClick}>بارگذاری ناموفق بود · تلاش دوباره</button>;
}

function Spinner() {
  return <div role="status" aria-label="در حال دریافت" className="flex justify-center py-3"><Loader2 size={18} className="animate-spin text-white/50" /></div>;
}

async function fetchBatch(params: URLSearchParams, signal: AbortSignal) {
  const response = await fetch('/api/whatsapp?' + params, { signal, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'خطا در بارگذاری پیام‌ها');
  return data;
}

type ThreadState = { items: Message[]; first: number; more: boolean };
type Mode = 'initial' | 'older' | 'refresh';

function Thread({ scoped, onLatest, focus, chat, onRead, readAt, caseId, openCase }: { scoped?: boolean; onLatest?:(last?:Message)=>void; focus?:string; openCase?: (id: string) => void; caseId?: string; chat: Pick<Conversation, 'chatKey'> & {phone?:string}; readAt?: string; onRead: (stamp: string) => void }) {
  const [filter,setFilter]=useState('all');
  const [priority,setPriority]=useState('all');
  const [onlyCase,setOnlyCase]=useState(!!scoped);
  const filtered = filter !== 'all' || priority !== 'all' || onlyCase;
  const [cases,setCases]=useState<Destination[]>([]);
  const [archives, setArchives] = useState<Map<string, ArchiveResult>>(() => new Map());
  async function transcribe(id: string, language: string) {
    const update = (value: ArchiveResult) => setArchives(prev => new Map(prev).set(id, value));
    update({ busy: true });
    try {
      const response = await fetch('/api/whatsapp/voice', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, language }),
      });
      if (response.status === 409) return update({ error: 'این ویس در حال پردازش است. کمی بعد دوباره بررسی کنید.' });
      if (!response.ok) throw Error();
      const { transcript } = await response.json();
      if (!transcript) throw Error();
      update({ transcript });
    } catch {
      update({ error: 'تبدیل ویس انجام نشد. دوباره تلاش کنید.' });
    }
  }
  const [thread, setThread] = useState<ThreadState | null>(null);
  const [failure, setFailure] = useState<Mode | null>(null);
  const [older, setOlder] = useState(false);
  const pendingOlder = useRef(false);
  const [atBottom, setAtBottom] = useState(false);
  const [visible, setVisible] = useState(true);
  const request = useRef<AbortController | null>(null);
  const list = useRef<VirtuosoHandle>(null);
  const key = chat.chatKey;

  const load = useCallback(async (mode: Mode, current?: ThreadState | null) => {
    if (request.current) {
      if (mode === 'older') pendingOlder.current = true;
      return;
    }
    pendingOlder.current = false;
    const controller = new AbortController();
    request.current = controller;
    setFailure(null);
    setOlder(mode === 'older');
    try {
      const existing = current?.items || [];
      const known = new Set(existing.map(m => m.id));
      let before = mode === 'older' ? existing[0] : undefined;
      let batch: Message[] = [];
      let more = false;
      // Catch up even if more than one batch arrived while the tab was hidden.
      do {
        const params = new URLSearchParams({ chat: key });
        if (focus) params.set('focus',focus);
        if (before) {
          params.set('before_at', before.sentAt);
          params.set('before_id', before.id);
        }
        const data = await fetchBatch(params, controller.signal);
        if(data.cases&&!controller.signal.aborted)setCases(data.cases);
        const messages: Message[] = data.messages;
        more = data.hasMore;
        if (more && (!messages.length || messages[0].id === before?.id)) throw new Error('Invalid cursor');
        batch = messages.concat(batch);
        if (mode !== 'refresh' || !existing.length || messages.some(m => known.has(m.id))) break;
        before = messages[0];
      } while (more);
      if (controller.signal.aborted) return;
      if (mode === 'older' && current) {
        const added = batch.filter(m => !known.has(m.id));
        setThread({ items: added.concat(existing), first: current.first - added.length, more });
      } else {
        // Replace the overlapping tail, including updated media and late arrivals.
        const start = batch.find(m => known.has(m.id));
        const overlap = start ? existing.findIndex(m => m.id === start.id) : -1;
        const prefix = more && overlap >= 0 ? existing.slice(0, overlap) : [];
        const ids = new Set(batch.map(m => m.id));
        const kept = prefix.filter(m => !ids.has(m.id));
        const shift = existing.length ? batch.findIndex(m => m.id === existing[0].id) : -1;
        setThread({
          items: kept.concat(batch),
          first: (current?.first ?? FIRST_INDEX) - Math.max(0, shift),
          more: kept.length ? !!current?.more : more,
        });
      }
    } catch {
      if (!controller.signal.aborted) setFailure(mode);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setOlder(false);
      }
    }
  }, [key,focus]);

  useEffect(() => {
    void load('initial');
    const update = () => setVisible(!document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      document.removeEventListener('visibilitychange', update);
      request.current?.abort();
      request.current = null;
    };
  }, [load]);

  usePoll(() => { if (thread && !failure) void load('refresh', thread); });

  useEffect(() => {
    if (pendingOlder.current && thread?.more && !failure) void load('older', thread);
  }, [thread, failure, load]);

  const last = thread?.items.at(-1);
  useEffect(() => {
    if (thread) onLatest?.(last);
  }, [thread, last, onLatest]);
  useEffect(() => {
    if (filtered || !atBottom || !visible || !last || last.fromMe) return;
    const timer = setTimeout(() => onRead(last.sentAt), 350);
    return () => clearTimeout(timer);
  }, [filtered, atBottom, visible, last?.sentAt, last?.fromMe, onRead]);

  if (!thread) return failure ? <Retry onClick={() => load('initial')} /> : <Spinner />;
  if (!thread.items.length) return <p className="py-10 text-center text-xs text-white/50">پیامی برای نمایش نیست</p>;
  const inbound = openCase && thread.items.findLast(m => !m.fromMe)?.office;
  const subject = inbound && messageSubject(inbound);
  const items = thread.items.filter(m => {
    if (onlyCase && m.office?.id !== caseId) return false;
    if (filter !== 'all' && m.kind !== filter) return false;
    if (priority === 'all') return true;
    if (priority === 'review') return (!m.office?.manual && !!m.office?.insight?.review) || m.office?.status === 'failed';
    const due = closest(m.office);
    return due && urgency(remaining(due)) === priority;
  });
  const firstUnread = !atBottom && readAt
    ? thread.items.find(m => !m.fromMe && Date.parse(m.sentAt) > Date.parse(readAt))
    : undefined;
  const unread = firstUnread || (!readAt && last && !last.fromMe);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {inbound && subject && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-sky-300/15 bg-sky-400/5 px-3 py-2 text-xs">
          <span className="flex min-w-0 items-center gap-1.5 font-bold text-sky-200">
            <Sparkles size={14} className="shrink-0" aria-hidden />
            <span className="sr-only">آخرین پیام مشتری</span><span className="truncate" title={subject}>{subject}</span>
          </span>
          <Deadline due={closest(inbound)} />
        </div>
      )}
      {failure && <Retry onClick={() => load(failure, thread)} />}
      {older && <div className="pointer-events-none absolute inset-x-0 top-0 z-10 bg-[#0b172a]/80"><Spinner /></div>}
      <div className="flex flex-wrap gap-1 px-3 py-2 text-xs text-white">
        {openCase && <ArchiveVoices key={key} chat={key} convert={transcribe} results={archives} />}
        <select className="rounded-lg bg-[#152642] p-2" aria-label="نوع پیام" value={filter} onChange={e=>setFilter(e.target.value)}>
          {Object.entries({all:'همه پیام‌ها',text:'متن',voice:'ویس',image:'عکس',document:'سند',video:'ویدیو'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select>
        {(scoped || thread.items.some(m=>m.office)) && <>
          {scoped && <div className="flex w-full flex-wrap gap-1">
            {['همین پرونده','نیازمند بررسی','تمام گفتگوها'].map((title,i)=>
              <button type="button" key={title} className="rounded-lg px-2 py-1 text-white/70 aria-pressed:bg-gold/15 aria-pressed:text-gold"
                aria-pressed={i===(onlyCase?0:priority==='review'?1:2)} onClick={()=>{setOnlyCase(i===0);setPriority(i===1?'review':'all');setFilter('all')}}>{title}</button>)}
          </div>}
          {!scoped && <select className="rounded-lg bg-[#152642] p-2" aria-label="فوریت پیام" value={priority} onChange={e=>setPriority(e.target.value)}>
            {Object.entries({all:'همه وضعیت‌ها',late:'گذشته',urgent:'فوری · تا ۳ روز',soon:'نزدیک · ۴ تا ۱۰ روز',normal:'بیش از ۱۰ روز',review:'نیازمند بررسی'}).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>}
          {!scoped && caseId && <label className="flex items-center gap-1"><input type="checkbox" checked={onlyCase} onChange={e=>setOnlyCase(e.target.checked)} />فقط همین پرونده</label>}
        </>}
        {filtered && thread.more && <button type="button" disabled={older} onClick={()=>load('older',thread)}>بررسی پیام‌های قبلی</button>}
      </div>
      {openCase && !filtered && last && !last.fromMe && last.office && <ChatReply
        key={last.id+last.office.id} id={last.id} caseId={last.office.id} title={last.office.title}
        phone={chat.phone||key} reload={()=>void load('refresh',thread)} />}
      {!items.length&&<p className="text-center text-xs text-white">{onlyCase ? 'در این بخش از گفتگو پیامی برای این پرونده نیست' : 'در پیام‌های بارگذاری‌شده موردی نیست'}.</p>}
      <Virtuoso key={[filter, priority, onlyCase].join('-')}
        ref={list}
        className="min-h-0 flex-1"
        aria-label="پیام‌های گفتگو"
        data={items}
        firstItemIndex={filtered ? 0 : thread.first}
        initialTopMostItemIndex={{ index: 'LAST', align: 'end' }}
        alignToBottom
        followOutput="auto"
        atBottomStateChange={setAtBottom}
        atBottomThreshold={24}
        onScroll={event => {
          if (!filtered && event.currentTarget.scrollTop < 240 && thread.more && !failure && !older) void load('older', thread);
        }}
        increaseViewportBy={{ top: 350, bottom: 180 }}
        computeItemKey={(_, m) => m.id}
        itemContent={(_, m) => (
          <div className="px-3 py-1">
            {m.id === firstUnread?.id && (
              <div className="my-2 flex items-center gap-2 text-[11px] font-bold text-emerald-300">
                <span className="h-px flex-1 bg-emerald-400/30" />
                پیام‌های خوانده‌نشده
                <span className="h-px flex-1 bg-emerald-400/30" />
              </div>
            )}
            <div className={`flex ${m.fromMe ? 'justify-start' : 'justify-end'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-white ${m.fromMe ? 'bg-emerald-500/15' : 'bg-white/[0.06]'}`}>
                 {scoped && <p className={'mb-1 text-[11px] font-bold ' + (m.fromMe ? 'text-gold' : 'text-emerald-300')}>{m.fromMe ? 'دفتر' : 'مشتری'}</p>}
                <MessageBody m={m} result={archives.get(m.id)} transcribe={transcribe} />
                {m.office&&<OfficeMessage inHistory={scoped && onlyCase} openCase={openCase} receipt={m.documentResult?.kind==='receipt'} id={m.id} info={m.office} cases={cases} reload={()=>{request.current?.abort();request.current=null;setThread(null);void load('initial')}}/>}
                {m.replyState && <span className="text-[11px] text-emerald-200">{replyLabels[m.replyState]}</span>}
                <p className="mt-1 text-[9.5px] text-white/50">{m.fromMe && !scoped ? 'دفتر · ' : ''}{time(m.sentAt)}</p>
              </div>
            </div>
          </div>
        )}
      />
      {!!items.length && !atBottom && <button type="button" aria-label="رفتن به آخرین پیام" onClick={() => list.current?.scrollToIndex({ index: 'LAST', align: 'end' })}
        className="absolute bottom-3 left-4 flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full bg-emerald-700 px-3 text-xs font-bold text-white shadow-lg">
        <ArrowDown size={16} /> {!filtered && unread && 'پیام جدید'}
      </button>}
    </div>
  );
}

type ReadMap = Record<string, string>;

// Looking up a case must not clear the inbox unread indicator.
const keepUnread = () => {};
export function ReviewMessage({chatKey,id}:{chatKey:string;id:string}) {
  return <div className="flex h-[46dvh] flex-col">
    <Thread focus={id} key={id} chat={{chatKey}} onRead={keepUnread} />
  </div>;
}
export function CaseHistory({ chatKey, caseId }: { chatKey: string; caseId: string }) {
  return chatKey
    ? <Thread scoped caseId={caseId} key={caseId} chat={{ chatKey }} onRead={keepUnread} />
    : <p className="p-4 text-white/60">شمارهٔ واتس‌اپ موجود نیست.</p>;
}

export function CustomerThread({ chatKey, count, caseId }: { caseId?: string; chatKey: string; count?: number }) {
  const [visible, setVisible] = useState(false);
  if (!chatKey) return null;
  return <div className="rounded-xl border border-emerald-400/20 bg-[#07111f]">
    <button type="button" className="w-full p-3 text-right text-xs font-bold text-emerald-300"
      aria-expanded={visible} onClick={() => setVisible(v => !v)}>
      {visible ? 'بستن گفتگو' : 'نمایش گفتگوی واتساپ مشتری'} {count ? ' · ' + count + ' پیام' : ''}
    </button>
    {visible && <div className="flex h-[45dvh] flex-col">
      <Thread caseId={caseId} key={chatKey} chat={{ chatKey }} onRead={keepUnread} />
    </div>}
  </div>;
}

export default function WhatsAppScreen<T extends CaseSummary>({ openAlerts, reader, onBlacklistChange, requests, onCase, onNew, retryCases, initialChat, refreshCases }: {
  openAlerts?:()=>void;
  initialChat?: Contact;
  refreshCases: () => void;
  retryCases?: () => void;
  requests: T[] | null;
  onCase: (request: T) => void;
  onNew: (contact: Contact) => void;
  reader: string;
  onBlacklistChange?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Conversation | null>(() => {
    if (!initialChat) return null;
    const chatKey = phoneKey(initialChat.phone);
    return chatKey ? { ...initialChat, chatKey, lastAt: '', lastBody: null, lastKind: '', lastFromMe: false, count: 0 } : null;
  });
  const [pendingCase, setPendingCase] = useState('');
  useEffect(() => {
    if (!pendingCase || !open || !requests) return;
    const found = requests.find(r => r.id === pendingCase && phoneKey(r.phone) === open.chatKey);
    if (found) { setPendingCase(''); onCase(found); }
  }, [requests, pendingCase, open, onCase]);
  useEffect(() => { setPendingCase(''); }, [open?.chatKey]);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const next = useRef(1);
  const pendingMore = useRef(false);
  const failedMode = useRef<'reset' | 'more' | 'refresh'>('reset');
  const request = useRef<AbortController | null>(null);
  const storageKey = 'arsam:whatsapp:read:' + reader;
  const [read, setRead] = useState<ReadMap>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) || '{}') || {}; }
    catch { return {}; }
  });
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(read)); }
    catch { /* private browsing: keep marks for this session */ }
  }, [storageKey, read]);
  // A case can open a chat far beyond the current page. Use its loaded thread
  // for the selected row without changing the server's paging offsets.
  const [linked, setLinked] = useState<Conversation | null>(null);
  const linkedKey = initialChat && phoneKey(initialChat.phone);
  const [selection,setSelection] = useState(open?.chatKey);
  const activeKey = open?.chatKey;
  const rememberLatest = useCallback((last?:Message) => {
    if (!initialChat || !linkedKey) return;
    setLinked(last ? {
      ...initialChat, chatKey:linkedKey, lastAt:last.sentAt, lastBody:last.body,
      lastKind:last.kind, lastFromMe:last.fromMe, count:1,
    } : null);
  },[initialChat,linkedKey]);
  const pinned = !search && linkedKey && (chats.find(c=>c.chatKey===linkedKey) || linked);
  const visibleChats = pinned ? [pinned,...chats.filter(c=>c.chatKey!==pinned.chatKey)] : chats;
  const onRead = useCallback((stamp: string) => {
    if (activeKey) setRead(prev => prev[activeKey] === stamp ? prev : { ...prev, [activeKey]: stamp });
  }, [activeKey]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (mode: 'reset' | 'more' | 'refresh') => {
    if (mode === 'reset') {
      request.current?.abort();
      setChats([]);
      next.current = 1;
    } else if (request.current) {
      if (mode === 'more') pendingMore.current = true;
      return;
    }
    pendingMore.current = false;
    const controller = new AbortController();
    request.current = controller;
    const page = mode === 'more' ? next.current : 1;
    setFailed(null);
    setLoading(true);
    try {
      const data = await fetchBatch(new URLSearchParams({ q: search, page: String(page) }), controller.signal);
      if (controller.signal.aborted) return;
      const batch: Conversation[] = data.items;
      if (mode !== 'refresh' || next.current === 2 || !data.hasMore) {
        next.current = data.hasMore ? page + 1 : 0;
      }
      setChats(prev => {
        if (mode === 'reset' || (mode === 'refresh' && !data.hasMore)) return batch;
        const byKey = new Map<string, Conversation>();
        for (const item of mode === 'more' ? [...prev, ...batch] : [...batch, ...prev]) {
          if (!byKey.has(item.chatKey)) byKey.set(item.chatKey, item);
        }
        return Array.from(byKey.values()).slice(0, data.total);
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        failedMode.current = mode;
        setFailed(error instanceof Error ? error.message : 'خطا در بارگذاری گفتگوها');
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [search]);

  useEffect(() => {
    void load('reset');
    return () => request.current?.abort();
  }, [load]);
  useEffect(() => {
    if (pendingMore.current && !loading && !failed && next.current) void load('more');
  }, [loading, failed, load]);
  usePoll(() => { if (!failed) void load('refresh'); });

  const loadChats = () => load('reset');
  const list = (
    <div className={`flex min-h-0 flex-col rounded-2xl border border-white/10 bg-[#0b172a] ${open ? 'hidden lg:flex' : 'flex'}`}>
      <div className="flex items-center gap-2 border-b border-white/10 p-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/35" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="جستجوی نام یا شماره..."
            aria-label="جستجوی نام یا شماره"
            className="min-h-11 w-full rounded-xl border border-white/10 bg-[#07111f] py-2 pr-9 pl-3 text-[12px] text-white placeholder:text-white/30 focus:border-gold/50 focus-visible:outline-2 focus-visible:outline-gold"
          />
        </div>
        <button type="button" onClick={loadChats} title="بارگذاری دوباره" aria-label="بارگذاری دوباره" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 text-white/60 hover:bg-white/5">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {failed && <div className="text-center text-xs text-rose-300">
        <p className="pt-2">{failed}</p>
        <Retry onClick={() => load(failedMode.current)} />
      </div>}
      {openAlerts&&!search&&<button type="button" onClick={openAlerts} className="flex items-center gap-3 border-b border-gold/25 bg-gold/10 px-4 py-3 text-right">
        <span className="grid size-9 place-items-center rounded-full bg-gold text-[#07111f]"><Bell size={17}/></span>
        <span className="flex-1 text-xs font-bold text-white">هشدارهای من<small className="mt-1 block font-normal text-emerald-300">مهلت‌ها و پیگیری امروز · فقط مدیر</small></span>
        <Pin size={15} className="text-gold"/>
      </button>}
      {!visibleChats.length ? (loading ? <Spinner /> : !failed &&
        <p className="px-4 py-10 text-center text-xs text-white/50">{search ? 'نتیجه‌ای پیدا نشد' : 'هنوز پیامی از واتس‌اپ نرسیده است.'}</p>
      ) : (
        <Virtuoso
          className="min-h-0 flex-1"
          aria-label="فهرست گفتگوها"
          data={visibleChats}
          fixedItemHeight={86}
          increaseViewportBy={270}
          endReached={() => { if (!failed && next.current) void load('more'); }}
          computeItemKey={(_, c) => c.chatKey}
          itemContent={(_, c) => {
            const unread = !c.lastFromMe && (!read[c.chatKey] || Date.parse(read[c.chatKey]) < Date.parse(c.lastAt));
            return (
              <button
                type="button"
                onClick={() => {setSelection(c.chatKey); setOpen(c);}}
                aria-pressed={selection === c.chatKey}
                className={`flex h-[86px] w-full items-center gap-3 border-b border-white/5 px-3 text-right hover:bg-white/5 ${selection === c.chatKey ? 'bg-gold/15 shadow-[inset_-4px_0_0_#d4af37]' : ''}`}
              >
                <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/30 bg-gold/10 text-sm font-black text-gold">
                  {(c.name || '#').charAt(0)}
                  {unread && <span className="absolute bottom-0 left-0 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-[#0b172a]"><span className="sr-only">پیام خوانده‌نشده</span></span>}
                </span>
                <span className="min-w-0 flex-1">
                  {c.badge?.title && (
                    <span className="mb-1 flex items-center gap-1 text-[10.5px]">
                      <Sparkles size={12} className="shrink-0 text-sky-300" aria-hidden />
                      <span className="truncate font-bold text-sky-200" title={c.badge.title}>
                        {!c.badge.latestInbound && 'پرونده · '}{c.badge.title}
                      </span>
                      <span className="mr-auto shrink-0"><Deadline compact due={c.badge.due} /></span>
                    </span>
                  )}
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-extrabold text-white">{c.name || <bdo dir="ltr">{c.phone}</bdo>}</span>
                    <span className={`shrink-0 text-[10px] ${unread ? 'text-emerald-300' : 'text-white/40'}`}>{time(c.lastAt)}</span>
                  </span>
                  <span className={`mt-0.5 block truncate text-[11px] ${unread ? 'font-bold text-white' : 'text-white/50'}`} dir="auto">{preview(c)}</span>
                </span>
              </button>
            );
          }}
        />
      )}
    </div>
  );

  const customer = open && customerDirectory(
    (requests ?? []).filter(r => phoneKey(r.phone) === open.chatKey), [open]
  )[0];
  const detail = open && (
    <div className="flex min-h-0 flex-col rounded-2xl border border-white/10 bg-[#0b172a]">
      <div className="flex items-center gap-2 border-b border-white/10 p-3">
        <button type="button" onClick={() => setOpen(null)} aria-label="بازگشت" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/60 hover:bg-white/5 lg:hidden">
          <ArrowRight size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-black text-white">{open.name || 'بدون نام'}</p>
          <bdo dir="ltr" className="block text-right font-mono text-[11px] text-white/50" style={{ unicodeBidi: 'bidi-override', direction: 'ltr' }}>{open.phone}</bdo>
        </div>
        <a href={`tel:${open.phone.replace(/[^0-9+]/g, '')}`} title="تماس" aria-label="تماس" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 text-white/70 hover:bg-white/5"><Phone size={14} /></a>
        <BlacklistButton className="min-h-11 rounded-xl px-3 text-[11px]" phone={open.phone} name={open.name || undefined} onDone={() => { setOpen(null); setSelection(undefined); setLinked(null); loadChats(); onBlacklistChange?.(); }} />
      </div>
      {customer && <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2 text-xs">
         {retryCases ? <button type="button" onClick={retryCases} className="text-gold">دریافت دوباره پرونده‌ها</button> :
          <span className="text-white/70">{!requests ? 'در حال دریافت پرونده‌ها…' : customer.requests.length ? 'پرونده‌های ثبت‌شده · ' + customer.requests.length + ' درخواست' : 'بدون درخواست قبلی'}</span>}
        <button type="button" disabled={!requests} className="mr-auto rounded-lg bg-gold px-3 py-2 font-bold text-[#07111f]" onClick={() => onNew(customer)}>ثبت درخواست</button>
        {customer.requests.length === 1 && <button type="button" onClick={() => onCase(customer.requests[0])}
          className="rounded-lg border border-emerald-400/30 px-3 py-2 font-bold text-emerald-200">مشاهده پرونده</button>}
        {customer.requests.length > 1 && <select aria-label="باز کردن پرونده" value="" className="max-w-full min-w-0 rounded-lg bg-[#162944] p-2 text-white"
          onChange={e => {
            const selected = customer.requests.find(r => r.id === e.target.value);
            if (selected) onCase(selected);
          }}>
          <option value="">باز کردن پرونده…</option>
          {customer.requests.map(r => <option key={r.id} value={r.id}>
            {r.serviceTitle} · {new Date(r.createdAt).toLocaleDateString('fa-IR')} · {r.queueStatus === 'completed' ? 'تکمیل شده' : 'باز'}
          </option>)}
        </select>}
      </div>}
      {pendingCase && <button className="py-1 text-xs text-amber-200" onClick={refreshCases}>پرونده در فهرست فعلی نیست · به‌روزرسانی</button>}
      <Thread onLatest={open.chatKey===linkedKey ? rememberLatest : undefined} openCase={id => {
        const found = customer?.requests.find(r => r.id === id);
        if (found) onCase(found);
        else { setPendingCase(id); refreshCases(); }
      }} key={open.chatKey} chat={open} onRead={onRead} readAt={read[open.chatKey]} />
    </div>
  );

  return (
    <div className="space-y-4 text-white" dir="rtl">
      <div className="grid h-[calc(100dvh-150px)] min-h-[420px] grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {list}
        {detail || (
          <div className="hidden items-center justify-center rounded-2xl border border-dashed border-white/10 text-[12px] text-white/35 lg:flex">
            یک گفتگو را از فهرست انتخاب کنید
          </div>
        )}
      </div>
    </div>
  );
}
