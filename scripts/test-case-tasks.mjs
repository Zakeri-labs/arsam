import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { taskAction } from '../lib/case-tasks.ts'

// Run with Node 24+. Keep all writes in memory.
const rows = []
let session = {}
globalThis.taskMocks = {
  verifyAdminAuth: async screens => {
    assert.deepEqual(screens, ['requests'])
    return session
  },
  supabase: {
    from(table) {
      assert.equal(table, 'case_task_events')
      let matches = rows.slice()
      return {
        select() { return this },
        eq(k, v) { matches = matches.filter(row => row[k] === v); return this },
        order() { return this },
        range(start, end) { return { data: matches.slice(start, end + 1) } },
        limit() { return this },
        maybeSingle() { return { data: matches.at(-1) } },
        insert(row) {
          return { select: () => ({ single() {
            if (rows.some(r => r.task_id === row.task_id && r.version === row.version)) {
              return { error: { code: '23505' } }
            }
            rows.push(row)
            return { data: row }
          } }) }
        },
      }
    },
  },
}
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (['@/lib/auth-check', '@/lib/supabase'].includes(specifier)) {
      return { shortCircuit: true, url: 'data:text/javascript,export const {supabase,verifyAdminAuth}=globalThis.taskMocks' }
    }
    return next(specifier, context)
  },
})
const api = await import('../app/api/requests/tasks/route.ts')
hooks.deregister()
const call = (method, body, id = 'first') => api[method](new Request('http://localhost/?requestId=' + id, {
  method, body: JSON.stringify(body),
}))

test('case task permissions, history, isolation and concurrent writes', async () => {
  assert.equal((await call('GET')).status, 401)
  session = { authenticated: true, user: { name: 'Ali', email: 'ali@example.test' } }
  assert.equal((await call('POST', {})).status, 403)
  session.authorized = true
  assert.equal((await call('POST', { title: ' ' })).status, 400)
  const first = await (await call('POST', { title: ' تماس ', actor_name: 'fake', done: true })).json()
  assert.equal(first.actor_name, 'Ali')
  assert.equal(first.done, false)
  assert.equal(first.title, 'تماس')
  assert.equal(taskAction(first), 'ایجاد شد')
  const update = { ...first, done: true, result: 'تأیید شد' }
  assert.equal((await call('PATCH', update, 'other')).status, 404)
  assert.equal((await call('PATCH', { ...update, done: 'true' })).status, 400)
  session.user = { name: 'Sara', email: 'sara@example.test' }
  const writes = await Promise.all([call('PATCH', update), call('PATCH', update)])
  assert.deepEqual(writes.map(r => r.status).sort(), [201, 409])
  assert.equal((await call('PATCH', update)).status, 409)
  const done = await writes.find(r => r.ok).json()
  assert.equal(done.actor_name, 'Sara')
  assert.equal(taskAction(done, first), 'انجام شد')
  const edited = await (await call('PATCH', { ...done, result: 'پیگیری شود' })).json()
  assert.equal(taskAction(edited, done), 'نتیجه تغییر کرد')
  const reopened = await (await call('PATCH', { ...edited, done: false })).json()
  assert.equal(taskAction(reopened, edited), 'دوباره باز شد')
  assert.deepEqual(await (await call('GET')).json(), [first, done, edited, reopened])
  assert.deepEqual(await (await call('GET', undefined, 'other')).json(), [])
})
