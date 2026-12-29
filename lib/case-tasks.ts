export interface TaskEvent {
  task_id: string
  version: number
  title: string
  done: boolean
  result: string
  actor_name: string
  created_at: string
}

export function taskAction(event: TaskEvent, previous?: TaskEvent) {
  if (event.version === 1) return 'ایجاد شد'
  if (event.done !== previous?.done) return event.done ? 'انجام شد' : 'دوباره باز شد'
  return event.title !== previous?.title ? 'عنوان تغییر کرد' : 'نتیجه تغییر کرد'
}
