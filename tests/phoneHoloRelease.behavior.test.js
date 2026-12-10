const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');

function exercise(phone) {
  const source = fs.readFileSync('components/cabin/cabinHolo.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const events = [], timers = [];
  const frame = { classList: { add() {}, remove() {}, contains() { return false; } }, setAttribute() {} };
  const window = { __CAB_LITE: phone, addEventListener() {}, removeEventListener() {} }; window.parent = window;
  const context = { exports: {}, window, location: { origin: 'https://example.test' },
    document: { createElement: () => frame, documentElement: { classList: { toggle() {} } } },
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
    require(name) { if (name.includes('cabinSafe')) return { fxSafeInit() {}, fxRun() {}, fxMark() {}, fxSafe: () => false, freeFrame: () => events.push('free') };
      if (name.includes('cabinFxLog')) return { fxLogStart() {}, fxLogEnd() {} };
      return { HOLO_PAGE: '/holo', HOLO_LEN_MS: 46000, isHoloSfx: () => false, isHoloVoice: () => false }; } };
  vm.runInNewContext(js, context);
  const holo = context.exports.createHolo({ host: () => ({ appendChild() {} }), say() {}, sfx() {}, onEnd() { events.push('end'); } });
  assert.equal(holo.start({ room: 'spring', lang: 'ja', ac: 'cool', eta: null }), true);
  holo.stop(); return { events, timers };
}
test('phone releases the old 3D frame before announcing completion', () => {
  const { events } = exercise(true); assert.deepEqual(events, ['free', 'end']);
});
test('iPad retains its fade before the old 3D frame is released', () => {
  const { events, timers } = exercise(false); assert.deepEqual(events, ['end']);
  timers.find(t => t.ms === 700).fn(); assert.deepEqual(events, ['end', 'free']);
});
