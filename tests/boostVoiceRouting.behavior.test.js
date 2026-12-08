const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('every remote voice during BOOST uses the clearer louder voice path', () => {
  const src = fs.readFileSync('components/driver/DriverCabin.tsx', 'utf8');
  const match = src.match(/clear: \(u\) => ([^\n]+),/);
  assert.ok(match, 'remote voice processing callback exists');
  const ctx = { u: '/cabin/audio/ai/other.mp3', mRef: {current: {inBoost: () => true}}, voiceModeNow: 'off', voiceClear: () => false };
  assert.equal(vm.runInNewContext(match[1], ctx), true);
  ctx.mRef.current.inBoost = () => false;
  assert.equal(vm.runInNewContext(match[1], ctx), false);
  ctx.voiceClear = () => true;
  assert.equal(vm.runInNewContext(match[1], ctx), true);
});
