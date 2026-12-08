const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync('public/cabin/holo/holo.js', 'utf8');

test('phone keeps its reduced pixel ratio even when the scene switches to low quality', () => {
  const match = code.match(/ha=\/lite\/\.test\(location\.search\),sa=\(\)=>(.*?);Zn\.setPixelRatio/);
  assert.ok(match, 'pixel ratio chooser exists');
  const ratio = vm.runInNewContext(`(ha, devicePixelRatio, window) => ${match[1]}`);
  assert.equal(ratio(false, 0.7, { __XS: true }), 0.7);
  assert.equal(ratio(true, 0.7, { __XS: true }), 0.7);
  assert.equal(ratio(true, 2, { __XS: false }), 1);
});

function createPipeline(xs, quality) {
  const start = code.indexOf('Jn=', code.indexOf('Zn=new fs('));
  const end = code.indexOf(';var xh=', start);
  assert.ok(start >= 0 && end > start, 'renderer pipeline exists');
  const src = code.slice(start, end);
  const calls = { composer: 0, bloom: 0, renderer: 0 };
  class Composer { constructor() { calls.composer++; } addPass() {} setPixelRatio() {} setSize() {} render() {} }
  class Bloom { constructor() { calls.bloom++; } }
  const ctx = { window: { __XS: xs, __HQ: quality }, Zn: { render() { calls.renderer++; } }, hn: {}, yi: { updateProjectionMatrix() {} }, te: { clientWidth: 100, clientHeight: 200 }, Zr: Composer, Jr: class {}, $i: Bloom, $r: class {}, bt: class {}, _hz() {}, sa: () => 0.7 };
  vm.createContext(ctx);
  vm.runInContext(src + ';Jn.render();', ctx);
  return calls;
}

test('phone renders the same scene directly without unused post-processing buffers', () => {
  assert.deepEqual(createPipeline(true, 'ul'), { composer: 0, bloom: 0, renderer: 1 });
});

test('standard tablet keeps the existing composer and bloom', () => {
  assert.deepEqual(createPipeline(false, 'std'), { composer: 1, bloom: 1, renderer: 0 });
});

function frameCounts(query) {
  const html = fs.readFileSync('public/cabin/holo/index.html', 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  let pending = [];
  const window = { requestAnimationFrame(cb) { pending.push(cb); return pending.length; } };
  const ctx = { window, location: { search: query }, HTMLCanvasElement: function Canvas() {} };
  ctx.HTMLCanvasElement.prototype.getContext = () => ({});
  vm.runInNewContext(script, ctx);
  let a = 0, b = 0;
  function frameA() { a++; window.requestAnimationFrame(frameA); }
  function frameB() { b++; window.requestAnimationFrame(frameB); }
  window.requestAnimationFrame(frameA); window.requestAnimationFrame(frameB);
  for (let i = 1; i <= 120; i++) {
    const callbacks = pending; pending = [];
    callbacks.forEach((fn) => fn(i * 1000 / 120));
  }
  return { a, b };
}

test('phone caps each animation loop near 24fps even on 120Hz screens', () => {
  const counts = frameCounts('?q=ul&xs=1');
  assert.ok(counts.a >= 23 && counts.a <= 25, `first loop ran ${counts.a} times`);
  assert.ok(counts.b >= 23 && counts.b <= 25, `second loop ran ${counts.b} times`);
});

test('standard quality leaves display refresh rate unchanged', () => {
  assert.deepEqual(frameCounts('?q=std'), { a: 120, b: 120 });
});
