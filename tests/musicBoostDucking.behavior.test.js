const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('normal ASTREA speech lowers music to twenty percent and restores the chosen level', () => {
  const source = fs.readFileSync(path.join(__dirname, '../components/driver/DriverMusic.tsx'), 'utf8');
  const start = source.indexOf('    duck(on: boolean) {');
  const end = source.indexOf('    /** 画面が消えている', start);
  assert.ok(start >= 0 && end > start);
  const method = source.slice(start, end).replace('on: boolean', 'on').replace(/,\s*$/, '');
  const fades = [], duckWanted = { current: false };
  const context = { duckWanted, playing: true, switching: { current: false }, onPlain: { current: false },
    graph: { current: null }, document: { visibilityState: 'visible' }, vol: { current: .8 },
    fadeTo: (value, duration) => fades.push({ value, duration }) };
  const api = vm.runInNewContext(`({${method}})`, context);
  api.duck(true); api.duck(false);
  assert.equal(fades.length, 2);
  assert.ok(Math.abs(fades[0].value - .16) < .00001);
  assert.equal(fades[1].value, .8);
});

test('starting, selecting or resuming a song respects an ongoing voice duck', () => {
  const source = fs.readFileSync(path.join(__dirname, '../components/driver/DriverMusic.tsx'), 'utf8');
  const pending = [...source.matchAll(/a\.play\(\)\.then\(\(\) => fadeTo\(([^,]+), (?:1500|2000)\)\)/g)].map(m => m[1]);
  assert.ok(pending.length >= 3, 'all normal playback start paths fade in');
  for (const expression of pending) {
    const context = { duckWanted: { current: true }, vol: { current: .8 } };
    assert.ok(Math.abs(vm.runInNewContext(expression, context) - .16) < .00001, `voice duck must be applied to ${expression}`);
    context.duckWanted.current = false;
    assert.equal(vm.runInNewContext(expression, context), .8);
  }
});
