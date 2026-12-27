// Offline checks. No customer audio, credentials or network access required.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../lib/voice-transcription.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
} });
const job = { claim_id: 'test', object_path: 'wa/2026-12/sample.opus', requested_language: 'fa' };
let next, existing = true, saved, calls = 0, payload, fail = false;
const db = {
  rpc(name) {
    assert.equal(name, 'claim_whatsapp_voice');
    const data = next;
    next = null;
    return { maybeSingle: () => ({ data }) };
  },
  storage: { from: () => ({ download: () => ({ data: new Blob(['OggS-test']) }) }) },
  from: () => ({
    select() { return this; },
    eq() { return this; },
    maybeSingle() { return { data: existing ? { id: 1 } : null }; },
    update(values) { saved = values; return this; },
  }),
};
const api = {};
const env = {};
const fetchMock = async (url, options) => {
  calls++;
  payload = { url, options };
  return fail ? Response.json({}, { status: 429 }) : Response.json({ text: ' سلام ' });
};
new Function('exports', 'require', 'process', 'fetch', 'console', outputText)(
  api, () => ({ trackUsage:async()=>{},supabase: db, MEDIA_BUCKET: 'whatsapp-media', activeStarts: async () => ({ voice: '2026-01-01' }) }),
  { env }, fetchMock, { error() {} },
);
const run = () => api.drainVoices(Date.now() + 50000);
next = job;
await run();
assert.equal(next, job);
env.OPENAI_API_KEY = 'test-only';
assert.equal(await run(), true);
assert.equal(calls, 1);
assert.equal(payload.url, 'https://api.openai.com/v1/audio/transcriptions');
assert.equal(payload.options.headers.Authorization, 'Bearer test-only');
assert.equal(payload.options.body.get('model'), 'gpt-transcribe');
assert.equal(payload.options.body.get('file').name, 'voice.ogg');
assert.deepEqual(payload.options.body.getAll('languages[]'), ['fa']);
assert.equal(payload.options.body.has('prompt'),false);
assert.equal(saved.voice_text, 'سلام');
saved = null;
existing = false;
next = job;
await run();
assert.equal(calls, 1);
existing = true;
fail = true;
next = { ...job, requested_language: 'auto' };
assert.equal(await run(), false);
assert.equal(payload.options.body.has('language'), false);
assert.deepEqual(saved,{voice_error:'HTTP 429'});
assert.equal(calls, 2);
console.log('OpenAI voice request, deletion, retry and persistence checks passed');
