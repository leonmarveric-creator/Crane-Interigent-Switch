const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function tracking(lite, hidden = false) {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  let anim = 0;');
  const end = source.indexOf('  function feed(', start);
  assert.ok(start >= 0 && end > start);
  const script = ts.transpileModule(source.slice(start, end) + '\nthis.moveCar = moveCar;', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const pans = [], markers = [], frames = [];
  const ctx = { carLL: [34, 135], car: { setLatLng: p => markers.push(Array.from(p)) }, performance: { now: () => 0 }, window: { __CAB_LITE: lite, __CAB_BG: hidden }, dist: () => 0, root: { querySelector: () => null }, MAP: { panTo: (p, options) => pans.push({ p: Array.from(p), animate: options.animate, duration: options.duration }) }, requestAnimationFrame: fn => frames.push(fn) };
  vm.runInNewContext(script, ctx);
  ctx.moveCar([34.01, 135.01]);
  return { pans, markers, frames, position: ctx.carLL };
}

test('phone tracking updates the car and follows GPS without a continuous map animation', () => {
  const result = tracking(true);
  assert.deepEqual(result.markers, [[34.01, 135.01]]);
  assert.deepEqual(result.pans, [{ p: [34.01, 135.01], animate: false, duration: 0.8 }]);
  assert.equal(result.frames.length, 0);
});

test('tablet retains animated tracking', () => {
  const result = tracking(false);
  assert.deepEqual(result.pans, [{ p: [34.01, 135.01], animate: true, duration: 0.8 }]);
  assert.equal(result.frames.length, 1);
});

test('hidden phone records its latest position without drawing the map', () => {
  const result = tracking(true, true);
  assert.deepEqual(result.position, [34.01, 135.01]);
  assert.equal(result.pans.length, 0);
  assert.equal(result.markers.length, 0);
});
