const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');

test('phone waits for pickup effect before creating driving 3D', () => {
  const start = source.slice(source.indexOf('  async function start('), source.indexOf('  /* ---------- 🚗'));
  const position = start.indexOf('pickupPending =');
  assert.ok(position >= 0 && position < start.indexOf('drive.start()'), 'reserve pickup before starting the driving screen');
  const show = source.match(/canShow: \(\) => (.*),\n\s*coverOk:/)[1].replaceAll(' as any', '');
  const state = {trip:{id:'trip'},stage:{classList:{contains:()=>true}},arrived:false,air:{on:()=>false,since:()=>9000},holo:{on:()=>false},holoOverlay:()=>false,window:{__CAB_LITE:true},departPending:null,pickupPending:{}};
  assert.equal(vm.runInNewContext(show,state),false);
  state.pickupPending=null;
  assert.equal(vm.runInNewContext(show,state),true);
});

test('cancelled or completed pickup clears only its own reservation', () => {
  const match = source.match(/  function startPickup\([\s\S]*?\n  }\n/);
  assert.ok(match,'pickup starter exists');
  const js = match[0].replace(/function startPickup\([^\n]+\) \{/, 'function startPickup(id, s, pending) {');
  const token={}, other={}; let opens=0;
  const context={trip:{id:'trip'},pickupPending:token,arrived:false,air:{on:()=>false,pickup:()=>opens++},holo:{stop(){}},room:null,baseMin:12,aiHumor:false};
  vm.createContext(context);vm.runInContext(js+'\nthis.startPickup=startPickup;',context);
  context.startPickup('trip','pick',token); assert.equal(opens,1); assert.equal(context.pickupPending,null);
  context.pickupPending=other;context.startPickup('trip','pick',token);assert.equal(opens,1);assert.equal(context.pickupPending,other);
  context.pickupPending=token;context.arrived=true;context.startPickup('trip','pick',token);assert.equal(opens,1);assert.equal(context.pickupPending,null);
});

test('pickup start is independent of the BOOST animation timers and is cancelled on stop', () => {
  const start = source.slice(source.indexOf('  async function start('), source.indexOf('  /* ---------- 🚗'));
  const branch = start.match(/else if \(pickS\) \{[^\n]+/)[0];
  assert.doesNotMatch(branch, /T_\(1500/, 'BOOST cleanup must not cancel the pickup start');
  assert.match(branch, /pickupTimer\s*=\s*setTimeout/);
  const stop = source.slice(source.indexOf('  function stop()'), source.indexOf('  /* ---------- 地図をこの iPad'));
  assert.match(stop, /clearTimeout\(pickupTimer\)/);
});
