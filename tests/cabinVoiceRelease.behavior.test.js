const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function audioModule() {
  const module = { exports: {} }, timers = [];
  const code = ts.transpileModule(fs.readFileSync('lib/cabinAudio.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, { module, exports: module.exports, Set, Map, setTimeout: fn => timers.push(fn) });
  return { ...module.exports, timers };
}

function voice(fail = false) {
  const handlers = new Map();
  const el = {
    src: 'voice.mp3', paused: true, pauses: 0, plays: 0, loads: 0,
    addEventListener(event, run) { handlers.set(event, run); },
    removeEventListener(event, run) { if (handlers.get(event) === run) handlers.delete(event); },
    pause() { this.pauses++; this.paused = true; handlers.get('pause')?.(); },
    removeAttribute(key) { if (key === 'src') this.src = ''; },
    load() { this.loads++; },
    play() { this.plays++; if (fail) return Promise.reject(new Error('interrupted')); this.paused = false; handlers.get('play')?.(); return Promise.resolve(); },
  };
  return { el, handlers };
}

test('released voice players detach registry listeners and are not visited by later voices', () => {
  const audio = audioModule(), first = voice(), second = voice();
  audio.playSafe(first.el, () => {}, () => {});
  assert.equal(first.handlers.size, 2);
  audio.releaseVoice(first.el); audio.releaseVoice(first.el);
  assert.equal(first.handlers.size, 0, 'registry listeners must not retain a removed player');
  assert.equal(first.el.src, '', 'detached players release their media source');
  assert.ok(first.el.loads > 0, 'resetting the player releases buffered audio');
  first.el.paused = false; const pauses = first.el.pauses;
  audio.playSafe(second.el, () => {}, () => {});
  assert.equal(first.el.pauses, pauses, 'the registry must release the old player itself');
});

test('releasing a voice invalidates a pending playback retry', async () => {
  const audio = audioModule(), first = voice(true);
  audio.playSafe(first.el, () => {}, () => {}); await Promise.resolve();
  assert.equal(audio.timers.length, 1);
  audio.releaseVoice(first.el);
  audio.timers[0]();
  assert.equal(first.el.plays, 1, 'a disposed voice must not be restarted by a failed-play retry');
});

test('an immediately released voice cannot wake its removed audio context after rejection', async () => {
  const audio = audioModule(), first = voice(true); let wakes = 0;
  audio.playSafe(first.el, () => wakes++, () => {});
  audio.releaseVoice(first.el); await Promise.resolve();
  assert.equal(wakes, 0);
  assert.equal(audio.timers.length, 0, 'a stopped voice has no reason to schedule a retry');
});
