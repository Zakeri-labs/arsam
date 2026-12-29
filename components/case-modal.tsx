'use client';

import { phoneKey } from '@/lib/phone-key';
import { CaseWorkspace,allowCaseExit } from './case-workspace';
import OfficeBoard from './office-board';
import { CustomerThread } from './whatsapp-screen';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import CaseTasks from './case-tasks';
import {
  FileText, Download, Upload, Phone, MessageSquare, Clock,
  CheckCircle2, AlertCircle, X, Save, Plus, Loader2, Sparkles,
  Globe, Building2, PhoneCall, Layers, Check
} from 'lucide-react';

export interface RequestFile {
  name: string;
  size: number;
  url?: string;
}

type Attachment = { name:string; url:string; origin:string; date:string; image:boolean };
export interface ServiceRequest {
  caseFiles?: Attachment[];
  id: string;
  name: string;
  phone: string;
  description: string;
  serviceTitle: string;
  files: RequestFile[];
  createdAt: string;
  queueNumber?: number | null;
  source?: string;
  queueStatus?: string;
}

const STATUS_STEPS = [
  { id: 'waiting', label: 'در انتظار بررسی اولیه', color: '#94a3b8', bg: 'rgba(148,163,184,0.15)', border: 'rgba(148,163,184,0.3)' },
  { id: 'in_progress', label: 'در حال اقدام و پیگیری', color: '#e4bc3c', bg: 'rgba(201,162,39,0.2)', border: 'rgba(201,162,39,0.45)' },
  { id: 'pending_docs', label: 'منتظر مدارک از مشتری', color: '#fb923c', bg: 'rgba(249,115,22,0.2)', border: 'rgba(249,115,22,0.45)' },
  { id: 'gov_process', label: 'در حال استعلام و امور دولتی', color: '#60a5fa', bg: 'rgba(59,130,246,0.2)', border: 'rgba(59,130,246,0.45)' },
  { id: 'completed', label: 'تکمیل شد (خدمت نهایی)', color: '#34d399', bg: 'rgba(52,211,153,0.18)', border: 'rgba(52,211,153,0.4)' },
  { id: 'absent', label: 'معلق / انصراف', color: '#f87171', bg: 'rgba(248,113,113,0.15)', border: 'rgba(248,113,113,0.35)' },
];

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function formatDate(dateStr: string) {
  try {
    return new Date(dateStr).toLocaleDateString('fa-IR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch { return dateStr; }
}

export default function CaseModal({
  request,
  inChat,
  canManage,
  onChat,
  onClose,
  onUpdateSuccess,
}: {
  request: ServiceRequest;
  inChat?: boolean;
  canManage?: boolean;
  onChat?: () => void;
  onClose: () => void;
  onUpdateSuccess: (updatedRequest: ServiceRequest) => void;
}) {
  const [section, setSection] = useState(canManage?0:2);
  const [source, setSource] = useState<string>(request.source || 'web');
  const [queueStatus, setQueueStatus] = useState<string>(request.queueStatus || 'waiting');
  const [description, setDescription] = useState<string>(request.description || '');
  const [files, setFiles] = useState<RequestFile[]>(request.files || []);
  const [attachments,setAttachments]=useState<Attachment[]>(request.caseFiles||[]);
  const [fileError,setFileError]=useState(false);
  useEffect(()=>{
    const controller=new AbortController();
    async function refresh(){
      try {
        const r=await fetch('/api/office/files?'+new URLSearchParams({case:request.id}),{cache:'no-store',signal:controller.signal});
        if(!r.ok) throw Error();
        const list=await r.json();
        if(!Array.isArray(list)) throw Error();
        if(!controller.signal.aborted){setAttachments(list);setFileError(false);}
      } catch {if(!controller.signal.aborted)setFileError(true);}
    }
    void refresh();
    const timer=setInterval(()=>{if(!document.hidden)void refresh();},15000);
    return ()=>{clearInterval(timer);controller.abort();};
  },[request.id]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const cleanPhone = request.phone.replace(/[^0-9+]/g, '');
  const whatsappUrl = `https://wa.me/${cleanPhone}`;

  // Handle Admin File Upload through the authenticated admin upload API
  const handleAdminFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;

    setUploading(true);
    try {
      const newUploaded: RequestFile[] = [];
      let failureMsg = '';

      for (let i = 0; i < selected.length; i++) {
        const file = selected[i];
        const formData = new FormData();
        formData.append('file', file);
        const res = await fetch('/api/services/upload', { method: 'POST', body: formData });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.url) {
          newUploaded.push({ name: file.name, size: file.size, url: data.url });
        } else {
          failureMsg = data.error || 'خطا در آپلود فایل';
          setToastMsg(failureMsg);
        }
      }

      setFiles(prev => [...prev, ...newUploaded]);
      if (!failureMsg) setToastMsg('فایل جدید با موفقیت اضافه شد');
      setTimeout(() => setToastMsg(null), 3000);
    } catch (err) {
      console.error('Error uploading admin file:', err);
    } finally {
      setUploading(false);
    }
  };

  // Save changes
  const handleSave = async () => {
    if(!allowCaseExit())return;
    setSaving(true);
    try {
      const res = await fetch('/api/requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: request.id,
          source,
          queueStatus,
          description,
          files,
        }),
      });

      if (res.ok) {
        onUpdateSuccess({
          ...request,
          caseFiles:attachments,
          source,
          queueStatus,
          description,
          files,
        });
        toast.success('تغییرات پرونده با موفقیت ذخیره شد');
        onClose();
      } else {
        toast.error('خطا در ذخیره‌سازی تغییرات پرونده');
      }
    } catch (err) {
      console.error('Error saving request:', err);
      toast.error('خطای ارتباط با سرور');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Overlay */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={()=>{if(allowCaseExit())onClose()}}
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
      />

      {/* Main Dialog (Rich Dark Navy Design) */}
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        className="relative z-10 w-full max-w-7xl max-h-[94dvh] overflow-y-auto rounded-3xl p-3 md:p-5 bg-[#0b172a] text-white shadow-2xl space-y-5 border border-white/10"
        dir="rtl"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-white/10 pb-4">
          <div>
            <div className="flex items-center gap-2.5 mb-1">
              <h2 className="text-lg font-black text-white">{request.name}</h2>
              <bdo
                dir="ltr"
                className="font-mono text-xs font-black text-gold bg-gold/15 px-2.5 py-0.5 rounded-lg border border-gold/30 inline-block tracking-wide"
                style={{ unicodeBidi: 'bidi-override', direction: 'ltr' }}
              >
                {request.phone}
              </bdo>
            </div>
            <p className="text-xs text-white/50 flex items-center gap-2">
              <span>خدمت: <strong className="text-white font-extrabold">{request.serviceTitle}</strong></span>
              <span>•</span>
              <span className="text-[11px] text-white/40">{formatDate(request.createdAt)}</span>
            </p>
          </div>

          <button
            onClick={()=>{if(allowCaseExit())onClose()}}
            className="p-1.5 rounded-xl text-white/40 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Toast */}
        {toastMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-center text-xs font-bold">
            {toastMsg}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {canManage && ['پرونده و مراحل کار','صورتحساب و پرداخت‌ها', 'ویرایش مشخصات'].map((label, i) => (
            <button key={label} type="button" aria-pressed={section === i} onClick={() => setSection(i)}
              className="rounded-xl px-3 py-2 text-xs font-bold text-white/70 aria-pressed:bg-gold aria-pressed:text-slate-950">
              {label}
            </button>
          ))}
        {onChat && phoneKey(request.phone) && (
          <button type="button" onClick={() => {
            if(!allowCaseExit())return;
            const edited = description !== (request.description || '') || source !== (request.source || 'web')
              || queueStatus !== (request.queueStatus || 'waiting') || files !== request.files && (files.length > 0 || !!request.files?.length);
            if (!edited || window.confirm('تغییرات ذخیره نشده‌اند. بدون ذخیره به چت برگردید؟')) onChat();
          }} disabled={saving || uploading}
            className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2 text-sm font-bold text-emerald-200">
            {inChat ? 'بازگشت به چت مشتری' : 'رفتن به چت مشتری'}
          </button>
        )}
        </div>
        {canManage && <div hidden={section!==0}>
          <CaseWorkspace id={request.id} phone={request.phone} />
        </div>}
        {canManage && section===1 && <OfficeBoard invoiceCaseId={request.id} onChat={()=>onChat?.()} refreshRequests={()=>{}}/>}
        <div hidden={section!==2} className="mx-auto max-w-3xl space-y-4">
        {!canManage && !inChat && <CustomerThread chatKey={phoneKey(request.phone)} caseId={request.id} />}
        {/* Source & Status Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Source Selector */}
          <div className="space-y-1.5 bg-[#0f1e37] p-3.5 rounded-2xl border border-white/10">
            <label className="text-xs font-black text-white/70 block">سورس درخواست:</label>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { id: 'web', label: '🌐 آنلاین' },
                { id: 'qms', label: '🏛️ حضوری' },
                { id: 'phone', label: '📞 تلفنی' },
                { id: 'whatsapp', label: 'واتساپ' },
              ].map(s => (
                <button
                  key={s.id}
                  onClick={() => setSource(s.id)}
                  className="py-2 px-2 rounded-xl text-xs font-bold transition-all cursor-pointer text-center border"
                  style={{
                    background: source === s.id ? '#c9a227' : 'rgba(255,255,255,0.03)',
                    borderColor: source === s.id ? '#c9a227' : 'rgba(255,255,255,0.08)',
                    color: source === s.id ? '#0f1e37' : 'rgba(255,255,255,0.7)',
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Contact Bar */}
          <div className="space-y-1.5 bg-[#0f1e37] p-3.5 rounded-2xl border border-white/10 flex flex-col justify-between">
            <label className="text-xs font-black text-white/70 block">ارتباط سریع با مشتری:</label>
            <div className="flex items-center gap-2">
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2 px-3 rounded-xl bg-[#25D366] text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:brightness-105 transition-all shadow-xs"
              >
                <MessageSquare size={15} />
                واتساپ
              </a>
              <a
                href={`tel:${cleanPhone}`}
                className="py-2 px-3 rounded-xl bg-white/5 border border-white/10 text-white/80 font-bold text-xs flex items-center justify-center gap-1 hover:bg-white/10 transition-all"
              >
                <Phone size={15} />
                تماس
              </a>
            </div>
          </div>
        </div>

        {/* Workflow Steps */}
        <div className="space-y-2 bg-[#0f1e37] p-4 rounded-2xl border border-white/10">
          <label className="text-xs font-black text-white/70 block">مرحله و وضعیت فعلی پرونده (گردش کار):</label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {STATUS_STEPS.map(st => {
              const active = queueStatus === st.id;
              return (
                <button
                  key={st.id}
                  onClick={() => setQueueStatus(st.id)}
                  className="p-2.5 rounded-xl text-xs font-bold text-right transition-all cursor-pointer border flex items-center justify-between"
                  style={{
                    background: active ? st.bg : 'rgba(255,255,255,0.03)',
                    borderColor: active ? st.border : 'rgba(255,255,255,0.08)',
                    color: active ? st.color : 'rgba(255,255,255,0.6)',
                  }}
                >
                  <span className="truncate max-w-[150px]">{st.label}</span>
                  {active && <Check size={14} style={{ color: st.color }} />}
                </button>
              );
            })}
          </div>
        </div>

        <CaseTasks key={request.id} requestId={request.id} />

        {/* Case Timeline / Description Notes */}
        <div className="space-y-2 bg-[#0f1e37] p-4 rounded-2xl border border-white/10">
          <label className="text-xs font-black text-white/70 block">یادداشت‌ها و روندهای ادامه دار پرونده:</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={4}
            placeholder="یادداشت‌های پیگیری، تاریخچه تماس، مراحل دولتی یا توضیحات کارهای انجام شده را اینجا وارد کنید..."
            className="w-full rounded-xl bg-[#07111f] border border-white/10 p-3 text-xs text-white placeholder-white/30 focus-visible:outline-gold focus:border-gold leading-relaxed font-medium"
          />
        </div>

        {/* Documents & File Upload */}
        <div className="space-y-3 bg-[#0f1e37] p-4 rounded-2xl border border-white/10">
          <div className="flex items-center justify-between">
            <label className="text-xs font-black text-white/70">مدارک و فایل‌های پرونده ({files.length+attachments.length} مورد)</label>

            {/* Admin Upload Button */}
            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold text-[#0f1e37] text-xs font-black hover:brightness-110 cursor-pointer transition-all shadow-xs">
              <Upload size={13} />
              <span>{uploading ? 'در حال آپلود...' : '+ آپلود فایل جدید (ادمین)'}</span>
              <input
                type="file"
                multiple
                onChange={handleAdminFileUpload}
                disabled={uploading}
                className="hidden"
              />
            </label>
          </div>

          {fileError && <p className="text-xs text-amber-200">تازه‌سازی پیوست‌های دفتر و واتساپ انجام نشد.</p>}
          {!!attachments.length && <div className="max-h-60 space-y-2 overflow-y-auto">
            {attachments.map(f=><div key={f.url} className="flex items-center gap-2 rounded-xl bg-[#07111f] p-2 text-xs">
              {f.image ? <a href={f.url+'&preview=1'} target="_blank" rel="noopener noreferrer" className="shrink-0">
                <img src={f.url+'&preview=1'} alt={f.name} loading="lazy" className="h-12 w-12 rounded object-cover" />
              </a> : <FileText size={18} className="shrink-0 text-gold" />}
              <div className="min-w-0 flex-1"><div dir="auto" className="break-all">{f.name}</div>
                <div className="text-white/60">{f.origin} · {new Date(f.date).toLocaleString('fa-IR',{timeZone:'Asia/Muscat'})}</div>
              </div>
              <a href={f.url} download={f.name} className="flex shrink-0 items-center gap-1 rounded-lg bg-gold/20 p-2 text-gold"><Download size={13}/>دانلود</a>
            </div>)}
          </div>}
          {files.length > 0 ? (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {files.map((file, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#07111f] border border-white/10 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText size={15} className="text-gold shrink-0" />
                    <span className="font-bold text-white truncate max-w-[200px]">{file.name}</span>
                    <span className="text-[10px] text-white/40">({formatFileSize(file.size)})</span>
                  </div>

                  {file.url && (
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-gold/20 text-gold text-[10px] font-bold hover:bg-gold/30"
                    >
                      <Download size={12} />
                      دانلود
                    </a>
                  )}
                </div>
              ))}
            </div>
          ) : !attachments.length && !fileError && (
            <p className="text-center py-4 text-white/40 text-xs">
              هیچ مدرکی تاکنون آپلود نشده است
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <button
            onClick={()=>{if(allowCaseExit())onClose()}}
            className="px-5 py-2.5 rounded-xl border border-white/10 text-white/70 text-xs font-bold hover:bg-white/5 cursor-pointer"
          >
            بستن
          </button>

          <button
            onClick={handleSave}
            disabled={saving}
            className="px-7 py-2.5 rounded-xl font-black text-xs cursor-pointer flex items-center gap-2 bg-gold text-[#0f1e37] hover:brightness-110 transition-all shadow-md disabled:opacity-50"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>ذخیره مشخصات</span>
          </button>
        </div>
        </div>
      </motion.div>
    </div>
  );
}
