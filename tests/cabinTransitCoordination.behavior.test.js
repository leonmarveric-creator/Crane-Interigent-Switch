const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');

function load() {
  const source = fs.readFileSync('components/cabin/cabinTransit.ts', 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const listeners = new Map(), timers = new Map(), events = []; let id = 0; const clock = { now: 1000 };
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.attributes = {}; this.className = ''; this.handlers = {}; this.contentDocument = { handlers: {}, addEventListener: (name, fn) => { this.contentDocument.handlers[name] = fn; } }; }
    addEventListener(name, fn) { this.handlers[name] = fn; }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.children.push(child); return child; }
    remove() { events.push('remove'); }
    setAttribute(k, v) { this.attributes[k] = v; }
    querySelector(selector) { return selector === 'iframe' ? this.children.find(x => x.tag === 'iframe') : null; }
  }
  const body = new Element('body'), head = new Element('head');
  const context = { exports: {}, Date: { now: () => clock.now }, location: { origin: 'https://test.local' },
    document: { body, head, getElementById: () => null, createElement: tag => new Element(tag) },
    window: { addEventListener: (k,v) => listeners.set(k,v), removeEventListener: k => listeners.delete(k),
      setInterval: fn => { timers.set(++id, fn); return id; }, clearInterval: id => timers.delete(id) } };
  vm.runInNewContext(js, context);
  return { create: context.exports.createTransitBtn, body, timers, events, clock };
}

test('train waits with a cancel button until the existing scene is released', () => {
  const h = load(); let busy = true, states = [];
  const transit = h.create({ lang: () => 'ja', canOpen: () => !busy, onChange: (on, visible) => states.push([on, visible]) });
  transit.show('rinku'); h.body.children[0].onclick();
  assert.equal(transit.on(), true);
  const panel = h.body.children[1];
  assert.equal(panel.querySelector('iframe'), undefined);
  assert.deepEqual(states, [[true, false]], 'waiting must block new scenes without hiding the current scene');
  assert.match(panel.children[0].textContent, /終了/);
  busy = false; [...h.timers.values()].forEach(fn => fn());
  assert.ok(panel.querySelector('iframe'));
  assert.deepEqual(states, [[true, false], [true, true]]);
  transit.hide(); assert.equal(transit.on(), false); assert.deepEqual(states, [[true, false], [true, true], [false, false]]);
});

test('cancel while waiting prevents a delayed iframe from starting', () => {
  const h = load(); let busy = true, states = [];
  const transit = h.create({ lang: () => 'en', canOpen: () => !busy, onChange: (on, visible) => states.push([on, visible]) });
  transit.show('hineno'); h.body.children[0].onclick();
  const panel = h.body.children[1]; panel.children[1].onclick();
  busy = false; [...h.timers.values()].forEach(fn => fn());
  assert.equal(panel.querySelector('iframe'), undefined);
  assert.equal(transit.on(), false); assert.deepEqual(states, [[true, false], [false, false]]);
});

