const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function setup() {
  let starts = 0;
  const context = { exports: {} };
  const source = fs.readFileSync('components/cabin/boostTransit.ts', 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, context);
  return { controller: context.exports.createDeferredBoost(() => { starts++; }), starts: () => starts };
}
test('bridge entry while train guide is open starts BOOST after guide closes only while still on bridge', () => {
  const s = setup(); s.controller.start(true); assert.equal(s.starts(), 0);
  s.controller.resume(true); assert.equal(s.starts(), 1);
  s.controller.resume(true); assert.equal(s.starts(), 1);
});
test('bridge exit or trip reset clears deferred BOOST', () => {
  const s = setup(); s.controller.start(true); s.controller.clear(); s.controller.resume(false); assert.equal(s.starts(), 0);
  s.controller.start(true); s.controller.resume(false); assert.equal(s.starts(), 0);
  s.controller.resume(true); assert.equal(s.starts(), 0);
});
test('normal bridge entry starts immediately', () => {
  const s = setup(); s.controller.start(false); assert.equal(s.starts(), 1);
});
