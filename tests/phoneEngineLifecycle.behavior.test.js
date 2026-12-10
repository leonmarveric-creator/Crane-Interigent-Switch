const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const read = file => fs.readFileSync(file, 'utf8');
const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function boot() {
  const source = read('components/cabin/CabinApp.tsx');
  const start = source.indexOf('  useEffect(() => {', source.indexOf('/* ---------- 起動 ---------- */'));
  const end = source.indexOf('  }, []);', start) + '  }, []);'.length;
  assert.ok(start >= 0 && end > start, 'execute the real boot effect');
  const calls = { engineCreated: 0, engineDisposed: 0, deadheadHidden: 0, musicStarted: 0, musicStopped: 0 };
  let cleanup;
  let resolveRoutes;
  const routeResponse = new Promise(resolve => { resolveRoutes = resolve; });
  const stage = {};
  const eng = { current: null }, dhRef = { current: null };
  const engine = { resize() {}, weather() {}, dispose() { calls.engineDisposed++; } };
  const noop = () => {};
  const context = {
    useEffect(fn) { cleanup = fn(); }, createDepartureSender: () => ({ stop() {} }),
    createSecureChannel() {}, loadDepartureKey() {}, rtJoinMsg() {}, rtOn: () => false,
    window: { addEventListener() {}, removeEventListener() {} }, navigator: {},
    localStorage: { getItem: () => null }, PHONE: true, PHONE_DEV: {}, PHONE_SAVE: false, TEST: null,
    setDev: noop, setTapped: noop, setNeedSetup: noop, setSaved: noop,
    root: { current: { querySelector: () => stage } }, host: { current: { firstChild: {} } },
    tripRef: { current: null }, wxRef: { current: null }, eng, dhRef,
    loadLeaflet: () => Promise.resolve(), fetch: () => routeResponse,
    createEngine() { calls.engineCreated++; return engine; },
    createDeadhead: () => ({ hide() { calls.deadheadHidden++; }, dispose() { calls.deadheadHidden++; } }),
    createPhoneMusic: () => ({ start() { calls.musicStarted++; }, stop() { calls.musicStopped++; }, dispose() { calls.musicStopped++; } }),
    tileCount: () => Promise.resolve(0), toParent() {},
    CABIN_CH: 'test', setTimeout: () => 1, clearTimeout() {}, Date,
    toast(message) { throw new Error(message); },
  };
  vm.runInNewContext(compile(source.slice(start, end)), context, { filename: 'CabinApp.boot.tsx' });
  return { calls, eng, dhRef, cleanup: () => cleanup(), ready: () => resolveRoutes({ json: async () => ({}) }) };
}

test('unmounting the phone cabin disposes its engine and clears the stale ref', async () => {
  const s = boot(); s.ready(); await settle();
  assert.equal(s.calls.engineCreated, 1);
  s.cleanup();
  assert.equal(s.calls.engineDisposed, 1, 'release the old engine when the parent remounts the cabin');
  assert.equal(s.eng.current, null);
});

test('unmounting the phone cabin stops the music panel document listeners', async () => {
  const s = boot(); s.ready(); await settle();
  assert.equal(s.calls.musicStarted, 1);
  s.cleanup();
  assert.equal(s.calls.musicStopped, 1, 'stop the retained phone music controller');
});

test('unmounting the phone cabin hides the deadhead map, RAF and polling', async () => {
  const s = boot(); s.ready(); await settle(); s.cleanup();
  assert.equal(s.calls.deadheadHidden, 1);
  assert.equal(s.dhRef.current, null);
});

test('route loading completed after unmount cannot create another engine', async () => {
  const s = boot(); s.cleanup(); s.ready(); await settle();
  assert.equal(s.calls.engineCreated, 0);
  assert.equal(s.calls.musicStarted, 0);
});

