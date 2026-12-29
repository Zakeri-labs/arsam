'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckSquare, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { taskAction, type TaskEvent } from '@/lib/case-tasks'

const input = 'w-full min-w-0 rounded-lg bg-[#07111f] border border-white/15 p-2 text-xs text-white focus:border-gold'
const button = 'shrink-0 rounded-lg bg-gold px-3 py-2 font-bold text-[#07111f] disabled:opacity-40'
const date = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'short', timeStyle: 'short' })

type Change = Pick<TaskEvent, 'task_id' | 'version' | 'title' | 'result' | 'done'>

function TaskRow({ history, busy, save }: {
  history: TaskEvent[]
  busy: boolean
  save: (change: Change) => Promise<boolean>
}) {
  const task = history[history.length - 1]
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(task.title)
  const [result, setResult] = useState(task.result)
  const changed = title.trim() !== task.title || result.trim() !== task.result
  let latest = task
  if (task.done) {
    for (let i = history.length - 2; i >= 0 && history[i].done; i--) latest = history[i]
  }

  function submit(done: boolean) {
    return save({ task_id: task.task_id, version: task.version, title, result, done })
  }

  return (
    <li className="space-y-2 rounded-xl border border-white/10 bg-[#07111f]/60 p-3">
      <label className="flex cursor-pointer items-start gap-2 text-sm font-bold">
        <input type="checkbox" checked={task.done} disabled={busy || !title.trim()}
          onChange={() => submit(!task.done)} className="mt-0.5 size-4 shrink-0 accent-emerald-400" />
        <span className={task.done ? 'break-all text-emerald-300' : 'break-all'}>{task.title}</span>
      </label>
      <p className="text-[11px] text-white/65">
        {task.done ? 'انجام شد' : 'باز'} · {latest.actor_name} · {date.format(new Date(latest.created_at))}
      </p>
      {editing ? (
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); void submit(task.done) }}>
          <input className={input} aria-label="عنوان کار" value={title} maxLength={200}
            disabled={busy} onChange={e => setTitle(e.target.value)} />
          <textarea className={input} aria-label="نتیجه یا یادداشت پیگیری" placeholder="چه اتفاقی افتاد؟"
            rows={2} value={result} maxLength={2000} disabled={busy} onChange={e => setResult(e.target.value)} />
          <div className="flex gap-3">
            <button className={button} disabled={busy || !changed || !title.trim()}>ذخیرهٔ کار</button>
            <button type="button" disabled={busy} onClick={() => {
              setTitle(task.title); setResult(task.result); setEditing(false)
            }}>انصراف</button>
          </div>
        </form>
      ) : (
        <>
          {task.result && <p className="whitespace-pre-wrap break-words leading-6">{task.result}</p>}
          <button type="button" className="text-gold" onClick={() => setEditing(true)}>ثبت نتیجه / ویرایش</button>
        </>
      )}
      <details>
        <summary className="cursor-pointer text-white/70">تاریخچه ({history.length})</summary>
        <ol className="mt-2 max-h-52 space-y-2 overflow-y-auto">
          {history.map((event, i) => (
            <li key={event.version} className="border-r-2 border-gold/40 pr-2 leading-5">
              <p>{taskAction(event, history[i - 1])} · {event.actor_name} · {date.format(new Date(event.created_at))}</p>
              <p className="whitespace-pre-wrap break-words text-white/65">{event.title} — {event.result || 'بدون نتیجه'}</p>
            </li>
          )).reverse()}
        </ol>
      </details>
    </li>
  )
}

export default function CaseTasks({ requestId }: { requestId: string }) {
  const url = '/api/requests/tasks?requestId=' + encodeURIComponent(requestId)
  const [events, setEvents] = useState<TaskEvent[]>([])
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true)
    try {
      const response = await fetch(url, { signal, cache: 'no-store' })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      if (!signal?.aborted) { setEvents(data); setError('') }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : 'دریافت کارها ناموفق بود')
    } finally {
      if (!signal?.aborted) setBusy(false)
    }
  }, [url])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function save(change?: Change) {
    setBusy(true)
    try {
      const response = await fetch(url, {
        method: change ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(change ?? { title }),
      })
      const data = await response.json()
      if (!response.ok) { toast.error(data.error); return false }
      setEvents(old => [...old, data])
      if (!change) setTitle('')
      toast.success(change ? 'تغییرات کار ثبت شد' : 'کار اضافه شد')
      return true
    } catch {
      toast.error('ثبت کار تأیید نشد. فهرست را تازه کنید.')
      return false
    } finally {
      setBusy(false)
    }
  }

  const groups = new Map<string, TaskEvent[]>()
  for (const event of events) {
    if (!groups.has(event.task_id)) groups.set(event.task_id, [])
    groups.get(event.task_id)!.push(event)
  }
  const tasks = Array.from(groups.values()).sort((a, b) => a[0].created_at.localeCompare(b[0].created_at))
  const done = tasks.filter(items => items[items.length - 1].done).length

  return (
    <section aria-busy={busy} className="space-y-3 rounded-2xl border border-white/10 bg-[#0f1e37] p-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <CheckSquare size={16} className="text-gold" />
        <h3 className="font-bold">کارهای پرونده</h3>
        {tasks.length > 0 && <span className="text-emerald-300">{done} از {tasks.length} انجام شد</span>}
        <button type="button" aria-label="تازه‌سازی کارها" className="mr-auto p-1" disabled={busy} onClick={() => load()}>
          <RefreshCw className={busy ? 'animate-spin' : ''} size={16} />
        </button>
      </div>
      {error ? <p role="alert" className="text-red-300">{error}</p> : <>
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void save() }}>
          <input className={input} aria-label="کار جدید" placeholder="مثلاً دریافت مدارک مشتری" value={title}
            maxLength={200} disabled={busy} onChange={e => setTitle(e.target.value)} />
          <button className={button} disabled={busy || !title.trim()}><Plus size={14} className="inline" /> افزودن</button>
        </form>
        <p className="text-white/60">تیک هر کار بلافاصله ذخیره می‌شود. برای ثبت توضیحات، «ذخیرهٔ کار» را بزنید.</p>
        <ul className="space-y-2">
          {tasks.map(items => <TaskRow key={items[0].task_id + ':' + items.length} history={items} busy={busy} save={save} />)}
        </ul>
      </>}
    </section>
  )
}
