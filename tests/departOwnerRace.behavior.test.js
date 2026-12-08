const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const {stripTypeScriptTypes}=require('node:module');

test('an old preparation failure cannot stop a newer scene',async()=>{
 const source=fs.readFileSync('components/cabin/CabinApp.tsx','utf8');const start=source.indexOf('bridge.__departAudioPrepare = async');const end=source.indexOf('bridge.__departAudioCue =',start);assert.ok(start>0&&end>start);
 const code=stripTypeScriptTypes(source.slice(start,end),{mode:'strip'});const stops=[];let first,second,calls=0;
 const departure={stop(){stops.push(calls)},prepare(){calls++;return new Promise(resolve=>{if(calls===1)first=resolve;else second=resolve})}};
 const secure=()=>({prepare:async()=>true,stop(){},drain:async()=>{}});const context={bridge:{},departure,departureSecure:null,departureScene:'depart',departureFrame:()=>true,tripRef:{current:{id:'trip'}},rtOn:()=>true,crypto:{subtle:{}},createSecureChannel:secure,loadDepartureKey(){},Date,rtSend(){},CABIN_CH:'x'};
 vm.runInNewContext(code,context);const a=context.bridge.__departAudioPrepare({},'depart');await new Promise(resolve=>setImmediate(resolve));const b=context.bridge.__departAudioPrepare({},'satlink2');await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
 first(false);assert.equal(await a,false);assert.deepEqual(stops,[0,1]);second(true);assert.equal(await b,true);
});
