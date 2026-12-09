const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup(phoneMap, loaded = true) {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  let rcar: any = null;');
  const end = source.indexOf('\n  function stop()', start);
  assert.ok(start >= 0 && end > start);
  const fragment = source.slice(start, end);
  const script = ts.transpileModule(`${fragment}\nthis.rcarOn = rcarOn;`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const calls = { mounts: 0, loads: 0 };
  const W = loaded ? { JVCAR: { mount: () => { calls.mounts++; return { stop() {} }; } } } : {};
  const stage = { classList: { contains: name => name === 'phone-map' && phoneMap } };
  const document = { getElementById: () => null, createElement: () => ({}), head: { appendChild: () => { calls.loads++; } } };
  const sandbox = { window: W, stage, document, trip: { id: 'trip' }, kmhNow: 0, $: () => ({ classList: { add() {}, remove() {} } }), setTimeout };
  vm.runInNewContext(script, sandbox);
  sandbox.rcarOn();
  return calls;
}

test('phone map does not create the car hidden in its side panel', () => {
  assert.equal(setup(true).mounts, 0);
  assert.equal(setup(true, false).loads, 0);
});

test('tablet can still display its side-panel car', () => {
  assert.equal(setup(false).mounts, 1);
  assert.equal(setup(false, false).loads, 1);
});
