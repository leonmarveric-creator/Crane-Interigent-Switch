const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function resizeScenario({ lite, changed }) {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  function resize() {');
  const end = source.indexOf('\n  /* ---------- 待機中の手動ガイド', start);
  assert.ok(start >= 0 && end > start);
  const script = ts.transpileModule(source.slice(start, end) + '\nthis.resize = resize;', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const frames = [], calls = [];
  const stage = { dataset: { fit: changed ? 'wide' : 'tall' }, style: {}, classList: { contains: name => name === 'port' && !changed, toggle() {} } };
  const ctx = { disposed: false, stage, window: { innerWidth: 390, innerHeight: 844, __CAB_LITE: lite }, MAP: { invalidateSize: () => calls.push('invalidate'), panTo: () => calls.push('pan') }, requestAnimationFrame: fn => frames.push(fn), trip: {}, carLL: [1, 2], ptOn: false, npv: { relayout: () => calls.push('relayout') } };
  vm.runInNewContext(script, ctx);
  ctx.resize();
  return { calls, dispose: () => { ctx.disposed = true; }, runFrame: () => frames.splice(0).forEach(fn => fn()) };
}

test('phone orientation change waits for final layout and invalidates map once', () => {
  const s = resizeScenario({ lite: true, changed: true });
  assert.deepEqual(s.calls, []);
  s.runFrame();
  assert.deepEqual(s.calls, ['invalidate', 'pan', 'relayout']);
});

test('unchanged phone layout still invalidates immediately', () => {
  const s = resizeScenario({ lite: true, changed: false });
  assert.deepEqual(s.calls, ['invalidate']);
  s.runFrame();
  assert.deepEqual(s.calls, ['invalidate']);
});

test('tablet orientation keeps existing two layout passes', () => {
  const s = resizeScenario({ lite: false, changed: true });
  assert.deepEqual(s.calls, ['invalidate']);
  s.runFrame();
  assert.deepEqual(s.calls, ['invalidate', 'invalidate', 'pan', 'relayout']);
});

test('a removed phone cabin cannot resize its destroyed map in a queued frame', () => {
  const s = resizeScenario({ lite: true, changed: true });
  s.dispose(); s.runFrame();
  assert.deepEqual(s.calls, []);
});
