const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadAudio(navigator, timer = setTimeout) {
  const source = fs.readFileSync(require.resolve('../lib/iosAudio.ts'), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const context = { exports: {}, setTimeout: timer };
  if (navigator !== undefined) context.navigator = navigator;
  vm.runInNewContext(code, context);
  return context.exports;
}

test('explicit reset refreshes an already-playback session on separate tasks', async () => {
  const writes = [], pending = [];
  let value = 'playback';
  const audioSession = { get type() { return value; }, set type(next) { writes.push(next); value = next; } };
  const result = loadAudio({ audioSession }, fn => pending.push(fn)).resetPlaybackSession();
  assert.deepEqual(writes, ['ambient']);
  assert.equal(pending.length, 1);
  pending[0]();
  assert.equal(await result, true);
  assert.deepEqual(writes, ['ambient', 'playback']);
});

test('reset safely handles absent or unavailable audio session API', async () => {
  assert.equal(await loadAudio().resetPlaybackSession(), false);
  assert.equal(await loadAudio({}).resetPlaybackSession(), false);
  assert.equal(await loadAudio({ get audioSession() { throw Error('blocked'); } }).resetPlaybackSession(), false);
});

test('reset still attempts playback when the preliminary transition fails', async () => {
  const writes = [];
  const audioSession = { set type(next) { writes.push(next); if (next === 'ambient') throw Error('unsupported'); } };
  assert.equal(await loadAudio({ audioSession }).resetPlaybackSession(), true);
  assert.deepEqual(writes, ['ambient', 'playback']);
});

test('reset reports failure when playback mode cannot be applied', async () => {
  const audioSession = { set type(next) { if (next === 'playback') throw Error('blocked'); } };
  assert.equal(await loadAudio({ audioSession }).resetPlaybackSession(), false);
});

test('ordinary playback session activation does not toggle an active session', () => {
  const writes = [];
  const audioSession = { get type() { return 'playback'; }, set type(next) { writes.push(next); } };
  loadAudio({ audioSession }).playbackSession();
  assert.deepEqual(writes, []);
});
