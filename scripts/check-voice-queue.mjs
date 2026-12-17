// Temporary test dependency only. Run from project root:
// npm install --prefix node_modules/voice-check --no-save @electric-sql/pglite@0.6.3
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { PGlite } = createRequire(new URL('../node_modules/voice-check/index.cjs', import.meta.url))('@electric-sql/pglite');
const db = new PGlite();
const read = name => readFileSync(new URL('../supabase_migration_whatsapp_' + name + '.sql', import.meta.url), 'utf8');
const claim = async () => (await db.query("select * from claim_whatsapp_voice('2026-01-01Z')")).rows[0];
const expire = () => db.exec("update whatsapp_messages set voice_retry_at=now()-interval '1 second' where voice_claim is not null");
try {
  await db.exec('create role anon; create role authenticated; create role service_role; create table phone_blacklist(phone_key text primary key);');
  const setup = read('sync');
  await db.exec(setup.slice(setup.indexOf('CREATE TABLE'), setup.indexOf('ALTER TABLE public.whatsapp_messages')));
  const guard = read('blacklist_guard');
  await db.exec(guard.slice(guard.indexOf('CREATE OR REPLACE FUNCTION public.whatsapp_skip'), guard.indexOf('EXECUTE FUNCTION public.whatsapp_purge_on_blacklist();') + 'EXECUTE FUNCTION public.whatsapp_purge_on_blacklist();'.length));
  await db.exec(read('voice'));
  await db.exec(read('voice'));
  assert.equal((await db.query("select has_function_privilege('anon', 'claim_whatsapp_voice(timestamptz)', 'execute') as allowed")).rows[0].allowed, false);
  await db.exec(`
    insert into whatsapp_messages(id,chat_key,chat_phone,from_me,sent_at,kind,media_path) values
      ('old','1','1',false,'2025-12-01','voice','old'),
      ('waiting','2','2',false,'2026-04-01','voice',null),
      ('photo','3','3',false,'2026-04-01','image','photo'),
      ('out','4','4',true,'2026-02-01','voice','reply'),
      ('in','5','5',false,'2026-03-01','voice','question');
  `);
  await db.exec(read('voice_summary'));
  await db.exec(read('voice_summary'));
  await db.exec("update whatsapp_messages set voice_text='first' where id='old'");
  await db.exec("update whatsapp_messages set voice_summary='brief', voice_summary_started=now() where id='old'");
  await db.exec("update whatsapp_messages set voice_text='first' where id='old'");
  assert.equal((await db.query("select voice_summary from whatsapp_messages where id='old'")).rows[0].voice_summary, 'brief');
  await db.exec("update whatsapp_messages set voice_text='changed' where id='old'");
  assert.deepEqual((await db.query("select voice_summary,voice_summary_started from whatsapp_messages where id='old'")).rows[0],
    {voice_summary:null,voice_summary_started:null});
  await db.exec("update whatsapp_messages set voice_text=null where id='old'");
  const first = await claim();
  assert.equal(first.object_path, 'question');
  const reply = await claim();
  assert.equal(reply.object_path, 'reply');
  assert.equal(await claim(), undefined);
  await db.query('update whatsapp_messages set voice_text=$1, voice_claim=null, voice_retry_at=null where voice_claim=$2', ['سلام', reply.claim_id]);
  await db.exec("update whatsapp_messages set voice_requested_language='fa',voice_attempts=0 where id='out'");
  const redo = await claim();
  assert.equal(redo.requested_language, 'fa');
  assert.equal((await db.query("select voice_text from whatsapp_messages where id='out'")).rows[0].voice_text, 'سلام');
  await db.query('update whatsapp_messages set voice_text=$1,voice_requested_language=null,voice_claim=null,voice_retry_at=null where voice_claim=$2', ['سلام رضا',redo.claim_id]);
  await expire();
  const retry = await claim();
  assert.notEqual(retry.claim_id, first.claim_id);
  assert.equal((await db.query('update whatsapp_messages set voice_text=$1 where voice_claim=$2 returning id', ['late',first.claim_id])).rows.length, 0);
  await expire();
  assert.equal((await claim()).object_path, 'question');
  await expire();
  assert.equal(await claim(), undefined);
  await db.exec("update whatsapp_messages set media_path='later' where id='waiting'");
  assert.equal((await claim()).object_path, 'later');
  await db.exec("insert into phone_blacklist values('2'),('4')");
  assert.equal((await db.query("select count(*)::int as n from whatsapp_messages where id in ('waiting','out')")).rows[0].n, 0);
  console.log('Voice queue, retry, cutoff, permissions, late media and blacklist checks passed');
} finally {
  await db.close();
}
