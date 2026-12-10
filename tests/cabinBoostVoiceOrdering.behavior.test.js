const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm'), ts=require('typescript');
function setup(){
 const source=fs.readFileSync('components/cabin/cabinEngine.ts','utf8');
 const tree=ts.createSourceFile('engine.ts',source,ts.ScriptTarget.Latest,true);let fn;
 function walk(n){if(ts.isFunctionDeclaration(n)&&n.name?.text==='boostPrep')fn=n;else ts.forEachChild(n,walk)}walk(tree);assert.ok(fn);
 const js=ts.transpileModule(fn.getText(tree),{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
 const timers=[], events=[];const ctx={prepTok:0,prepSt:0,disposed:false,trip:{id:'trip'},voiceN:1,ai:{busy:()=>false},
  yieldToBoost(){},sfx(){},air:{boostMode:()=>'unit01',on:()=>false,boost(){events.push('boost');return true}},
  bs:{phase:'off',dir:1}, BRIDGE_LIM:80, aiHumor:false, bxEnded:false,bxOpen:false,boostLive:false,
  setTimeout:f=>{timers.push(f);return f},clearTimeout(){},Promise};
 vm.createContext(ctx);vm.runInContext(js+'\nthis.boostPrep=boostPrep',ctx);return {ctx,timers,events};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('boost waits past three seconds while another voice is speaking',async()=>{
 const h=setup(),p=h.ctx.boostPrep();h.timers.shift()();await tick();
 for(let i=0;i<16;i++){assert.deepEqual(h.events,[]);assert.ok(h.timers.length);h.timers.shift()();await tick()}
 assert.deepEqual(h.events,[]);h.ctx.voiceN=0;h.timers.shift()();await p;assert.deepEqual(h.events,['boost']);
});
test('boost waiting for voice cancels if trip is replaced',async()=>{
 const h=setup(),p=h.ctx.boostPrep();h.timers.shift()();await tick();h.ctx.trip={id:'new'};h.timers.shift()();await tick();assert.equal(h.timers.length,0);await p;assert.deepEqual(h.events,[]);
});
