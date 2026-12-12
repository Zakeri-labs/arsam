import { randomBytes } from 'crypto';
import { supabase } from './supabase';
import { isOneOff } from './dialog360';
import { fetchPendingMedia, handleWebhook } from './dialog360-server';

// Raw 360dialog calls, saved before anything else (supabase_migration_whatsapp_inbox.sql).
//
// 360dialog counts an answer slower than 5 seconds as failed, and the one-off history
// sync is never sent again. So the webhook only saves the call as it came and answers
// 200; storing the messages happens afterwards.
//
//   pending/<day>/<ms>-<rand>[-a<N>].json  waiting to be stored; <ms> is when it was last
//                                          tried, N how many retries it has had
//   kept/<day>/...                         history, unknown shapes and calls with skipped
//                                          messages, after import; never deleted by code
//   failed/<day>/...                       gave up after MAX_ATTEMPTS; kept until checked by hand
//
// A file is retried by moving it to a new name first: the move is the lock (only one
// invocation's move succeeds), the fresh <ms> is the back-off, and N caps the attempts,
// so a file that always fails cannot block the ones behind it.

export const INBOX_BUCKET = 'whatsapp-inbox';
// wait before retry 1, 2, …: the first is longer than an invocation (maxDuration 60s), and
// together they cover several days, so an outage or a wrong key does not use them all up
const RETRY_AFTER_MIN = [5, 30, 120, 720, 1440, 1440, 2880, 2880];
const RETRY_PER_PASS = 3;
const MAX_ATTEMPTS = RETRY_AFTER_MIN.length;
const PASS_EVERY_MS = 60 * 1000;

const bucket = () => supabase.storage.from(INBOX_BUCKET);
const today = () => new Date().toISOString().slice(0, 10);
const token = () => randomBytes(6).toString('hex');

/** Saves the call as received; returns its path in pending/. Throws when storage fails. */
export async function saveRaw(raw: Buffer): Promise<string> {
  const path = `pending/${today()}/${Date.now()}-${token()}.json`;
  const { error } = await bucket().upload(path, raw, { contentType: 'application/json' });
  if (error) throw error;
  return path;
}

interface PendingName { day: string; ms: number; id: string; attempts: number }

/** pending/2026-12-11/1765450000000-a1b2c3-a2.json → its parts; null for anything else. */
export function parsePendingName(path: string): PendingName | null {
  const m = path.match(/^pending\/(\d{4}-\d{2}-\d{2})\/(\d{13})-([0-9a-f]{12})(?:-a(\d+))?\.json$/);
  return m ? { day: m[1], ms: Number(m[2]), id: m[3], attempts: Number(m[4] || 0) } : null;
}

/**
 * Stores one saved call with its media and files it away: removed when it was ordinary
 * messages or contacts, moved to kept/ when it was history, a shape we could not read
 * or had skipped messages. It stays in pending/ while a file is still missing, and on
 * a storing error (thrown).
 */
export async function processSaved(path: string, until: number, payload?: unknown): Promise<void> {
  let body = payload;
  if (body === undefined) {
    const { data, error } = await bucket().download(path);
    if (error) throw error;
    body = JSON.parse((await data.text()).replace(/^﻿/, ''));
  }
  const { pending, dropped, orphans } = await handleWebhook(body);
  const { attached, missing } = await fetchPendingMedia(pending, until);
  if (missing || orphans) {
    // progress resets the attempt count: a call with many files must not be given up on
    if (attached) {
      const moved = await bucket().move(path, `pending/${today()}/${Date.now()}-${token()}.json`);
      if (moved.error) console.warn('360dialog inbox: could not reset', path, moved.error.message);
    }
    return;
  }
  const name = path.split('/').pop();
  const done = isOneOff(body) || dropped ? await bucket().move(path, `kept/${today()}/${name}`) : await bucket().remove([path]);
  // left in place it is only stored again later, which is harmless (idempotent)
  if (done.error) console.warn('360dialog inbox: could not file away', path, done.error.message);
}

async function listFolder(prefix: string, limit = 100) {
  const { data, error } = await bucket().list(prefix, { limit, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;
  return (data || []).filter(f => f.name !== '.emptyFolderPlaceholder');
}

/** When a pending file may be tried again. */
const dueAt = (p: PendingName) => p.ms + RETRY_AFTER_MIN[Math.min(p.attempts, MAX_ATTEMPTS - 1)] * 60_000;

/** Pending files due for another try, longest overdue first. */
async function stalePending(): Promise<string[]> {
  const now = Date.now();
  const stale: string[] = [];
  for (const day of await listFolder('pending')) {
    // 1000 per folder: a history burst can leave hundreds in one day
    for (const f of await listFolder(`pending/${day.name}`, 1000)) {
      const path = `pending/${day.name}/${f.name}`;
      const p = parsePendingName(path);
      if (p && dueAt(p) < now) stale.push(path);
    }
  }
  // by due time, so neither new nor often-retried calls can starve the others
  return stale.sort((a, b) => dueAt(parsePendingName(a)!) - dueAt(parsePendingName(b)!)).slice(0, RETRY_PER_PASS);
}

/** Moves a stale file to its next attempt name (the lock); null when another call took it. */
async function claim(path: string): Promise<string | null> {
  const p = parsePendingName(path)!;
  const next = p.attempts + 1;
  if (next > MAX_ATTEMPTS) {
    const { error } = await bucket().move(path, `failed/${p.day}/${p.ms}-${p.id}-a${p.attempts}.json`);
    if (!error) console.error('360dialog inbox: GAVE UP after %d attempts, moved to failed/ for a manual check:', p.attempts, path);
    return null;
  }
  const to = `pending/${p.day}/${Date.now()}-${p.id}-a${next}.json`;
  const { error } = await bucket().move(path, to);
  return error ? null : to;
}

let lastPass = 0;

/**
 * Maintenance, at most once a minute per instance: retries a few calls left in
 * pending/. Never throws. Stops claiming new files once
 * `until` is near, so a retry is not cut off half-way by the invocation's end.
 */
export async function retryPending(until: number): Promise<void> {
  if (Date.now() - lastPass < PASS_EVERY_MS) return;
  lastPass = Date.now();
  let stale: string[] = [];
  try {
    stale = await stalePending();
  } catch (err: any) {
    console.error('360dialog inbox: listing pending failed:', err?.message || err);
    return;
  }
  for (const path of stale) {
    if (until - Date.now() < 25_000) break;
    const mine = await claim(path);
    if (!mine) continue;
    try {
      await processSaved(mine, until);
      console.warn('360dialog inbox: processed a call left pending:', mine);
    } catch (err: any) {
      console.error('360dialog inbox: retry failed, will try again:', mine, err?.code, err?.message || err);
    }
  }
}
