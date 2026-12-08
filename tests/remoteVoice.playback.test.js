const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

function setup(failStart, options = {}) {
  let input = fs.readFileSync('lib/remoteVoice.ts', 'utf8')
    .replace(/^import .*;$/gm, '')
    .replace(/^export /gm, '');
  const code = stripTypeScriptTypes
    ? stripTypeScriptTypes(input, { mode: 'strip' })
    : require('typescript').transpileModule(input, { compilerOptions: { target: 'ES2020' } }).outputText;
  let receive;
  const events = [], nodes = [], timers = [];
  let nodeCount = 0, audioContext;
  class AudioContext {
    state = 'running'; destination = {};
    constructor() { audioContext = this; }
    resume() { return options.pendingResume && this.state !== 'running' ? new Promise(() => {}) : Promise.resolve(); }
    createBuffer() { return {}; }
    decodeAudioData(a, done) { if (options.interruptDuringLoad) this.state = 'interrupted'; done({ duration: 1 }); }
    createBufferSource() {
      const first = nodeCount++ === 0;
      const node = { connect() {}, start() { if (!first) { events.push('start'); if (failStart) throw Error('start failed'); } } };
      if (!first) nodes.push(node);
      return node;
    }
  }
  const context = { AudioContext, window: { AudioContext }, document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    playbackSession() {}, rtOn: () => false, CABIN_CH: 'cabin', rtSend(channel, type) { if (type === 'a') events.push('ack'); },
    rtJoinMsg(channel, connected, cb) { receive = cb; },
    fetch(url) { if (url.startsWith('/api/')) return Promise.resolve({ json: async () => ({ ok: true }) }); return Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }); },
    setInterval() { return 1; }, clearInterval() {}, setTimeout(fn, ms) { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; }, clearTimeout(timer) { if (timer) timer.cleared = true; }, Date, Promise, Set, Map };
  vm.runInNewContext(code + '\nthis.startRemoteVoice = startRemoteVoice; this.unlockRemoteVoice = unlockRemoteVoice;', context);
  context.unlockRemoteVoice();
  context.startRemoteVoice('trip', { onPlay() { events.push('onPlay'); }, onStart() { if (options.throwOnStart) throw Error('callback failed'); }, onEnd() { events.push('ended'); }, onBlocked() { events.push('blocked'); if (options.throwOnBlocked) throw Error('callback failed'); } });
  let n = Date.now();
  return { events, nodes, audioContext, send() { receive('v', { t: 'trip', u: '/voice.mp3', n: n++ }); }, fireTimers(ms) { for (const timer of timers.filter((t) => t.ms === ms && !t.cleared)) { timer.cleared = true; timer.fn(); } } };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('an iPhone playback failure never acknowledges a voice that did not start', async () => {
  const s = setup(true); s.send(); await settle();
  assert.deepEqual(s.events, ['start', 'blocked']);
});

test('successful playback acknowledges after the sound starts', async () => {
  const s = setup(false); s.send(); await settle();
  assert.deepEqual(s.events, ['start', 'ack', 'onPlay']);
});

test('a context interrupted during decoding does not start or acknowledge', async () => {
  const s = setup(false, { interruptDuringLoad: true }); s.send(); await settle();
  assert.deepEqual(s.events, ['blocked']);
});

test('an onStart callback failure does not let the next voice overlap', async () => {
  const s = setup(false, { throwOnStart: true }); s.send(); await settle(); s.send(); await settle();
  assert.deepEqual(s.events, ['start', 'ack', 'onPlay']);
  s.nodes[0].onended(); await settle();
  assert.deepEqual(s.events, ['start', 'ack', 'onPlay', 'ended', 'start', 'ack', 'onPlay']);
});

test('a resume that never settles releases the queue without acknowledging', async () => {
  const s = setup(false, { interruptDuringLoad: true, pendingResume: true }); s.send(); await settle(); s.send(); await settle();
  s.fireTimers(1200); await settle();
  assert.deepEqual(s.events, ['blocked']);
  s.audioContext.state = 'running';
  s.fireTimers(1200); await settle();
  assert.deepEqual(s.events, ['blocked', 'start', 'ack', 'onPlay']);
});

test('an onBlocked callback failure cannot leave the queue stuck', async () => {
  const s = setup(true, { throwOnBlocked: true }); s.send(); await settle(); s.send(); await settle();
  assert.deepEqual(s.events, ['start', 'blocked', 'start', 'blocked']);
});
