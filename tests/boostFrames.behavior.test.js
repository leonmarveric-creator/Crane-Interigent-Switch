const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup() {
  let id = 0, hidden = false, background = false, draws = 0;
  const frames = new Map(), timers = new Map(), listeners = new Set();
  const context = {
    exports: {}, document: { get hidden() { return hidden; }, addEventListener(_type, fn) { listeners.add(fn); }, removeEventListener(_type, fn) { listeners.delete(fn); } },
    requestAnimationFrame(fn) { frames.set(++id, fn); return id; }, cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn) { timers.set(++id, fn); return id; }, clearTimeout(id) { timers.delete(id); },
  };
  const source = fs.readFileSync('components/cabin/boostFrames.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  const loop = context.exports.createBoostFrames(() => background, () => { draws++; });
  const step = map => { const items = [...map.values()]; map.clear(); items.forEach(fn => fn()); };
  return { loop, counts: () => [frames.size, timers.size, listeners.size, draws], frame: () => step(frames), timer: () => step(timers), hidden(value) { hidden = value; listeners.forEach(fn => fn()); }, background(value) { background = value; } };
}

test('hidden document pauses RAF and resumes on visibility change', () => {
  const s = setup(); s.loop.start(); s.frame(); assert.deepEqual(s.counts(), [1, 0, 1, 1]);
  s.hidden(true); assert.deepEqual(s.counts(), [0, 0, 1, 1]);
  s.hidden(false); s.frame(); assert.deepEqual(s.counts(), [1, 0, 1, 2]);
  s.loop.stop(); assert.deepEqual(s.counts(), [0, 0, 0, 2]);
});

test('covered view uses one wakeup and stops all work on cleanup', () => {
  const s = setup(); s.loop.start(); s.background(true); s.frame(); assert.deepEqual(s.counts(), [0, 1, 1, 0]);
  s.timer(); assert.deepEqual(s.counts(), [0, 1, 1, 0]);
  s.background(false); s.timer(); s.frame(); assert.deepEqual(s.counts(), [1, 0, 1, 1]);
  s.background(true); s.frame(); s.loop.stop(); assert.deepEqual(s.counts(), [0, 0, 0, 1]);
});
