const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function mapOptions(lite) {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const line = source.split('\n').find(value => value.includes('const MAP = L.map('));
  assert.ok(line, 'cabin engine creates the Leaflet map');
  let options;
  const script = ts.transpileModule(line, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(script, { window: { __CAB_LITE: lite }, $: id => id, L: { map: (_element, value) => { options = value; } } });
  return options;
}

test('phone uses the application resize handler instead of Leaflet automatic resizing', () => {
  assert.equal(mapOptions(true).trackResize, false);
});

test('tablet keeps Leaflet automatic resizing enabled', () => {
  assert.notEqual(mapOptions(false).trackResize, false);
});

function layerOptions(lite) {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const line = source.split('\n').find(value => value.includes('add: (m) => new CachedLayer('));
  assert.ok(line, 'cabin engine creates a tile layer');
  const code = 'const layer = {\n' + line + '\n}; layer.add("photo");';
  const script = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  let options;
  class CachedLayer { constructor(_url, value) { options = value; } addTo() {} }
  vm.runInNewContext(script, { window: { __CAB_LITE: lite }, CachedLayer, TILES: { photo: 'tile' }, MAP: {} });
  return options;
}

test('phone retains fewer offscreen tiles while tablet keeps its existing buffer', () => {
  assert.equal(layerOptions(true).keepBuffer, 1);
  assert.equal(layerOptions(false).keepBuffer, 4);
});
