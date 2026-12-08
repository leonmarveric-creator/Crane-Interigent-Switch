const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const now = 1_800_000_000_000;
const trip = '12345678-1234-1234-1234-123456789012';
function setup({ staff = true, initial = null, status = 'active', race = false, alwaysRace = false } = {}) {
  let q = initial, writes = 0, reads = 0, raced = false;
  const db = { from() { let next, expected, filters = {};
    return {
      select() { return this; }, update(v) { next = v; return this; },
      eq(k, v) { if (k === 'voice_q') expected = JSON.parse(v); else filters[k] = v; return this; },
      is(k, v) { if (k === 'voice_q') expected = v; return this; },
      async maybeSingle() {
        if (!next) { reads++; const snap = structuredClone(q); if ((race && !raced) || alwaysRace) { raced = true; q = [{ n: now - reads, u: '/cabin/audio/other.mp3', s: '' }]; } return { data: { status, voice_q: snap }, error: null }; }
        writes++;
        if (filters.status !== 'active' || status !== 'active' || JSON.stringify(expected) !== JSON.stringify(q)) return { data: null, error: null };
        q = structuredClone(next.voice_q); return { data: { voice_q: q }, error: null };
      }
    };
  }};
  const source = fs.readFileSync('app/api/cabin/state/route.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  const deps = {
    'next/server': { NextResponse: { json: (body, opts) => ({ body, status: opts.status }) } },
    '@/lib/staffAuth': { isStaff: () => staff }, '@/lib/supabaseAdmin': { supabaseAdmin: db },
  };
  const DateMock = class extends Date { static now() { return now; } };
  vm.runInNewContext(js, { exports: module.exports, module, require: p => deps[p] || {}, Date: DateMock, structuredClone, console });
  return { post: body => module.exports.POST({ json: async () => body }), state: () => ({ q, writes, reads }) };
}

test('cancel_voice is staff-only and validates trip and recent numeric target', async () => {
  assert.equal((await setup({ staff: false }).post({ op: 'cancel_voice', trip, target: now })).status, 401);
  for (const target of [null, '1800000000000', 0, 1, now - 30001, now + 5001, now + 0.1, Number.MAX_SAFE_INTEGER + 1]) {
    const s = setup(); assert.equal((await s.post({ op: 'cancel_voice', trip, target })).body.ok, false); assert.equal(s.state().writes, 0);
  }
  const s = setup(); assert.equal((await s.post({ op: 'cancel_voice', trip: '----bad----', target: now })).body.ok, false); assert.equal(s.state().writes, 0);
});

test('cancel_voice appends a unique marker while keeping recent queue and requires active trip', async () => {
  const s = setup({ initial: [{ n: now, u: '/cabin/audio/a.mp3', s: '' }] });
  const r = await s.post({ op: 'cancel_voice', trip, target: now });
  assert.equal(r.body.ok, true); assert.equal(r.body.n, now + 1);
  assert.equal(s.state().q.length, 2); assert.deepEqual(s.state().q[1], { n: now + 1, s: '#voice-cancel', target: now });
  const ended = setup({ status: 'ended' }); assert.equal((await ended.post({ op: 'cancel_voice', trip, target: now })).body.ok, false); assert.equal(ended.state().writes, 0);
});

test('say and cancel both retry if a concurrent queue update wins', async () => {
  for (const body of [{ op: 'cancel_voice', trip, target: now - 10 }, { op: 'say', trip, u: '/cabin/audio/a.mp3' }]) {
    const s = setup({ race: true }); const r = await s.post(body);
    assert.equal(r.body.ok, true); assert.equal(s.state().reads, 2); assert.equal(s.state().writes, 2);
    assert.equal(s.state().q[0].u, '/cabin/audio/other.mp3'); assert.equal(s.state().q.length, 2);
  }
});

test('queue retains only the newest eight entries including the cancellation', async () => {
  const initial = Array.from({ length: 8 }, (_, i) => ({ n: now - 8 + i, u: `/cabin/audio/${i}.mp3`, s: '' }));
  const s = setup({ initial });
  assert.equal((await s.post({ op: 'cancel_voice', trip, target: now - 8 })).body.ok, true);
  const q = s.state().q;
  assert.equal(q.length, 8); assert.equal(q[0].n, now - 7); assert.equal(q[7].target, now - 8);
});

test('repeated concurrent writes return an error instead of overwriting a queue', async () => {
  const s = setup({ alwaysRace: true });
  const r = await s.post({ op: 'cancel_voice', trip, target: now });
  assert.equal(r.body.ok, false); assert.equal(r.body.error, 'VOICE_CONFLICT');
  assert.equal(s.state().writes, 4); assert.equal(s.state().q[0].u, '/cabin/audio/other.mp3');
});
