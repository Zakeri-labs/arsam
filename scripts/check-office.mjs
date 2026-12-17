// Temporary test dependency only. Run from project root:
// npm install --prefix node_modules/voice-check --no-save @electric-sql/pglite@0.6.3
import ts from 'typescript';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { PGlite } = createRequire(new URL('../node_modules/voice-check/index.cjs', import.meta.url))(
  '@electric-sql/pglite',
);
const db = new PGlite(
  process.env.OFFICE_TEST_DISK === '1' ? '.next/office-test-' + crypto.randomUUID() : undefined,
);
const require = createRequire(import.meta.url);
function lib(name) {
  const result = {};
  const code = ts.transpileModule(readFileSync(new URL('../lib/' + name + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('exports', 'require', code)(result, (k) =>
    k === './phone-key' ? lib('phone-key') : k === './supabase' ? {} : require(k),
  );
  return result;
}
const { urgency, dueWeek } = lib('office');
assert.deepEqual([null, -1, 0, 3, 4, 10, 11].map(urgency), [
  'normal',
  'late',
  'urgent',
  'urgent',
  'soon',
  'soon',
  'normal',
]);
const dueRow = {
  office_work: {
    steps: [
      { due: '2026-12-17', done: false },
      { due: '2026-12-17', done: false },
    ],
  },
};
const forecast = dueWeek(
  [dueRow, dueRow, { ...dueRow, queue_status: 'completed' }],
  1,
  Date.parse('2026-12-16T21:00:00Z'),
);
assert.equal(forecast[0].staff, 2);
assert.equal(forecast[0].cases.length, 2);
assert.equal(forecast[1].cases.length, 0);
const { invoiceAdvance } = lib('office');
assert.equal(invoiceAdvance('۰٫۰۰۰'), 0);
assert.equal(invoiceAdvance('٢٠٠٫٥'), 200500);
assert.equal(invoiceAdvance(''), 0);
assert.equal(invoiceAdvance('-2'), null);
assert.equal(invoiceAdvance('1.2345'), null);
const { statedDeadline, verifiedCharge, receiptAmount, toBaisa, prioritize, remaining } = lib('office');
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
const { price } = lib('office-usage');
assert.equal(price('voice', { seconds: 60 }).usd, 0.0045);
assert.equal(
  price('analysis', {
    input_tokens: 1000000,
    output_tokens: 1000000,
    input_tokens_details: { cached_tokens: 1000000 },
  }).usd,
  1.7,
);
assert.equal(price('document').usd, null);
const { workload } = lib('office');
const date = new Date(now).toISOString();
const mixed = workload(
  [],
  ['phone', 'qms', 'whatsapp', 'web'].map((source) => ({ ...row, created_at: date, source })),
  { callsPerHour: 6, visitsPerHour: 3, capacity: 15 },
  now,
);
assert.equal(mixed.length, 1);
assert.equal(mixed[0].calls, 1);
assert.equal(mixed[0].visits, 1);
assert.equal(mixed[0].messages, 0);
// Exercise manual source attribution and authenticated inbound calls without accessing a live provider.
function route(path, stubs) {
  const result = {};
  const code = ts.transpileModule(readFileSync(new URL('../' + path + '.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('exports', 'require', code)(result, (k) => stubs[k] ?? require(k));
  return result;
}
{
  let allowed = false,
    stored;
  const handlers = route('app/api/requests/route', {
    '@/lib/auth-check': { requireAdmin: async () => (allowed ? null : new Response(null, { status: 403 })) },
    '@/lib/storage': {},
    '@/lib/blacklist': {},
    '@/lib/rate-limit': { clientIp: () => '', rateLimit: () => true },
    '@/lib/db-requests': {
      addRequest: async (row) => {
        stored = row;
        return { ...row, id: 'test' };
      },
    },
  });
  for (const source of ['phone', 'qms']) {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      source,
      name: 'test',
      phone: '00000000',
      serviceTitle: 'test',
    }))
      form.set(key, value);
    const submit = () =>
      handlers.POST(new Request('http://localhost/api/requests', { method: 'POST', body: form }));
    allowed = false;
    assert.equal((await submit()).status, 403);
    allowed = true;
    assert.ok((await submit()).ok);
    assert.equal(stored.source, source);
  }
  const token = 'x'.repeat(43);
  const table = {
    select: () => table,
    eq: () => table,
    maybeSingle: async () => ({
      data: {
        token_hash: require('node:crypto').createHash('sha256').update(token).digest('hex'),
        enabled_at: '2026-01-01T00:00:00Z',
      },
    }),
    insert: async (row) => {
      stored = row;
      return {};
    },
  };
  const calls = route('app/api/office/calls/route', {
    '@/lib/auth-check': {},
    '@/lib/phone-key': lib('phone-key'),
    '@/lib/blacklist': { getBlacklistKeys: () => new Set(), isBlacklisted: () => false },
    '@/lib/supabase': { supabase: { from: () => table } },
  });
  const send = (auth, time) =>
    calls.POST(
      new Request('http://localhost/api/office/calls', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + auth },
        body: JSON.stringify({ id: 'abc', event: 'missed', phone: '+968۹۱۲۳۴۵۶۷', occurredAt: time }),
      }),
    );
  assert.equal((await send('a'.repeat(43), date)).status, 401);
  assert.equal((await send(token, '2025-12-31T23:59:59Z')).status, 400);
  assert.equal((await send(token, new Date().toISOString())).status, 201);
  assert.equal(stored.chat_key, '91234567');
  assert.equal(stored.phone, '+96891234567');
  console.log('Staff-only request sources and missed-call webhook passed');
}
{
  const push = require('web-push');
  const vapid = push.generateVAPIDKeys();
  let details;
  const table = {
    select: () => table,
    eq: () => table,
    maybeSingle: async () => ({ data: { public_key: vapid.publicKey, private_key: vapid.privateKey } }),
  };
  const sender = route('lib/office-push', {
    'web-push': {
      default: {
        sendNotification: (s, b, o) => {
          details = push.generateRequestDetails(s, b, o);
        },
      },
    },
    './supabase': { supabase: { from: () => table } },
    './admin-users': {},
    './office': {},
    './office-analysis': {},
  });
  assert.equal(sender.validEndpoint('https://example.com/test'), false);
  assert.equal(sender.validEndpoint('https://fcm.googleapis.com.example.com/test'), false);
  const keys = {
    auth: require('node:crypto').randomBytes(16).toString('base64url'),
    p256dh: push.generateVAPIDKeys().publicKey,
  };
  await sender.deliverPush({ endpoint: 'https://fcm.googleapis.com/fcm/send/mock', keys }, true);
  assert.ok(details.headers.Authorization);
  assert.ok(details.body.length > 20);
  console.log('Web Push VAPID signature and encryption passed without sending');
}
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
{
  const api = {};
  const options = {manager:'96800000000', template:'test', language:'fa', pendingAlerts:true, alerts:false};
  let state, saved, sent = 0, approved = false;
  const table = {
    select: () => table, eq: () => table,
    maybeSingle: async () => ({data: state}),
    insert: async () => { if (state) return {error:{code:'23505'}}; state={status:'sending'}; return {}; },
    update: value => { if (value.office_options) saved = value; else state=value; return table; },
  };
  const mock = async (_, req) => {
    if (req.method === 'POST') { sent++; return Response.json({messages:[{id:'test'}]}); }
    return Response.json({waba_templates:[{name:'test',language:'fa',status:approved?'APPROVED':'PENDING',components:[{type:'BODY',text:'Report {{1}}'}]}]});
  };
  const code = ts.transpileModule(readFileSync(new URL('../lib/office-data.ts', import.meta.url), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function('exports','require','process','fetch',code)(api,
    () => ({supabase:{from:()=>table},officeConfig:async()=>({revision:7,options})}),
    {env:{D360_API_KEY:'mock'}},mock);
  await api.activateAlerts(options,7);
  assert.equal(sent,0);
  approved=true;
  await api.activateAlerts(options,6);
  assert.equal(sent,0);
  await Promise.all([api.activateAlerts(options,7),api.activateAlerts(options,7)]);
  assert.equal(sent,1);
  for(const status of ['accepted','sent','failed']){
    state.status=status;
    await api.activateAlerts(options,7);
    assert.equal(saved,undefined);
  }
  state.status='delivered';
  await api.activateAlerts(options,7);
  assert.equal(saved.office_options.alerts,true);
  assert.equal(saved.office_options.pendingAlerts,false);
  assert.equal(saved.office_revision,8);
  const failed = {status:'failed',error_code:'WA 100',provider_id:null};
  state=undefined;
  let lookup;
  table.eq=(column,value)=>{if(column==='slot')lookup=value;return table;};
  table.maybeSingle=async()=>({data:lookup==='activation-7'?failed:state});
  await api.activateAlerts(options,7);
  assert.equal(sent,2);
  assert.equal(lookup,'activation-7-v2');
  state=failed;
  await api.activateAlerts(options,7);
  assert.equal(sent,2);
  const attempts=new Map([['activation-7',failed],['activation-7-v2',{...failed,error_code:'WA 100 · template'}]]);
  table.maybeSingle=async()=>({data:attempts.get(lookup)});
  table.insert=async value=>{attempts.set(value.slot,{status:'sending'});return {};};
  table.update=value=>{if(value.office_options)saved=value;else attempts.set(lookup,value);return table;};
  saved=undefined;
  assert.equal(await api.activateAlerts(options,7,true),true);
  await api.activateAlerts(options,7,true);
  assert.equal(sent,3);
  assert.equal(saved,undefined);
  attempts.get('activation-7-v2-manual').status='read';
  await api.activateAlerts(options,7);
  assert.equal(saved.office_options.alerts,true);
  console.log('Approval, revision, duplicate and delivery checks passed without sending');
}
const read = (name) =>
  readFileSync(new URL('../supabase_migration_whatsapp_' + name + '.sql', import.meta.url), 'utf8');
const claim = async () => (await db.query('select * from office_claim_next()')).rows[0];
try {
  await db.exec(
    'create role anon; create role authenticated; create role service_role bypassrls; create table phone_blacklist(phone_key text primary key);',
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
  const walkthrough = readFileSync(
    new URL('../supabase_migration_office_walkthrough.sql', import.meta.url),
    'utf8',
  );
  await db.exec(walkthrough);
  await db.exec(walkthrough);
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
  await db.query('select office_complete($1,$2)', [
    next.office_claim,
    JSON.stringify({ ...result, action: 'continue', requestId: rid, next: 'Visit' }),
  ]);
  const info = (await db.query("select office_thread('91234567',array['new','next']) as page")).rows[0].page;
  assert.equal(info.items.next.insight.action, 'continue');
  assert.deepEqual(info.items.next.insight.changes, {next_action: {before: 'Call', after: 'Visit'}});
  assert.equal(info.items.new.previous, false);
  assert.equal(info.items.next.previous, true);
  const inbox=(await db.query("select office_inbox(array['91234567']) as summary")).rows[0].summary;
  assert.equal(inbox['91234567'].title,'Visa');
  assert.equal(inbox['91234567'].worth,'high');
  assert.equal((await db.query('select count(*)::int n from office_links')).rows[0].n, 2);
  assert.equal((await db.query('select office_metrics() as stats')).rows[0].stats.waiting.length, 1);
  const reviewSQL=readFileSync(new URL('../supabase_migration_office_review_resolution.sql',import.meta.url),'utf8');
  await db.exec("update requests set created_at=now()+interval '3 minutes'");
  await db.exec(reviewSQL);
  await db.exec("update whatsapp_messages set kind='voice',voice_text=repeat('a',200) where id in ('old','new')");
  assert.deepEqual((await db.query("select id from whatsapp_messages where summary_queued")).rows,[{id:'new'}]);
  await db.exec("update whatsapp_messages set kind='text',voice_text=null where id in ('old','new')");
  const resolve=async (id,expected)=>(await db.query("select office_resolve_review($1,$2,'admin') ok",[id,expected])).rows[0].ok;
  assert.equal(await resolve('next',null),false);
  assert.equal(await resolve('next',rid),true);
  await db.exec(reviewSQL);
  assert.equal(await resolve('next',rid),false);
  assert.equal((await db.query("select insight->>'action' a from office_links where message_id='next'")).rows[0].a,'continue');
  await db.exec("update requests set created_at=(select sent_at from whatsapp_messages where id='new')");
  const paymentsSQL=readFileSync(new URL('../supabase_migration_case_files_accounting.sql',import.meta.url),'utf8');
  await db.exec(`create table car_transactions(id text primary key,customer_name text,amount numeric check(amount<>999),
    type text,payment_method text,description text,transaction_date date,created_at timestamptz,payment_status text,
    recorded_by text,received_at timestamptz,received_by text);`);
  await db.exec(paymentsSQL);
  await db.exec(paymentsSQL);
  const attachments=async()=> (await db.query('select request_id,kind from office_case_files')).rows;
  assert.deepEqual(await attachments(),[{request_id:rid,kind:'image'}]);
  await db.exec("begin;update whatsapp_messages set media_path=null where id='next'");
  assert.deepEqual(await attachments(),[]);
  await db.exec("update whatsapp_messages set media_path='file.pdf',kind='document' where id='next'");
  assert.deepEqual(await attachments(),[{request_id:rid,kind:'document'}]);
  await db.exec("update requests set phone='12345678'");
  assert.deepEqual(await attachments(),[]);
  await db.exec('rollback');
  const pay = () =>
    db.query(
      "insert into office_ledger(request_id,kind,baisa,reference,actor,payment_method) values ($1,'payment',200125,'REF1','manager','bank_reza')",
      [rid],
    );
  const insights = readFileSync(
    new URL('../supabase_migration_office_insights.sql', import.meta.url),
    'utf8',
  );
  await db.exec(insights);
  await db.exec(insights);
  await db.exec(`set role service_role;
    insert into office_usage(stage,model,seconds,usd) values('voice','gpt-transcribe',60,0.0045);
    insert into office_usage(stage,model,created_at) values('voice','gpt-transcribe',now()-interval '31 days');
    insert into office_calls(phone,chat_key,actor,external_id) values('00000000','00000000','test','id1');
    insert into office_vapid values(1,'public','private');`);
  assert.equal(Number((await db.query('select * from office_usage_report()')).rows[0].usd), 0.0045);
  await assert.rejects(
    db.exec(
      "insert into office_calls(phone,chat_key,actor,external_id) values('00000000','00000000','test','id1')",
    ),
  );
  await db.exec('reset role;set role anon');
  await assert.rejects(db.exec('select * from office_vapid'));
  await assert.rejects(db.exec('select * from office_usage_report()'));
  await db.exec('reset role');
  console.log('Usage, workload, device permissions and call deduplication passed');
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
  const event = async () =>
    (await db.query("select office_event_claim('near',array['one','one'],'day1') n")).rows[0].n;
  assert.equal(await event(), 1);
  assert.equal(await event(), 0);
  await db.exec('set role anon');
  await assert.rejects(db.exec("select office_thread('91234567',array['new'])"));
  await assert.rejects(db.exec('select * from office_invoice'));
  await db.exec('reset role');
  const assign = async (expected, target, title = 'case') =>
    (await db.query("select office_assign('next',$1,$2,$3,'staff') id", [expected, target, title])).rows[0]
      .id;
  assert.equal(await assign(rid, 'not-a-case'), null);
  const other = await assign(rid, null);
  assert.ok(other);
  assert.equal(await assign(rid, null), null);
  assert.equal(await assign(other, rid), rid);
  const thread = (await db.query("select office_thread('91234567',array['next']) as page")).rows[0].page;
  const moves = thread.items.next.transfers;
  assert.equal(moves.length, 2);
  assert.equal(moves[0].from, 'Visa');
  assert.equal(moves[0].created, true);
  assert.equal(moves[1].to, 'Visa');
  assert.equal(moves[1].from, moves[0].to);
  assert.equal(thread.items.next.insight.changes.next_action.after, 'Visit');
  await db.exec('update office_links set proposal=\'{"kind":"charge"}\' where message_id=\'next\'');
  await db.query(
    "insert into office_ledger(request_id,kind,baisa,reference,source_id,actor) values ($1,'charge',2000000,'CH1','next','manager')",
    [rid],
  );
  assert.equal(await assign(rid, other), null);
  await db.query("insert into office_invoice(request_id,title,actor) values($1,'service','staff')", [rid]);
  assert.equal(Number((await db.query('select number from office_invoice')).rows[0].number), 1);
  await assert.rejects(db.query("update office_invoice set advance=2000001 where request_id=$1", [rid]), {code:'23514'});
  await assert.rejects(db.query("insert into office_invoice(request_id,title,actor) values($1,'empty','staff')", [other]), {code:'23514'});
  await db.query("update office_invoice set advance=200000 where request_id=$1", [rid]);
  console.log('Office timeline, assignment, invoice numbering, event locks and ledger guard passed');
  assert.equal((await db.query('select * from car_transactions')).rows.length,0);
  await pay();
  await assert.rejects(pay());
  const tx=(await db.query('select * from car_transactions')).rows;
  assert.equal(tx.length,1);
  assert.equal(Number(tx[0].amount),200.125);
  assert.equal(tx[0].payment_method,'bank_reza');
  assert.ok(tx[0].received_at);
  const report=lib('reports').buildFinancialReport([{id:tx[0].id,amount:Number(tx[0].amount),type:tx[0].type,
    paymentMethod:tx[0].payment_method,transactionDate:'2026-12-17',receivedAt:'2026-12-17',paymentStatus:'paid'}],{});
  assert.equal(report.totalIncome,200.125);
  assert.equal(report.byCategory.find(c=>c.category==='officePayment').paid,200.125);
  assert.equal(report.accounts.find(c=>c.method==='bank_reza').incoming,200.125);
  assert.equal(report.byCar[0].byCategory.rent,0);
  await assert.rejects(db.exec('delete from car_transactions'));
  await assert.rejects(db.exec('update car_transactions set received_at=null'));
  await assert.rejects(db.query("insert into office_ledger(request_id,kind,baisa,reference,actor,payment_method) values ($1,'payment',999000,'FAIL','manager','cash_reza')",[rid]));
  assert.equal((await db.query("select * from office_ledger where reference='FAIL'")).rows.length,0);
  console.log('Linked attachments, atomic accounting, account balances, reporting and rollback passed');
  await db.exec("insert into phone_blacklist values('91234567')");
  assert.equal((await db.query('select office_metrics() as stats')).rows[0].stats.waiting.length, 0);
  assert.equal((await db.query('select count(*)::int n from office_links')).rows[0].n, 0);
  console.log(
    'Activation, history exclusion, case creation and linking, finance, metrics and blacklist passed',
  );
} finally {
  await db.close();
}

assert.equal(verifiedCharge('هزینه دو هزار و دویست و پنجاه ریال عمانی', '2250'), '2250');
assert.equal(verifiedCharge('هزینه دو هزار و دویست ریال', '200'), null);
assert.equal(verifiedCharge('دویست ریال ایران', '200'), null);
assert.equal(receiptAmount('۲٬۰۰۰٫۵۰۰','ریال عمانی'), '2000.5');
assert.equal(receiptAmount('100','ریال'), null);
assert.equal(receiptAmount('2,00','OMR'), null);
assert.equal(verifiedCharge('مبلغ ۲٬۰۰۰ ریال عمان', '2000'), '2000');
assert.equal(verifiedCharge('مبلغ ۲٬۰۰۰ ریال عمان', '2'), null);

// Private attachment URLs must be resolved on each click for the exact case.
{
  const stored={request_id:'r',file_id:'wa-1',path:'wa/2026-12/12345678.bin',mime:'application/pdf',
    kind:'document',origin:'whatsapp',attached_at:'2026-12-16',name:null};
  let enabled=false,signatures=0;
  const db={
    from:()=>{const keys={};return {
      select(){return this;},eq(k,v){keys[k]=v;return this;},
      async maybeSingle(){return {data:Object.entries(keys).every(([k,v])=>stored[k]===v)?stored:null};}
    };},
    storage:{from:()=>({createSignedUrl:async(path,ttl,options)=>{
      assert.equal(path,stored.path);
      assert.match(options.download,/\.pdf$/);
      assert.ok(ttl<=120);
      return {data:{signedUrl:'https://example.org/download/'+(++signatures)}};
    }})}
  };
  const files=route('lib/case-files',{'./supabase':{supabase:db}});
  const api=route('app/api/office/files/route',{
    '@/lib/auth-check':{verifyAdminAuth:async()=>({authorized:enabled})},
    '@/lib/case-files':files,'@/lib/blacklist':{},'@/lib/whatsapp':{},'@/lib/supabase':{supabase:db}
  });
  const get=id=>api.GET(new Request('https://example.org/api/office/files?case='+id+'&file=wa-1'));
  assert.equal((await get('r')).status,403);
  enabled=true;
  assert.equal((await get('other')).status,404);
  assert.equal(signatures,0);
  assert.equal((await get('r')).status,302);
  assert.equal((await get('r')).headers.get('location'),'https://example.org/download/2');
  stored.request_id='other';
  assert.equal((await get('r')).status,404);
  console.log('Private attachment downloads, case reassignment and expiring links passed');
}