function engineLifecycle({ localContext = true } = {}) {
  const source = read('components/cabin/cabinEngine.ts');
  const tree = ts.createSourceFile('cabinEngine.ts', source, ts.ScriptTarget.Latest, true);
  const engine = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'createEngine');
  const dispose = engine.body.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'dispose');
  assert.ok(dispose, 'engine must expose a permanent disposal distinct from reusable trip stop');
  const calls = { tripStopped: 0, npDisposed: 0, aiDisposed: 0, telemetryDisposed: 0, mapRemoved: 0, localClosed: 0, revoked: [], voiceReleased: 0, checkinListenerRemoved: 0 };
  const intervals = new Map(); let next = 0;
  const context = {
    disposed: false, engineTick: 0,
    setInterval(fn) { const id = ++next; intervals.set(id, fn); return id; }, clearInterval(id) { intervals.delete(id); },
    stop() { calls.tripStopped++; },
    npv: { dispose() { calls.npDisposed++; } }, ai: { dispose() { calls.aiDisposed++; } },
    tele: { dispose() { calls.telemetryDisposed++; } }, MAP: { remove() { calls.mapRemoved++; } },
    blobs: { one: 'blob:one', two: 'blob:two' }, URL: { revokeObjectURL: value => calls.revoked.push(value) },
    voice: { onended: null, onerror: null, removeAttribute() { calls.voiceReleased++; }, load() {} },
    releaseVoice(voice) { voice.removeAttribute('src'); },
    onCheckinTab() {}, checkinPanel: { removeEventListener(name, fn) { assert.equal(name, 'click'); assert.equal(fn, context.onCheckinTab); calls.checkinListenerRemoved++; } },
    ctx: localContext ? { close() { calls.localClosed++; return Promise.resolve(); } } : null,
  };
  const tick = engine.body.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(tree) === 'engineTick'));
  assert.ok(tick, 'the one-second engine scheduler must have an owner');
  context.guide = context.toilet = context.lock = context.holo = context.air = { on: () => false, since: () => 20000, dispose() {} };
  context.ai.tick = () => { throw new Error('disposed engine tick ran'); };
  context.wcTick = context.slTick = context.holoTick = () => {};
  context.holoHush = false;
  vm.runInNewContext(compile(tick.getText(tree) + '\n' + dispose.getText(tree) + '\nthis.dispose = dispose;'), context);
  return { dispose: context.dispose, calls, intervals, context };
}

test('engine disposal releases its scheduler, map, visual controllers, local audio and cached blobs once', () => {
  const s = engineLifecycle(); assert.equal(s.intervals.size, 1);
  s.dispose(); s.dispose();
  assert.equal(s.intervals.size, 0);
  for (const key of ['tripStopped', 'npDisposed', 'aiDisposed', 'telemetryDisposed', 'mapRemoved', 'localClosed', 'voiceReleased', 'checkinListenerRemoved']) assert.equal(s.calls[key], 1, key);
  assert.deepEqual(s.calls.revoked.sort(), ['blob:one', 'blob:two']);
});

test('phone disposal does not close the parent shared audio context', () => {
  const s = engineLifecycle({ localContext: false }); s.dispose();
  assert.equal(s.calls.localClosed, 0);
});

test('an already queued drive layout cannot access the removed Leaflet map', () => {
  const source = read('components/cabin/cabinEngine.ts');
  const tree = ts.createSourceFile('cabinEngine.ts', source, ts.ScriptTarget.Latest, true);
  const engine = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'createEngine');
  const drive = engine.body.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(declaration => declaration.name.getText(tree) === 'drive'));
  let driveContext, layouts = 0;
  const context = { disposed: false, createDrive(c) { driveContext = c; }, MAP: { invalidateSize() { layouts++; } } };
  vm.runInNewContext(compile(drive.getText(tree)), context);
  driveContext.layout(); assert.equal(layouts, 1, 'visible live cabin can resize');
  context.disposed = true; driveContext.layout();
  assert.equal(layouts, 1, 'stop schedules a frame but disposal must make it inert');
});

