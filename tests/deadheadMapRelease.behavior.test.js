const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup(phone) {
  const timers = new Map(); let timerId = 0; const maps = [];
  const node = () => ({ classList: { add(){}, remove(){}, toggle(){} }, style:{}, dataset:{}, appendChild(){}, insertBefore(){}, querySelector: () => node(), querySelectorAll: () => [], getContext: () => ({}), set textContent(v){}, set innerHTML(v){} });
  const elements = new Map();
  const host = node(); host.querySelector = (s) => { if (!elements.has(s)) elements.set(s, node()); return elements.get(s); };
  const layer = (opts={}) => ({ options:opts, addTo(){return this}, setLatLngs(){}, setLatLng(){} });
  const L = { map(){ const m={ removed:0, invalidated:0, setView(){return this}, eachLayer(){}, invalidateSize(){this.invalidated++}, fitBounds(){}, remove(){this.removed++} }; maps.push(m); return m; }, GridLayer:{extend(){return class {addTo(){}}}}, tileLayer:()=>layer(), polyline:(_,opts)=>layer(opts), marker:()=>layer(), divIcon:()=>({}), latLngBounds:()=>({}) };
  const w = { L, __CAB_LITE:phone, __CAB_BG:true };
  const doc = { createElement: () => host, getElementById:()=>node(), head:node() };
  const modules = { '@/lib/cabinFxLog':{fxLogStart(){},fxLogEnd(){}}, '@/lib/cabinTint':{}, '@/lib/remoteVoice':{}, '@/lib/cabinDeadheadLines':{DH_LINES:{},DH_IDLE:{both:[],back:[],go:[],dawn:[]}}, '@/lib/cabinGeo':{BRIDGE:{},CRANE_NEST:[0,0],PLACES:{},dist:()=>100}, '@/lib/cabinAudio':{stopVoice(){}}, '@/lib/driverLogic':{}, '@/lib/cabinMusic':{}, '@/lib/flightNear':{} };
  const sandbox = { exports:{}, require:(id)=>modules[id] || {}, window:w, document:doc, localStorage:{getItem:()=>null}, Audio:class {}, performance:{now:()=>0}, requestAnimationFrame:()=>1, cancelAnimationFrame(){}, setInterval:()=>1, clearInterval(){}, setTimeout(fn){const id=++timerId;timers.set(id,fn);return id},clearTimeout(id){timers.delete(id)} };
  const js=ts.transpileModule(fs.readFileSync('components/cabin/cabinDeadhead.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(js,sandbox);
  const dh=sandbox.exports.createDeadhead({stage:node(), routes:{}, ac:()=>null, remote:()=>false, say:async()=>false, board(){}, end(){},quiet:()=>true});
  const trip={id:'one',dir:'in',placeKey:'x',lang:'ja'};
  return {dh,trip,maps,flush(){for(const [id,fn] of [...timers]) {timers.delete(id);fn()}}};
}

test('phone removes its map on hide, cancels delayed layout, and recreates on reopen', () => {
  const x=setup(true); x.dh.show(x.trip,null,null,false); assert.equal(x.maps.length,1);
  x.dh.hide(); assert.equal(x.maps[0].removed,1); x.flush(); assert.equal(x.maps[0].invalidated,0);
  x.dh.hide(); assert.equal(x.maps[0].removed,1);
  x.dh.show(x.trip,null,null,false); assert.equal(x.maps.length,2); x.flush(); assert.equal(x.maps[1].invalidated,1);
  x.dh.hide(); assert.equal(x.maps[1].removed,1);
});

test('iPad retains its map on hide and reuses it on reopen', () => {
  const x=setup(false); x.dh.show(x.trip,null,null,false); x.dh.hide(); assert.equal(x.maps[0].removed,0);
  x.dh.show(x.trip,null,null,false); assert.equal(x.maps.length,1); x.flush();
});
