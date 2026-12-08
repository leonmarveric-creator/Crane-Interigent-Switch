const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function composerFor(quality, xs = false, safe = false) {
  const html = fs.readFileSync('public/cabin/air/depart.html', 'utf8');
  const match = html.match(/let comp=null;if\([^\n]+/);
  assert.ok(match, 'departure scene sets up its composer');
  let composers = 0;
  class EffectComposer { constructor() { composers++; } addPass() {} }
  class RenderPass {}
  class UnrealBloomPass {}
  class Vector2 {}
  const ctx = { window: { __HQ: quality, __XS: xs, __SAFE: safe }, THREE: { EffectComposer, RenderPass, UnrealBloomPass, Vector2 }, R: {}, scene: {}, cam: {} };
  vm.runInNewContext(match[0] + '\nthis.composer = comp;', ctx);
  return { composers, composer: ctx.composer, html };
}

test('phone ultra-light and safe departure avoid allocating bloom buffers from the start', () => {
  for (const args of [['ul', true, false], ['ul', false, false], ['std', false, true]]) {
    const result = composerFor(...args);
    assert.equal(result.composers, 0, `quality=${args[0]} xs=${args[1]} safe=${args[2]}`);
    assert.equal(result.composer, null);
  }
});

test('standard and light tablet departure retain the existing bloom scene', () => {
  for (const quality of ['std', 'lite']) {
    const result = composerFor(quality);
    assert.equal(result.composers, 1);
    assert.ok(result.composer);
    assert.match(result.html, /if\(comp\)comp\.render\(\);else R\.render\(scene,cam\)/);
  }
});
