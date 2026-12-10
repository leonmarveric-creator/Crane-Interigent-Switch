const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function harness({ safe = [], phone = true } = {}) {
  const frames = [];
  const element = tag => {
    const classes = new Set();
    return { tag, className: '', style: {}, contentWindow: {},
      classList: { add: (...x) => x.forEach(k => classes.add(k)), remove: (...x) => x.forEach(k => classes.delete(k)), contains: k => classes.has(k), toggle() {} },
      querySelector: () => element('button'), insertBefore: f => frames.push(f), appendChild() {}, remove() {},
    };
  };
  const window = { __CAB_LITE: phone, __CAB_HQ: phone ? 'xs' : undefined, setInterval: () => 1, setTimeout: () => 1, addEventListener() {} };
  window.parent = window; window.top = window;
  const document = { createElement: element, body: element('body'), documentElement: element('html'), getElementById: () => null, hidden: false };
  const mocks = {
    qrcode: { __esModule: true, default: { toString: async () => '' } },
    '@/lib/cabinHolo': { holoQs: () => '' },
    '@/lib/cabinSafe': { fxSafeInit() {}, fxRun() {}, fxMark() {}, freeFrame() {}, fxSafe: key => safe.includes(key) },
    '@/lib/cabinFxLog': { fxLogStart() {}, fxLogEnd() {} },
  };
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync('components/cabin/cabinAirport.ts', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  vm.runInNewContext(code, { window, document, module, exports: module.exports, require: name => mocks[name], URLSearchParams, location: { origin: 'https://example.test' }, setTimeout: () => 1, clearTimeout() {}, clearInterval() {}, Date, console });
  const airport = module.exports.createAirport({ host: () => element('stage'), lang: () => 'ja', ac: () => null, duck() {}, sfx() {} });
  return { airport, params: () => new URL(frames.at(-1).src, 'https://example.test').searchParams };
}

test('legacy arrival carries the guest details and remembered safety mode', () => {
  const h = harness({ safe: ['arr_t2'] });
  h.airport.arrive({ s: 't2', name: 'Guest', flight: 'AB123', room: '春', pax: 3, lang: 'en' });
  const p = h.params();
  for (const [key, value] of Object.entries({ s: 't2', l: 'en', nm: 'Guest', fl: 'AB123', rm: '春', np: '3', q: 'ul', xs: '1', lt: '1', safe: '1' })) assert.equal(p.get(key), value, key);
});

test('pickup and boost restore safety mode only for the marked scene', () => {
  const h = harness({ safe: ['pk_pick', 'boost'] });
  h.airport.pickup({ m: 'pick', s: 't1', name: 'Guest' });
  assert.equal(h.params().get('safe'), '1');
  h.airport.boost({ dir: 'in', lim: 80 });
  assert.equal(h.params().get('safe'), '1');
  const normal = harness(); normal.airport.pickup({ m: 'home', s: 't1' });
  assert.equal(normal.params().has('safe'), false);
});

test('iPad arrival keeps its standard quality when no scene is marked', () => {
  const h = harness({ phone: false });
  h.airport.arrive({ s: 'r1', flight: 'CD456', pax: 2 });
  const p = h.params();
  assert.equal(p.get('fl'), 'CD456');
  assert.equal(p.get('np'), '2');
  assert.equal(p.has('q'), false);
  assert.equal(p.has('safe'), false);
});
