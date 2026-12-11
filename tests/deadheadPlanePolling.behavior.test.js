const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function setup() {
  const pending = [], timers = new Map(), accepted = []; let id = 0;
  const sandbox = { exports:{}, require:()=>({}), AbortController, setTimeout:fn=>{const n=++id;timers.set(n,fn);return n}, clearTimeout:n=>timers.delete(n) };
  const js=ts.transpileModule(fs.readFileSync('components/cabin/cabinDeadhead.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(js,sandbox);
  const poll=sandbox.exports.createDeadheadPlanePoll((signal)=>new Promise(resolve=>pending.push({signal,resolve})), value=>accepted.push(value));
  return {poll,pending,timers,accepted, tick(){const [n,fn]=timers.entries().next().value;timers.delete(n);fn();}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('visible polling does not overlap and waits twenty seconds after completion',async()=>{
 const x=setup(); x.poll.sync(true); x.poll.sync(true); assert.equal(x.pending.length,1); assert.equal(x.timers.size,0);
 x.pending[0].resolve('first'); await flush(); assert.deepEqual(x.accepted,['first']); assert.equal(x.timers.size,1);
 x.tick(); assert.equal(x.pending.length,2); x.poll.sync(true); assert.equal(x.pending.length,2);
});
test('hidden and stopped polling aborts, clears timers, and ignores old results on resume',async()=>{
 const x=setup(); x.poll.sync(true); x.poll.sync(false); assert.equal(x.pending[0].signal.aborted,true);
 x.poll.sync(true); assert.equal(x.pending.length,2); x.pending[0].resolve('stale'); await flush(); assert.deepEqual(x.accepted,[]);
 x.pending[1].resolve('fresh'); await flush(); assert.deepEqual(x.accepted,['fresh']); assert.equal(x.timers.size,1);
 x.poll.stop(); assert.equal(x.timers.size,0); x.poll.sync(true); assert.equal(x.pending.length,2);
});

function screen() {
 const calls=[], frames=[], listeners={}, timers=new Map(); let id=0;
 const node=()=>{ const classes=new Set(); return {classList:{add(...names){names.forEach(n=>classes.add(n))},remove(...names){names.forEach(n=>classes.delete(n))},toggle(n,on){if(on === undefined ? !classes.has(n) : on) classes.add(n); else classes.delete(n)},contains:n=>classes.has(n)},style:{},appendChild(){},querySelector:()=>node(),querySelectorAll:()=>[],getContext:()=>({}),set textContent(v){},set innerHTML(v){}}; };
 const host=node(); const elements=new Map(); host.querySelector=s=>{if(!elements.has(s))elements.set(s,node());return elements.get(s)};
 const layer=(opts={})=>({options:opts,addTo(){return this},setLatLngs(){},setLatLng(){}});
 const L={map:()=>({setView(){return this},eachLayer(){},invalidateSize(){},fitBounds(){},remove(){}}),GridLayer:{extend(){return class{addTo(){}}}},tileLayer:()=>layer(),polyline:(_,opts)=>layer(opts),marker:()=>layer(),divIcon:()=>({}),latLngBounds:()=>({})};
 const win={L,__CAB_LITE:true,__CAB_BG:false};
 const doc={hidden:false,createElement:()=>host,getElementById:()=>node(),head:node(),addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener:name=>delete listeners[name]};
 const modules={'@/lib/cabinFxLog':{fxLogStart(){},fxLogEnd(){}},'@/lib/cabinDeadheadLines':{DH_LINES:{},DH_IDLE:{both:[],back:[],go:[],dawn:[]}},'@/lib/cabinGeo':{BRIDGE:{},CRANE_NEST:[0,0],PLACES:{},dist:()=>100},'@/lib/cabinAudio':{stopVoice(){},releaseVoice(){}}};
 const sandbox={exports:{},require:id=>modules[id]||{},window:win,document:doc,AbortController,localStorage:{getItem:()=>null},Audio:class{},performance:{now:()=>0},requestAnimationFrame:fn=>{frames.push(fn);return frames.length},cancelAnimationFrame(){},setInterval:()=>1,clearInterval(){},setTimeout:(fn,ms)=>{const n=++id;timers.set(n,{fn,ms});return n},clearTimeout:n=>timers.delete(n),fetch:(url,options)=>new Promise(resolve=>calls.push({url,options,resolve}))};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync('components/cabin/cabinDeadhead.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,sandbox);
 const dh=sandbox.exports.createDeadhead({stage:node(),routes:{},ac:()=>null,remote:()=>false,say:async()=>false,board(){},end(){},quiet:()=>true});
 const trip={id:'a',dir:'in',placeKey:'x',lang:'ja'}, info={flightNo:'ABC1'};
 return {dh,trip,info,calls,win,doc,listeners,element:id=>elements.get('#'+id),step(){frames.shift()?.(0)},fire(ms){const match=[...timers].find(([,timer])=>timer.ms===ms); assert.ok(match); timers.delete(match[0]); match[1].fn()}};
}
test('both plane and flight requests pause behind effects and restart after visibility returns',()=>{
 const s=screen(); s.dh.show(s.trip,null,s.info,false); assert.equal(s.calls.length,2);
 s.win.__CAB_BG=true; s.step(); assert.equal(s.calls[0].options.signal.aborted,true); assert.equal(s.calls[1].options.signal.aborted,true);
 s.dh.show(s.trip,null,s.info,false); assert.equal(s.calls.length,2);
 s.win.__CAB_BG=false; s.step(); assert.equal(s.calls.length,4);
 s.doc.hidden=true; s.listeners.visibilitychange(); assert.equal(s.calls[2].options.signal.aborted,true); assert.equal(s.calls[3].options.signal.aborted,true);
 s.doc.hidden=false; s.listeners.visibilitychange(); assert.equal(s.calls.length,6);
 s.dh.hide(); assert.equal(s.calls[4].options.signal.aborted,true); assert.equal(s.calls[5].options.signal.aborted,true);
 s.dh.dispose(); assert.equal(s.listeners.visibilitychange,undefined);
});

test('welcome board pauses requests until it is dismissed',()=>{
 const s=screen(); s.dh.show(s.trip,null,s.info,false); assert.equal(s.calls.length,2);
 s.element('dhWb').onclick({stopPropagation(){}}); s.step();
 assert.ok(s.calls.every(call=>call.options.signal.aborted));
 s.dh.show(s.trip,null,s.info,false); assert.equal(s.calls.length,2);
 s.element('dhWbP').onclick({target:{id:'board-background'}}); s.step();
 assert.equal(s.calls.length,4); s.dh.dispose();
});
test('return arrival overlay pauses the radar until the overlay expires',()=>{
 const s=screen(); s.dh.show({...s.trip,dir:'out'},null,null,false); assert.equal(s.calls.length,0);
 s.fire(5000); s.step(); assert.equal(s.calls.length,1); assert.match(s.calls[0].url,/k=planes/);
 s.dh.dispose(); assert.equal(s.calls[0].options.signal.aborted,true);
});
