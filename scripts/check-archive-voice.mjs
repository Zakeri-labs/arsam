// Test single-message archive transcription without credentials or customer media.
import {z} from 'zod';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = ts.transpileModule(readFileSync(new URL('../lib/voice-transcription.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const old = { id: 'one', chat_key: '1', kind: 'voice', sent_at: '2025', media_path: 'wa/2025-10/a.ogg',
  voice_text: null, voice_claim: null };
const rows = [old, {...old, id: 'other'}, {...old, id: 'blocked', chat_key:'2'}, {...old, id:'new', sent_at:'2027'}];
let calls = 0;
const supabase = {
  storage: { from: () => ({ download: async () => ({ data: new Blob(['OggS']) }) }) },
  from: () => {
    let update;
    const predicates = [];
    const builder = {
      select() { return this; },
      update(values) { update = values; return this; },
      eq(k, v) { predicates.push(r => r[k] === v); return this; },
      is(k, v) { return this.eq(k, v); },
      gte(k,v) { predicates.push(r=>Date.parse(r[k])>=Date.parse(v)); return this; },
      order() {return this;},
      not(k,op,v) {predicates.push(r=>r[k]!==v);return this;},
      limit(n) {return {data:rows.filter(r=>predicates.every(p=>p(r))).slice(0,n)};},
      lt(k, v) { predicates.push(r => Date.parse(r[k]) < Date.parse(v)); return this; },
      or(condition) {
        assert.match(condition, /^voice_claim[.]is[.]null,voice_retry_at[.]lte[.]/);
        predicates.push(r => !r.voice_claim || Date.parse(r.voice_retry_at) <= Date.now());
        return this;
      },
      async maybeSingle() {
        const row = rows.find(r => predicates.every(p => p(r)));
        if (row && update) Object.assign(row, update);
        return {data: row ? {...row} : null};
      },
      then(resolve, reject) { return this.maybeSingle().then(resolve, reject); },
    };
    return builder;
  },
};
const api = {};
const dependencies = {supabase, activeStarts:async()=>({voice:'2026'}), getBlacklistKeys:async()=>new Set(['2']),
  trackUsage: async()=>{}};
new Function('exports','require','process','fetch',code)(api,()=>dependencies,{env:{OPENAI_API_KEY:'mock'}},
  async () => { calls++; return Response.json({text:'sample'}); });
const run = id => api.transcribeArchive(id, 'auto');
for (const id of ['blocked','new','missing']) assert.equal((await run(id)).status,404);
assert.equal(calls,0);
const results = await Promise.all([run('one'),run('one')]);
assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
assert.equal(old.voice_text,'sample');
assert.equal(old.voice_claim,null);
assert.equal((await (await run('one')).json()).transcript,'sample');
assert.equal(calls,1);
assert(rows.slice(1).every(r => r.voice_text === null));
console.log('Archive selection, duplicate protection, exclusions and transcript persistence passed');

const archive = {};
const listing = ts.transpileModule(readFileSync(new URL('../app/api/whatsapp/voice/archive/route.ts', import.meta.url),'utf8'), {
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
}).outputText;
let denied = true;
new Function('exports','require',listing)(archive,()=>({...dependencies,z,requireAdmin:async()=>denied?new Response(null,{status:403}):null}));
const list = (chat='1',from='2025-01-02',to=from)=>archive.GET(new Request('https://example.org/?'+new URLSearchParams({chat,from,to})));
assert.equal((await list()).status,403);
denied=false;
assert.equal((await list('2')).status,404);
assert.equal((await list('1','2025-02-30')).status,400);
assert.equal((await list('1','2025-02-15','2025-01-02')).status,400);
for (const [id,sent_at] of Object.entries({early:'2025-01-01T19:59:59Z',first:'2025-01-01T20:00:00Z',last:'2025-01-02T19:59:59Z',late:'2025-01-02T20:00:00Z'}))
  rows.push({...rows[1],id,sent_at});
rows.push({...rows.at(-2),id:'foreign',chat_key:'3'}, {...rows.at(-2),id:'missing-file',media_path:null});
assert.deepEqual((await (await list()).json()).rows.map(r=>r.id),['first','last']);
assert.equal(calls,1);
console.log('Archive listing is read-only, scoped by chat, permissions, available media and Oman dates');