test('telemetry disposal clears its otherwise permanent one-second interval', () => {
  const module = { exports: {} }, intervals = new Map(); let next = 0;
  const context = {
    exports: module.exports, module, require: () => ({}),
    setInterval(fn) { const id = ++next; intervals.set(id, fn); return id; }, clearInterval(id) { intervals.delete(id); },
  };
  vm.runInNewContext(compile(read('components/cabin/cabinTelemetry.ts')), context);
  const telemetry = module.exports.createTelemetry({ el: () => null, head: () => null, lang: () => 'ja', on: () => false });
  assert.equal(intervals.size, 1);
  assert.equal(typeof telemetry.dispose, 'function', 'telemetry owner needs a terminal release');
  telemetry.dispose(); telemetry.dispose();
  assert.equal(intervals.size, 0);
});

test('phone music permanent disposal removes its body panels, callbacks and global listeners', () => {
  const body = new Set(), listeners = new Set(), timers = new Map(); let next = 0;
  const element = () => ({
    style: {}, classList: { add() {}, remove() {}, contains: () => false },
    addEventListener() {}, querySelector: () => element(),
    remove() { body.delete(this); },
  });
  const events = kind => ({
    addEventListener(name) { listeners.add(kind + ':' + name); },
    removeEventListener(name) { listeners.delete(kind + ':' + name); },
  });
  const document = {
    ...events('document'), getElementById: () => ({}), createElement: element,
    body: { appendChild(el) { body.add(el); } },
  };
  const schedule = fn => { const id = ++next; timers.set(id, fn); return id; };
  const window = { ...events('window'), __CAB_LITE: true, parent: { __cabMusic: { state: () => null } }, setTimeout: schedule };
  const module = { exports: {} };
  vm.runInNewContext(compile(read('components/cabin/cabinPhoneMusic.ts')), {
    exports: module.exports, module, window, document, setTimeout: schedule,
    clearTimeout: id => timers.delete(id),
  });
  const music = module.exports.createPhoneMusic({ lang: () => 'ja', active: () => true });
  music.start();
  assert.equal(body.size, 2, 'music controls and hint are attached outside the React root');
  assert.equal(listeners.size, 2);
  assert.equal(typeof music.dispose, 'function');
  music.dispose(); music.dispose();
  assert.equal(body.size, 0);
  assert.equal(listeners.size, 0);
  assert.equal(timers.size, 0);
  music.start();
  assert.equal(listeners.size, 0, 'a stale caller cannot revive the removed controller');
});

for (const [file, factory, stopper] of [
  ['cabinGuide', 'createGuide', 'stop'],
  ['cabinToilet', 'createToilet', 'stop'],
  ['cabinLock', 'createLock', 'stop'],
  ['cabinDeadhead', 'createDeadhead', 'hide'],
]) test(`${file} permanent disposal unregisters its voice after stopping its reusable view`, () => {
  const source = read(`components/cabin/${file}.ts`);
  const tree = ts.createSourceFile(file + '.ts', source, ts.ScriptTarget.Latest, true);
  const controller = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === factory);
  const dispose = controller.body.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'dispose');
  assert.ok(dispose, `${file} needs permanent disposal for a removed cabin`);
  const returned = controller.body.statements.find(node => ts.isReturnStatement(node));
  assert.ok(returned.expression.properties.some(node => node.name?.getText(tree) === 'dispose'), 'the owner must be able to call dispose');
  let stopped = 0, released = 0, pollingStopped = 0, listenerRemoved = 0;
  const voice = {};
  const syncRadarVisibility = () => {};
  const context = { disposed: false, el: voice, [stopper]() { stopped++; }, releaseVoice(el) { assert.equal(el, voice); released++; },
    planePoll: { stop() { pollingStopped++; } }, syncRadarVisibility,
    document: { removeEventListener(name, listener) { assert.equal(name, 'visibilitychange'); assert.equal(listener, syncRadarVisibility); listenerRemoved++; } } };
  vm.runInNewContext(compile(dispose.getText(tree) + '\nthis.dispose = dispose;'), context);
  context.dispose(); context.dispose();
  assert.equal(stopped, 1);
  assert.equal(released, 1);
  if (file === 'cabinDeadhead') { assert.equal(pollingStopped, 1); assert.equal(listenerRemoved, 1); }
});
