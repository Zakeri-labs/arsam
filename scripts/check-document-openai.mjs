// Isolated test of the request and response. Never read real credentials.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
let pending, file, body, response, saved, live = true, calls = 0;
const env = {};
const db = {
  rpc() {
    const data = pending;
    pending = null;
    return { maybeSingle: () => ({ data }) };
  },
  storage: { from: () => ({ download: () => ({ data: file }) }) },
  from: () => ({
    select() { return this; },
    eq() { return this; },
    is() { return this; },
    maybeSingle() { return { data: live ? { id: 1 } : null }; },
    update(values) { saved = values; return this; },
  }),
};
const modules = {
  './office-usage': { trackUsage: async () => {} },
  zod: require('zod'), './supabase': { supabase: db },
  './whatsapp': { MEDIA_BUCKET: 'whatsapp-media' },
  './processing-settings': { activeStarts: async () => ({ documents: '2026-01-01' }) },
};
function load(name) {
  const file = readFileSync(new URL('../lib/' + name + '.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(file, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } });
  const exports = {};
  new Function('exports', 'require', 'process', 'fetch', outputText)(
    exports, key => modules[key], { env }, async (url, opts) => {
      calls++;
      body = JSON.parse(opts.body);
      return Response.json(response);
    });
  return exports;
}
const fields = modules['./document-fields'] = load('document-fields');
const { drainDocuments } = load('document-analysis');
const run = (extension = 'jpg') => {
  pending = { claim_id: 'test', object_path: 'wa/2026-12/private.' + extension };
  return drainDocuments(Date.now() + 50000);
};
const receipt = Object.fromEntries(Object.keys(fields.documentLabels).map(k => [k, null]));
Object.assign(receipt, { kind: 'receipt', summary: 'رسید آزمایشی', amount: '200.500', currency: 'OMR' });
const output = obj => ({ status: 'completed', output: [{ type: 'message', content: [
  { type: 'output_text', text: JSON.stringify(obj) },
] }] });
response = output(receipt);
file = new Blob([Buffer.from('ffd8ff00','hex')]);
await run();
assert.equal(calls,0);
env.OPENAI_API_KEY = 'test';
assert.equal(await run(),true);
assert.equal(body.store,false);
assert.equal(body.input[0].content[0].type,'input_image');
assert.equal(body.text.format.strict,true);
assert.deepEqual(saved.document_result, receipt);
const invoice={...receipt,kind:'invoice',number:'INV-29',summary:'فاکتور چهار تایر'};
response=output(invoice);
file = new Blob(['%PDF-test']);
assert.equal(await run('pdf'),true);
assert.deepEqual(saved.document_result, invoice);
assert.match(body.instructions,/never proves available stock/);
assert.equal(body.input[0].content[0].filename,'document.pdf');
assert.equal(body.input[0].content[0].type,'input_file');
saved = null;
response = output({ ...receipt, amount: 200 });
assert.equal(await run('pdf'), false);
response = { status: 'incomplete' };
assert.equal(await run('pdf'), false);
assert.deepEqual(saved,{document_error:'output'});
live = false;
await run('pdf');
live = true;
file = new Blob(['invalid']);
assert.equal(await run(), false);
assert.equal(calls,4);
response=output(invoice);
file=new Blob(['%PDF-',new Uint8Array(11917962)]);
assert.equal(await run('pdf'),true);
assert.equal(saved.document_result.kind,'invoice');
file=new Blob(['%PDF-',new Uint8Array(16000000)]);
assert.equal(await run('pdf'),false);
assert.deepEqual(saved,{document_error:'size'});
assert.equal(calls,5);
console.log('Document schema, file validation, deletion and OpenAI request checks passed');

modules['./phone-key']=load('phone-key');
modules['./office']=load('office');
const {caseEvidence,proofForStep,needsHumanCheck}=load('office-evidence');
const linked=(id,doc,extra={})=>({message_id:id,dismissed:false,whatsapp_messages:{
  sent_at:'2026-12-01T00:00:00Z',kind:'image',from_me:false,document_result:doc,...extra,
}});
const slip=linked('slip',{...receipt,reference:'TX-۱۲۳'});
const bill=linked('bill',invoice);
const stock=linked('statement',null,{kind:'text',body:'تایر در انبار موجود نیست'});
const ledger=[{kind:'payment',reference:'TX123',baisa:200500,source_id:null},
  {kind:'charge',reference:'INV29',baisa:220000,source_id:null}];
const evidence=caseEvidence('A',[slip,bill,stock,linked('out',receipt,{from_me:true}),linked('pending',null)],ledger);
assert.equal(evidence.unprocessed,1);
assert.equal(evidence.inventory.length,1);
assert.equal(evidence.proofs.length,2);
assert.equal(evidence.proofs[0].comparison,'matched');
assert.equal(evidence.proofs[1].comparison,'different');
assert.equal(proofForStep('بررسی رسید',evidence.proofs).id,'slip');
assert.equal(proofForStep('بررسی فاکتور',evidence.proofs),undefined);
bill.insight={documentCheck:{caseId:'A',decision:'confirmed'}};
const confirmed=caseEvidence('A',[bill],[]).proofs;
assert.equal(proofForStep('بررسی فاکتور',confirmed).id,'bill');
assert.equal(proofForStep('بررسی صحت فاکتور و موجودی تایر',confirmed),undefined);
assert.equal(proofForStep('بررسی فاکتور',[...confirmed,...confirmed]),undefined);
assert.equal(caseEvidence('B',[bill],[]).proofs[0].checked,undefined);
assert.equal(offer('ریال'),undefined);
function offer(currency){
  return proofForStep('بررسی رسید',caseEvidence('A',[linked('x',{...receipt,currency,reference:'TX123'})],ledger).proofs);
}
assert.equal(caseEvidence('A',[slip],null).proofs[0].comparison,'unavailable');
assert.equal(needsHumanCheck('بررسی موجودی تایر'),true);
assert.equal(needsHumanCheck('تأیید واریز'),true);
console.log('Case-scoped invoice and receipt comparison, inventory and confirmation checks passed');

const officeBill=linked('office',{...invoice,number:'AR-۰۰۰۰۲۹'});
const comment=linked('voice',null,{kind:'voice',voice_text:'فاکتور AR-000029 صادر شد',from_me:true});
const local=caseEvidence('A',[officeBill,comment],[],{number:'AR-000029',total:200500}).proofs[0];
assert.equal(local.localInvoice,true);
assert.equal(local.comparison,'matched');
assert.equal(local.quotes[0].id,'voice');
