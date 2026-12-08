const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load() {
  const code = fs.readFileSync('lib/cabinGuideAudio.ts', 'utf8');
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const calls = { play: [], stops: 0 };
  const sandbox = { exports: {}, setTimeout, clearTimeout, AbortController, require(name) {
    if (name !== '@/lib/cabinAudio') throw Error(name);
    return { playSafe(el) { calls.play.push({ src: el.src, muted: el.muted }); }, stopVoice() { calls.stops++; } };
  } };
  vm.runInNewContext(js, sandbox);
  return { create: sandbox.exports.createGuideAudio, calls };
}

test('guide voice is sent to the phone and waits for the muted local clip to end', async () => {
  const { create, calls } = load(); const sent = []; const el = {};
  const audio = create({ el, ac: () => null, remote: () => true, send: async (url, text) => { sent.push([url, text]); return true; } });
  let done = false; const pending = audio.say('/guide.mp3', 'Guide').then(() => { done = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(sent, [['/guide.mp3', 'Guide']]);
  assert.deepEqual(calls.play, [{ src: '/guide.mp3', muted: true }]);
  assert.equal(done, false); el.onended(); await pending; assert.equal(done, true);
});

test('failed or unavailable relay preserves local speech playback', async () => {
  const { create, calls } = load(); const el = {};
  const audio = create({ el, ac: () => null, remote: () => true, send: async () => false });
  const pending = audio.say('/guide.mp3', 'Guide');
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls.play, [{ src: '/guide.mp3', muted: false }]); el.onended(); await pending;
});

test('closing a guide during pending relay does not start late local audio', async () => {
  const { create, calls } = load(); const el = {}; let answer;
  const audio = create({ el, ac: () => null, remote: () => true, send: () => new Promise((ok) => { answer = ok; }) });
  const pending = audio.say('/guide.mp3', 'Guide'); audio.stop(); answer(false); await pending;
  assert.equal(calls.play.length, 0); assert.equal(calls.stops, 1);
});

test('phone tone hook suppresses local oscillator, with local fallback if unavailable', () => {
  const { create } = load(); const played = []; const relayed = [];
  const audio = create({ el: {}, ac: () => null, remote: () => true, tone: (...args) => { relayed.push(args); return true; }, localTone: (...args) => played.push(args) });
  audio.tone(900, .1, .2, .05);
  assert.deepEqual(relayed, [[900, .1, .2, .05]]); assert.deepEqual(played, []);
  const fallback = create({ el: {}, ac: () => null, remote: () => false, localTone: (...args) => played.push(args) });
  fallback.tone(800, 0, .1, .04); assert.deepEqual(played, [[800, 0, .1, .04]]);
});

test('guide visuals start only after phone confirms playback started', async () => {
  const { create, calls } = load(); const el = {}; let answer; let visualStarted = 0;
  const audio = create({ el, ac: () => null, remote: () => true, send: () => new Promise((ok) => { answer = ok; }) });
  const pending = audio.say('/guide.mp3', 'Guide', () => { visualStarted++; });
  assert.equal(visualStarted, 0); assert.equal(calls.play.length, 0);
  answer(true); await new Promise((resolve) => setImmediate(resolve));
  assert.equal(visualStarted, 1); assert.equal(calls.play[0].muted, true);
  el.onended(); await pending;
});

test('closing a guide before the phone reply prevents the visuals starting late', async () => {
  const { create } = load(); const el = {}; let answer; let visualStarted = 0;
  const audio = create({ el, ac: () => null, remote: () => true, send: () => new Promise((ok) => { answer = ok; }) });
  const pending = audio.say('/guide.mp3', 'Guide', () => { visualStarted++; });
  audio.stop(); answer(true); await pending;
  assert.equal(visualStarted, 0);
});


test('closing the guide aborts its pending phone voice request', async () => {
  const { create } = load(); const el = {}; let signal, answer;
  const audio = create({ el, ac: () => null, remote: () => true, send: (url, text, s) => { signal = s; return new Promise(resolve => { answer = resolve; }); } });
  const pending = audio.say('/guide.mp3', 'Guide');
  assert.equal(signal.aborted, false); audio.stop(); assert.equal(signal.aborted, true);
  answer(false); await pending;
});
