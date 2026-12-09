const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/cabinVisualHarness');

test('disposing the music view cancels all pending drawing and delayed button updates', () => {
  const h = harness(); const view = h.np();
  h.get('#npFullBtn').onclick({ stopPropagation() {} });
  assert.equal(h.pendingFrames(), 1); assert.equal(h.pendingTimers(), 1);
  view.dispose(); view.dispose(); h.resetMetrics();
  assert.equal(h.pendingFrames(), 0); assert.equal(h.pendingTimers(), 0);
  h.step(3000); h.runTimers();
  assert.deepEqual([h.metrics.queries, h.metrics.writes, h.metrics.layouts], [0, 0, 0]);
});

test('disposing ASTRAEA cancels its rendering and commands queued behind a voice', () => {
  const h = harness(); let called = 0;
  const ai = h.ai({ voiceBusy: () => true, holo: () => called++ });
  ai.command({ c: 'holo', n: h.now() });
  assert.equal(h.pendingFrames(), 1); assert.equal(h.pendingTimers(), 1);
  ai.dispose(); ai.dispose(); h.resetMetrics();
  assert.equal(h.pendingFrames(), 0); assert.equal(h.pendingTimers(), 0);
  h.step(2000); h.runTimers();
  assert.equal(called, 0); assert.deepEqual(h.metrics.draws, {});
  assert.equal(h.audio[0].src, '');
});

test('a remote voice reply arriving after disposal cannot restart speech or update subtitles', async () => {
  const h = harness(); let reply;
  const ai = h.ai({ remote: () => true, send: () => new Promise(resolve => { reply = resolve; }) });
  ai.command({ c: 'unknown', n: h.now() });
  assert.equal(typeof reply, 'function');
  ai.dispose(); h.resetMetrics(); reply(true);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(h.metrics.writes, 0); assert.equal(h.pendingTimers(), 0);
  assert.equal(h.stage.classList.contains('ai-talk'), false);
});
