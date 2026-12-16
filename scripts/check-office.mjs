// Temporary test dependency only. Run from project root:
// npm install --prefix node_modules/voice-check --no-save @electric-sql/pglite@0.6.3
import ts from 'typescript';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { PGlite } = createRequire(new URL('../node_modules/voice-check/index.cjs', import.meta.url))(
  '@electric-sql/pglite',
);
const db = new PGlite();
const require = createRequire(import.meta.url);
function lib(name) {
  const result = {};
  const code = ts.transpileModule(readFileSync(new URL('../lib/' + name + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('exports', 'require', code)(result, (k) =>
    k === './phone-key' ? lib('phone-key') : require(k),
  );
  return result;
}
const { statedDeadline, verifiedCharge, toBaisa, prioritize, remaining } = lib('office');
assert.equal(statedDeadline('تا ۱۹ دسامبر ۲۰۲۶ وقت دارم'), '2026-12-19');
assert.equal(statedDeadline('تا ۳۱ فوریه ۲۰۲۶'), null);
assert.equal(verifiedCharge('هزینه ۲۰۰۰ ریال عمان است', '2.000'), null);
assert.equal(verifiedCharge('هزینه ۲۰۰۰ ریال عمان است', '2000'), '2000');
assert.equal(toBaisa('۲۰۰٫۵۰۰'), 200500);
assert.equal(toBaisa('200,5'), 0);
const now = Date.parse('2026-12-15T21:30:00Z');
assert.equal(remaining('2026-12-19', now), 3);
const row = {
  id: 'a',
  phone: '91234567',
  office_ledger: [
    { kind: 'charge', baisa: 2000000 },
    { kind: 'payment', baisa: 200000 },
    { kind: 'payment', baisa: 300000 },
  ],
};
const board = prioritize(
  [row, { ...row, id: 'b', office_work: { steps: [{ due: '2026-12-15', done: false }] } }],
  [],
  48,
  now,
);
assert.equal(board.tasks[0].row.id, 'b');
assert.equal(board.tasks[0].days, -1);
assert.equal(board.tasks[0].balance, 1500000);
// Exercise the connector without network access or production credentials.
{
  const notices = new Map();
  const api = {};
  let fresh = 1;
  const database = {
    from: () => ({
      insert: async (item) => {
        if (notices.has(item.slot)) return { error: { code: '23505' } };
        notices.set(item.slot, item);
        return {};
      },
      update: (item) => ({
        eq: async (_, key) => {
          notices.set(key, item);
          return {};
        },
      }),
    }),
    rpc: async () => ({ data: fresh-- }),
  };
  const code = ts.transpileModule(readFileSync(new URL('../lib/office-data.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  let calls = 0;
  const mock = async (_, req) => {
    const payload = JSON.parse(req.body);
    assert.equal(payload.to, '96800000000');
    assert.equal(payload.template.components[0].parameters.length, 1);
    calls++;
    return calls === 2
      ? Response.json({ error: { code: 132001 } }, { status: 400 })
      : Response.json({ messages: [{ id: 'fake' }] });
  };
  new Function('exports', 'require', 'process', 'fetch', code)(
    api,
    () => ({ supabase: database }),
    { env: { D360_API_KEY: 'mock' } },
    mock,
  );
  const options = { manager: '96800000000', template: 'office_daily_summary', language: 'fa' };
  assert.equal(await api.notifyManager(options, 'test', 'test'), true);
  assert.equal([...notices.values()][0].status, 'accepted');
  await assert.rejects(api.notifyManager(options, 'overdue', '', [{ id: 'b', due: '2020-01-01' }]));
  assert.equal([...notices.values()][1].error_code, 'WA 132001');
  assert.equal(await api.notifyManager(options, 'overdue', '', [{ id: 'b', due: '2020-01-01' }]), false);
  assert.equal(calls, 2);
}
const read = (name) =>
  readFileSync(new URL('../supabase_migration_whatsapp_' + name + '.sql', import.meta.url), 'utf8');
const claim = async () => (await db.query('select * from office_claim_next()')).rows[0];
try {
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create table phone_blacklist(phone_key text primary key);',
  );
  const setup = read('sync');
  await db.exec(
    setup.slice(setup.indexOf('CREATE TABLE'), setup.indexOf('ALTER TABLE public.whatsapp_messages')),
  );
  const guard = read('blacklist_guard');
  await db.exec(
    guard.slice(
      guard.indexOf('CREATE OR REPLACE FUNCTION public.whatsapp_skip'),
      guard.indexOf('EXECUTE FUNCTION public.whatsapp_purge_on_blacklist();') +
        'EXECUTE FUNCTION public.whatsapp_purge_on_blacklist();'.length,
    ),
  );
  await db.exec(read('voice'));
  await db.exec(read('documents'));
  const migration = readFileSync(new URL('../supabase_migration_office.sql', import.meta.url), 'utf8');
  await db.exec(read('processing_settings'));
  await db.exec(
    'create table requests(id text primary key,name text, phone text,description text,service_title text,files jsonb,source text,queue_status text,created_at timestamptz)',
  );
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(
    "insert into whatsapp_messages(id,chat_key,chat_phone,sent_at,kind) values ('old','91234567','96891234567',now()-interval '1 hour','text')",
  );
  assert.equal(await claim(), undefined);
  await db.exec('update whatsapp_sync set activate_on_release=true;select office_activate()');
  const dates = (await db.query('select voice_since,document_since,analysis_since from whatsapp_sync'))
    .rows[0];
  assert.ok(dates.analysis_since);
  await db.exec(
    "select office_activate(); insert into whatsapp_messages(id,chat_key,chat_phone,sent_at,kind) values ('new','91234567','96891234567',now(),'text'),('next','91234567','96891234567',now()+interval '1 second','image');update whatsapp_messages set media_path='photo.png',document_result='{}' where id='next'",
  );
  const first = await claim();
  assert.equal(first.id, 'new');
  assert.equal(await claim(), undefined);
  const finish = async (token, result) =>
    (await db.query('select office_finish($1,$2) as rid', [token, JSON.stringify(result)])).rows[0].rid;
  const result = {
    action: 'new',
    title: 'Visa',
    name: 'Ali',
    summary: 'Renewal',
    steps: [],
    next: 'Call',
    worth: 'high',
  };
  const rid = await finish(first.office_claim, result);
  assert.ok(rid);
  assert.equal(await finish(first.office_claim, result), null);
  const next = await claim();
  assert.equal(next.id, 'next');
  await assert.rejects(finish(next.office_claim, { ...result, action: 'continue', requestId: 'bad' }));
  await finish(next.office_claim, { ...result, action: 'continue', requestId: rid });
  assert.equal((await db.query('select count(*)::int n from office_links')).rows[0].n, 2);
  assert.equal((await db.query('select office_metrics() as stats')).rows[0].stats.waiting.length, 1);
  const pay = () =>
    db.query(
      "insert into office_ledger(request_id,kind,baisa,reference,actor) values ($1,'payment',200000,'REF1','manager')",
      [rid],
    );
  const monitor = readFileSync(
    new URL('../supabase_migration_office_monitoring.sql', import.meta.url),
    'utf8',
  );
  await db.exec(monitor);
  await db.exec(monitor);
  await db.exec(`
    update whatsapp_messages set office_attempts=3,office_retry_at=now()-interval '1 second' where id='old';
    insert into whatsapp_messages(id,chat_key,chat_phone,sent_at,kind,media_path)
      values ('bad','55555555','55555555',now(),'text',null),
             ('audio','55555555','55555555',now(),'voice','x.ogg'),
             ('doc','55555555','55555555',now(),'image','x.png');
    update whatsapp_messages set office_attempts=3,office_retry_at=now()-interval '1 second' where id='bad';
    update whatsapp_messages set voice_attempts=3,voice_retry_at=now()+interval '1 minute' where id='audio';
    update whatsapp_messages set document_attempts=3,document_retry_at=now()-interval '1 second' where id='doc';
  `);
  const failed = async () =>
    (await db.query('select stage from office_failures order by stage')).rows.map((r) => r.stage);
  assert.deepEqual(await failed(), ['analysis', 'document']);
  await db.exec("update whatsapp_messages set voice_retry_at=now() where id='audio'");
  assert.deepEqual(await failed(), ['analysis', 'document', 'voice']);
  for (const f of (await db.query('select id,stage,expired::text from office_failures')).rows) {
    const retry = async () =>
      (await db.query('select office_retry_failed($1,$2,$3) ok', [f.id, f.stage, f.expired])).rows[0].ok;
    assert.equal(await retry(), true);
    assert.equal(await retry(), false);
  }
  assert.deepEqual(await failed(), []);
  const batch = JSON.stringify([{ id: rid, due: '2020-01-01' }]);
  await db.query('update office_work set steps=$1 where request_id=$2', [
    JSON.stringify([{ done: false, due: '2020-01-01' }]),
    rid,
  ]);
  const reserve = async () =>
    (await db.query("select office_reserve_alert($1,'sample') n", [batch])).rows[0].n;
  assert.equal(await reserve(), 1);
  assert.equal(await reserve(), 0);
  console.log('Retry stages, expiry, archive exclusion and duplicate alert protection passed');
  await db.exec("insert into phone_blacklist values('55555555')");
  await pay();
  await assert.rejects(pay());
  await db.exec("insert into phone_blacklist values('91234567')");
  assert.equal((await db.query('select office_metrics() as stats')).rows[0].stats.waiting.length, 0);
  assert.equal((await db.query('select count(*)::int n from office_links')).rows[0].n, 0);
  console.log(
    'Activation, history exclusion, case creation and linking, finance, metrics and blacklist passed',
  );
} finally {
  await db.close();
}
