import { supabase } from './supabase';
import { timerInstant } from './office-timer';
import type { CaseRow } from './office';

export async function attachTracking(rows: CaseRow[]) {
  const cases = new Map(rows.map(row => [row.id, row]));
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('office_tracking')
      .select('request_id,seen_at,timer_at').order('request_id').range(offset, offset + 499);
    if (error) return false;
    for (const {request_id, seen_at, timer_at} of data) {
      const row = cases.get(request_id);
      if (row) row.tracking = {seen_at, timer_at};
    }
    if (data.length < 500) return true;
  }
}

export async function updateTracking(id: string, field: unknown, value: unknown) {
  let patch;
  if (field === 'seen' && typeof value === 'boolean') {
    patch = {seen_at: value ? new Date().toISOString() : null};
  } else if (field === 'timer') {
    const ms = typeof value === 'string' ? timerInstant(value) : null;
    if (value !== null && (!ms || ms <= Date.now())) return 400;
    patch = {timer_at: ms ? new Date(ms).toISOString() : null};
  } else return 400;

  // Send only the changed field so moving a card cannot overwrite a colleague's timer.
  const {error} = await supabase.from('office_tracking').upsert({request_id: id, ...patch});
  return error ? 503 : 204;
}
