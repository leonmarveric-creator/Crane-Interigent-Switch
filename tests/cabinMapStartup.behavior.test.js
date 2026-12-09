const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('phone trip sizes and positions its map before loading its tile layer', () => {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.slice(source.indexOf('async function start(t: CabinTrip'), source.indexOf('/* ---------- 🚗 右下'));
  const layout = start.indexOf('stage.classList.add("phone-map")');
  const size = start.indexOf('MAP.invalidateSize(false)', layout);
  const draw = start.indexOf('draw();');
  const load = start.indexOf('baseLayer.start();');
  assert.ok(layout >= 0 && layout < size, 'phone map layout is applied before measuring');
  assert.ok(size < draw && draw < load, 'route bounds are set before tile layer loads');
  assert.match(start.slice(layout - 80, layout), /__CAB_LITE/);
});
