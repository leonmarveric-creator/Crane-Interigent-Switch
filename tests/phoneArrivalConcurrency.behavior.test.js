const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function functionSource(file, name) {
  const source = fs.readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  let found;
  function walk(n) { if (ts.isFunctionDeclaration(n) && n.name?.text === name) found = n; else ts.forEachChild(n, walk); }
  walk(tree); assert.ok(found, `missing ${name}`);
  return ts.transpileModule(found.getText(tree), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
}
function setup() {
  const tasks = []; const events = []; let now = 20000;
  const context = {
    window: { __CAB_LITE: true, __CAB_RFX: false, __CAB_RFXEND: 0 }, Date: { now: () => now },
    trip: { id: 'first', dir: 'out' }, disposed: false, airEarly: false, arrivalPending: null, holoEndAt: 0, voiceN: 0, ai: { busy: () => false, waiting: () => false },
    holo: { on: () => false }, air: { on: () => false, since: () => 20000 }, phoneTransitOn: () => false,
    T_: (delay, fn) => tasks.push(fn), byeS: () => events.push('sound'),
    airGo: scene => events.push(scene), markDone: () => events.push('done'),
  };
  vm.createContext(context); vm.runInContext(functionSource('components/cabin/cabinEngine.ts', 'queueArrivalScene'), context);
  return { context, tasks, events, setNow: n => { now = n; } };
}
test('phone waits until the previous room effect and its release interval have ended', () => {
  const s = setup(); s.context.window.__CAB_RFX = true;
  s.context.queueArrivalScene('t2'); assert.deepEqual(s.events, []);
  s.context.window.__CAB_RFX = false; s.context.window.__CAB_RFXEND = 20000; s.setNow(21000); s.tasks.shift()();
  assert.deepEqual(s.events, []);
  s.setNow(30001); s.tasks.shift()(); assert.deepEqual(s.events, ['sound', 't2', 'done']);
});
test('old trip cannot start a queued arrival and duplicate requests do not create two scenes', () => {
  const s = setup(); s.context.window.__CAB_RFX = true;
  s.context.queueArrivalScene('t1'); s.context.queueArrivalScene('t1'); assert.equal(s.tasks.length, 1);
  s.context.trip = { id: 'second', dir: 'out' }; s.context.window.__CAB_RFX = false; s.tasks.shift()();
  assert.deepEqual(s.events, []);
});
test('safe mode recorded after a crash is passed to the phone arrival scene', () => {
  const context = { off: () => false, frame: () => ({}), el: { classList: { add() {} } }, fx() {}, guard() {},
    window: { setInterval: () => 1, setTimeout: () => 1 }, topAC: () => null, c: { ac: () => null, lang: () => 'ja', duck() {} },
    URLSearchParams, hqSet() {}, fxSafe: key => key === 'arr2_t2', clearInterval() {}, clearTimeout() {},
    setInterval: () => 1, setTimeout: () => 1, duckT: 0, maxT: 0, closeT: 0, close() {} };
  let frame; context.frame = () => frame = {};
  vm.createContext(context); vm.runInContext(functionSource('components/cabin/cabinAirport.ts', 'arrive2'), context);
  context.arrive2({ s: 't2' }); assert.match(frame.src, /[?&]safe=1(?:&|$)/);
});
test('a room hologram must finish and release before the arrival scene starts', () => {
  const s = setup(); let active = true; s.context.holo.on = () => active;
  s.context.queueArrivalScene('t1'); assert.deepEqual(s.events, []);
  active = false; s.context.holoEndAt = 20000; s.setNow(26000); s.tasks.shift()(); assert.deepEqual(s.events, []);
  s.setNow(32001); s.tasks.shift()(); assert.deepEqual(s.events, ['sound', 't1', 'done']);
});
test('arrival scheduling is used both before and at destination', () => {
  const file = 'components/cabin/cabinEngine.ts';
  assert.match(functionSource(file, 'airEarlyTick'), /queueArrivalScene\(s\)/);
  assert.match(functionSource(file, 'arrive'), /queueArrivalScene\(scene\)/);
});
test('iPad keeps the previous immediate transition to the arrival scene', () => {
  const s = setup(); s.context.window.__CAB_LITE = false; s.context.holo.on = () => true;
  s.context.holo.stop = () => s.events.push('stop');
  s.context.queueArrivalScene('t1'); assert.deepEqual(s.events, ['stop', 'sound', 't1', 'done']);
});

test('an arrival waiting for another effect remains pending, then clears when started', () => {
  const s = setup(); s.context.window.__CAB_RFX = true;
  s.context.queueArrivalScene('t2'); assert.ok(s.context.arrivalPending);
  s.context.window.__CAB_RFX = false; s.tasks.shift()();
  assert.equal(s.context.arrivalPending, null); assert.deepEqual(s.events, ['sound', 't2', 'done']);
});
test('a cancelled or replaced pending arrival cannot start or clear a newer pending arrival', () => {
  const s = setup(); s.context.window.__CAB_RFX = true; s.context.queueArrivalScene('t1');
  const oldTask = s.tasks.shift(); s.context.trip = { id: 'second', dir: 'out' };
  s.context.airEarly = false; s.context.arrivalPending = null; s.context.queueArrivalScene('t2');
  const newPending = s.context.arrivalPending; oldTask();
  assert.equal(s.context.arrivalPending, newPending); assert.deepEqual(s.events, []);
  s.context.arrivalPending = null; s.context.window.__CAB_RFX = false; s.tasks.shift()();
  assert.deepEqual(s.events, []);
});
test('pending arrival is included in the trip idle check and cleared on stop', () => {
  const src = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  assert.match(src, /const endIfIdle = \(\) => \{[\s\S]*?if \([^\n]*arrivalPending/);
  assert.match(functionSource('components/cabin/cabinEngine.ts', 'stop'), /arrivalPending = null/);
});
test('a stalled previous effect cannot hold a trip open indefinitely', () => {
  const s = setup(); s.context.window.__CAB_RFX = true; s.context.queueArrivalScene('t1');
  s.setNow(90001); s.tasks.shift()();
  assert.equal(s.context.arrivalPending, null); assert.deepEqual(s.events, []); assert.equal(s.tasks.length, 0);
});

test('arrival waits for a navigation or AI voice that starts while another effect releases', () => {
  for (const kind of ['navigation', 'ai']) {
    const s = setup(); s.context.window.__CAB_RFX = true; s.context.queueArrivalScene('t1');
    s.context.window.__CAB_RFX = false;
    if (kind === 'navigation') s.context.voiceN = 1; else s.context.ai.busy = () => true;
    s.setNow(100000); s.tasks.shift()();
    assert.deepEqual(s.events, []); assert.ok(s.context.arrivalPending);
    s.context.voiceN = 0; s.context.ai.busy = () => false; s.tasks.shift()();
    assert.deepEqual(s.events, ['sound', 't1', 'done']);
  }
});
test('arrival pending and its running scene both hold the AI closing line until the scene is closed', () => {
  const file = 'components/cabin/cabinEngine.ts';
  const src = fs.readFileSync(file, 'utf8');
  const expr = src.match(/voiceBusy: \(\) => ([^,]+),/);
  assert.ok(expr);
  const s = setup(); s.context.window.__CAB_RFX = true;
  s.context.holo.on = () => false; s.context.phoneTransitOn = () => false;
  vm.runInContext(`this.aiVoiceBusy = () => ${expr[1]}`, s.context);
  s.context.queueArrivalScene('t1');
  assert.equal(s.context.aiVoiceBusy(), true);
  s.context.window.__CAB_RFX = false;
  s.context.air.on = () => s.events.includes('t1');
  s.tasks.shift()();
  assert.equal(s.context.arrivalPending, null);
  assert.equal(s.context.aiVoiceBusy(), true);
  s.context.air.on = () => false;
  assert.equal(s.context.aiVoiceBusy(), false);
});
