const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/cabin/air/depart.html', 'utf8');
const bridgeSource = html.match(/<script>\/\* departure remote audio bridge \*\/([\s\S]*?)<\/script>/)[1];
const start = html.indexOf('/* departure voice startup */');
const end = html.indexOf('document.querySelectorAll(".k")', start);
assert.ok(start > 0 && end > start);

function harness({ resume = () => Promise.resolve(), load = () => Promise.resolve(), prepare = () => Promise.resolve(false), audio = () => {}, extra = {} } = {}) {
  let plays = 0;
  const sent = [];
  const parent = { __departAudioPrepare: prepare, __departAudioCue: cue => { sent.push(cue.kind); return true; } };
  const window = { parent };
  const context = vm.createContext({
    window, parent, AC: { resume }, audio, loadVO: load, audioStopped: false,
    play: () => { plays++; },
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 20)), clearTimeout,
  });
  Object.assign(context, extra);
  if (load === null) {
    const select = html.match(/function departureVoiceKeys\([^\n]+\n(?:[^\n]+\n)*?}/)[0];
    const loader = html.match(/async function loadVO\(\)\{[^\n]+/)[0];
    vm.runInContext(`${select}\n${loader}`, context);
  }
  vm.runInContext(bridgeSource, context);
  vm.runInContext(`${html.slice(start, end)}\nthis.start = startWhenReady`, context);
  context.start();
  return { context, window, sent, plays: () => plays };
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('a suspended audio context does not prevent loading or departure', async () => {
  let loaded = false;
  const h = harness({ resume: () => new Promise(() => {}), load: async () => { loaded = true; } });
  await pause(5);
  assert.equal(loaded, true);
  assert.equal(h.plays(), 1);
});

test('stalled actual audio fetch and decode do not hold the visuals indefinitely', async () => {
  for (const stage of ['fetch', 'decode']) {
    let calls = 0;
    const never = () => { calls++; return new Promise(() => {}); };
    const h = harness({ load: null, extra: {
      PICK: false, HUM: false, DS: 'kix1', DST: { kix1: { v: 'k1', f: 'f1' } },
      VO: { d1: { u: 'd1' } }, VB: {},
      fetch: stage === 'fetch' ? never : async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }),
      AC: { resume: async () => {}, decodeAudioData: never },
    } });
    await pause(35);
    assert.equal(calls, 1, `the ${stage} stage was reached`);
    assert.equal(h.plays(), 1, `departure continues during stalled ${stage}`);
  }
});

test('timed-out remote preparation is stopped and cannot become active late', async () => {
  let complete;
  const h = harness({ prepare: () => new Promise(resolve => { complete = resolve; }) });
  await pause(35);
  assert.equal(h.plays(), 1);
  assert.deepEqual(h.sent, ['stop']);
  complete(true);
  await pause(5);
  assert.equal(h.window.__departRemote.cue({ kind: 'voice', name: 'd1' }), false);
  assert.equal(h.plays(), 1);
});

test('a local audio initialization failure still allows one departure start', async () => {
  const h = harness({ audio: () => { throw new Error('audio unavailable'); } });
  h.context.start();
  await pause(5);
  assert.equal(h.plays(), 1);
});

test('healthy remote and local preparations are both awaited', async () => {
  let finishLocal, finishRemote;
  const h = harness({ load: () => new Promise(resolve => { finishLocal = resolve; }), prepare: () => new Promise(resolve => { finishRemote = resolve; }) });
  finishRemote(true);
  await pause(1);
  assert.equal(h.plays(), 0);
  finishLocal();
  await pause(5);
  assert.equal(h.plays(), 1);
  assert.equal(h.window.__departRemote.cue({ kind: 'voice', name: 'd1' }), true);
});

test('local effects are not queued in a suspended audio context', () => {
  const source = html.slice(html.indexOf('for(const name of Object.keys(SFX)) {'), html.indexOf('/* ---------- HUD', html.indexOf('for(const name of Object.keys(SFX)) {')));
  let played = 0;
  const context = vm.createContext({
    SFX: { tick: () => { played++; } }, AC: { state: 'suspended' },
    window: { __departRemote: { cue: () => false } },
  });
  vm.runInContext(source, context);
  context.SFX.tick();
  assert.equal(played, 0);
  context.AC.state = 'running';
  context.SFX.tick();
  assert.equal(played, 1);
});
