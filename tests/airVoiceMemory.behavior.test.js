const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadFunctions(name, decode) {
  const source = fs.readFileSync(`public/cabin/air/${name}.html`, 'utf8');
  const match = source.match(/async function loadVO\([\s\S]*?\n(?=let talkEnd=)/);
  assert.ok(match, 'voice loader exists');
  const ctx = { VO: { one: { b: 'AQ==' }, two: { b: 'Ag==' }, unused: { b: 'Aw==' } }, VB: {}, AC: { decodeAudioData: decode }, atob: (s) => Buffer.from(s, 'base64').toString('binary'), Uint8Array };
  vm.runInNewContext(match[0], ctx);
  return ctx;
}

for (const scene of ['pickup', 'boost']) {
  test(`${scene} decodes only requested voice clips`, async () => {
    const calls = [];
    const ctx = loadFunctions(scene, async b => { calls.push(new Uint8Array(b)[0]); return `buffer-${calls.length}`; });
    await ctx.loadVO(['one', 'two'], () => true);
    assert.deepEqual(calls, [1, 2]);
    assert.equal(ctx.VB.one, 'buffer-1');
    assert.equal(ctx.VB.two, 'buffer-2');
    assert.equal(ctx.VB.unused, undefined);
  });
  test(`${scene} does not retain a decoded clip or continue after cancellation`, async () => {
    let complete;
    const calls = [];
    const ctx = loadFunctions(scene, b => { calls.push(new Uint8Array(b)[0]); return new Promise(r => { complete = r; }); });
    let active = true;
    const pending = ctx.loadVO(['one', 'two'], () => active);
    active = false;
    complete('late buffer');
    await pending;
    assert.deepEqual(calls, [1]);
    assert.equal(ctx.VB.one, undefined);
  });
  test(`${scene} can still load the next clip when one fails`, async () => {
    const ctx = loadFunctions(scene, async b => { if (new Uint8Array(b)[0] === 1) throw Error('bad'); return 'valid'; });
    await ctx.loadVO(['one', 'two'], () => true);
    assert.equal(ctx.VB.one, undefined);
    assert.equal(ctx.VB.two, 'valid');
  });
}

function pickupPlayback(options) {
  const source = fs.readFileSync('public/cabin/air/pickup.html', 'utf8');
  const match = source.match(/async function play\(\)\{[^\n]+/);
  assert.ok(match);
  const decoded = [];
  const ctx = { run: 0, MODEP: options.mode, DS: 'target', DST: { target: { air: options.air } }, PK: { target: { v: 'pk', air: options.air } }, HUM: options.hum, GFL: options.flight, VB: { old: 'old' }, loadVO: async (keys, ok) => { decoded.push(...keys); assert.equal(ok(), true); }, playHome: () => 'home', playPick: () => 'pick' };
  vm.runInNewContext(match[0], ctx);
  return { ctx, decoded };
}

test('pickup preloads just the selected homebound scenario', async () => {
  for (const [air, hum, expected] of [[true, true, ['hb1', 'hb2', 'hbh', 'hb3']], [false, false, ['hb1', 'hb3']]]) {
    const { ctx, decoded } = pickupPlayback({ mode: 'home', air, hum });
    assert.equal(await ctx.play(), 'home');
    assert.deepEqual(decoded, expected);
    assert.equal(ctx.VB.old, undefined);
  }
});

test('pickup selects the correct flight and standby messages', async () => {
  for (const [air, hum, flight, expected] of [[true, true, 'AB123', ['pk', 'pfh']], [true, false, 'AB123', ['pk', 'pfl']], [false, true, '', ['pk', 'pst']]]) {
    const { ctx, decoded } = pickupPlayback({ mode: 'pick', air, hum, flight });
    assert.equal(await ctx.play(), 'pick');
    assert.deepEqual(decoded, expected);
  }
});

test('cancelled pickup does not begin the scene after voice decoding', async () => {
  const { ctx } = pickupPlayback({ mode: 'home', air: false, hum: false });
  let complete;
  ctx.loadVO = () => new Promise(r => { complete = r; });
  const pending = ctx.play();
  ctx.run++;
  complete();
  assert.equal(await pending, undefined);
});

for (const scene of ['pickup', 'boost']) {
  test(`${scene} keeps wireframe coordinates only for wireframe rendering`, () => {
    const source = fs.readFileSync(`public/cabin/air/${scene}.html`, 'utf8');
    const at = source.indexOf('B[k].full.push([x,y,z])');
    assert.ok(at >= 0);
    const step = source.slice(source.lastIndexOf('\n', at) + 1, source.indexOf('\n', at)).replace(/\}$/, '');
    for (const wire of [false, true]) {
      const ctx = { B: { car: { full: [], p: [], f: [] } }, k: 'car', x: 1, y: 2, z: 3, f: true, skip: false, WIRE: wire };
      vm.runInNewContext(`for(let i=0;i<1;i++){${step}}`, ctx);
      assert.equal(ctx.B.car.full.length, wire ? 1 : 0);
      assert.deepEqual(ctx.B.car.p, [1, 2, 3]);
    }
  });
}
