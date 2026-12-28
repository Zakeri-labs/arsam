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
const { urgency, dueWeek, deadlineState, remaining } = lib('office');
assert.deepEqual([null,19,10,3,0,-1,-3].map(n=>deadlineState(n)),[undefined,undefined,'near','urgent','today','late','critical']);
assert.equal(deadlineState(-10,true),undefined);
assert.equal(remaining('2026-12-27',Date.parse('2026-12-26T19:59:59Z')),1);
assert.equal(remaining('2026-12-27',Date.parse('2026-12-26T20:00:00Z')),0);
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
const { statedDeadline, verifiedCharge, receiptAmount, toBaisa, prioritize } = lib('office');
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
{
  const office=lib('office');
  const billing=route('lib/office-billing',{'./office':office});
  const text=(body,from_me=false)=>billing.financialProposal({kind:'text',body,from_me});
  const hint=body=>billing.paymentHint({kind:'text',body,from_me:false});
  for(const body of ['واریز کردم','پول رو زدم','واریز کردم لطفا چک کنید','تم الدفع','I transferred the money','۵۰ دلار واریز کردم'])
    assert.equal(hint(body)?.amount,'',body);
  for(const body of ['واریز نشده','فردا واریز می‌کنم','پرداخت شد؟','اگر واریز کردم','I have not paid','صد ریال هزینه دارد'])
    assert.equal(hint(body),null,body);
  assert.equal(billing.paymentHint({kind:'image',from_me:false,document_result:{kind:'receipt'}}).amount,'');
  assert.equal(billing.paymentHint({kind:'text',from_me:true,body:'واریز کردم'}),null);
  const sample={kind:'text',from_me:false,chat_key:'1',chat_phone:'1',sent_at:'2025-01-01T00:00:00Z'};
  const pages=[Array.from({length:500},(_,i)=>({...sample,id:String(i),body:i===0?'واریز کردم':'واریز نشد'})),
    [{...sample,id:'old',chat_key:'2',kind:'image',document_result:{kind:'receipt',amount:'۳۰۰',currency:'OMR'},office_links:{request_id:'abc'}},
    {...sample,id:'skip',chat_key:'3',body:'واریز کردم'},
    {...sample,id:'audio',kind:'voice',voice_text:'۱۰۰ ریال واریز کردم'}]];
  const inbox=route('lib/payment-inbox',{'./office-billing':billing,
    './blacklist':{getBlacklistKeys:async()=>new Set(['3']),isBlacklisted:()=>false},
    './supabase':{supabase:{from(){return {select(){return this},eq(){return this},or(){return this},order(){return this},limit(){return {data:pages.shift()}}}}}}});
  const signals=await inbox.paymentInbox(false);
  assert.deepEqual(signals.map(m=>[m.id,m.caseId,m.amount]),[['0',null,null],['old','abc','300'],['audio',null,'100']]);
  console.log('All-chat historical receipts, messages, voice, pagination and blacklist passed');
  const quote=text('آقای رستمی، ثبت شرکت ۲٬۰۰۰ ریاله، ۵۰۰ ریال پیش‌پرداخت، بقیه بعد از صدور سجل تجاری',true);
  assert.equal(quote.amount,'2000');
  assert.equal(quote.advance,'500');
  assert.equal(quote.kind,'charge');
  assert.equal(billing.financialProposal({kind:'voice',from_me:true,voice_text:'هزینه ثبت شرکت دو هزار ریال و پانصد ریال پیش پرداخت'}).amount,'2000');
  const payment=text('۳۰۰ ریال واریز کردم کد پیگیری TX-۱۲۳');
  assert.equal(payment.kind,'payment');
  assert.equal(payment.reference,'TX-123');
  assert.equal(text('مبلغ ۳۰۰ ریال دریافت شد',true).kind,'payment');
  assert.equal(text('دویست ریال پرداخت کردم').amount,'200');
  assert.equal(text('I paid OMR 12.500').amount,'12.5');
  for(const message of ['۲۰۰ ریال واریز نکردم','فردا ۲۰۰ ریال واریز می‌کنم','۲۰۰ دلار واریز کردم','۲۰۰ ریال واریز کردم؟','پیش پرداخت ۵۰۰ ریال','هزینه ۹۹ ریال','اگر ۱۰۰ ریال واریز شد','۱۰۰ ریال و ۲۰۰ ریال واریز کردم','۲۰۰ ریال ایران پرداخت کردم','واریز کردم ۱۲۳۴۵۶'])assert.equal(text(message),null,message);
  const receipt=billing.financialProposal({kind:'image',from_me:false,document_result:{kind:'receipt',amount:'۲۰۰',currency:'OMR',reference:'ABC'}});
  const financial={...row,office_ledger:[quote,receipt,payment].map(p=>({kind:p.kind,baisa:office.toBaisa(p.amount)}))};
  const [result]=prioritize([financial],[],48,now).tasks;
  assert.deepEqual([result.total,result.paid,result.balance],[2000000,500000,1500000]);
  assert.equal(prioritize([{...row,office_ledger:[],office_links:[{proposal:payment}]}],[],48,now).tasks[0].paid,0);
  const tables={
    office_tracking:{},
    office_work:{steps:[{title:'A',due:'2028-01-01',done:false},{title:'B',due:'2028-01-01',done:false}],workflow:{deadline:'2028-01-01'}},
    office_alert_seen:{},
    requests:{phone:'96891234567',created_at:'2026-12-10',description:'هزینه خدمت ۲۰۰۰ ریال'},
    office_links:{proposal:null,dismissed:false},
    whatsapp_messages:{body:'۳۰۰ ریال واریز کردم کد پیگیری TX-۱۲۳',kind:'text',from_me:false,sent_at:'2026-12-12'},
  };
  const entries=[];
  const fake={from(name){return {
    select(){return this},eq(){return this},is(){return this},order(){return this},
    async range(){return {data:[{message_id:'text',...tables.office_links,whatsapp_messages:tables.whatsapp_messages}]}},
    async maybeSingle(){return {data:{...tables[name]}}},
    update(values){Object.assign(tables[name],values);return this},
    async upsert(values){assert.ok(['office_tracking','office_alert_seen'].includes(name));Object.assign(tables[name],values);return {error:null}},
    async insert(values){assert.equal(name,'office_ledger');entries.push(values);return {error:null}},
  }}};
  const {caseDeadlines} = lib('office-deadlines');
  const actor = {email:'tester',role:'staff'};
  const endpoint=route('app/api/office/route',{
    '@/lib/office-tracking':route('lib/office-tracking',{'./supabase':{supabase:fake},'./office-timer':lib('office-timer'),'./office-deadlines':{caseDeadlines}}),
    '@/lib/office-billing':billing,'@/lib/office':office,
    '@/lib/office-evidence':route('lib/office-evidence',{'./office':office,'./document-fields':lib('document-fields')}),
    '@/lib/document-fields':lib('document-fields'),'@/lib/phone-key':lib('phone-key'),
    '@/lib/supabase':{supabase:fake},'@/lib/office-data':{},'@/lib/storage':{},'@/lib/whatsapp':{},
    '@/lib/blacklist':{getBlacklistKeys:async()=>new Set(),isBlacklisted:()=>false},
    '@/lib/reports':{METHOD_LABELS:{bank_reza:'test'}},
    '@/lib/auth-check':{verifyAdminAuth:async()=>({authorized:true,user:actor})},
  });
  const work = tables.office_work;
  const deadlines = caseDeadlines(work);
  assert.equal(new Set(deadlines.map(d=>d.key)).size,3);
  const key = deadlines[0].key;
  assert.equal(caseDeadlines({steps:[...work.steps].reverse()})[1].key,key);
  const duplicates = caseDeadlines({steps:[work.steps[0],work.steps[0]]});
  assert.notEqual(duplicates[0].key,duplicates[1].key);
  const mark = () => endpoint.POST(new Request('https://example.org/api/office',{method:'POST',
    body:JSON.stringify({action:'alertSeen',id:'test',key,seen:true})}));
  assert.equal((await mark()).status,403);
  actor.role='superadmin';
  assert.equal((await mark()).status,204);
  assert.deepEqual(tables.office_alert_seen,{request_id:'test',alert_key:key});
  assert.deepEqual(tables.office_tracking,{});
  work.steps[0].due='2028-01-02';
  assert.equal((await mark()).status,409);
  assert.notEqual(caseDeadlines(work)[0].key,key);
  const timer = lib('office-timer');
  assert.equal(timer.timerInstant('2028-02-30T00:00'),null);
  assert.equal(timer.muscatMinute(Date.parse('2026-12-31T20:01Z')),'2027-01-01T00:01');
  assert.equal(timer.remaining(1),'00:00:01');
  assert.equal(timer.remaining(0),'مهلت تایمر تمام شد');
  const track=async(field,value)=>(await endpoint.POST(new Request('https://example.org/api/office',{
    method:'POST',body:JSON.stringify({id:'test',action:'tracking',field,value})
  }))).status;
  assert.equal(await track('timer','2001-01-01T00:00'),400);
  assert.equal(await track('seen','false'),400);
  assert.equal(await track('timer','2099-01-01T00:00'),204);
  assert.equal(await track('seen',true),204);
  assert.equal(tables.office_tracking.timer_at,'2098-12-31T20:00:00.000Z');
  assert.equal(await track('timer',null),204);
  assert.ok(tables.office_tracking.seen_at);
  assert.equal(await track('seen',false),204);
  assert.equal(tables.office_tracking.seen_at,null);
  const bill=await endpoint.GET(new Request('https://example.org/api/office?case=test&view=billing'));
  assert.deepEqual((await bill.json()).map(s=>s.proposal.kind),['payment','charge']);
  assert.equal(tables.office_links.proposal,null);
  const post=confirmed=>endpoint.POST(new Request('https://example.org/api/office',{method:'POST',
    body:JSON.stringify({id:'test',action:'ledger',source:'text',confirmed,kind:'payment',paymentMethod:'bank_reza',amount:'300',reference:'TX-۱۲۳'})}));
  assert.notEqual((await post(false)).status,204);
  assert.equal(entries.length,0);
  assert.equal((await post(true)).status,204);
  assert.equal(entries.length,1);
  assert.equal(entries[0].baisa,300000);
  assert.equal(entries[0].source_id,'text');
  assert.equal(entries[0].reference,'TX123');
  assert.equal(entries[0].receipt_digest,null);
  console.log('Historical billing sources read-only and explicit text-payment approval passed');
  console.log('Billing: Persian and English messages, quote, advance, OCR, confirmed totals and exclusions passed');
}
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
    if(payload.template.name==='office_manager_notification_fa') assert.equal(payload.template.components,undefined);
    else assert.equal(payload.template.components[0].parameters.length, 1);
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
  assert.equal(await api.notifyManager({...options,template:'office_manager_notification_fa'},'test','unused',undefined,undefined,42),true);
  assert.equal(calls,3);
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
  assert.equal(sent,1);
  await api.activateAlerts(options,7,true);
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
  attempts.set('activation-7-v2-manual',{...failed,error_code:'network'});
  await api.activateAlerts(options,7,true);
  assert.equal(sent,3);
  attempts.set('activation-7-v2-manual',failed);
  await api.activateAlerts(options,7);
  assert.equal(sent,3);
  await api.activateAlerts(options,7,true);
  assert.equal(sent,4);
  attempts.get('activation-7-v2-manual-r1').status='read';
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
  const alertMigration = readFileSync(new URL('../supabase_migration_office_alert_seen.sql', import.meta.url), 'utf8');
  await db.exec(alertMigration);
  await db.exec(alertMigration);
  await db.exec("insert into requests(id) values ('alert-test'); insert into office_alert_seen(request_id,alert_key) values ('alert-test','A'),('alert-test','B'); delete from office_alert_seen where request_id='alert-test' and alert_key='A'");
  assert.deepEqual((await db.query('select alert_key from office_alert_seen')).rows,[{alert_key:'B'}]);
  assert.equal((await db.query("select has_table_privilege('authenticated','office_alert_seen','select') as ok")).rows[0].ok,false);
  await db.exec("delete from requests where id='alert-test'");
  assert.equal((await db.query('select * from office_alert_seen')).rows.length,0);
  const tracking = readFileSync(new URL('../supabase_migration_office_tracking.sql', import.meta.url), 'utf8');
  await db.exec(tracking);
  await db.exec(tracking);
  await db.exec("insert into requests(id) values ('track-test'); insert into office_tracking(request_id,seen_at) values ('track-test',now()); delete from requests where id='track-test'");
  assert.equal((await db.query('select * from office_tracking')).rows.length,0);
  assert.equal((await db.query("select has_table_privilege('authenticated','office_tracking','select') as ok")).rows[0].ok,false);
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
  const workflow = readFileSync(new URL('../supabase_migration_office_workflow.sql', import.meta.url),'utf8');
  await db.exec(workflow);
  await db.exec(workflow);
  const merge = async (a,b) => (await db.query('select office_merge_steps($1,$2,$3) as plan',
    [JSON.stringify(a),JSON.stringify(b),'mid'])).rows[0].plan;
  const locked = {title:'manual',done:false,due:null,owner:'Ali',manual:true};
  const automatic = {title:'automatic',done:false,due:null,manual:false};
  const incoming = [locked,automatic,{title:'new'}].map(s=>({title:s.title,done:true,due:'2027-01-01'}));
  const merged = await merge([locked,automatic],incoming);
  assert.equal(merged[0].done,false);
  assert.equal(merged[0].owner,'Ali');
  assert.equal(merged[0].suggestion.done,true);
  assert.equal(merged[1].done,true);
  assert.equal(merged[1].due,'2027-01-01');
  assert.equal(merged[2].manual,false);
  assert.deepEqual(await merge(merged,[]),merged);
  assert.equal((await merge([{title:'manual',done:false}],incoming))[0].done,false);
  assert.deepEqual(await merge([automatic,automatic],[incoming[1]]),[automatic,automatic]);
  console.log('Protected, legacy, automatic and ambiguous workflow steps passed');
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
  const queueSQL=readFileSync(new URL('../supabase_migration_office_queue.sql',import.meta.url),'utf8');
  await db.exec(queueSQL);
  await db.exec(queueSQL);
  const mediaPage=(await db.query("select office_media_page(1,'all','') as page")).rows[0].page;
  assert.ok(Array.isArray(mediaPage.items)&&mediaPage.items.length<=25);
  const queue=(await db.query("select office_review_page(1,'all') as page")).rows[0].page;
  assert.ok(Array.isArray(queue.items) && queue.items.length<=25);
  const inbox=(await db.query("select office_inbox(array['91234567']) as summary")).rows[0].summary;
  assert.equal(inbox['91234567'].title,'Visa');
  assert.equal(inbox['91234567'].worth,'high');
  await db.exec('BEGIN');
  await db.query("update office_work set workflow=$1, steps='[]' where request_id=$2",[JSON.stringify({deadline:'2026-12-29'}),rid]);
  await db.exec(readFileSync(new URL('../supabase_migration_office_thread_deadline.sql',import.meta.url),'utf8'));
  const detail=(await db.query("select office_thread('91234567',array['next']) as page")).rows[0].page;
  assert.equal(detail.items.next.deadline,'2026-12-29');
  const finalDate=(await db.query("select office_inbox(array['91234567']) as summary")).rows[0].summary;
  assert.equal(finalDate['91234567'].due,'2026-12-29');
  await db.exec('ROLLBACK');
  assert.equal((await db.query('select count(*)::int n from office_links')).rows[0].n, 2);
  assert.equal((await db.query('select office_metrics() as stats')).rows[0].stats.waiting.length, 1);
  await db.exec('BEGIN');
  await db.query('update office_work set steps=$1,edited=true,workflow=$2 where request_id=$3',
    [JSON.stringify([locked,automatic]),JSON.stringify({lockNext:false,lockWorth:true,deadline:'2027-02-03'}),rid]);
  await db.exec("insert into whatsapp_messages(id,chat_key,chat_phone,sent_at,kind,office_claim) values('merge','91234567','96891234567',now()+interval '2 seconds','text',gen_random_uuid())");
  await db.query("select office_complete(office_claim,$1) from whatsapp_messages where id='merge'",
    [JSON.stringify({...result,action:'continue',requestId:rid,steps:incoming,worth:'free',next:'Follow up'})]);
  const applied = (await db.query('select * from office_work where request_id=$1',[rid])).rows[0];
  assert.equal(applied.steps[0].suggestion.message,'merge');
  assert.equal(applied.steps[0].done,false);
  assert.equal(applied.steps[1].done,true);
  assert.equal(applied.workflow.deadline,'2027-02-03');
  assert.equal(applied.worth,'high');
  assert.equal(applied.next_action,'Follow up');
  await db.exec('ROLLBACK');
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
  await db.exec(readFileSync(new URL('../supabase_migration_office_manager_reminder.sql',import.meta.url),'utf8'));
  await db.exec('BEGIN');
  const reserveReminder=async slot=>(await db.query("select office_reminder_claim(array['a','b','a'],$1) as n",[slot])).rows[0].n;
  assert.equal(await reserveReminder('one'),2);
  assert.equal(await reserveReminder('two'),0);
  await db.exec('ROLLBACK');
  await db.exec(workflow);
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
  await db.query('update office_work set workflow=$1 where request_id=$2',[JSON.stringify({deadline:'2020-01-02'}),rid]);
  const finalBatch=JSON.stringify([{id:rid,due:'2020-01-02'}]);
  assert.equal((await db.query("select office_reserve_alert($1,'final') n",[finalBatch])).rows[0].n,1);
  assert.equal((await db.query("select office_reserve_alert($1,'again') n",[finalBatch])).rows[0].n,0);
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
  await db.exec('begin');
  await db.query("update office_links set proposal=$1 where message_id='new'",[JSON.stringify({kind:'payment',medium:'text',amount:'300'})]);
  await db.query("insert into office_ledger(request_id,kind,baisa,reference,source_id,actor,payment_method) values ($1,'payment',300000,'TX123','new','manager','bank_reza')",[rid]);
  assert.equal(Number((await db.query('select amount from car_transactions')).rows[0].amount),300);
  await db.exec('rollback');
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
