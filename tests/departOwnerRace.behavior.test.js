const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const {stripTypeScriptTypes}=require('node:module');

test('an old preparation failure cannot stop a newer scene',async()=>{
 const source=fs.readFileSync('components/cabin/CabinApp.tsx','utf8');const start=source.indexOf('bridge.__departAudioPrepare = async');const end=source.indexOf('bridge.__departAudioCue =',start);assert.ok(start>0&&end>start);
 const code=stripTypeScriptTypes(source.slice(start,end),{mode:'strip'});const stops=[];let first,second,calls=0;
 const departure={stop(){stops.push(calls)},prepare(){calls++;return new Promise(resolve=>{if(calls===1)first=resolve;else second=resolve})}};
 const secure=()=>({prepare:async()=>true,stop(){},drain:async()=>{}});const context={bridge:{},departure,departureSecure:null,departureScene:'depart',departureFrame:()=>true,tripRef:{current:{id:'trip'}},rtOn:()=>true,crypto:{subtle:{}},createSecureChannel:secure,loadDepartureKey(){},Date,rtSend(){},CABIN_CH:'x',setTimeout,clearTimeout};
 vm.runInNewContext(code,context);const a=context.bridge.__departAudioPrepare({},'depart');await new Promise(resolve=>setImmediate(resolve));const b=context.bridge.__departAudioPrepare({},'satlink2');await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
 first(false);assert.equal(await a,false);assert.deepEqual(stops,[0,1]);second(true);assert.equal(await b,true);
});

test('a stalled signing queue does not hold failed departure preparation forever',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const source=fs.readFileSync('components/cabin/CabinApp.tsx','utf8');const start=source.indexOf('bridge.__departAudioPrepare = async');const end=source.indexOf('bridge.__departAudioCue =',start);
 const code=stripTypeScriptTypes(source.slice(start,end),{mode:'strip'});let stopped=0;
 const departure={stop(){},prepare:async()=>false};
 const secure=()=>({prepare:async()=>true,stop(){stopped++},drain:()=>new Promise(()=>{})});
 const context={bridge:{},departure,departureSecure:null,departureScene:'depart',departureFrame:()=>true,tripRef:{current:{id:'trip'}},rtOn:()=>true,crypto:{subtle:{}},createSecureChannel:secure,loadDepartureKey(){},Date,rtSend(){},CABIN_CH:'x',setTimeout,clearTimeout};
 vm.runInNewContext(code,context);let result;const pending=context.bridge.__departAudioPrepare({},'depart').then(v=>{result=v});
 for(let i=0;i<8;i++) await Promise.resolve();t.mock.timers.tick(2000);for(let i=0;i<8;i++) await Promise.resolve();
 assert.equal(result,false);assert.equal(stopped,1);await pending;
});

test('departure cue cleanup stops a stalled channel without sending stale cues',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const source=fs.readFileSync('components/cabin/CabinApp.tsx','utf8');const start=source.indexOf('bridge.__departAudioCue =');const end=source.indexOf('rtJoinMsg(',start);
 const code=stripTypeScriptTypes(source.slice(start,end),{mode:'strip'});
 const {createSecureChannel}=require('../lib/departSecure.js');let resolveSign,sent=0;
 const secure=createSecureChannel({crypto:{subtle:{sign:()=>new Promise(resolve=>{resolveSign=resolve})}},load:async()=>({key:{},slot:10,now:9010000}),now:()=>9010000,connected:()=>true,send:()=>{sent++;return true},receive:()=>{}});
 assert.equal(await secure.prepare(),true);
 const context={bridge:{},departure:{cue:()=>secure.send('dep',{kind:'stop'})},departureSecure:secure,departureScene:'depart',departureFrame:()=>true,setTimeout,clearTimeout};
 vm.runInNewContext(code,context);assert.equal(context.bridge.__departAudioCue({kind:'stop'},{}),true);
 await Promise.resolve();t.mock.timers.tick(2000);resolveSign(new Uint8Array(32));
 for(let i=0;i<8;i++)await Promise.resolve();
 assert.equal(sent,0);assert.equal(secure.send('dep',{kind:'offer'}),false);
});

test('departure cue cleanup sends a normal stop before closing the channel',async()=>{
 const source=fs.readFileSync('components/cabin/CabinApp.tsx','utf8');const start=source.indexOf('bridge.__departAudioCue =');const end=source.indexOf('rtJoinMsg(',start);
 const code=stripTypeScriptTypes(source.slice(start,end),{mode:'strip'});let stopped=0;const events=[];
 const secure={drain:async()=>{events.push('sent')},stop(){stopped++}};
 const context={bridge:{},departure:{cue:()=>true},departureSecure:secure,departureScene:'depart',departureFrame:()=>true,setTimeout,clearTimeout};
 vm.runInNewContext(code,context);context.bridge.__departAudioCue({kind:'stop'},{});
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(events,['sent']);assert.equal(stopped,1);
});

test('voice cancel cleanup abandons stalled signing without sending later',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const source=fs.readFileSync('components/cabin/CabinApp.tsx','utf8');const start=source.indexOf('if (cancelSecure?.send("voice-cancel"');const end=source.indexOf('void (async () => {',start);
 const code=stripTypeScriptTypes(source.slice(start,end),{mode:'strip'});
 const {createSecureChannel}=require('../lib/departSecure.js');let resolveSign,sent=0;
 const secure=createSecureChannel({crypto:{subtle:{sign:()=>new Promise(resolve=>{resolveSign=resolve})}},load:async()=>({key:{},slot:10,now:9010000}),now:()=>9010000,connected:()=>true,send:()=>{sent++;return true},receive:()=>{}});
 assert.equal(await secure.prepare(),true);
 vm.runInNewContext(code,{cancelSecure:secure,id:'trip',n:1,setTimeout,clearTimeout});await Promise.resolve();
 t.mock.timers.tick(2000);resolveSign(new Uint8Array(32));for(let i=0;i<8;i++)await Promise.resolve();
 assert.equal(sent,0);assert.equal(secure.send('voice-cancel',{}),false);
});
