const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

function makeVoiceContext({ supported = true, suspended = false, pending = false } = {}) {
  const source = fs.readFileSync('lib/remoteVoice.ts', 'utf8').split('/** 今このスマホで音を鳴らせるか')[0]
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  const events = [], timers = [];
  const resumeCallbacks = [];
  class AudioContext {
    state = suspended ? 'suspended' : 'running'; currentTime = 2; destination = {};
    resume() { if (pending) return new Promise((resolve) => { resumeCallbacks.push(() => { this.state = 'running'; resolve(); }); }); this.state = 'running'; return Promise.resolve(); }
    createBuffer() { return {}; }
    createBufferSource() { return { connect() {}, start() {} }; }
    createOscillator() { return { frequency: { value: 0 }, connect() {}, start(t) { events.push(['start', t]); }, stop(t) { events.push(['stop', t]); } }; }
    createGain() { return { gain: { value: 1 }, connect() {} }; }
  }
  const context = { window: supported ? { AudioContext } : {}, playbackSession() {}, createVoiceCache: () => ({}), WeakMap, Promise,
    setTimeout(fn, ms) { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; }, clearTimeout(timer) { timer.cleared = true; } };
  vm.runInNewContext(stripTypeScriptTypes(source, { mode: 'strip' }) + '\nthis.unlockRemoteVoice = unlockRemoteVoice; this.playRemoteVoiceTestTone = playRemoteVoiceTestTone; this.cancelRemoteVoiceTestTone = cancelRemoteVoiceTestTone;', context);
  return { context, events, timers, resolveResume: () => resumeCallbacks.forEach((f) => f()) };
}

test('manual sound check uses the voice context, with a bounded tone and no media element', async () => {
  const { context, events } = makeVoiceContext();
  context.unlockRemoteVoice();
  assert.equal(await context.playRemoteVoiceTestTone(), true);
  assert.deepEqual(events, [['start', 2], ['stop', 2.18]]);
});

test('sound check reports unsupported audio rather than claiming it played', async () => {
  const { context } = makeVoiceContext({ supported: false });
  context.unlockRemoteVoice();
  assert.equal(await context.playRemoteVoiceTestTone(), false);
});

test('a suspended context that resumes too late cannot play an unexpected delayed tone', async () => {
  const { context, events, timers, resolveResume } = makeVoiceContext({ suspended: true, pending: true });
  context.unlockRemoteVoice();
  const result = context.playRemoteVoiceTestTone();
  assert.equal(events.length, 0);
  assert.equal(timers[0].ms, 1500);
  timers[0].fn();
  assert.equal(await result, false);
  resolveResume();
  await Promise.resolve();
  assert.deepEqual(events, []);
});

test('a newer click supersedes an older suspended sound check', async () => {
  const { context, events, resolveResume } = makeVoiceContext({ suspended: true, pending: true });
  context.unlockRemoteVoice();
  const older = context.playRemoteVoiceTestTone();
  const newer = context.playRemoteVoiceTestTone();
  resolveResume();
  assert.equal(await newer, true);
  assert.deepEqual(events, [['start', 2], ['stop', 2.18]]);
  assert.equal(await older, false);
});

test('cancelling a pending check prevents a tone after unmount', async () => {
  const { context, events, resolveResume } = makeVoiceContext({ suspended: true, pending: true });
  context.unlockRemoteVoice();
  const result = context.playRemoteVoiceTestTone();
  context.cancelRemoteVoiceTestTone();
  resolveResume();
  assert.equal(await result, false);
  assert.deepEqual(events, []);
});

test('GO offers an explicit manual check without claiming sound was heard', () => {
  const app = fs.readFileSync('components/driver/DriverApp.tsx', 'utf8');
  const go = app.slice(app.indexOf('if (simple) {'), app.indexOf('\n  return (', app.indexOf('if (simple) {')));
  assert.match(go, /onClick=\{checkPhoneAudio\}/);
  assert.match(go, /aria-live="polite"/);
  assert.match(app, /resetPlaybackSession\(\)/);
  assert.match(app, /unlockRemoteVoice\(\)/);
  assert.match(app, /playRemoteVoiceTestTone\(\)/);
  assert.doesNotMatch(go, /音が聞こえました/);
  assert.match(app, /if \(cab\.trip \|\| music\.playing\) return;/, 'handler must reject a check while a trip or music is active');
  assert.match(go, /disabled=\{!!cab\.trip \|\| music\.playing\}/, 'control must be disabled while a trip or music is active');
  assert.match(go, /送迎前または終了後、音楽停止中に確認/);
  assert.match(go, /音声を再設定します。ほかのアプリの音が一時停止する場合があります。/);
});
