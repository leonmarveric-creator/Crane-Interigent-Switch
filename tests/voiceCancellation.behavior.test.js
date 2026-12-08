const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoiceCancellation } = require('../lib/voiceCancellation');

test('cancel before voice arrives also blocks later duplicate delivery', () => {
  let now = 10000; const stopped = [];
  const cancellation = createVoiceCancellation(() => now, n => stopped.push(n));
  assert.equal(cancellation.cancel(10001), true);
  assert.equal(cancellation.has(10001), true);
  assert.equal(cancellation.has(10001), true);
  assert.deepEqual(stopped, [10001]);
  now += 31000; assert.equal(cancellation.has(10001), false);
});

test('cancellation only accepts recent positive safe-integer voice IDs', () => {
  const stopped = []; const c = createVoiceCancellation(() => 100000, n => stopped.push(n));
  for (const n of [null, 0, -1, 100.1, NaN, Infinity, 1, 106000]) assert.equal(c.cancel(n), false);
  assert.deepEqual(stopped, []);
  assert.equal(c.cancel(99000), true);
  assert.deepEqual(stopped, [99000]);
});
