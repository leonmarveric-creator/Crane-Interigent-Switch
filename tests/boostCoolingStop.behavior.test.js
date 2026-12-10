const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup() {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.lastIndexOf('\n', source.indexOf('  function boostOff()'));
  // Include the frame owner if present, as well as the actual reset function.
  const owner = source.lastIndexOf('  let coolFrame', start);
  const end = source.indexOf('  /* ---------- デモ走行', start);
  const code = source.slice(owner >= 0 ? owner : start, end);
  let now = 0, next = 0, updates = 0;
  const frames = new Map(), delayed = [];
  const el = { classList: { remove() {}, add() {}, toggle() { updates++; } }, setAttribute() { updates++; } };
  const ctx = {
    bxOpen: false, boostLive: true, boostEndAt: 0, bxEnded: false, timers: [], chg: null, boostFrames: { stop() {} }, deferredBoost: { clear() {} },
    root: { querySelectorAll: () => [] }, $: () => el, sfx() {}, ai: { event() {} }, setText() { updates++; },
    performance: { now: () => now }, Date, Math, warpK: 1, warpOn: true,
    requestAnimationFrame(fn) { const id = ++next; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    T_(_ms, fn) { delayed.push(fn); }, clearTimeout() {}, setTimeout() {},
    BOOST_INIT: {}, prepTok: 0, prepSt: 0, prepT: 0, flipMode() {}, say() {}, T: {}, BRIDGE: {},
  };
  const js = ts.transpileModule(code + '\nthis.off = boostOff; this.reset = boostReset;', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(js, ctx);
  return {
    off: ctx.off, reset: ctx.reset, pending: () => frames.size, updates: () => updates,
    step() { now += 16; const run = [...frames.values()]; frames.clear(); run.forEach(fn => fn()); },
  };
}

test('stopping a trip during BOOST cooldown cancels its pending animation', () => {
  const s = setup(); s.off(); assert.equal(s.pending(), 1); s.reset();
  const updates = s.updates();
  for (let i = 0; i < 200; i++) s.step();
  assert.equal(s.pending(), 0); assert.equal(s.updates(), updates);
});

test('cooldown terminates by its own duration even when completion timers are cleared', () => {
  const s = setup(); s.off();
  for (let i = 0; i < 200; i++) s.step();
  assert.equal(s.pending(), 0);
  const updates = s.updates(); s.step(); assert.equal(s.updates(), updates);
});
