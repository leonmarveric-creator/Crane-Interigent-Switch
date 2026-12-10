const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function arrivalFunction() {
  const file = 'components/cabin/cabinEngine.ts';
  const source = fs.readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  let found;
  function walk(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === 'arrive') found = node; else ts.forEachChild(node, walk); }
  walk(tree); assert.ok(found);
  return ts.transpileModule(found.getText(tree), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
}
function setup() {
  let now = 0, activeHolo = false, activeAir = true;
  const intervals = [], events = [];
  const element = { firstChild: {}, classList: { add() {}, remove() {} } };
  const ctx = {
    trip: { id: 'first', dir: 'in' }, arrived: false, disposed: false, arrWait: false,
    slNext: () => events.push('obsolete callback'), wcOn: false,
    Date: { now: () => now }, setInterval: fn => { intervals.push(fn); return fn; }, clearInterval: fn => { const i = intervals.indexOf(fn); if (i >= 0) intervals.splice(i, 1); },
    holo: { on: () => activeHolo, stop: () => { activeHolo = false; events.push('stop hologram'); } },
    air: { on: () => activeAir, close: () => { activeAir = false; events.push('close effect'); } },
    $: () => element, T: { arrived: 'arrived', ltOn: 'on' }, setText() {}, cqOff() {}, roomTexts() {}, arriveS() {}, say() {},
    outScene: () => undefined, byeS() {}, byeKey: '', T_() {}, ai: { event: () => events.push('arrival') },
  };
  vm.createContext(ctx); vm.runInContext(arrivalFunction(), ctx);
  return { ctx, intervals, events, setNow: n => { now = n; }, setAir: v => { activeAir = v; }, setHolo: v => { activeHolo = v; } };
}
test('stalled welcome or Starlink effect is closed after 70 seconds and arrival happens once', () => {
  for (const kind of ['welcome', 'starlink']) {
    const s = setup();
    if (kind === 'welcome') { s.ctx.slNext = null; s.ctx.wcOn = true; }
    s.ctx.arrive(); assert.equal(s.ctx.arrived, false); assert.equal(s.intervals.length, 1);
    s.setNow(70001); s.intervals[0]();
    assert.equal(s.ctx.arrived, true); assert.equal(s.intervals.length, 0);
    assert.equal(s.events.filter(e => e === 'arrival').length, 1);
    assert.ok(s.events.includes('close effect')); assert.equal(s.ctx.slNext, null); assert.equal(s.ctx.wcOn, false);
    s.ctx.arrive(); assert.equal(s.events.filter(e => e === 'arrival').length, 1);
  }
});
test('a normal effect finishes without being forcibly closed', () => {
  const s = setup(); s.ctx.arrive(); s.setAir(false); s.intervals[0]();
  assert.equal(s.ctx.arrived, true); assert.equal(s.events.includes('close effect'), false);
});
test('old trip wait cannot complete or alter a new trip', () => {
  const s = setup(); s.ctx.arrive(); s.ctx.trip = { id: 'second', dir: 'in' }; s.setNow(70001); s.intervals[0]();
  assert.equal(s.ctx.arrived, false); assert.equal(s.intervals.length, 0); assert.deepEqual(s.events, []);
});
