const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
const tree = ts.createSourceFile('DriverMusic.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const factory = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'useDriverMusic');
const statements = factory.body.statements;
const state = statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(tree) === '[lyrOnCar, setLyrOnCar]'));
const restore = statements.find(node => ts.isExpressionStatement(node) && node.getText(tree).includes('localStorage.getItem("drvLyrCar")'));
const api = statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(tree) === 'api')).declarationList.declarations[0].initializer;
const setter = api.properties.find(node => node.name?.getText(tree) === 'setLyrOnCar');
const compile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText;

function preference(initial, unavailable = false) {
  let value, reads = 0;
  const stored = new Map(initial == null ? [] : [['drvLyrCar', initial]]), effects = [];
  const context = {
    useState(initialValue) { value = typeof initialValue === 'function' ? initialValue() : initialValue; return [value, next => { value = next; }]; },
    useEffect(effect) { effects.push(effect); },
    localStorage: {
      getItem(key) { reads++; if (unavailable) throw Error('storage denied'); return stored.get(key) ?? null; },
      setItem(key, next) { if (unavailable) throw Error('storage denied'); stored.set(key, next); },
    },
  };
  vm.runInNewContext(compile(state.getText(tree) + '\n' + restore.getText(tree) + '\nthis.api = ({' + setter.getText(tree) + '});'), context);
  return { value: () => value, reads: () => reads, stored, restore: () => effects.forEach(effect => effect()), set: next => context.api.setLyrOnCar(next) };
}

test('CarPlay lyrics default on before browser effects without reading storage during render', () => {
  const s = preference(null);
  assert.equal(s.value(), true, 'server and initial client render use the same enabled default');
  assert.equal(s.reads(), 0, 'storage belongs to the mount effect to avoid hydration differences');
});

for (const [saved, unavailable, expected] of [[null, false, true], ['0', false, false], ['1', false, true], [null, true, true]]) {
  test(`CarPlay lyrics restore ${unavailable ? 'unavailable storage' : saved == null ? 'unset preference' : 'saved ' + saved} as ${expected ? 'ON' : 'OFF'}`, () => {
    const s = preference(saved, unavailable); s.restore();
    assert.equal(s.value(), expected);
  });
}

function render(name, music) {
  const declaration = tree.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  const module = { exports: {} };
  const context = {
    module, exports: module.exports,
    React: { createElement(type, props, ...children) { return { type, props: props ?? {}, children: children.flat(Infinity) }; } },
    CoverArt() {}, SeekBar() {}, QueueBox() {}, MLANGS: { en: 'English' }, fmt: value => String(value), sfx: { blip() {} },
  };
  vm.runInNewContext(compile(declaration.getText(tree)), context);
  return module.exports[name]({ m: music, t: value => value, onOpen() {}, onArrive() {}, onFull() {}, autoLang: {}, autoWho: {} });
}
function nodes(node) {
  if (!node || typeof node !== 'object') return [];
  return [node, ...node.children.flatMap(nodes)];
}
const text = node => typeof node === 'string' ? node : node && typeof node === 'object' ? node.children.map(text).join('') : '';
function music(preference) {
  return {
    get lyrOnCar() { return preference.value(); }, setLyrOnCar: preference.set,
    tracks: [], list: [], lrc: [], li: -1, queue: [], playing: false, track: null, cur: { p: 'in', l: 'en', i: 0 }, pos: 0, dur: 0,
  };
}

test('home player exposes a visible CarPlay lyrics toggle that persists OFF and ON', () => {
  const setting = preference(null); setting.restore(); const m = music(setting);
  const button = () => nodes(render('MusicPlayer', m)).find(node => node.type === 'button' && String(node.props['aria-label']).includes('CarPlay'));
  let toggle = button();
  assert.ok(toggle, 'the home music player must expose the setting without opening another sheet');
  assert.equal(toggle.props.type, 'button');
  assert.equal(toggle.props['aria-pressed'], true);
  assert.match(text(toggle), /CarPlay/); assert.match(text(toggle), /ON/);
  toggle.props.onClick();
  toggle = button(); assert.equal(toggle.props['aria-pressed'], false); assert.match(text(toggle), /OFF/);
  assert.equal(setting.stored.get('drvLyrCar'), '0');
  toggle.props.onClick();
  toggle = button(); assert.equal(toggle.props['aria-pressed'], true); assert.match(text(toggle), /ON/);
  assert.equal(setting.stored.get('drvLyrCar'), '1');
});

test('music settings identify the same CarPlay switch and stay synchronized with the home player', () => {
  const setting = preference('0'); setting.restore(); const m = music(setting);
  let toggle = nodes(render('MusicSheet', m)).find(node => node.type === 'button' && node.props.role === 'switch');
  assert.ok(toggle, 'settings switch has an accessible role');
  assert.match(toggle.props['aria-label'], /CarPlay/);
  assert.equal(toggle.props['aria-checked'], false);
  toggle.props.onClick();
  toggle = nodes(render('MusicPlayer', m)).find(node => node.type === 'button' && String(node.props['aria-label']).includes('CarPlay'));
  assert.equal(toggle.props['aria-pressed'], true);
  assert.equal(setting.stored.get('drvLyrCar'), '1');
});
