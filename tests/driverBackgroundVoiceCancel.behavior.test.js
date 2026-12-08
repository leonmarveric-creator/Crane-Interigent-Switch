const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function harness(useMusic = true) {
  const source = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
  const start = source.indexOf('    voiceOver(url:');
  const end = source.indexOf('\n    /** 次に流す:', start);
  assert.ok(start >= 0 && end > start);
  const body = ts.transpile(`const api = { ${source.slice(start, end)} }; api.voiceOver;`);
  const pending = [], timers = new Map(); let nextTimer = 0;
  function audio(src, playing) {
    let value = new URL(src, 'https://example.test').href;
    return { dataset: { primed: '1' }, paused: !playing, readyState: 4, currentTime: 42, loop: true, volume: .8, duration: 3, onended: null,
      get src() { return value; }, set src(v) { value = new URL(v, 'https://example.test').href; },
      play() { this.paused = false; return new Promise((resolve, reject) => pending.push({resolve, reject, src: this.src})); },
      pause() { this.paused = true; }, addEventListener() {}, removeEventListener() {},
    };
  }
  const plain = audio('/song.mp3', true), voice = audio('/voice.mp3', false);
  const ctx = { plain: { current: plain }, vEl: { current: voice }, vSwap: { current: false }, vFail: { current: false }, activeVoice: { current: null }, onPlain: { current: useMusic }, URL, location: { href: 'https://example.test/' },
    setTimeout: (fn) => { const id = ++nextTimer; timers.set(id, fn); return id; }, clearTimeout: id => timers.delete(id), Promise };
  return { play: vm.runInNewContext(body, ctx), plain, voice, pending, timers, ctx };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('already cancelled voice does not start', async () => {
  const h = harness(), c = new AbortController(); c.abort(); let started = 0;
  assert.equal(await h.play('/narration.mp3', () => started++, c.signal), false);
  assert.equal(h.pending.length, 0); assert.equal(started, 0); assert.equal(h.plain.src, 'https://example.test/song.mp3');
});

test('cancellation while voice is waiting restores the song and ignores late play completion', async () => {
  const h = harness(), c = new AbortController(); let started = 0;
  const result = h.play('/narration.mp3', () => started++, c.signal);
  c.abort(); assert.equal(await result, false);
  assert.equal(h.plain.src, 'https://example.test/song.mp3'); assert.equal(h.plain.currentTime, 42);
  assert.equal(h.pending.length, 2); h.pending[0].resolve(); await flush();
  assert.equal(started, 0); assert.equal(h.timers.size, 1);
  h.pending[1].resolve(); await flush(); assert.equal(h.ctx.vSwap.current, false);
});

test('cancellation stops a separate voice element and does not report started on late resolution', async () => {
  const h = harness(false), c = new AbortController(); let started = 0;
  const result = h.play('/narration.mp3', () => started++, c.signal); c.abort();
  assert.equal(await result, false); assert.equal(h.voice.paused, true);
  h.pending[0].resolve(); await flush(); assert.equal(started, 0); assert.equal(h.timers.size, 0);
});

test('starting a new separate voice cancels the previous one without a late callback', async () => {
  const h = harness(false); let started = 0;
  const first = h.play('/first.mp3', () => started++);
  const second = h.play('/second.mp3', () => started++);
  assert.equal(await first, false); h.pending[0].resolve(); await flush();
  assert.equal(started, 0); assert.equal(h.voice.paused, false);
  h.pending[1].resolve(); await flush(); assert.equal(started, 1);
  h.voice.onended(); assert.equal(await second, true);
});

test('cancelling an already playing voice clears its timer and restores the song once', async () => {
  const h = harness(), c = new AbortController(); let started = 0;
  const result = h.play('/narration.mp3', () => started++, c.signal);
  h.pending[0].resolve(); await flush(); assert.equal(started, 1); assert.equal(h.timers.size, 1);
  c.abort(); assert.equal(await result, false); assert.equal(h.pending.length, 2);
  assert.equal(h.plain.src, 'https://example.test/song.mp3'); assert.equal(h.timers.size, 1);
  h.pending[1].resolve(); await flush(); assert.equal(h.ctx.vSwap.current, false);
});

test('a normally completed voice remains successful after a later cancellation', async () => {
  const h = harness(false), c = new AbortController(); let started = 0;
  const result = h.play('/narration.mp3', () => started++, c.signal);
  h.pending[0].resolve(); await flush(); h.voice.onended();
  assert.equal(await result, true); assert.equal(started, 1); assert.equal(h.timers.size, 0);
  c.abort(); assert.equal(h.voice.paused, false);
});
