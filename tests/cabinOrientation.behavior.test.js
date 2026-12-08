const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function particles() {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  const pc = $("ptc")');
  const end = source.indexOf('  /* ---------- 高速モード', start);
  assert.ok(start >= 0 && end > start);
  const script = ts.transpileModule(source.slice(start, end) + '\nthis.api = { startPtc, stopPtc };', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  let pending = [];
  const ctx = { trip: { dir: 'in' }, room: { fx: 'petal' }, window: {}, performance: { now: () => 100 }, Math,
    requestAnimationFrame: (fn) => { pending.push(fn); },
    $: () => ({ clientWidth: 100, clientHeight: 100, getContext: () => new Proxy({}, { get: () => () => {} }) }) };
  vm.runInNewContext(script, ctx);
  return { ...ctx.api, frame() { const batch = pending; pending = []; batch.forEach(fn => fn()); }, count: () => pending.length };
}

test('restarting particles before a pending frame does not create multiple animation loops', () => {
  const p = particles();
  p.startPtc(); p.stopPtc(); p.startPtc();
  p.frame();
  assert.equal(p.count(), 1);
  p.frame();
  assert.equal(p.count(), 1);
});

test('stopped particle animation remains stopped when an old frame arrives', () => {
  const p = particles();
  p.startPtc(); p.stopPtc(); p.frame();
  assert.equal(p.count(), 0);
});

test('orientation and resize events coalesce into one map resize', () => {
  const source = fs.readFileSync('components/cabin/CabinApp.tsx', 'utf8');
  const begin = source.indexOf('    let resizeTimer');
  const end = source.indexOf('    void tileCount()', begin);
  assert.ok(begin >= 0 && end > begin, 'resize handlers use a shared timer');
  const handlers = {};
  let pending = new Map(), next = 1, calls = 0;
  const script = ts.transpileModule(source.slice(begin, end), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(script, { window: { addEventListener: (type, fn) => { handlers[type] = fn; } },
    eng: { current: { resize: () => calls++ } },
    setTimeout: (fn) => { const id = next++; pending.set(id, fn); return id; },
    clearTimeout: (id) => pending.delete(id) });
  handlers.resize(); handlers.orientationchange(); handlers.resize();
  assert.equal(pending.size, 1);
  for (const fn of pending.values()) fn();
  assert.equal(calls, 1);
});
