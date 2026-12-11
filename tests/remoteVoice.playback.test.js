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
  const events = [], nodes = [], timers = [], intervals = [];
  let nodeCount = 0, audioContext; const effects = [];
  function audioNode(kind) { const n = { kind, gain: { value: 1 }, threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect(target) { n.output = target; }, disconnect() { n.disconnected = true; } }; effects.push(n); return n; }
  class AudioContext {
    state = 'running'; destination = {};
    constructor() { audioContext = this; }
    resume() { return options.pendingResume && this.state !== 'running' ? new Promise(() => {}) : Promise.resolve(); }
    createBuffer() { return {}; }
    createGain() { return audioNode('gain'); }
    createDynamicsCompressor() { return audioNode('compressor'); }
    decodeAudioData(a, done) { if (options.interruptDuringLoad) this.state = 'interrupted'; const channels = options.channels ?? [new Float32Array([0.2, -0.5])]; done({ duration: 1, length: 22050, numberOfChannels: channels.length, getChannelData(i) { return channels[i]; } }); }
    createBufferSource() {
      const first = nodeCount++ === 0;
      const node = { connect(target) { node.output = target; }, start() { if (!first) { events.push('start'); if (failStart) throw Error('start failed'); } }, stop() { events.push('stop'); node.onended?.(); } };
      if (!first) nodes.push(node);
      return node;
    }
  }
  const context = { ...require('../lib/remoteVoiceCache'), createVoiceCancellation: require('../lib/voiceCancellation').createVoiceCancellation, AbortController, AudioContext, window: { AudioContext }, document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    createReadiness: () => async () => false, createSecureChannel: () => ({ prepare: async () => false, receive() {}, send() { return false; }, stop() {}, now: Date.now }), createDepartureReceiver: () => ({ receive() {}, stop() {} }),
    playbackSession() {}, rtOn: () => false, CABIN_CH: 'cabin', rtSend(channel, type) { if (type === 'a') events.push('ack'); },
    rtJoinMsg(channel, connected, cb) { receive = cb; },
    fetch(url) { if (url.startsWith('/api/')) return Promise.resolve({ json: async () => ({ ok: true, now: Date.now(), items: options.pollItems ?? [] }) }); return Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }); },
    setInterval(fn) { intervals.push(fn); return intervals.length; }, clearInterval() {}, setTimeout(fn, ms) { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; }, clearTimeout(timer) { if (timer) timer.cleared = true; }, Date, Promise, Set, Map };
  vm.runInNewContext(code + '\nthis.startRemoteVoice = startRemoteVoice; this.unlockRemoteVoice = unlockRemoteVoice;', context);
  context.unlockRemoteVoice();
  context.startRemoteVoice('trip', { onPlay() { events.push('onPlay'); }, onStart() { if (options.throwOnStart) throw Error('callback failed'); }, onEnd() { events.push('ended'); }, onBlocked() { events.push('blocked'); if (options.throwOnBlocked) throw Error('callback failed'); } });
  let n = Date.now();
  return { events, nodes, effects, audioContext, sendLocal() { return context.window.__cabLocalVoice({t:'trip',u:'/voice.mp3'}); }, cancelLocal(n) { return context.window.__cabLocalCancel(n); }, async poll() { await intervals[1](); }, sendAt(n, s) { receive('v', { t:'trip', u:'/voice.mp3', n, s }); }, sendFx() { receive('v', { t: 'trip', u: '/fx.mp3', s: '#sfx', n: n++ }); }, send() { receive('v', { t: 'trip', u: '/voice.mp3', n: n++ }); }, fireTimers(ms) { for (const timer of timers.filter((t) => t.ms === ms && !t.cleared)) { timer.cleared = true; timer.fn(); } } };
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


test('sound effects are amplified through a peak-reducing bus without changing voice playback', async () => {
  const s = setup(false); s.sendFx(); await settle();
  assert.deepEqual(s.effects.map(n => n.kind), ['gain', 'compressor']);
  const [gain, limiter] = s.effects;
  assert.equal(gain.gain.value, 1.8);
  assert.equal(limiter.threshold.value, -4);
  assert.equal(limiter.ratio.value, 20);
  assert.equal(s.nodes[0].output, gain);
  assert.equal(gain.output, limiter);
  assert.equal(limiter.output, s.audioContext.destination);
  s.send(); await settle();
  assert.equal(s.nodes[1].output.gain.value, 1.15);
  assert.equal(s.nodes[1].output.output, s.audioContext.destination);
  s.sendFx(); await settle();
  assert.equal(s.effects.length, 3, 'the effects bus is reused');
});

test('normal foreground voice uses the departure voice gain and releases it when playback ends', async () => {
  const s = setup(false); s.send(); await settle();
  const gain = s.nodes[0].output;
  assert.equal(gain.gain.value, 1.15);
  assert.equal(gain.output, s.audioContext.destination);
  s.nodes[0].onended(); await settle();
  assert.equal(gain.disconnected, true);
});

test('normal voice gain is released if playback fails to start', async () => {
  const s = setup(true); s.send(); await settle();
  assert.equal(s.nodes[0].output.disconnected, true);
});

test('normal voice amplification is limited by its loudest channel to avoid clipping', async () => {
  const s = setup(false, { channels: [new Float32Array([0.2, -0.3]), new Float32Array([-0.98, 0.1])] });
  s.send(); await settle();
  assert.ok(s.nodes[0].output.gain.value <= 1 / Math.abs(new Float32Array([-0.98])[0]));
  assert.ok(s.nodes[0].output.gain.value > 1);
});

test('invalid or absent PCM data uses unity gain rather than risking clipping', async () => {
  for (const channels of [[], [new Float32Array()], [new Float32Array([0.1, NaN])]]) {
    const s = setup(false, { channels }); s.send(); await settle();
    assert.equal(s.nodes[0].output.gain.value, 1);
  }
});


test('local cancellation during playback stops only the selected voice', async () => {
  const s = setup(false); const n = s.sendLocal(); await settle();
  assert.equal(s.events.includes('start'), true); s.cancelLocal(n); await settle();
  assert.equal(s.events.includes('stop'), true); assert.equal(s.events.includes('ended'), true);
});

test('local cancellation before audio is ready prevents late playback', async () => {
  const s = setup(false); const n = s.sendLocal(); s.cancelLocal(n); await settle();
  assert.equal(s.events.includes('start'), false); assert.equal(s.events.includes('ack'), false);
});


test('trusted cancellation is applied even when a newer realtime voice arrived first', async () => {
  const target = Date.now(); const options = { pollItems: [{ n: target + 1, s: '#voice-cancel', target }] };
  const s = setup(false, options); s.sendAt(target); await settle(); s.sendAt(target + 2); await settle();
  await s.poll(); await settle();
  assert.equal(s.events.includes('stop'), true);
  assert.equal(s.events.filter(x => x === 'start').length, 2);
});

test('an unsigned realtime message cannot cancel an active voice', async () => {
  const target = Date.now(); const s = setup(false); s.sendAt(target); await settle();
  s.sendAt(target + 1, '#voice-cancel'); await settle();
  assert.equal(s.events.includes('stop'), false);
});
