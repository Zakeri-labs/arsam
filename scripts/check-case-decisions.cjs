// Run with node scripts/check-case-decisions.cjs. No database or network required.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ts = require('typescript');

function load(name, mocks = {}) {
  const source = readFileSync(join(__dirname, '../lib', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const api = {};
  new Function('exports', 'require', outputText)(api, key => mocks[key] ?? require(key));
  return api;
}

const phone = load('phone-key');
const office = load('office', { './phone-key': phone });
const now = Date.parse('2026-12-22T09:00:00+04:00');
const since = '2026-12-22T03:00:00Z';
const waiting = [{ key: '91234567', phone: '+96891234567', since }];
const plan = {
  edited: true, next_action: 'Call', worth: 'high', updated_at: since,
  steps: [{ title: 'Call', done: false, due: '2026-12-21' }],
};
const message = { chat_key: waiting[0].key, from_me: false, sent_at: since };
function row(id, work, msg) {
  return {
    id, phone: waiting[0].phone, queue_status: 'waiting', created_at: since,
    office_ledger: [], office_work: work,
    office_links: msg ? [{ message_id: id, whatsapp_messages: msg }] : [],
  };
}
const rows = [
  row('linked', plan, message),
  row('new', null),
  row('suggested', { ...plan, edited: false }),
  row('worthOnly', { ...plan, steps: [], next_action: '  ' }),
  row('outgoing', plan, { ...message, from_me: true }),
  row('older', plan, { ...message, sent_at: '2026-12-22T02:59:59Z' }),
  row('other', plan, { ...message, chat_key: '91234568' }),
  { ...row('closed', null, message), queue_status: 'completed' },
  { ...row('paid', plan), office_ledger: [{ kind: 'charge', baisa: 500 }, { kind: 'payment', baisa: 500 }] },
];
const query = { select: () => query, order: () => query, range: async () => ({ data: rows }) };
const { officeData } = load('office-data', {
  './phone-key': phone, './office': office,
  './supabase': { supabase: { from: () => query, rpc: async () => ({ data: { waiting } }) } },
  './blacklist': { getBlacklistKeys: async () => new Set(), isBlacklisted: () => false },
  './office-analysis': { officeConfig: async () => ({ options: {} }) },
});

async function check() {
  const data = await officeData();
  const result = office.prioritize(data.rows, waiting, 48, now);
  const byId = Object.fromEntries(result.tasks.map(t => [t.row.id, t]));
  assert.deepEqual(result.tasks.filter(t => t.reply).map(t => t.row.id), ['linked']);
  assert.equal(result.unassigned.length, 0);
  assert.equal(byId.linked.days, -1);
  assert.equal(byId.paid.balance, 0);
  for (const id of ['linked', 'closed', 'paid']) assert.equal(byId[id].needsDecision, false);
  for (const id of ['new', 'suggested', 'worthOnly']) assert.equal(byId[id].needsDecision, true);
  assert.ok(byId.older.score > byId.new.score);
  assert.equal(office.officeSearch('AR-۱۲٣ '),'ar-123');
  assert.equal(office.officeSearch('علي كيان'),'علیکیان');
  const unmatched = office.prioritize(data.rows.slice(1), waiting, 48, now);
  assert.deepEqual(unmatched.unassigned, waiting);
  assert.ok(unmatched.tasks.every(t => !t.reply));
  assert.ok(data.rows.every(r => r.office_links.every(link => !('whatsapp_messages' in link))));
  console.log('Case decisions and message routing passed');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
