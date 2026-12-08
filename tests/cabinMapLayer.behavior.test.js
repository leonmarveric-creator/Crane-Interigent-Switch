const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
function setup(phone) {
  const src = fs.readFileSync('components/cabin/cabinMapLayer.ts', 'utf8');
  const js = stripTypeScriptTypes(src, {mode:'strip'}).replace(/export /g, '');
  const context = {}; vm.createContext(context); vm.runInContext(js+'\nthis.createCabinMapLayer = createCabinMapLayer;', context);
  const active = new Set(), loads = [], removed = [];
  const layer = context.createCabinMapLayer({ phone, mode:'photo', add(mode) { const item = {mode}; loads.push(mode); active.add(item); return item; }, remove(item) { removed.push(item.mode); active.delete(item); } });
  return {layer, loads, removed, active};
}
test('phone does not load guest map tiles while idle or deadheading, and releases them after a guest trip', () => {
  const x=setup(true); assert.deepEqual(x.loads, []);
  x.layer.setMode('dark'); assert.deepEqual(x.loads, []);
  x.layer.start(); assert.deepEqual(x.loads, ['dark']); assert.equal(x.active.size, 1);
  x.layer.start(); assert.deepEqual(x.loads, ['dark']);
  x.layer.setMode('photo'); assert.deepEqual(x.loads, ['dark','photo']); assert.deepEqual(x.removed,['dark']); assert.equal(x.active.size,1);
  x.layer.stop(); assert.equal(x.active.size, 0); assert.deepEqual(x.removed,['dark','photo']);
  x.layer.start(); assert.equal(x.active.size, 1); assert.deepEqual(x.loads,['dark','photo','photo']);
});
test('iPad keeps its existing map while idle and through trip stop', () => {
  const x=setup(false); assert.deepEqual(x.loads,['photo']); x.layer.start(); x.layer.stop();
  assert.equal(x.active.size,1); assert.deepEqual(x.removed,[]);
});
