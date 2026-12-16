// Uses the same isolated PGlite install as check-voice-queue.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const { PGlite } = createRequire(new URL('../node_modules/voice-check/index.cjs', import.meta.url))('@electric-sql/pglite');
const db = new PGlite();
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const env = { OPENAI_API_KEY: 'private-test-value' };
let admin = false;
let runs = 0;
const modules = {
  '@/lib/auth-check': { requireSuperadmin: async () => ({ denied: admin ? null : new Response(null, { status: 403 }) }) },
  'next/server': { after: () => runs++ },
  '@/lib/whatsapp-media': {},
  './supabase': { supabase: { from(name) {
    assert.equal(name, 'whatsapp_sync');
    return {
      select(fields) { assert.equal(fields, 'voice_since,document_since,processing_revision'); return this; },
      eq(field, value) { this[field] = value; return this; },
      update(patch) { this.patch = patch; return this; },
      async single() {
        const { rows } = await db.query('select * from whatsapp_sync where id=$1',[this.id]);
        return { data: rows[0] };
      },
      async maybeSingle() {
        const { voice_since, document_since, processing_revision } = this.patch;
        const { rows } = await db.query('update whatsapp_sync set voice_since=$1, document_since=$2, processing_revision=$3 where id=$4 and processing_revision=$5 returning *',
          [voice_since, document_since, processing_revision, this.id, this.processing_revision]);
        return { data: rows[0] };
      },
    };
  } } },
};
function load(path) {
  const compiled = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const result = {};
  new Function('exports', 'require', 'process', compiled.outputText)(result, k => modules[k], {env});
  return result;
}
const settings = modules['@/lib/processing-settings'] = load('lib/processing-settings.ts');
const api = load('app/api/settings/whatsapp-processing/route.ts');
const put = (revision, voice, documents) => api.PUT({ json: async () => ({revision,voice,documents}) });
try {
  const sql = read('supabase_migration_whatsapp_sync.sql');
  await db.exec(sql.slice(sql.indexOf('CREATE TABLE IF NOT EXISTS public.whatsapp_sync'),sql.indexOf('ALTER TABLE public.whatsapp_messages')));
  const migration = read('supabase_migration_whatsapp_processing_settings.sql');
  await db.exec(migration);
  await db.exec("update whatsapp_sync set token_hash='preserved'");
  assert.equal((await api.GET()).status,403);
  assert.equal((await put(0,'now',null)).status,403);
  admin = true;
  assert.deepEqual(await (await api.GET()).json(), {voice:null,documents:null,revision:0,configured:true});
  assert.equal((await put(0,'2026-02-30T00:00:00.000Z',null)).status,400);
  assert.equal((await put(0,'now',undefined)).status,400);
  const date = '2026-12-16T08:30:00.000Z';
  const enabled = await (await put(0,date,null)).json();
  assert.equal(enabled.voice,date);
  assert.equal(enabled.documents,null);
  await db.exec(migration);
  assert.equal((await settings.activeStarts()).voice,date);
  assert.equal((await put(0,null,null)).status,409);
  const second = await (await put(1,enabled.voice,'now')).json();
  assert.equal(second.voice,date);
  assert.ok(Date.parse(second.documents));
  assert.equal((await put(2,null,null)).status,200);
  assert.equal(runs,2);
  assert.equal((await settings.activeStarts()).voice,null);
  assert.equal((await settings.activeStarts()).documents,null);
  assert.equal((await db.query('select token_hash from whatsapp_sync')).rows[0].token_hash,'preserved');
  delete env.OPENAI_API_KEY;
  assert.equal(await settings.activeStarts(),null);
  assert.equal((await (await api.GET()).json()).configured,false);
  console.log('Processing settings checks passed');
} finally {
  await db.close();
}
