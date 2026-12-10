const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

function setup() {
  const src = fs.readFileSync('components/cabin/cabinTrains.ts', 'utf8');
  const js = stripTypeScriptTypes(src, { mode: 'strip' }).replace(/^import .*;\s*$/gm, '').replace(/export /g, '');
  let ticks = 0, timer, rects = 1; const listeners = new Map(), classes = new Set();
  const host = { className: '', innerHTML: '' };
  const box = { appendChild() {}, getClientRects: () => ({ length: rects }), classList: { contains: x => classes.has(x), add: x => classes.add(x), remove: x => classes.delete(x) } };
  const title = { innerHTML: 'original' };
  const document = { hidden: false, createElement: () => host, addEventListener: (name, cb) => listeners.set(name, cb), removeEventListener: name => listeners.delete(name) };
  const window = { __CAB_BG: false };
  const sandbox = { document, window, Date, Math, Set, Array, String,
    setInterval: fn => { timer = fn; return 1; }, clearInterval: () => { timer = null; },
    jstNow: () => ({ min: 0, hol: false }), nextTrains: () => { ticks++; return []; }, stName: s => s,
    OP_NAME: {}, TRAIN_TYPES: {}, schedPos() {}, typeName() {} };
  vm.createContext(sandbox); vm.runInContext(js + '\nthis.createTrains = createTrains;', sandbox);
  const trains = sandbox.createTrains({ box, title, lang: () => 'en' });
  return { trains, document, window, ticks: () => ticks, tick: () => timer?.(), rects: v => { rects = v; }, visible: () => listeners.get('visibilitychange')?.(), title };
}

test('hidden phone side panel avoids rebuilding the timetable and resumes when visible', () => {
  const h = setup(); h.rects(0); h.trains.show([{name:'Station'}]); h.tick(); h.tick();
  assert.equal(h.ticks(), 0);
  h.rects(1); h.tick(); assert.equal(h.ticks(), 1);
  h.tick(); assert.equal(h.ticks(), 2);
  h.trains.hide(); assert.equal(h.title.innerHTML, 'original');
});
test('visible tablet panel stops while backgrounded or covered and refreshes on return', () => {
  const h = setup(); h.trains.show([{name:'Station'}]); assert.equal(h.ticks(), 1);
  h.document.hidden = true; h.tick(); assert.equal(h.ticks(), 1);
  h.document.hidden = false; h.visible(); assert.equal(h.ticks(), 2);
  h.window.__CAB_BG = true; h.tick(); assert.equal(h.ticks(), 2);
  h.window.__CAB_BG = false; h.tick(); assert.equal(h.ticks(), 3);
  h.trains.hide(); h.visible(); assert.equal(h.ticks(), 3);
});
