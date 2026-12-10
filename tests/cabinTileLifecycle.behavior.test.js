const test = require('node:test');
const assert = require('node:assert/strict');

test('removed tile does not start image loading after a delayed cache result', async () => {
  const { startCachedTile } = await import('../components/cabin/cabinTileLifecycle.ts');
  let resolveCache, started = 0;
  const controller = new AbortController();
  const promise = startCachedTile({ signal: controller.signal, get: () => new Promise(r => { resolveCache = r; }), start: () => { started++; }, fail: () => assert.fail('unexpected failure') });
  controller.abort(); resolveCache(new Blob(['cached'])); await promise;
  assert.equal(started, 0);
});

test('active tile starts with cached data and cache errors are reported', async () => {
  const { startCachedTile } = await import('../components/cabin/cabinTileLifecycle.ts');
  const data = new Blob(['cached']); let seen;
  await startCachedTile({ signal: new AbortController().signal, get: async () => data, start: value => { seen = value; }, fail: () => assert.fail('unexpected failure') });
  assert.equal(seen, data);
  let error;
  await startCachedTile({ signal: new AbortController().signal, get: async () => { throw new Error('bad cache'); }, start: () => assert.fail('unexpected start'), fail: e => { error = e; } });
  assert.equal(error.message, 'bad cache');
});

test('cancelled tint image releases blob and cannot execute pixel work or callback', async () => {
  const { tintTile } = await import('../lib/cabinTint.ts');
  const oldDocument = global.document, oldImage = global.Image, oldRevoke = URL.revokeObjectURL;
  let image, draws = 0, completed = 0, revoked = [];
  global.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => { draws++; }, getImageData: () => ({data: new Uint8ClampedArray(4)}), putImageData: () => {} }) }) };
  global.Image = class { constructor() { image = this; } };
  URL.revokeObjectURL = url => revoked.push(url);
  try {
    const controller = new AbortController();
    tintTile('blob:cached', 'brightness(1)', () => { completed++; }, controller.signal);
    const onload = image.onload;
    controller.abort(); onload();
    assert.deepEqual(revoked, ['blob:cached']); assert.equal(draws, 0); assert.equal(completed, 0);
  } finally { global.document = oldDocument; global.Image = oldImage; URL.revokeObjectURL = oldRevoke; }
});

test('rerouting redraws overlays without fitting then restoring a temporary map view', () => {
  const fs = require('node:fs');
  const src = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const draw = src.slice(src.indexOf('  function draw('), src.indexOf('  /* ---------- 寄り道'));
  const reroute = src.slice(src.indexOf('  async function reroute('), src.indexOf('  /* ---------- 位置が来るたび'));
  assert.match(draw, /if \(fit\) MAP\.fitBounds/);
  assert.match(reroute, /draw\(false\)/);
  assert.doesNotMatch(reroute, /MAP\.setView/);
});
