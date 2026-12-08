const test = require('node:test');
const assert = require('node:assert/strict');
const { createMusicSwitch } = require('../lib/driverMusicSwitch.ts');

function harness() {
  const events = new Map(); let resolvePlay, resolveResume;
  const main = { src: 'song.mp3', currentTime: 42, paused: false, readyState: 4, volume: 1,
    pause() { this.paused = true; },
    play() { this.paused = false; return new Promise(r => { resolvePlay = r; }); },
    addEventListener(name, f) { events.set('main:' + name, f); }, removeEventListener() {},
  };
  const plain = { src: '', currentTime: 0, paused: true, readyState: 4, volume: 1,
    play() { this.paused = false; return new Promise(r => { resolvePlay = r; }); },
    pause() { this.paused = true; },
    addEventListener(name, f) { events.set('plain:' + name, f); }, removeEventListener() {},
  };
  const graph = { ctx: { state: 'interrupted', resume() { return new Promise(r => { resolveResume = () => { this.state = 'running'; r(); }; }); } }, gain: { gain: { value: 0 } } };
  const onPlain = { current: false }, level = { current: .8 };
  const swap = createMusicSwitch({ main: () => main, plain: () => plain, graph: () => graph, onPlain, level, setPosition() {} });
  return { main, plain, graph, onPlain, swap, event: n => events.get(n)(), finishPlay: () => resolvePlay(), finishResume: () => resolveResume() };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('iPad interruption moves to plain audio at the current position', async () => {
  const h = harness(); h.swap.toPlain(); h.finishPlay(); await tick();
  assert.equal(h.onPlain.current, true); assert.equal(h.main.paused, true);
  assert.equal(h.plain.currentTime, 42); assert.equal(h.plain.src, 'song.mp3');
});
test('delayed metadata never restarts after pause', async () => {
  const h = harness(); h.plain.readyState = 0; h.swap.toPlain(); h.main.pause(); h.event('plain:loadedmetadata'); await tick();
  assert.equal(h.plain.paused, true); assert.equal(h.onPlain.current, false);
});
test('delayed play never stops a newly selected song', async () => {
  const h = harness(); h.swap.toPlain(); h.main.src = 'next.mp3'; h.finishPlay(); await tick();
  assert.equal(h.main.paused, false); assert.equal(h.onPlain.current, false); assert.equal(h.plain.paused, true);
});
test('back to main waits for AudioContext resume and preserves plain audio while waiting', async () => {
  const h = harness(); h.onPlain.current = true; h.plain.src = h.main.src; h.plain.paused = false; h.main.paused = true;
  h.swap.toMain(() => .2); await tick(); assert.equal(h.main.paused, true); assert.equal(h.plain.paused, false);
  h.finishResume(); await tick(); assert.equal(h.main.paused, false); h.finishPlay(); await tick();
  assert.equal(h.onPlain.current, false); assert.equal(h.plain.paused, true); assert.equal(h.graph.gain.gain.value, .2);
});
test('pause during context resume does not restart or switch music', async () => {
  const h = harness(); h.onPlain.current = true; h.plain.src = h.main.src; h.plain.paused = false; h.main.paused = true;
  h.swap.toMain(() => .2); h.plain.pause(); h.finishResume(); await tick();
  assert.equal(h.main.paused, true); assert.equal(h.onPlain.current, true);
});

test('pause and restart of the same song invalidates the older pending switch', async () => {
  const h = harness(); h.plain.readyState = 0; h.swap.toPlain();
  h.main.pause(); h.event('main:pause'); h.main.paused = false;
  h.event('plain:loadedmetadata'); await tick();
  assert.equal(h.plain.paused, true); assert.equal(h.onPlain.current, false);
});
test('a failed AudioContext resume leaves the ordinary audio playing', async () => {
  const h = harness(); h.onPlain.current = true; h.plain.src = h.main.src; h.plain.paused = false; h.main.paused = true;
  h.graph.ctx.resume = () => Promise.reject(new Error('interrupted'));
  h.swap.toMain(() => .2); await tick();
  assert.equal(h.main.paused, true); assert.equal(h.plain.paused, false); assert.equal(h.onPlain.current, true);
});
test('ending ducking while resume is pending applies the latest volume', async () => {
  const h = harness(); h.onPlain.current = true; h.plain.src = h.main.src; h.plain.paused = false; h.main.paused = true;
  let target = .2; h.swap.toMain(() => target); target = .8; h.finishResume(); await tick(); h.finishPlay(); await tick();
  assert.equal(h.graph.gain.gain.value, .8);
});
test('pausing the plain player while the main player is starting prevents switching', async () => {
  const h = harness(); h.onPlain.current = true; h.plain.src = h.main.src; h.plain.paused = false; h.main.paused = true;
  h.graph.ctx.state = 'running'; h.swap.toMain(() => .2); await tick();
  h.plain.pause(); h.event('plain:pause'); h.finishPlay(); await tick();
  assert.equal(h.main.paused, true); assert.equal(h.onPlain.current, true);
});

test('audio interruption during a transition still attempts to resume the context', async () => {
  const fs = require('node:fs'); const vm = require('node:vm'); const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../components/driver/DriverMusic.tsx'), 'utf8');
  const start = source.indexOf('ctx.addEventListener("statechange", () => {');
  const end = source.indexOf('\n          });', start);
  let listener, resumes = 0, switched = 0;
  const ctx = { state: 'interrupted', addEventListener: (_, f) => { listener = f; }, resume: async () => { resumes++; } };
  vm.runInNewContext(source.slice(start, end + '\n          });'.length), {
    ctx, onPlain: { current: false }, switching: { current: true }, vSwap: { current: false }, prep: { current: null },
    musicSwitch: { current: { toPlain() { switched++; } } }, setTimeout: f => f(),
  });
  listener(); await tick();
  assert.equal(resumes, 1); assert.equal(switched, 0);
});

test('watchdog recovers after interruption even when the music clock keeps advancing', async () => {
  const fs = require('node:fs'); const vm = require('node:vm'); const path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname, '../components/driver/DriverMusic.tsx'), 'utf8');
  const marker = '// 見張り: 「再生中」';
  const start = source.indexOf('let n = 0;', source.indexOf(marker));
  const end = source.indexOf('\n    }, 1000);', start);
  let callback, switched = 0;
  const main = { currentTime: 0, paused: false, readyState: 4 };
  vm.runInNewContext(source.slice(start, end + '\n    }, 1000);'.length), {
    setInterval: f => { callback = f; }, graph: { current: { ctx: { state: 'interrupted', resume: async () => {} } } },
    onPlain: { current: false }, switching: { current: false }, vSwap: { current: false }, prep: { current: null },
    main: () => main, musicSwitch: { current: { toPlain() { switched++; } } },
  });
  for (let i = 0; i < 4; i++) { main.currentTime++; callback(); }
  assert.equal(switched, 1);
});
