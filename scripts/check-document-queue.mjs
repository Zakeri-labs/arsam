// Temporary test dependency only. Run from project root:
// npm install --prefix node_modules/voice-check --no-save @electric-sql/pglite@0.6.3
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { PGlite } = createRequire(new URL('../node_modules/voice-check/index.cjs', import.meta.url))('@electric-sql/pglite');
const db = new PGlite();
const read = name => readFileSync(new URL('../supabase_migration_whatsapp_' + name + '.sql', import.meta.url), 'utf8');
const claim = async () => (await db.query("select * from claim_whatsapp_document('2026-01-01Z')")).rows[0];
try {
  await db.exec('create role anon; create role authenticated; create role service_role; create table phone_blacklist(phone_key text primary key);');
  const setup = read('sync');
  await db.exec(setup.slice(setup.indexOf('CREATE TABLE'), setup.indexOf('ALTER TABLE public.whatsapp_messages')));
  const guard = read('blacklist_guard');
  await db.exec(guard.slice(guard.indexOf('CREATE OR REPLACE FUNCTION public.whatsapp_skip'), guard.indexOf('EXECUTE FUNCTION public.whatsapp_purge_on_blacklist();') + 'EXECUTE FUNCTION public.whatsapp_purge_on_blacklist();'.length));
  await db.exec(read('voice'));
  await db.exec(read('documents'));
  await db.exec(read('documents'));
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const { rows } = await db.query("select has_function_privilege($1,'claim_whatsapp_document(timestamptz)','execute') as ok", [role]);
    assert.equal(rows[0].ok, role === 'service_role');
  }
  await db.exec(`
    insert into phone_blacklist values ('blocked');
    insert into whatsapp_messages(id,chat_key,chat_phone,from_me,sent_at,kind,media_path) values
      ('old','1','1',false,'2025-01-01','image','old.png'),
      ('private','blocked','2',false,'2026-04-01','image','private.jpg'),
      ('out','3','3',true,'2026-04-01','image','out.png'),
      ('voice','4','4',false,'2026-04-01','voice','sound.ogg'),
      ('doc','5','5',false,'2026-04-01','document','file.pdf'),
      ('late','6','6',false,'2026-04-01','image',null),
      ('other','7','7',false,'2026-04-01','document','file.zip');
  `);
  const first = await claim();
  assert.equal(first.object_path, 'file.pdf');
  assert.equal(await claim(), undefined);
  await db.exec("update whatsapp_messages set media_path='scan.jpg' where id='late'");
  assert.equal((await claim()).object_path, 'scan.jpg');
  await db.exec("insert into phone_blacklist values('6')");
  assert.equal((await db.query("select count(*)::int n from whatsapp_messages where id='late'")).rows[0].n,0);
  const expire = () => db.exec("update whatsapp_messages set document_retry_at=now()-interval '1 second' where document_claim is not null");
  await expire();
  const second = await claim();
  assert.notEqual(first.claim_id, second.claim_id);
  assert.equal((await db.query("update whatsapp_messages set document_result='{}' where document_claim=$1 returning id", [first.claim_id])).rows.length, 0);
  await expire();
  assert.equal((await claim()).object_path, 'file.pdf');
  await expire();
  assert.equal(await claim(), undefined);
  await db.exec("update whatsapp_messages set document_attempts=0, document_result='{}' where id='doc'");
  assert.equal(await claim(), undefined);
  console.log('Document queue, eligibility, grants, retries and blacklist passed');
} finally {
  await db.close();
}
