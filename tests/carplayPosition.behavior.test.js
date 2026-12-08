const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('CarPlay receives the current audio position in both phone and iPad modes', () => {
  const source = fs.readFileSync('components/driver/DriverMusic.tsx','utf8');
  const expression = source.match(/const p = ([^;]+); navigator\.mediaSession\.setPositionState/);
  assert.ok(expression);
  const evaluate = (currentTime,pos,only) => vm.runInNewContext(expression[1],{phoneOnly:()=>only,el:()=>({currentTime}),pos});
  assert.equal(evaluate(0,149,true),0);
  assert.equal(evaluate(149,0,true),149);
  assert.equal(evaluate(0,149,false),0);
  assert.equal(evaluate(149,0,false),149);
});
