const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');

function harness() {
  const fn = source.match(/  async function depart\([\s\S]*?\n  }\n  \/\* ---------- 送迎の開始/);
  assert.ok(fn);
  const js = fn[0].slice(0, fn[0].lastIndexOf('\n  /*')).replace(/async function depart\([^\n]+\) \{/, 'async function depart(id, s, pending) {');
  const show = source.match(/canShow: \(\) => (.*),\n\s*coverOk:/)[1].replaceAll(' as any', '');
  const timers = [];
  const state = { disposed:false, window:{__CAB_LITE:true}, trip:{id:'trip-1'}, arrived:false, airEarly:false, voiceN:0,
    departPending:{}, pickupPending:null, stage:{classList:{contains:()=>true}}, holo:{on:()=>false,stop(){}}, holoOverlay:()=>false,
    air:{ opened:false,on(){return this.opened},since:()=>9000,depMode:()=> 'unit01',depart(){this.opened=true} },
    ai:{busy:()=>false,departDone(){}}, gInfo:null,room:null,R:{total:1000},baseMin:5,aiHumor:false,
    setTimeout:f=>timers.push(f), Promise, Date };
  vm.createContext(state);
  vm.runInContext(`${js}\nthis.depart=depart; this.canShow=()=>${show}`, state);
  return {state,timers};
}

test('departure is registered before driving screen starts and cleared on stop', () => {
  const start = source.slice(source.indexOf('  async function start('),source.indexOf('  /* ---------- 🚗'));
  const registration = start.indexOf('departPending =');
  assert.ok(registration >= 0 && registration < start.indexOf('drive.start()'));
  const assign = start.match(/departPending = ([^;]+);/)[1];
  const pending = (depS, go) => vm.runInNewContext(assign, { depS, done0:{go} });
  assert.ok(pending('dep_t1', false));
  assert.equal(pending('dep_t1', true), null);
  assert.equal(pending(undefined, false), null);
  assert.match(source.slice(source.indexOf('  function stop()'),source.indexOf('  /* ---------- 地図をこの iPad')), /departPending = null/);
});

test('phone waits for departure then existing effect and cooldown gates apply', async () => {
  const {state:s,timers} = harness(), token = s.departPending;
  assert.equal(s.canShow(), false);
  const task = s.depart('trip-1','dep_t1',token);
  timers.shift()(); await task;
  assert.equal(s.air.opened, true);
  assert.equal(s.departPending, null);
  assert.equal(s.canShow(), false);
  s.air.opened=false; s.air.since=()=>4000;
  assert.equal(s.canShow(), false);
  s.air.since=()=>9000;
  assert.equal(s.canShow(), true);
});

test('cancelled and replaced departures release only their own wait', async () => {
  const {state:s,timers} = harness(), old=s.departPending;
  const task=s.depart('trip-1','dep_t1',old);
  const replacement={}; s.departPending=replacement; s.trip={id:'trip-1'};
  timers.shift()(); await task;
  assert.equal(s.air.opened,false);
  assert.equal(s.departPending,replacement);
  s.departPending=null;
  assert.equal(s.canShow(),true);
});

test('iPad does not wait for phone-only pending gate', () => {
  const {state:s} = harness(); s.window.__CAB_LITE=false;
  assert.equal(s.canShow(),true);
});

test('arrival before departure cancels the effect and releases the wait', async () => {
  const {state:s,timers} = harness(), token=s.departPending;
  const task=s.depart('trip-1','dep_t1',token);
  s.arrived=true; timers.shift()(); await task;
  assert.equal(s.air.opened,false);
  assert.equal(s.departPending,null);
});

test('classic departure waits for the forgotten-items voice and releases its gate', async () => {
  const {state:s,timers} = harness(), token=s.departPending;
  let resolveForgot, arrivedEffect=false;
  s.air.depMode=()=> 'classic';
  s.air.arrive=()=>{arrivedEffect=true; s.air.opened=true};
  s.ai.forgot=()=>new Promise(resolve=>{resolveForgot=resolve});
  const task=s.depart('trip-1','dep_t1',token);
  timers.shift()(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.canShow(),false);
  assert.equal(arrivedEffect,false);
  resolveForgot(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.canShow(),false);
  assert.equal(timers.length,1);
  timers.shift()(); await task;
  assert.equal(arrivedEffect,true);
  assert.equal(s.departPending,null);
  assert.equal(s.canShow(),false);
});

test('classic voice failure and departure effect failure release the gate', async () => {
  for (const classic of [true,false]) {
    const {state:s,timers} = harness(), token=s.departPending;
    if (classic) { s.air.depMode=()=> 'classic'; s.ai.forgot=()=>Promise.reject(new Error('voice failed')); }
    else s.air.depart=()=>{throw new Error('effect failed')};
    const task=s.depart('trip-1','dep_t1',token);
    const failed=assert.rejects(task, classic ? /voice failed/ : /effect failed/);
    timers.shift()(); await failed;
    assert.equal(s.departPending,null);
    assert.equal(s.canShow(),true);
  }
});

test('stopping or replacing a trip during a busy voice does not start an old effect', async () => {
  for (const replace of [false,true]) {
    const {state:s,timers} = harness(), token=s.departPending;
    s.voiceN=1;
    const task=s.depart('trip-1','dep_t1',token);
    timers.shift()(); await new Promise(resolve=>setImmediate(resolve));
    assert.equal(timers.length,1);
    const next=replace ? {} : null;
    s.departPending=next;
    s.trip=replace ? {id:'trip-1'} : null;
    s.voiceN=0; timers.shift()(); await task;
    assert.equal(s.air.opened,false);
    assert.equal(s.departPending,next);
  }
});

test('departure never starts over a voice still speaking after the former 10 second limit', async () => {
  const {state:s,timers} = harness(), token=s.departPending; s.voiceN=1;
  const task=s.depart('trip-1','dep_t1',token);
  timers.shift()(); await new Promise(resolve=>setImmediate(resolve));
  for(let i=0;i<42;i++) { assert.equal(s.air.opened,false); assert.ok(timers.length); timers.shift()(); await new Promise(resolve=>setImmediate(resolve)); }
  assert.equal(s.air.opened,false); s.voiceN=0; timers.shift()(); await task;
  assert.equal(s.air.opened,true);
});

test('disposing the screen while a voice is active cancels its pending departure', async () => {
  const {state:s,timers} = harness(), token=s.departPending; s.voiceN=1;
  const task=s.depart('trip-1','dep_t1',token); timers.shift()(); await new Promise(resolve=>setImmediate(resolve));
  s.disposed=true; timers.shift()(); await task; assert.equal(s.air.opened,false); assert.equal(s.departPending,null);
});
