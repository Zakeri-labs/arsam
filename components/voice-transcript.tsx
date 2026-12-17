'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, Expand, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';

function CopyText({ text }: { text: string }) {
  const [status, setStatus] = useState<'idle' | 'ok' | 'failed'>('idle');
  useEffect(() => {
    if (status === 'idle') return;
    const timer = setTimeout(() => setStatus('idle'), 2500);
    return () => clearTimeout(timer);
  }, [status]);
  return (
    <button type="button" className="inline-flex min-h-9 items-center gap-1 px-1 text-xs text-gold"
      aria-label="کپی کل متن" onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus('ok');
        } catch {
          setStatus('failed');
        }
      }}>
      {status === 'ok' ? <Check size={14} /> : <Copy size={14} />}
      <span aria-live="polite">{status === 'ok' ? 'کپی شد' : status === 'failed' ? 'کپی نشد' : 'کپی'}</span>
    </button>
  );
}

function VoiceSummary({ id }: { id: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [summary, setSummary] = useState('');
  const [mode, setMode] = useState<'waiting' | 'manual' | 'failed' | 'busy' | 'off'>('waiting');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load(retry = 0) {
      setMode('busy');
      try {
        const res = await fetch('/api/whatsapp/voice/summary', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, manual: attempt > 0 }),
        });
        if (stopped) return;
        if (res.status === 202 && retry < 8) {
          timer = setTimeout(() => load(retry + 1), 4000);
          return;
        }
        if (res.status === 204) return setMode('off');
        if (res.status === 409) return setMode('manual');
        if (res.status !== 200) throw Error();
        const data = await res.json();
        if (!stopped) setSummary(data.summary);
      } catch {
        if (!stopped) setMode('failed');
      }
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      timer = setTimeout(() => load(), attempt ? 0 : 700);
    });
    observer.observe(el);
    return () => { stopped = true; observer.disconnect(); clearTimeout(timer); };
  }, [attempt, id]);
  if (mode === 'off') return null;
  return (
    <div ref={box} className="mt-2 rounded-xl border border-gold/15 bg-gold/5 px-3 py-2 text-xs leading-6">
      <div className="flex items-center gap-1.5 font-bold text-gold"><Sparkles size={14} />خلاصه هوشمند</div>
      {summary ? <p dir="auto" className="break-words text-white/90">{summary}</p>
        : mode === 'manual' || mode === 'failed' ? (
          <button type="button" className="py-1 text-emerald-200" onClick={() => setAttempt(a => a + 1)}>
            {mode === 'manual' ? 'ساخت خلاصه برای این ویس آرشیوی' : 'ساخت خلاصه ناموفق بود · تلاش دوباره'}
          </button>
        ) : <p className="text-white/60">در حال آماده‌سازی خلاصه…</p>}
    </div>
  );
}

export default function VoiceTranscript({ id, text, cached }: { id: string; text: string; cached?: string }) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const region = useId();
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    setExpanded(false);
    const el = paragraph.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth) setLong(el.scrollHeight > 3 * parseFloat(getComputedStyle(el).lineHeight) + 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [text]);
  return (
    <section dir="rtl" className="min-w-0 max-w-xl border-t border-white/10 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-[11px] font-bold text-emerald-300">متن خودکار ویس</span>
        <CopyText text={text} />
      </div>
      <p id={region} ref={paragraph} dir="auto"
        className={'whitespace-pre-wrap [overflow-wrap:anywhere] text-[13px] leading-6 ' + (expanded ? '' : 'line-clamp-3')}>
        {text}
      </p>
      {long && <>
        <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-emerald-200">
          <button type="button" aria-controls={region} aria-expanded={expanded}
            className="inline-flex min-h-10 items-center gap-1" onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronUp size={14}/> : <ChevronDown size={14}/>}
            {expanded ? 'نمایش کمتر' : 'نمایش متن کامل'}
          </button>
          <Dialog>
            <DialogTrigger asChild>
              <button type="button" className="inline-flex min-h-10 items-center gap-1">
                <Expand size={14}/>مطالعه در پنجره
              </button>
            </DialogTrigger>
            <DialogContent dir="rtl" aria-describedby={undefined}
              className="max-h-[88dvh] grid-rows-[auto_minmax(0,1fr)] border-white/15 bg-[#0b172a] p-4 text-white sm:max-w-2xl">
              <div className="flex items-center justify-between gap-2 pr-8">
                <DialogTitle className="text-base text-emerald-200">متن کامل ویس</DialogTitle>
                <CopyText text={text} />
              </div>
              <p dir="auto" tabIndex={0} className="overflow-y-auto overscroll-contain whitespace-pre-wrap px-2 text-base leading-8 [overflow-wrap:anywhere]">{text}</p>
            </DialogContent>
          </Dialog>
        </div>
      </>}
      {cached ? <div className="mt-2 rounded-xl bg-gold/5 p-3 text-xs leading-6">
        <strong className="text-gold">خلاصه هوشمند</strong><p dir="auto">{cached}</p>
      </div> : (long || text.length >= 200) && <VoiceSummary key={text} id={id} />}
    </section>
  );
}
