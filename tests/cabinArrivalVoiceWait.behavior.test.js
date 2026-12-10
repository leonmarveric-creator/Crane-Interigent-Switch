const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/cabinVisualHarness');
const flush = () => new Promise(setImmediate);
function setup() {
  const h = harness(), sent = [];
  const state = { tripId: 'first', dir: 'out', placeKey: 'rinku', started: 15 * 3600e3, lang: 'en', wa: false, weather: null };
  let occupied = true;
  const ai = h.ai({ state: () => state, quiet: () => false, humor: () => false, remote: () => true,
    send: async url => { sent.push(url); return true; }, ac: () => null,
    voiceBusy: () => occupied, hasCheckin: () => true });
  return { h, ai, sent, state, free: () => { occupied = false; } };
}
async function tick(h, ms) { h.step(ms); h.runTimers(); await flush(); }
test('arrival dialogue waits for an occupied narration channel and then plays once', async () => {
  const x = setup(); x.ai.event('arrive'); await tick(x.h, 7000);
  assert.deepEqual(x.sent, [], 'arrival must not interrupt another scene');
  x.free(); await tick(x.h, 500);
  assert.equal(x.sent.length, 1, 'first arrival line plays after the channel becomes free');
});
for (const cancel of ['reset', 'dispose', 'trip']) test(`arrival waiting for narration is cancelled by ${cancel}`, async () => {
  const x = setup(); x.ai.event('arrive'); await tick(x.h, 7000);
  if (cancel === 'trip') x.state.tripId = 'second'; else x.ai[cancel]();
  x.free(); await tick(x.h, 500);
  assert.deepEqual(x.sent, [], 'old trip dialogue must not resume');
});
test('arrival waiting does not block the pending arrival scene from starting', async () => {
  const x = setup(); x.ai.event('arrive'); await tick(x.h, 7000);
  assert.equal(x.ai.busy(), false, 'waiting speech must not hold the audio channel');
  assert.equal(x.ai.waiting(), false, 'the visual scene must be allowed to start');
  x.free(); await tick(x.h, 500);
  assert.equal(x.sent.length, 1, 'dialogue continues after the scene finishes');
});
test('arrival stays pending until its final voice ends and ignores repeated events', async () => {
  const x = setup(); x.ai.event('arrive'); x.ai.event('arrive');
  assert.equal(x.ai.arrivalPending(), true);
  await tick(x.h, 7000); assert.equal(x.ai.arrivalPending(), true);
  x.free(); await tick(x.h, 500); assert.equal(x.sent.length, 1);
  assert.equal(x.ai.arrivalPending(), true);
  x.h.audio[0].onended(); await flush();
  assert.equal(x.ai.arrivalPending(), false);
  x.ai.event('arrive'); await tick(x.h, 7000);
  assert.equal(x.sent.length, 1, 'repeated arrival events must not repeat the farewell');
});
for (const cancel of ['reset', 'dispose', 'trip']) test(`pending arrival status clears after ${cancel}`, async () => {
  const x = setup(); x.ai.event('arrive'); await tick(x.h, 7000);
  if (cancel === 'trip') { x.state.tripId = 'second'; await tick(x.h, 500); } else x.ai[cancel]();
  assert.equal(x.ai.arrivalPending(), false);
});
test('forced departure waits until another narration ends, then retries without duplication', async () => {
  const x = setup(); x.state.dir = 'in'; x.state.started = -10000;
  x.ai.tick(); await flush(); assert.deepEqual(x.sent, []);
  x.free(); x.ai.tick(); await flush(); assert.equal(x.sent.length, 1);
  x.ai.tick(); await flush(); assert.equal(x.sent.length, 1);
});
test('arrival waiting expires after thirty minutes if the narration channel stays stuck', async () => {
  const x = setup(); x.ai.event('arrive'); await tick(x.h, 7000);
  assert.equal(x.ai.arrivalPending(), true);
  await tick(x.h, 30 * 60 * 1000);
  assert.equal(x.ai.arrivalPending(), false);
  x.free(); await tick(x.h, 500);
  assert.deepEqual(x.sent, [], 'expired arrival must not speak later');
});
test('long arrival voice plays its full duration and stops only when its watchdog expires', async () => {
  const x = setup(); x.free(); x.ai.event('arrive'); await tick(x.h, 7000);
  const audio = x.h.audio[0]; audio.duration = 30; audio.onloadedmetadata?.();
  await tick(x.h, 20000);
  assert.equal(audio.paused, undefined, 'normal 30-second voice must not be cut off at 20 seconds');
  await tick(x.h, 15000);
  assert.equal(audio.paused, true, 'stalled voice must stop at the extended watchdog');
});
test('a timed out or reset remote voice receives cancellation', async () => {
  const h = harness(); let signal;
  const state = { tripId: 'first', dir: 'out', placeKey: 'rinku', started: 0, lang: 'en', wa: false, weather: null };
  const ai = h.ai({ state: () => state, quiet: () => false, humor: () => false, remote: () => true,
    send: async (_url, _text, s) => { signal = s; return true; }, ac: () => null,
    voiceBusy: () => false, hasCheckin: () => true });
  ai.event('arrive'); await tick(h, 7000);
  assert.equal(signal?.aborted, false);
  await tick(h, 20000);
  assert.equal(signal.aborted, true, 'remote playback receives stop request');
});
test('BOOST preparation waits for the existing voice to finish', async () => {
  const h = harness(), sent = [];
  const state = { tripId: 'first', dir: 'out', placeKey: 'rinku', started: 0, lang: 'en', wa: false, weather: null };
  const ai = h.ai({ state: () => state, quiet: () => false, humor: () => false, remote: () => true,
    send: async (url, _text, signal) => { sent.push({ url, signal }); return true; }, ac: () => null,
    voiceBusy: () => false, hasCheckin: () => true });
  ai.event('arrive'); await tick(h, 7000);
  void ai.prep(); await flush();
  assert.equal(sent[0].signal.aborted, false, 'the existing voice must not be interrupted');
  assert.equal(sent.length, 1);
  h.audio[0].onended(); await flush(); await tick(h, 250);
  assert.equal(sent.length, 2, 'BOOST voice follows the preceding voice');
  ai.reset();
});
test('stalled phone voice send times out, requests cancellation, and does not start a duplicate locally', async () => {
  const h = harness(), calls = [];
  const state = { tripId: 'first', dir: 'out', placeKey: 'rinku', started: 0, lang: 'en', wa: false, weather: null };
  const ai = h.ai({ state: () => state, quiet: () => false, humor: () => false, remote: () => true,
    send: (_url, _text, signal) => { calls.push(signal); return new Promise(() => {}); }, ac: () => null,
    voiceBusy: () => false, hasCheckin: () => true });
  ai.event('arrive'); await tick(h, 7000);
  assert.equal(ai.busy(), true);
  await tick(h, 10000);
  assert.equal(calls[0].aborted, true);
  assert.equal(ai.busy(), false);
  assert.equal(h.audio[0].src, undefined, 'timed out phone playback is not replayed locally');
});
test('an unrelated timed-out voice does not cancel a pending arrival greeting', async () => {
  const h = harness(); let calls = 0;
  const state = { tripId: 'first', dir: 'out', placeKey: 'rinku', started: 0, lang: 'en', wa: false, weather: null };
  const ai = h.ai({ state: () => state, quiet: () => false, humor: () => false, remote: () => true,
    send: () => { calls++; return calls === 1 ? new Promise(() => {}) : Promise.resolve(true); }, ac: () => null,
    voiceBusy: () => false, hasCheckin: () => true });
  ai.command({ c: 'unknown', n: h.now() }); await flush();
  ai.event('arrive'); await tick(h, 7000);
  assert.equal(ai.arrivalPending(), true);
  await tick(h, 3000);
  assert.equal(ai.arrivalPending(), true, 'unrelated timeout must not cancel the final greeting');
  await tick(h, 500);
  assert.equal(calls, 2, 'arrival proceeds after the old send has been cancelled');
  ai.reset();
});
