const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function load(parent, scene = 'depart') {
  const html = fs.readFileSync(`public/cabin/air/${scene}.html`, 'utf8');
  const match = html.match(/<script>\/\* departure remote audio bridge \*\/([\s\S]*?)<\/script>/);
  assert.ok(match, 'departure remote audio bridge exists');
  const window = { parent };
  vm.runInNewContext(match[1], { window, parent });
  return window.__departRemote;
}

test('without an acknowledged phone, departure audio stays local', async () => {
  const sent = [];
  const bridge = load({ __departAudioPrepare: async () => false, __departAudioCue: cue => sent.push(cue) });
  assert.equal(await bridge.prepare(), false);
  assert.equal(bridge.cue({ kind: 'voice', name: 'd1' }), false);
  bridge.stop();
  assert.equal(sent.length, 0);
});

test('an acknowledged phone receives cues and a single stop', async () => {
  const sent = [];
  const bridge = load({ __departAudioPrepare: async () => true, __departAudioCue: cue => sent.push(cue) });
  assert.equal(await bridge.prepare(), true);
  assert.equal(bridge.cue({ kind: 'voice', name: 'd1' }), true);
  assert.equal(bridge.cue({ kind: 'ticks', durationMs: 2400, intervalMs: 90 }), true);
  bridge.stop();
  bridge.stop();
  assert.deepEqual(sent.map(cue => cue.kind), ['voice', 'ticks', 'stop']);
  assert.equal(bridge.cue({ kind: 'fx', name: 'impact', args: [] }), false);
});

test('closing while phone preparation is pending cancels the remote session', async () => {
  let complete;
  const sent = [];
  const bridge = load({ __departAudioPrepare: () => new Promise(resolve => { complete = resolve; }), __departAudioCue: cue => sent.push(cue) });
  const preparing = bridge.prepare();
  bridge.stop();
  complete(true);
  assert.equal(await preparing, false);
  assert.deepEqual(sent.map(cue => cue.kind), ['stop']);
});

test('a rejected or unavailable phone bridge keeps departure audio local', async () => {
  for (const parent of [{}, { __departAudioPrepare: async () => { throw new Error('unavailable'); } }]) {
    const bridge = load(parent);
    assert.equal(await bridge.prepare(), false);
  }
});

test('satellite bridge requests satellite-specific audio',async()=>{
 const requested=[]; const bridge=load({__departAudioPrepare:async (source,scene)=>{requested.push(scene);return true},__departAudioCue:()=>true},'satlink2');
 assert.equal(await bridge.prepare(),true); assert.deepEqual(requested,['satlink2']); bridge.stop();
});
