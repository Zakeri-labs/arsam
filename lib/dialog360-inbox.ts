import { randomBytes } from 'crypto';
import { supabase } from './supabase';
import { isOneOff, type ParsedMessage } from './dialog360';
import { handleWebhook } from './dialog360-server';

// Raw 360dialog calls, saved before anything else (supabase_migration_whatsapp_inbox.sql).
//
// 360dialog counts an answer slower than 5 seconds as failed, and the one-off history
// sync is never sent again. So the webhook only saves the call as it came and answers
// 200; storing the messages happens afterwards.
//
//   pending/<day>/<ms>-<rand>[-a<N>].json  waiting to be stored; <ms> is when it was last
//                                          tried, N how many retries it has had
//   kept/<day>/...                         history (and unknown shapes) after a successful
//                                          import, for re-import; expire after KEEP_DAYS
//   failed/<day>/...                       gave up after MAX_ATTEMPTS; kept until checked by hand
//
// A file is retried by moving it to a new name first: the move is the lock (only one
// invocation's move succeeds), the fresh <ms> is the back-off, and N caps the attempts,
// so a file that always fails cannot block the ones behind it.

export const INBOX_BUCKET = 'whatsapp-inbox';
const RETRY_AFTER_MS = 5 * 60 * 1000; // longer than an invocation (maxDuration 60s)
const RETRY_PER_PASS = 3;
const MAX_ATTEMPTS = 5;
const KEEP_DAYS = 30;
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
 * Stores one saved call and files it away: removed when it was ordinary messages or
 * contacts, moved to kept/ when it was history or a shape we could not read. Returns
 * the media still to fetch. On a storing error the file stays and the error is thrown.
 */
export async function processSaved(path: string, payload?: unknown): Promise<ParsedMessage[]> {
  let body = payload;
  if (body === undefined) {
    const { data, error } = await bucket().download(path);
    if (error) throw error;
    body = JSON.parse((await data.text()).replace(/^﻿/, ''));
  }
  const { pending } = await handleWebhook(body);
  const name = path.split('/').pop();
  const done = isOneOff(body) ? await bucket().move(path, `kept/${today()}/${name}`) : await bucket().remove([path]);
  // left in place it is only stored again later, which is harmless (idempotent)
  if (done.error) console.warn('360dialog inbox: could not file away', path, done.error.message);
  return pending;
}

async function listFolder(prefix: string, limit = 100) {
  const { data, error } = await bucket().list(prefix, { limit, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw error;
  return (data || []).filter(f => f.name !== '.emptyFolderPlaceholder');
}

/** Oldest pending files not tried for RETRY_AFTER_MS. */
async function stalePending(): Promise<string[]> {
  const cutoff = Date.now() - RETRY_AFTER_MS;
  const stale: string[] = [];
  for (const day of await listFolder('pending')) {
    // 1000 per folder: a history burst can leave hundreds in one day
    for (const f of await listFolder(`pending/${day.name}`, 1000)) {
      const path = `pending/${day.name}/${f.name}`;
      const p = parsePendingName(path);
      if (p && p.ms < cutoff) stale.push(path);
    }
  }
  // least-retried and oldest first, so files that keep failing go to the back
  return stale
    .sort((a, b) => {
      const pa = parsePendingName(a)!, pb = parsePendingName(b)!;
      return pa.attempts - pb.attempts || pa.ms - pb.ms;
    })
    .slice(0, RETRY_PER_PASS);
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

/** Deletes kept/ days older than KEEP_DAYS (raw chats, blacklisted numbers included). */
async function expireKept(): Promise<void> {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  for (const day of await listFolder('kept')) {
    if (day.name >= cutoff) break;
    const files = await listFolder(`kept/${day.name}`, 1000);
    if (files.length) {
      const { error } = await bucket().remove(files.map(f => `kept/${day.name}/${f.name}`));
      if (error) throw error;
    }
  }
}

let lastPass = 0;

/**
 * Maintenance, at most once a minute per instance: retries a few calls left in
 * pending/ and expires old kept/ files. Never throws. Stops claiming new files once
 * `until` is near, so a retry is not cut off half-way by the invocation's end.
 */
export async function retryPending(until: number): Promise<ParsedMessage[]> {
  const media: ParsedMessage[] = [];
  if (Date.now() - lastPass < PASS_EVERY_MS) return media;
  lastPass = Date.now();
  let stale: string[] = [];
  try {
    stale = await stalePending();
  } catch (err: any) {
    console.error('360dialog inbox: listing pending failed:', err?.message || err);
    return media;
  }
  for (const path of stale) {
    if (until - Date.now() < 25_000) break;
    const mine = await claim(path);
    if (!mine) continue;
    try {
      media.push(...(await processSaved(mine)));
      console.warn('360dialog inbox: stored a call left pending:', mine);
    } catch (err: any) {
      console.error('360dialog inbox: retry failed, will try again:', mine, err?.code, err?.message || err);
    }
  }
  await expireKept().catch(err => console.error('360dialog inbox: expiring kept/ failed:', err?.message || err));
  return media;
}
