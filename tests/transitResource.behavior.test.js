const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('public/cabin/transit/index.html', 'utf8');
function block(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a, `missing executable section ${start}`);
  return html.slice(a, b);
}

test('lite phone renderer uses a single device pixel and retains the 3D scene', () => {
  let ratio;
  const code = block('const cv=$("gl")', 'const S=new THREE.Scene()');
  const ctx = { $: () => ({}), innerWidth: 390, innerHeight: 844, location: { search: '?q=lite' }, devicePixelRatio: 3,
    THREE: { WebGLRenderer: class { setPixelRatio(v) { ratio = v; } setClearColor() {} } }, Math };
  vm.runInNewContext(code, ctx);
  assert.equal(ratio, 1);
});

test('resize bursts render one final size and cleanup cancels a pending resize', () => {
  const code = block('/* transit resize lifecycle */', '/* end transit resize lifecycle */');
  let callbacks = new Map(), next = 0, sizes = 0, handler;
  const ctx = { setTimeout(fn) { callbacks.set(++next, fn); return next; }, clearTimeout(id) { callbacks.delete(id); },
    addEventListener(type, fn) { if (type === 'resize') handler = fn; }, size() { sizes++; } };
  vm.runInNewContext(code + '\nthis.cancelResize=cancelTransitResize;', ctx);
  handler(); handler(); handler(); assert.equal(callbacks.size, 1);
  [...callbacks.values()].forEach(fn => fn()); callbacks.clear(); assert.equal(sizes, 1);
  handler(); ctx.cancelResize(); assert.equal(callbacks.size, 0);
});

test('closing the parent explicitly releases the train WebGL context before removing the iframe', () => {
  const ts = fs.readFileSync('components/cabin/cabinTransit.ts', 'utf8');
  const a = ts.indexOf('  function close()'), b = ts.indexOf('  function onMsg', a);
  assert.ok(a >= 0 && b > a);
  const code = ts.slice(a, b).replace(/: [A-Za-z][A-Za-z0-9<>\[\] |]*/g, '');
  const events = [];
  const iframe = { contentWindow: { __transitDispose: () => events.push('dispose') } };
  const ctx = { ov: { querySelector: () => iframe, remove: () => events.push('remove') }, waitTimer: 0, c: { onChange() {} }, window: { clearInterval() {}, removeEventListener() {} }, onMsg() {} };
  vm.runInNewContext(code + '\nclose();', ctx);
  assert.deepEqual(events, ['dispose', 'remove']);
});

test('cleanup is idempotent and releases composer targets and WebGL without relying on composer.dispose', () => {
  const code = block('/* transit resource lifecycle */', '/* end transit resource lifecycle */');
  const calls = [];
  const disposable = (name) => ({ dispose() { calls.push(name); } });
  const ctx = { window: {}, addEventListener() {}, transitDisposed: false, transitRaf: 1, transitTick: 2, transitHud: 3,
    cancelTransitResize() { calls.push('resize'); }, cancelAnimationFrame() { calls.push('frame'); },
    clearInterval() { calls.push('interval'); }, clearTimeout() { calls.push('timeout'); },
    S: { traverse(fn) { fn({ geometry: disposable('geometry'), material: disposable('material') }); } },
    comp: { renderTarget1: disposable('target1'), renderTarget2: disposable('target2') }, bloom: disposable('bloom'),
    R: { dispose() { calls.push('renderer'); }, forceContextLoss() { calls.push('context'); } } };
  vm.runInNewContext(code, ctx);
  ctx.window.__transitDispose(); ctx.window.__transitDispose();
  assert.deepEqual(calls, ['resize', 'frame', 'interval', 'timeout', 'geometry', 'material', 'target1', 'target2', 'bloom', 'renderer', 'context']);
});

test('renderer and context are released even if a scene resource throws during cleanup', () => {
  const code = block('/* transit resource lifecycle */', '/* end transit resource lifecycle */');
  const calls = [];
  const ctx = { window: {}, addEventListener() {}, transitDisposed: false, transitRaf: 1, transitTick: 2, transitHud: 3,
    cancelTransitResize() {}, cancelAnimationFrame() {}, clearInterval() {}, clearTimeout() {},
    S: { traverse(fn) { fn({ geometry: { dispose() { throw Error('geometry failure'); } }, material: { dispose() { calls.push('material'); } } }); } },
    comp: null, bloom: null, R: { dispose() { calls.push('renderer'); }, forceContextLoss() { calls.push('context'); } } };
  vm.runInNewContext(code, ctx);
  ctx.window.__transitDispose();
  assert.deepEqual(calls, ['material', 'renderer', 'context']);
});

test('train rendering pauses behind a parent overlay only on phones and resumes when it closes', () => {
  const code = block('/* transit cover state */', '/* end transit cover state */');
  const parent = { __CAB_LITE: true, __CAB_BGP: false, __CAB_RFX: false, __CAB_FX: false };
  const ctx = { window: { parent } };
  vm.runInNewContext(code + '\nthis.covered=transitCovered;', ctx);
  assert.equal(ctx.covered(), false);
  for (const key of ['__CAB_BGP', '__CAB_RFX', '__CAB_FX']) {
    parent[key] = true; assert.equal(ctx.covered(), true, key);
    parent[key] = false; assert.equal(ctx.covered(), false, key);
  }
  parent.__CAB_LITE = false; parent.__CAB_BGP = true;
  assert.equal(ctx.covered(), false, 'iPad behavior is unchanged');
  const frame = block('function frame(now)', '// 組み上がり');
  assert.match(frame, /transitCovered\(\)/, 'the animation must actually honor cover state');
});
