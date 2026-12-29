import { verifyAdminAuth } from '@/lib/auth-check'
import { supabase } from '@/lib/supabase'
import type { TaskEvent } from '@/lib/case-tasks'

const fields = 'task_id,version,title,done,result,actor_name,created_at'
const fail = (error: string, status: number) => Response.json({ error }, { status })
const invalid = () => fail('اطلاعات کار معتبر نیست.', 400)
const conflict = () => fail('این کار تغییر کرده است. فهرست را تازه کنید و دوباره تلاش کنید.', 409)

async function handle(request: Request) {
  const { authenticated, authorized, user } = await verifyAdminAuth(['requests'])
  if (!authenticated || !authorized || !user) return fail('دسترسی مجاز نیست.', authenticated ? 403 : 401)
  const requestId = new URL(request.url).searchParams.get('requestId')
  if (!requestId || requestId.length > 256) return invalid()

  const table = () => supabase.from('case_task_events')
  if (request.method === 'GET') {
    const events: TaskEvent[] = []
    // Stable ordering keeps older revisions available beyond Supabase's row limit.
    const size = 250
    while (true) {
      const { data, error } = await table().select(fields).eq('request_id', requestId)
        .order('task_id').order('version').range(events.length, events.length + size - 1)
      if (error) throw error
      events.push(...data)
      if (data.length < size) break
    }
    return Response.json(events, { headers: { 'Cache-Control': 'no-store' } })
  }

  const body = await request.json().catch(() => null)
  const title = typeof body?.title === 'string' ? body.title.trim() : ''
  if (!title || title.length > 200) return invalid()
  const row = {
    request_id: requestId, task_id: crypto.randomUUID() as string, version: 1,
    title, done: false, result: '', actor_name: user.name || user.email, actor_email: user.email,
  }
  if (request.method === 'PATCH') {
    const { task_id, version, done, result } = body
    if (typeof task_id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(task_id)
      || !Number.isSafeInteger(version) || version < 1 || version >= 2147483647
      || typeof done !== 'boolean' || typeof result !== 'string' || result.length > 2000) return invalid()

    const { data, error } = await table().select('version,title,done,result')
      .eq('request_id', requestId).eq('task_id', task_id)
      .order('version', { ascending: false }).limit(1).maybeSingle()
    if (error) throw error
    if (!data) return fail('کار پیدا نشد.', 404)
    if (data.version !== version) return conflict()
    if (data.title === title && data.done === done && data.result === result.trim()) return invalid()
    Object.assign(row, { task_id, version: version + 1, done, result: result.trim() })
  }
  // A concurrent writer can only claim the next version once.
  const { data, error } = await table().insert(row).select(fields).single()
  if (error?.code === '23505') return conflict()
  if (error?.code === '23503') return fail('پرونده پیدا نشد.', 404)
  if (error) throw error
  return Response.json(data, { status: 201 })
}

async function tasks(request: Request) {
  try {
    return await handle(request)
  } catch (error) {
    console.error('Case task operation failed', error)
    return fail('ارتباط با فهرست کارها برقرار نشد.', 500)
  }
}

export { tasks as GET, tasks as POST, tasks as PATCH }
