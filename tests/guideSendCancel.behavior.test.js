const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const vm = require('node:vm'); const ts = require('typescript');
function setup(phone, fetch, timing = {}) {
 const source = ts.createSourceFile('CabinApp.tsx', fs.readFileSync('components/cabin/CabinApp.tsx','utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let decl;
 function visit(n) { if (ts.isVariableDeclaration(n) && n.name.getText(source) === 'sendVoice') decl = n.getText(source); ts.forEachChild(n,visit); } visit(source); assert.ok(decl);
 const actions=[], warnings=[]; const parent={__cabLocalVoice:()=>Date.now(),__cabLocalCancel:(n)=>actions.push(n)};
 const context={AbortController,PHONE:phone,window:{parent},fetch,Date:timing.Date || Date,Promise,setTimeout:timing.setTimeout || setTimeout,clearTimeout,rtOn:()=>false,rtSend(){},CABIN_CH:'cabin',SFX_MARK:'#sfx',phoneMissUntil:{current:0},rtx:{current:{ack:0,prAt:0}},createSecureChannel(){throw Error('unexpected')},loadDepartureKey(){},toast:(message)=>warnings.push(message),crypto:require('node:crypto').webcrypto};
 const code=ts.transpileModule('const '+decl+';\nthis.sendVoice=sendVoice;', {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;vm.runInNewContext(code,context);
 return { send:context.sendVoice, parent, actions, warnings };
}
const tick = () => new Promise(r => setTimeout(r,5));
test('local guide cancellation stops the matching phone voice while acknowledgement is pending',async()=>{
 const s=setup(true,()=>{throw Error('unexpected');});const ctrl=new AbortController();const pending=s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal);ctrl.abort();assert.equal(await pending,false);assert.equal(s.actions.length,1);
});
test('cancel before the server responds is still recorded after its voice number arrives',async()=>{
 let answer;const calls=[];const s=setup(false,(u,opt)=>{const body=JSON.parse(opt.body);calls.push(body);if(body.op==='say')return new Promise(resolve=>{answer=resolve;});return Promise.resolve({ok:true,json:async()=>({ok:true})});});
 const ctrl=new AbortController();const pending=s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal);ctrl.abort();const id=Date.now();answer({json:async()=>({ok:true,n:id})});assert.equal(await pending,false);await tick();assert.equal(calls.filter(x=>x.op==='cancel_voice').length,1);assert.equal(calls[1].target,id);
});
test('an already cancelled guide is never sent',async()=>{
 const calls=[];const s=setup(false,()=>{calls.push(1)});const ctrl=new AbortController();ctrl.abort();assert.equal(await s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal),false);assert.equal(calls.length,0);
});


test('server cancellation retries transient errors before giving up',async()=>{
 let cancelCalls=0;const id=Date.now();const s=setup(false,(u,opt)=>{const body=JSON.parse(opt.body);if(body.op==='say')return Promise.resolve({ok:true,json:async()=>({ok:true,n:id})});cancelCalls++;if(cancelCalls<3)return Promise.resolve({ok:false,json:async()=>({ok:false})});return Promise.resolve({ok:true,json:async()=>({ok:true})});});
 const ctrl=new AbortController();const pending=s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal);await tick();ctrl.abort();await pending;await new Promise(r=>setTimeout(r,900));assert.equal(cancelCalls,3);assert.deepEqual(s.warnings,[]);
});

test('failed server cancellation warns the user after bounded retries',async()=>{
 let cancelCalls=0;const id=Date.now();const s=setup(false,(u,opt)=>{const body=JSON.parse(opt.body);if(body.op==='say')return Promise.resolve({ok:true,json:async()=>({ok:true,n:id})});cancelCalls++;return Promise.reject(Error('offline'));});
 const ctrl=new AbortController();const pending=s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal);await tick();ctrl.abort();await pending;await new Promise(r=>setTimeout(r,900));assert.equal(cancelCalls,3);assert.equal(s.warnings.length,1);
});

test('an unacknowledged local voice is cancelled before falling back', async()=>{
 let now=100000;const FakeDate={now:()=>now+=250};
 const s=setup(true,()=>{throw Error('unexpected')},{Date:FakeDate,setTimeout:f=>{queueMicrotask(f)}});
 s.parent.__cabLocalVoice=()=>100001;const ctrl=new AbortController();let done=false;
 const p=s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal).then(v=>{done=true;return v});
 await tick();assert.equal(done,false);ctrl.abort();assert.equal(await p,false);assert.equal(s.actions.length,1);
});
test('an uncertain server failure does not trigger fallback while delivery could have succeeded',async()=>{
 const s=setup(false,()=>Promise.reject(Error('connection lost')));const ctrl=new AbortController();let done=false;
 const p=s.send('trip','/cabin/audio/ai/guide-intro.mp3','',ctrl.signal).then(v=>{done=true;return v});
 await tick();assert.equal(done,false);ctrl.abort();assert.equal(await p,false);
});
test('sfx explicit queue conflict reports definitive rejection',async()=>{
 const s=setup(false,()=>Promise.resolve({json:async()=>({ok:false,error:'VOICE_CONFLICT'})}));
 assert.equal(await s.send('trip','/cabin/audio/boost-sfx.mp3','#sfx'),false);
});
test('sfx unknown network failure is treated as possibly delivered',async()=>{
 const s=setup(false,()=>Promise.reject(Error('connection lost')));
 assert.equal(await s.send('trip','/cabin/audio/boost-sfx.mp3','#sfx'),true);
});
test('sfx only definitive server rejections allow fallback',async()=>{
 for(const error of ['BAD_URL','UNAUTHORIZED','VOICE_CONFLICT']) {
  const s=setup(false,()=>Promise.resolve({json:async()=>({ok:false,error})}));
  assert.equal(await s.send('trip','/cabin/audio/boost-sfx.mp3','#sfx'),false,error);
 }
 for(const error of ['NO_TRIP','SETUP','timeout']) {
  const s=setup(false,()=>Promise.resolve({json:async()=>({ok:false,error})}));
  assert.equal(await s.send('trip','/cabin/audio/boost-sfx.mp3','#sfx'),true,error);
 }
});
