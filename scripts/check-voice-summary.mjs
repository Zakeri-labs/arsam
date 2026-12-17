// Offline test of the route, with deterministic storage and model responses.
import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const row = { id: 'one', kind: 'voice', chat_key: '1', sent_at: '2026-01-01',
  voice_text: 'A single voice transcript', voice_summary: null, voice_summary_started: null };
let denied = false, blocked = false, calls = 0, fail = false;
const deps = {
  activeStarts:async()=>({voice:'2026-02-15'}),
  requireAdmin: async () => denied ? new Response(null, {status:403}) : null,
  getBlacklistKeys: async () => new Set(blocked ? ['1'] : []),
  officeConfig: async () => ({since: '2026-02-01'}),
  clientIp: () => 'test', rateLimit: () => true, trackUsage: async () => {},
  supabase: { from() {
    const tests = [];
    let update;
    return {
      select() { return this; },
      update(values) { update = values; return this; },
      eq(k,v) { tests.push(() => row[k] === v); return this; },
      is(k,v) { return this.eq(k,v); },
      not(k,op,v) { tests.push(() => row[k] !== v); return this; },
      async maybeSingle() {
        if (!tests.every(test => test())) return {data:null};
        if (update) Object.assign(row,update);
        return {data:{...row}};
      },
      then(resolve,reject) { return this.maybeSingle().then(resolve,reject); },
    };
  } },
};
const api = {};
const worker = readFileSync(new URL('../lib/voice-summary.ts',import.meta.url),'utf8');
new Function('exports','require','process','fetch',ts.transpileModule(worker,{compilerOptions:{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
}}).outputText)(deps,()=>deps,{env:{OPENAI_API_KEY:'mock'}},(...args)=>mockFetch(...args));
const source = readFileSync(new URL('../app/api/whatsapp/voice/summary/route.ts',import.meta.url),'utf8');
const code = ts.transpileModule(source,{compilerOptions:{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,
}}).outputText;
new Function('exports','require','process','fetch',code)(api,()=>deps,{env:{OPENAI_API_KEY:'mock'}},
  mockFetch);
async function mockFetch(_,req) {
    calls++;
    const payload = JSON.parse(req.body);
    assert.equal(payload.input,row.voice_text);
    assert.equal(payload.store,false);
    if (fail) return new Response(null,{status:503});
    return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'brief'}]}]});
}
const run = (manual=false) => api.POST(new Request('https://example.org/',{method:'POST',
  headers:{'Content-Type':'application/json'},body:JSON.stringify({id:'one',manual})}));
denied=true;
assert.equal((await run()).status,403);
denied=false;
blocked=true;
assert.equal((await run()).status,404);
blocked=false;
assert.equal((await run()).status,409);
assert.equal(calls,0);
const results=await Promise.all([run(true),run(true)]);
assert.deepEqual(results.map(r=>r.status).sort(),[200,202]);
assert.deepEqual(await (await run()).json(),{summary:'brief'});
assert.equal(calls,1);
row.voice_summary=null;
row.sent_at='2026-03-01';
fail=true;
assert.equal((await run()).status,502);
assert.equal(row.voice_summary_started,null);
fail=false;
assert.equal((await run()).status,200);
assert.equal(calls,3);
console.log('Voice summary access, archive opt-in, concurrent requests, cache and recovery passed');

row.voice_summary=null;
row.sent_at='2026-02-10';
assert.equal((await deps.summarizeVoice('one',false)).status,204);
assert.equal(calls,3);
row.sent_at='2026-03-01';
fail=true;
assert.equal((await deps.summarizeVoice('one',false)).status,502);
assert.equal((await deps.summarizeVoice('one',false)).status,204);
assert.equal(calls,4);
console.log('Automatic summary cutoff and single attempt passed');
