const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
async function tick() { for (let i=0;i<12;i++) await Promise.resolve(); }
function setup({resume, decode, remote} = {}) {
 const source=fs.readFileSync('public/cabin/air/depart.html','utf8');
 const part=source.slice(source.indexOf('/* departure voice startup */'), source.indexOf('document.querySelectorAll(".k")'));
 const timers=[]; const elements=[]; let plays=0, decodes=0, stops=0;
 const never=()=>new Promise(()=>{});
 const ctx={Promise, audioStopped:false, PICK:false,HUM:false,DST:{x:{}},DS:'x',VB:{},
  departureVoiceKeys:()=>['d1'], audio(){}, AC:{state:'running',resume:resume||(()=>Promise.resolve())},
  loadVO:()=>{decodes++; return (decode||(()=>Promise.resolve()))().then(()=>{ctx.VB.d1={}})},
  window:{__departRemote:{prepare:remote||(()=>Promise.resolve(false)),stop(){stops++}}},
  document:{createElement(){const e={style:{},remove(){this.removed=true},setAttribute(){},appendChild(){},textContent:''};elements.push(e);return e},body:{appendChild(){}}},
  setTimeout(fn){timers.push(fn);return timers.length}, clearTimeout(){}, play(){plays++} };
 vm.createContext(ctx);vm.runInContext(part+'\nthis.startWhenReady=startWhenReady;',ctx);
 return {ctx,timers,elements,get plays(){return plays},get decodes(){return decodes},get stops(){return stops},never};
}
test('voice decodes even if resume hangs; timeout offers retry without silent playback',async()=>{
 const x=setup({resume:()=>new Promise(()=>{})}); x.ctx.startWhenReady(); await tick(); assert.equal(x.decodes,1); x.timers.forEach(fn=>fn()); await tick(); assert.equal(x.plays,0); assert.ok(x.elements.some(e=>e.textContent && !e.removed));
});
test('ready voice starts once and late remote result after timeout is invalidated',async()=>{
 let resolve; const x=setup({remote:()=>new Promise(r=>resolve=r)}); x.ctx.startWhenReady(); await tick(); x.timers.forEach(fn=>fn()); await tick(); assert.equal(x.plays,1); assert.equal(x.stops,2); resolve(true); await tick(); assert.equal(x.plays,1);
});
test('failed resume can be retried and stopping prevents a late play',async()=>{
 let calls=0; const x=setup({resume:()=>++calls===1?Promise.reject(Error('blocked')):Promise.resolve()}); x.ctx.startWhenReady(); await tick(); assert.equal(x.plays,0); x.ctx.startWhenReady(); await tick(); assert.equal(x.plays,1);
 const y=setup({resume:()=>new Promise(()=>{})}); y.ctx.startWhenReady(); y.ctx.audioStopped=true; y.timers.forEach(fn=>fn()); await tick(); assert.equal(y.plays,0);
});
