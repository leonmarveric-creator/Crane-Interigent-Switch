const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/cabin/air/depart.html', 'utf8');
test('local departure effects use a louder, peak-limited audio bus', () => {
  const bus = html.slice(html.indexOf('const comp2=AC.createDynamicsCompressor()'), html.indexOf('const hp=AC.createBiquadFilter()'));
  assert.match(bus, /mg\.gain\.value=1\.8/);
  assert.match(bus, /mg\.connect\(limiter\);limiter\.connect\(AC\.destination\)/);
});
function getVoiceKeys() {
  const match = html.match(/function departureVoiceKeys\([^\n]+\n(?:[^\n]+\n)*?}/);
  assert.ok(match, 'departureVoiceKeys must select only clips needed for this departure');
  const sandbox = {};
  vm.runInNewContext(`${match[0]}; this.select = departureVoiceKeys`, sandbox);
  return (pickup, humor, destination) => Array.from(sandbox.select(pickup, humor, destination));
}

test('normal departures preload the common lines and the selected destination and finale', () => {
  const select = getVoiceKeys();
  assert.deepEqual(select(false, false, { v: 'k1', f: 'f1' }), ['d1', 'd2', 'cl', 'k1', 'f1']);
  assert.deepEqual(select(false, false, { v: 'rk', f: 'f2' }), ['d1', 'd2', 'cl', 'rk', 'f2']);
});

test('humor and pickup departures preload exactly the lines their script can play', () => {
  const select = getVoiceKeys();
  assert.deepEqual(select(false, true, { v: 'k2', f: 'f1' }), ['d1', 'd2', 'clh', 'j1', 'k2', 'hf1']);
  assert.deepEqual(select(true, false, { v: 'hn', f: 'f2' }), ['d1', 'd2', 'mb', 'hn', 'fp']);
  assert.deepEqual(select(true, true, { v: 'rk', f: 'f2' }), ['d1', 'd2', 'mb', 'j1', 'rk', 'hfp']);
});

test('preloading uses the selected keys and a stopped initialization cannot start playback', () => {
  assert.match(html, /for\s*\(const k of departureVoiceKeys\(PICK,HUM,DST\[DS\]\)\)/);
  assert.match(html, /window\.__slStop=\(\)=>\{audioStopped=true/);
});

test('stopping during decode prevents further audio loading and buffer retention', async () => {
  const select = html.match(/function departureVoiceKeys\([^\n]+\n(?:[^\n]+\n)*?}/)[0];
  const loader = html.match(/async function loadVO\(\)\{[^\n]+/)[0];
  let finishDecode;
  let decodes = 0;
  const context = vm.createContext({
    PICK: false, HUM: false, DS: 'kix1', DST: { kix1: { v: 'k1', f: 'f1' } },
    VO: Object.fromEntries(['d1', 'd2', 'cl', 'k1', 'f1'].map(k => [k, { u: k }])),
    VB: {}, audioStopped: false, voiceLoadGeneration: 0, AbortController, Date, setTimeout, clearTimeout,
    fetch: async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }),
    AC: { decodeAudioData: () => { decodes++; return new Promise(resolve => { finishDecode = resolve; }); } },
  });
  vm.runInContext(`${select}\n${loader}\nthis.load = loadVO`, context);
  const loading = context.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(decodes, 1);
  context.audioStopped = true;
  finishDecode({ duration: 2 });
  await loading;
  assert.equal(decodes, 1);
  assert.deepEqual(Object.keys(context.VB), []);
});

test('selected embedded and pickup voice keys exist in the page', () => {
  const select = getVoiceKeys();
  const start = html.indexOf('const VO=') + 'const VO='.length;
  const end = html.indexOf(',VB={},VS=[]', start);
  const embedded = JSON.parse(html.slice(start, end));
  const pickupKeys = new Set(['mb', 'fp', 'hfp']);
  for (const destination of [{ v: 'k1', f: 'f1' }, { v: 'k2', f: 'f1' }, { v: 'rk', f: 'f2' }, { v: 'hn', f: 'f2' }]) {
    for (const pickup of [false, true]) for (const humor of [false, true]) {
      for (const key of select(pickup, humor, destination)) {
        assert.ok(embedded[key] || (pickup && pickupKeys.has(key)), `missing ${key}`);
      }
    }
  }
});

function createStartupHarness() {
  const start = html.indexOf('/* departure voice startup */');
  const end = html.indexOf('</script></body></html>', start);
  assert.ok(start > 0 && end > start);
  const buttons = ['run', 'scan'].map(k => ({ dataset: { k } }));
  let finishLoading;
  const loading = new Promise(resolve => { finishLoading = resolve; });
  let plays = 0;
  const context = vm.createContext({
    document: { querySelectorAll: () => buttons, createElement: () => ({ style: {}, remove() {} }), body: { appendChild() {} } },
    AC: { state: 'running', resume: async () => {} },
    audio() {}, loadVO: () => loading.then(() => { context.VB.d1 = {}; }), run: 0, audioStopped: false, talk: 0,
    departureVoiceKeys: () => ['d1'], PICK: false, HUM: false, DST: { x: {} }, DS: 'x', VB: {}, setTimeout, clearTimeout,
    VS: [], window: { __departRemote: { prepare: async () => false, stop() {} } },
    play: () => { plays++; context.run++; }, scanUp() {},
  });
  vm.runInContext(html.slice(start, end), context);
  return { buttons, context, finishLoading, plays: () => plays };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('SCAN during initial loading does not prevent the normal departure start', async () => {
  const h = createStartupHarness();
  h.buttons[1].onclick();
  h.finishLoading();
  await flush();
  assert.equal(h.plays(), 1);
});

test('RUN during initial loading waits for voice preparation and starts only once', async () => {
  const h = createStartupHarness();
  h.buttons[0].onclick();
  assert.equal(h.plays(), 0);
  h.finishLoading();
  await flush();
  assert.equal(h.plays(), 1);
});

test('explicit stop during initial loading prevents a delayed start', async () => {
  const h = createStartupHarness();
  h.context.window.__slStop();
  h.finishLoading();
  await flush();
  assert.equal(h.plays(), 0);
});
