const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
  let code = fs.readFileSync(require('node:path').join(__dirname, '../lib/fxAudio.ts'), 'utf8')
    .replace('export function installFxAudio(): boolean', 'function installFxAudio()')
    .replace('window as any', 'window').replace('top0: AudioContext | null', 'top0')
    .replace('window.top as any', 'window.top');
  const fetched = [];
  const nodes = [];
  const events = {};
  const ac = {
    state: 'running', currentTime: 0, destination: {}, resume() {},
    decodeAudioData(bytes, done) {
      const buffer = { duration: 2, length: 262144, numberOfChannels: 1 };
      done(buffer);
      return Promise.resolve(buffer);
    },
    createGain() { return { gain: {}, connect() {}, disconnect() {} }; },
    createBufferSource() {
      const node = { connect() {}, start() { this.started = true; }, stop() { this.stopped = true; } };
      nodes.push(node);
      return node;
    }
  };
  const window = { addEventListener(name, fn) { events[name] = fn; } };
  window.top = { __topAC: ac };
  const context = { window, fetch(url) { fetched.push(url); return Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }); }, atob, Uint8Array, Promise };
  vm.runInNewContext(code + '\ninstallFxAudio();', context);
  return { Audio: window.Audio, window, fetched, nodes, events };
}

async function ready(audio) { await audio._p; }

test('decoded sounds are reused but the cache is bounded and an evicted sound can play again', async () => {
  const { Audio, fetched, nodes } = setup();
  const first = new Audio('sound-0');
  await ready(first);
  const same = new Audio('sound-0');
  await ready(same);
  assert.equal(fetched.length, 1);
  await first.play();
  for (let i = 1; i <= 30; i++) await ready(new Audio(`sound-${i}`));
  assert.equal(nodes[0].started, true, 'eviction must not interrupt a playing sound');
  assert.equal(nodes[0].stopped, undefined);
  const again = new Audio('sound-0');
  await ready(again);
  assert.equal(fetched.filter((url) => url === 'sound-0').length, 2, 'old decoded audio should be evicted');
  await again.play();
  assert.equal(nodes[1].started, true);
});

test('pagehide and explicit cleanup stop playing audio and clear the cache', async () => {
  const { Audio, window, fetched, nodes, events } = setup();
  const first = new Audio('voice');
  await first.play();
  events.pagehide();
  assert.equal(nodes[0].stopped, true);
  await first.play();
  window.__cabFreeAudio();
  assert.equal(nodes[1].stopped, true);
  await ready(new Audio('voice'));
  assert.equal(fetched.filter((url) => url === 'voice').length, 2);
});

test('cleanup while a voice is loading prevents late playback or a stale cache entry', async () => {
  const { Audio, window, fetched, nodes } = setup();
  const voice = new Audio('slow');
  const playing = voice.play();
  window.__cabFreeAudio();
  await playing;
  assert.equal(nodes.length, 0, 'a late decode must not start after cleanup');
  await ready(new Audio('slow'));
  assert.equal(fetched.filter((url) => url === 'slow').length, 2, 'late decode must not restore the cleared cache');
});

test('a completed voice can be played again with the same audio instance', async () => {
  const { Audio, nodes, fetched } = setup();
  const voice = new Audio('repeat');
  let ended = 0;
  voice.addEventListener('ended', () => { ended++; });
  await voice.play();
  nodes[0].onended();
  assert.equal(ended, 1);
  assert.equal(voice.ended, true);
  await voice.play();
  assert.equal(nodes[1].started, true);
  assert.equal(fetched.length, 1);
});
