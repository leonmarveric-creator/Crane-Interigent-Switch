const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function harness({ lite = true, started = false } = {}) {
  let now = 1000, nextId = 0, dataReads = 0;
  const frames = new Map(), timers = new Map(), audio = [];
  const metrics = { queries: 0, writes: 0, layouts: 0, draws: {} };
  const elements = new Map(), images = [];
  function element(id) {
    const classes = new Set();
    let content = '';
    const el = {
      id, style: { setProperty() { metrics.writes++; } }, dataset: {}, children: [],
      parentElement: { clientWidth: 900 }, parentNode: null, nextSibling: null,
      clientWidth: 900, clientHeight: 700, width: 112, height: 112,
      classList: {
        add(...keys) { keys.forEach(key => classes.add(key)); },
        remove(...keys) { keys.forEach(key => classes.delete(key)); },
        contains: key => classes.has(key),
        toggle(key, value) { const on = value ?? !classes.has(key); if (on) classes.add(key); else classes.delete(key); return on; },
      },
      setAttribute() {}, remove() { el.removed = true; },
      appendChild(child) { child.parentNode = el; child.parentElement = el; el.children.push(child); },
      insertBefore(child) { el.appendChild(child); },
      querySelector: selector => get(selector), querySelectorAll: () => [],
      getBoundingClientRect: () => ({ width: 900, height: 700, left: 0, top: 0, bottom: 700 }),
      getContext() {
        metrics.draws[id] = (metrics.draws[id] ?? 0) + 1;
        return new Proxy({}, { get: (_target, key) => key.toString().startsWith('create') ? () => ({ addColorStop() {} }) : () => {} });
      },
    };
    for (const key of ['textContent', 'innerHTML']) Object.defineProperty(el, key, {
      get: () => content,
      set(value) { content = value; metrics.writes++; },
    });
    for (const key of ['offsetWidth', 'scrollWidth', 'offsetHeight']) Object.defineProperty(el, key, { get() { metrics.layouts++; return key === 'offsetHeight' ? 300 : 400; } });
    return el;
  }
  function get(selector) { if (!elements.has(selector)) elements.set(selector, element(selector)); return elements.get(selector); }
  const stage = get('.stage'); stage.classList.add('trip');
  get('.mapHome').appendChild(get('#map')); get('.roomHome').appendChild(get('.roomb'));
  const root = { querySelector(selector) { metrics.queries++; return get(selector); }, querySelectorAll: () => [] };
  const window = { __CAB_LITE: lite, devicePixelRatio: 1, setInterval(fn) { window.tick = fn; return 1; } };
  const document = { hidden: false, visibilityState: 'visible', createElement: element, documentElement: element('html') };
  const modules = new Map();
  const context = {
    window, document, Math, console, Uint8Array, Set, AbortController, clearInterval() {},
    Date: class extends Date { static now() { return now; } },
    performance: { now: () => now }, requestAnimationFrame(fn) { const id = ++nextId; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(fn, ms) { const id = ++nextId; timers.set(id, { fn, at: now + ms }); return id; }, clearTimeout(id) { timers.delete(id); },
    Audio: class { constructor() { audio.push(this); } pause() { this.paused = true; } load() {} removeAttribute(key) { if (key === 'src') this.src = ''; } }, Image: class { constructor() { images.push(this); } },
  };
  function load(file) {
    if (file === 'lib/cabinAudio.ts') return { stopVoice(el) { el.pause(); }, releaseVoice(el) { el.pause(); el.removeAttribute('src'); el.load(); }, playSafe() {}, unlockAudio() {} };
    if (modules.has(file)) return modules.get(file);
    const module = { exports: {} }; modules.set(file, module.exports);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
    const requireTs = name => load(name.startsWith('@/') ? name.slice(2) + '.ts' : path.posix.normalize(path.posix.join(path.posix.dirname(file), name)) + '.ts');
    vm.runInNewContext(code, { ...context, exports: module.exports, module, require: requireTs }, { filename: file });
    return module.exports;
  }
  const np = () => load('components/cabin/cabinNowPlaying.ts').createNowPlaying({
    root, stage, map: { invalidateSize() {}, getZoom: () => 14, setZoom() {}, panTo() {} }, refit() {}, car: () => null,
    started: () => started, lang: () => 'ja', setLang() {}, tripInfo: () => null, cmd() {}, tick() {},
  });
  const ai = (ctx = {}) => load('components/cabin/cabinAi.ts').createAi({ root, stage, ...ctx });
  return {
    load, np, ai, get, stage, window, document, metrics, images, audio,
    resetMetrics() { metrics.queries = metrics.writes = metrics.layouts = 0; metrics.draws = {}; },
    step(ms = 120) { now += ms; const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn(now)); },
    runTimers() { const ready = [...timers].filter(([, timer]) => timer.at <= now); ready.forEach(([id, timer]) => { timers.delete(id); timer.fn(); }); },
    pendingFrames: () => frames.size, pendingTimers: () => timers.size,
    now: () => now,
    drive(data) { return load('components/cabin/cabinDrive.ts').createDrive({ host: () => stage, layout() {}, canShow: () => true, route: () => ({ key: 't1', dir: 'in' }), data() { dataReads++; return data; } }); },
    dataReads: () => dataReads,
  };
}
module.exports = { harness };
