const test = require('node:test');
const assert = require('node:assert/strict');
const { createVoiceCache } = require('../lib/remoteVoiceCache.js');

const buffer = (bytes) => ({ length: bytes / 4, numberOfChannels: 1 });

test('evicts decoded audio by byte size and least recent use, not only item count', async () => {
  const calls = [];
  const cache = createVoiceCache(async key => { calls.push(key); return buffer(8); }, { maxBytes: 16, maxEntries: 16 });
  const first = await cache.load('a'); await cache.load('b');
  assert.equal(await cache.load('a'), first);
  await cache.load('c');
  assert.equal(await cache.load('a'), first);
  await cache.load('b');
  assert.deepEqual(calls, ['a', 'b', 'c', 'b']);
});

test('oversized buffers play but are not retained', async () => {
  let calls = 0;
  const cache = createVoiceCache(async () => { calls++; return buffer(20); }, { maxBytes: 16, maxEntries: 16 });
  const playing = await cache.load('large');
  assert.equal(playing.length, 5);
  await cache.load('large');
  assert.equal(calls, 2);
  assert.equal(playing.length, 5);
});

test('coalesces concurrent requests without blocking a different sound', async () => {
  const pending = new Map(); const calls = [];
  const cache = createVoiceCache(key => { calls.push(key); return new Promise(resolve => pending.set(key, resolve)); }, { maxBytes: 100, maxEntries: 2 });
  const a = cache.load('a'), again = cache.load('a'), b = cache.load('b');
  await Promise.resolve(); assert.deepEqual(calls, ['a', 'b']);
  pending.get('b')(buffer(8)); assert.ok(await b);
  pending.get('a')(buffer(8)); assert.equal(await a, await again);
});

test('failed loads are retried, and entry count remains bounded', async () => {
  const calls = [];
  const cache = createVoiceCache(async key => { calls.push(key); if (key === 'bad' && calls.filter(v => v === 'bad').length === 1) throw Error('offline'); return buffer(4); }, { maxBytes: 100, maxEntries: 1 });
  assert.equal(await cache.load('bad'), null);
  assert.ok(await cache.load('bad'));
  await cache.load('other'); await cache.load('bad');
  assert.deepEqual(calls, ['bad', 'bad', 'other', 'bad']);
});
