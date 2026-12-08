const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const now = 1_800_000_000_000;
function makeRoute(q) {
  const source = fs.readFileSync('app/api/cabin/voice/route.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  const db = { from: () => ({ select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: { voice_q: q, status: 'active' }, error: null }; } }) };
  const deps = { 'next/server': { NextResponse: { json: (body, opts) => ({ body, status: opts.status }) } }, '@/lib/staffAuth': { isStaff: () => true }, '@/lib/supabaseAdmin': { supabaseAdmin: db } };
  const DateMock = class extends Date { static now() { return now; } };
  vm.runInNewContext(js, { exports: module.exports, module, require: p => deps[p] || {}, Date: DateMock });
  return after => module.exports.GET({ nextUrl: { searchParams: new URLSearchParams({ t: '12345678-1234-1234-1234-123456789012', ready: '0', after: String(after) }) } });
}

test('returns recent cancellations even if a later realtime voice advanced the cursor', async () => {
  const get = makeRoute([
    { n: now - 19000, s: '#voice-cancel', target: now - 19500 },
    { n: now - 1000, u: '/cabin/audio/old.mp3' },
    { n: now - 100, u: '/cabin/audio/new.mp3' },
    { n: now - 20000, s: '#voice-cancel', target: now - 20500 },
  ]);
  const result = await get(now - 500);
  assert.deepEqual(Array.from(result.body.items, x => x.n), [now - 19000, now - 100]);
});