test('arrival remains queued while trains are open and starts once after they close', () => {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  function queueArrivalScene('), end = source.indexOf('  /** お見送り:', start);
  assert.ok(start > 0 && end > start);
  const js = ts.transpileModule(source.slice(start, end), { compilerOptions: { module: ts.ModuleKind.None } }).outputText;
  const timers = [], events = []; let trainOpen = true;
  const context = { trip: { id: 'trip-1' }, airEarly: false, arrivalPending: null, disposed: false,
    voiceN: 0, ai: { busy: () => false, waiting: () => false }, phoneTransitOn: () => trainOpen, window: { __CAB_LITE: false },
    T_: (_, fn) => timers.push(fn), holo: { stop() { events.push('stop'); } },
    byeS() { events.push('bye'); }, airGo(s) { events.push(s); }, markDone() { events.push('done'); }, Date };
  vm.runInNewContext(js + '\nqueueArrivalScene("r1");', context);
  assert.deepEqual(events, []); assert.equal(timers.length, 1);
  timers.shift()(); assert.deepEqual(events, []);
  trainOpen = false; timers.shift()();
  assert.deepEqual(events, ['stop', 'bye', 'r1', 'done']);
});

test('a queued arrival is discarded if the trip changes before trains close', () => {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  function queueArrivalScene('), end = source.indexOf('  /** お見送り:', start);
  const js = ts.transpileModule(source.slice(start, end), { compilerOptions: { module: ts.ModuleKind.None } }).outputText;
  const timers = []; let calls = 0;
  const context = { trip: { id: 'old' }, airEarly: false, arrivalPending: null, disposed: false,
    phoneTransitOn: () => true, window: { __CAB_LITE: false }, T_: (_, fn) => timers.push(fn),
    holo: { stop() {} }, byeS() {}, airGo() { calls++; }, markDone() {}, Date };
  vm.runInNewContext(js + '\nqueueArrivalScene("r1");', context);
  context.trip = { id: 'new' }; timers.shift()(); assert.equal(calls, 0); assert.equal(timers.length, 0);
});


test('activity inside the train iframe resets the inactivity clock', () => {
  const h = load();
  const transit = h.create({ lang: () => 'ja', canOpen: () => true, onChange() {} });
  transit.show('rinku'); h.body.children[0].onclick();
  const frame = h.body.children[1].querySelector('iframe');
  frame.handlers.load();
  const original = transit.lastActivity();
  // A touch inside the iframe is captured in its own document.
  h.clock.now = original + 175000; frame.contentDocument.handlers.pointerdown();
  assert.equal(transit.lastActivity(), original + 175000);
  assert.equal(typeof frame.contentDocument.handlers.keydown, 'function');
});

test('arrival ends after train inactivity or the upper limit and ignores an old trip', () => {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('    const endIfIdle ='), end = source.indexOf('    T_(trip.dir', start);
  assert.ok(start > 0 && end > start);
  const run = (now, last, tripId = 'trip', busy = false, hidden = false, hiddenSince = 0, pending = null, parentHidden = false, pendingVoice = false) => {
    const timers = [], calls = [];
    const ctx = { trip: { id: tripId }, id: 'trip', arrivedAt: 0, trainHiddenSince: (hidden || parentHidden) ? hiddenSince : null, disposed: false, document: { hidden }, window: { __CAB_BGP: parentHidden }, Date: { now: () => now },
      guide: { on: () => busy }, toilet: { on: () => false }, lock: { on: () => false },
      air: { on: () => false, close() { calls.push('close'); } }, ai: { arrivalPending: () => pendingVoice, reset() { calls.push('reset'); } }, cancelCurrentVoice: () => calls.push('cancel'), arrivalPending: pending, phoneTransitOn: () => !calls.includes('hide'),
      transit: { lastActivity: () => last, hide() { calls.push('hide'); } },
      T_: (_, fn) => timers.push(fn), hooks: { onEnd(id) { calls.push(id); } } };
    vm.runInNewContext(source.slice(start, end) + '\nendIfIdle();', ctx);
    return { timers, calls };
  };
  assert.equal(run(179999, 0).timers.length, 1);
  assert.equal(run(180000, 0).timers.length, 1, 'reading without touching must stay open');
  assert.deepEqual(run(180000, 0, 'trip', false, true).calls, ['hide', 'trip']);
  assert.equal(run(500000, 0, 'trip', false, true, 499999).timers.length, 1, 'a newly locked screen gets its own grace period');
  assert.deepEqual(run(180000, 0, 'trip', false, true, 0, { id: 'trip' }).calls, ['hide', 'trip'], 'hidden auto-close cancels a pending arrival instead of launching it');
  assert.deepEqual(run(180000, 0, 'trip', false, false, 0, { id: 'trip' }, true).calls, ['hide', 'trip'], 'the parent app hiding the cabin also cancels arrival');
  assert.equal(run(200000, 199999).timers.length, 1);
  assert.deepEqual(run(1800000, 1799999).calls, ['hide', 'trip']);
  assert.equal(run(1799999, 1799999, 'trip', false, false, 0, null, false, true).timers.length, 1, 'arrival greeting must complete before ending the trip');
  assert.deepEqual(run(1800000, 1799999, 'trip', false, false, 0, null, false, true).calls, ['hide', 'cancel', 'reset', 'close', 'trip']);
  assert.deepEqual(run(1800000, 1799999, 'trip', false, false, 0, {id:'trip'}).calls, ['hide', 'cancel', 'reset', 'close', 'trip']);
  assert.deepEqual(run(1800000, 0, 'new-trip').calls, []);
  assert.equal(run(180000, 0, 'trip', true, true).timers.length, 1);
});
